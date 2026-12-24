import "server-only";
import { randomUUID } from "node:crypto";
import { Prisma } from "@/generated/prisma/client";
import { actionContext } from "./action-context";
import { db } from "./db";
import { logEvent, logText } from "./log";
import { excerpt as makeExcerpt } from "./mentions";
import { assignedBatchExcerpt } from "./notification-text";
import { notifyTask } from "./notify";
import { publishUnread } from "./realtime";
import { detached, isShuttingDown, trackInFlight } from "./shutdown";

// Aviso «te han asignado una tarea»: espera unos segundos antes de crearse y de salir por fuera, para que una asignación
// por error que se corrige enseguida (deshacer, quitar a la persona, elegir a otra) no avise a nadie. Al cambiar el
// responsable se anota en PendingAssignedNotice (una fila por tarea) quién la tenía ANTES del primer cambio; al vencer la
// espera se mira quién la tiene AHORA y se le avisa solo si no es quien ya la tenía ni quien hizo el cambio. Con eso, el
// deshacer no tiene que tocar la fila: la tarea vuelve a quien la tenía y no hay nada que contar.
//
// Las tareas de una misma acción (crear varias, mover un lote a una columna que asigna, importar) comparten `batchId`:
// un solo aviso por persona, que enlaza a la primera. Guardado en la base: un reinicio no lo pierde.

/** Espera sin más cambios de responsable tras la que sale el aviso. */
export const ASSIGN_NOTICE_DELAY_MS = 20_000;
/** Mientras se envía, la fila queda reclamada este tiempo: si el proceso cae a medias, otra pasada la recoge después. */
const CLAIM_MS = 10 * 60_000;
/** Un aviso cuyo envío lleva fallando esto desde el primer intento se descarta (como los de fecha, due-notices.ts). */
const GIVE_UP_MS = 24 * 60 * 60_000;
/** Lo que cubre el temporizador propio; más allá, lo recoge la pasada de cada minuto (notice-scheduler.ts). */
const TIMER_MAX_MS = 60_000;

export interface AssigneeChange {
  taskId: string;
  /** Quién la tenía antes de este cambio (null: nadie, o la tarea es nueva). */
  from: string | null;
}

/**
 * Anota que `actorId` ha cambiado el responsable de estas tareas en una sola acción. Si alguna ya estaba a la espera, se
 * queda con quien la tenía al principio y empieza otra espera. Se llama con cualquier cambio, también al dejarla sin nadie
 * o al ponérsela uno mismo: quién la tiene se mira al avisar. No lanza: la asignación ya está hecha.
 */
export async function queueAssignedNotices(changes: readonly AssigneeChange[], actorId: string | null, now: Date = new Date()): Promise<void> {
  if (!changes.length) return;
  const sendAfter = new Date(now.getTime() + ASSIGN_NOTICE_DELAY_MS);
  const bucket = actionContext.getStore()?.notifyBucket ?? null;
  const batchId = randomUUID();
  // Por orden de id: dos lotes con las mismas tareas a la vez se esperan en vez de bloquearse. Solo tareas que existen.
  const rows = [...new Map(changes.map((c, i) => [c.taskId, { ...c, position: i }])).values()];
  try {
    await db.$executeRaw`
      INSERT INTO "PendingAssignedNotice" ("taskId", "batchId", "position", "fromId", "actorId", "bucketKey", "bucketLimit", "sendAfter")
      SELECT t."id", ${batchId}, c."position", c."fromId", ${actorId}, ${bucket?.key ?? null}, ${bucket?.limit ?? null}::int, ${sendAfter}
      FROM (VALUES ${Prisma.join(rows.map((r) => Prisma.sql`(${r.taskId}::text, ${r.from}::text, ${r.position}::int)`))}) AS c("taskId", "fromId", "position")
      JOIN "Task" t ON t."id" = c."taskId"
      ORDER BY t."id"
      ON CONFLICT ("taskId") DO UPDATE SET "batchId" = EXCLUDED."batchId", "position" = EXCLUDED."position", "actorId" = EXCLUDED."actorId",
        "bucketKey" = EXCLUDED."bucketKey", "bucketLimit" = EXCLUDED."bucketLimit", "sendAfter" = EXCLUDED."sendAfter", "claimedAt" = NULL`;
    armAssignedNotices(sendAfter);
  } catch (err) {
    console.error("[assigned-notices]", err);
  }
}

interface ClaimedRow { taskId: string; batchId: string; position: number; fromId: string | null; actorId: string | null; bucketKey: string | null; bucketLimit: number | null; sendAfter: Date; claimedAt: Date }

type Notify = typeof notifyTask;

/**
 * Crea y envía los avisos cuya espera ha terminado (`now` y `notify`, inyectables para los tests); devuelve cuántos ha
 * creado. Los lotes se reclaman enteros, de uno en uno, y sus filas se borran al terminar con ellos. Solo se avisa de las
 * tareas que siguen existiendo y sin archivar; los permisos de la persona los vuelve a comprobar notifyTask.
 */
export async function deliverAssignedNotices(now: Date = new Date(), notify: Notify = notifyTask): Promise<number> {
  let sent = 0;
  let failed = 0;
  let lastError = "";
  const started = Date.now();
  while (!isShuttingDown()) {
    const claimUntil = new Date(now.getTime() + (Date.now() - started) + CLAIM_MS);
    // El lote más antiguo, entero (sin SKIP LOCKED: dos procesos a la vez se lo repartirían y saldrían dos avisos). El que
    // llega segundo espera, ve que ya no está vencido y no se lleva nada.
    const rows = await db.$queryRaw<ClaimedRow[]>`
      UPDATE "PendingAssignedNotice" SET "sendAfter" = ${claimUntil}, "claimedAt" = COALESCE("claimedAt", ${now}) WHERE "taskId" IN (
        SELECT "taskId" FROM "PendingAssignedNotice"
        WHERE "sendAfter" <= ${now} AND "batchId" = (SELECT "batchId" FROM "PendingAssignedNotice" WHERE "sendAfter" <= ${now} ORDER BY "sendAfter", "batchId" LIMIT 1)
        ORDER BY "taskId" FOR UPDATE
      ) RETURNING "taskId", "batchId", "position", "fromId", "actorId", "bucketKey", "bucketLimit", "sendAfter", "claimedAt"`;
    const batch = rows[0];
    if (!batch) break;
    try {
      sent += await notifyBatch(rows, now, notify);
      // Solo las que nadie ha vuelto a cambiar mientras: esas tienen otra espera y otro lote.
      await db.pendingAssignedNotice.deleteMany({ where: { taskId: { in: rows.map((r) => r.taskId) }, batchId: batch.batchId } });
    } catch (err) {
      // Se quedan reclamadas: se reintentan pasado CLAIM_MS.
      console.error("[assigned-notices]", err);
      failed++;
      lastError = err instanceof Error ? err.message : String(err);
    }
  }
  if (failed) {
    logEvent({ level: "error", category: "notify", action: "notify.assignedFailed", label: { k: "{n} aviso(s) de asignación no se pudieron enviar (se reintentan pasados unos minutos): {error}", p: { n: failed, error: logText(lastError) } }, details: { count: failed, lastError } });
  }
  return sent;
}

/** Los avisos de un lote: uno por persona que tenga ahora alguna de sus tareas sin haberla tenido antes. */
async function notifyBatch(rows: ClaimedRow[], now: Date, notify: Notify): Promise<number> {
  const { actorId, bucketKey, bucketLimit, claimedAt } = rows[0]!;
  if (now.getTime() - claimedAt.getTime() > GIVE_UP_MS) {
    logEvent({ level: "warn", category: "notify", action: "notify.assignedGaveUp", label: { k: "Aviso de asignación descartado: su envío lleva más de un día fallando desde el primer intento" }, details: { taskIds: rows.map((r) => r.taskId), firstAttemptAt: claimedAt.toISOString() } });
    return 0;
  }
  const tasks = new Map((await db.task.findMany({ where: { id: { in: rows.map((r) => r.taskId) }, archivedAt: null }, select: { id: true, title: true, projectId: true, assigneeId: true } })).map((t) => [t.id, t]));
  const byPerson = new Map<string, { id: string; title: string; projectId: string }[]>();
  for (const row of [...rows].sort((a, b) => a.position - b.position)) {
    const task = tasks.get(row.taskId);
    if (!task?.assigneeId || task.assigneeId === row.fromId || task.assigneeId === actorId) continue;
    const key = `${task.projectId} ${task.assigneeId}`;
    (byPerson.get(key) ?? byPerson.set(key, []).get(key)!).push(task);
  }
  let sent = 0;
  for (const [key, list] of byPerson) {
    const first = list[0]!;
    const { recipients } = await notify({
      type: "ASSIGNED", actorId, taskId: first.id, projectId: first.projectId, recipientIds: [key.slice(first.projectId.length + 1)],
      excerpt: list.length === 1 ? makeExcerpt(first.title) : assignedBatchExcerpt(list.length),
      bucket: bucketKey && bucketLimit ? { key: bucketKey, limit: bucketLimit } : null,
      immediate: true,
    });
    sent += recipients.length;
    publishUnread(recipients);
  }
  return sent;
}

/** Responsable de cada una de esas tareas ahora (antes de deshacer, para settleUndoneAssignees). */
export async function assigneesOf(taskIds: string[]): Promise<Map<string, string | null>> {
  if (!taskIds.length) return new Map();
  return new Map((await db.task.findMany({ where: { id: { in: taskIds } }, select: { id: true, assigneeId: true } })).map((t) => [t.id, t.assigneeId]));
}

/**
 * Tras deshacer, rehacer o cancelar un cambio de responsable: a quien ha dejado de tener la tarea se le retira de la
 * campana el aviso de esa asignación (el que provocó `actorId` después de `since`), si no lo ha leído. Con `renotify`
 * (rehacer), a quien la vuelve a tener se le avisa otra vez, con su espera. No lanza: lo deshecho ya está hecho.
 */
export async function settleUndoneAssignees(before: ReadonlyMap<string, string | null>, actorId: string, since: Date, renotify = false): Promise<void> {
  try {
    const after = await assigneesOf([...before.keys()]);
    const changed = [...before].flatMap(([taskId, from]) => (after.has(taskId) && after.get(taskId) !== from ? [{ taskId, from }] : []));
    if (!changed.length) return;
    const lost = changed.flatMap((c) => (c.from ? [{ taskId: c.taskId, userId: c.from }] : []));
    if (lost.length) {
      const where = { type: "ASSIGNED" as const, actorId, readAt: null, createdAt: { gte: since }, OR: lost };
      const gone = await db.notification.findMany({ where, select: { id: true, userId: true } });
      if (gone.length) {
        await db.notification.deleteMany({ where: { id: { in: gone.map((n) => n.id) }, readAt: null } });
        publishUnread(gone.map((n) => n.userId));
      }
    }
    if (renotify) await queueAssignedNotices(changed, actorId);
  } catch (err) {
    console.error("[assigned-notices]", err);
  }
}

// Temporizador propio, para que el aviso salga a los 20 s y no cuando toque la pasada de cada minuto. En globalThis: las
// acciones y las rutas se compilan en paquetes distintos y basta con uno.
const timer = ((globalThis as unknown as { __pzAssignedTimer?: { at: number; handle: ReturnType<typeof setTimeout> | null } }).__pzAssignedTimer ??= { at: 0, handle: null });

/** Programa la siguiente pasada para `at` (si no hay ya otra antes). */
function armAssignedNotices(at: Date): void {
  const wait = at.getTime() - Date.now();
  if (wait > TIMER_MAX_MS || isShuttingDown() || (timer.handle && timer.at <= at.getTime())) return;
  if (timer.handle) clearTimeout(timer.handle);
  timer.at = at.getTime();
  // Fuera de la acción que lo programa: ni su contexto (proyecto, topes) ni su trabajo en curso son de la pasada.
  timer.handle = actionContext.exit(() => detached(() => setTimeout(() => void runTimer(), Math.max(wait, 1_000) + 50)));
  timer.handle.unref?.();
}

async function runTimer(): Promise<void> {
  timer.handle = null;
  try {
    await trackInFlight(() => deliverAssignedNotices());
    // Las que han empezado otra espera entretanto.
    const next = await db.pendingAssignedNotice.findFirst({ orderBy: { sendAfter: "asc" }, select: { sendAfter: true } });
    if (next) armAssignedNotices(next.sendAfter);
  } catch (err) {
    console.error("[assigned-notices]", err);
  }
}
