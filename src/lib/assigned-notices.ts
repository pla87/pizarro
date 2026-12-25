import "server-only";
import { randomUUID } from "node:crypto";
import { Prisma } from "@/generated/prisma/client";
import { actionContext } from "./action-context";
import { db } from "./db";
import { logEvent, logText } from "./log";
import { excerpt as makeExcerpt } from "./mentions";
import { assignedBatchExcerpt } from "./notification-text";
import { noticeTimer } from "./notice-timer";
import { deliver, notifyTask } from "./notify";
import { publishUnread } from "./realtime";
import { isShuttingDown } from "./shutdown";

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
 * creado. Los lotes se reclaman enteros, de uno en uno, y las filas de cada persona se borran en cuanto se le ha avisado: si
 * falla el aviso de otra, solo se reintenta el suyo. Solo se avisa de las tareas que siguen existiendo y sin archivar; los
 * permisos de la persona los vuelve a comprobar notifyTask.
 */
export async function deliverAssignedNotices(now: Date = new Date(), notify: Notify = notifyTask): Promise<number> {
  let sent = 0;
  let failed = 0;
  let lastError = "";
  const fail = (err: unknown) => {
    // Se quedan reclamadas: se reintentan pasado CLAIM_MS.
    console.error("[assigned-notices]", err);
    failed++;
    lastError = err instanceof Error ? err.message : String(err);
  };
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
    if (!rows.length) break;
    try {
      sent += await notifyBatch(rows, now, notify, fail);
    } catch (err) {
      fail(err);
    }
  }
  if (failed) {
    logEvent({ level: "error", category: "notify", action: "notify.assignedFailed", label: { k: "{n} aviso(s) de asignación no se pudieron enviar (se reintentan pasados unos minutos): {error}", p: { n: failed, error: logText(lastError) } }, details: { count: failed, lastError } });
  }
  return sent;
}

/**
 * Los avisos de un lote: uno por persona que tenga ahora alguna de sus tareas sin haberla tenido antes. Con el de una persona
 * que falla (`onFail`) se sigue con las demás.
 */
async function notifyBatch(rows: ClaimedRow[], now: Date, notify: Notify, onFail: (err: unknown) => void): Promise<number> {
  const { batchId, actorId, bucketKey, bucketLimit, claimedAt } = rows[0]!;
  // Solo las que nadie ha vuelto a cambiar mientras: esas tienen otra espera y otro lote.
  const settle = (taskIds: string[]) => db.pendingAssignedNotice.deleteMany({ where: { taskId: { in: taskIds }, batchId } });
  if (now.getTime() - claimedAt.getTime() > GIVE_UP_MS) {
    logEvent({ level: "warn", category: "notify", action: "notify.assignedGaveUp", label: { k: "Aviso de asignación descartado: su envío lleva más de un día fallando desde el primer intento" }, details: { taskIds: rows.map((r) => r.taskId), firstAttemptAt: claimedAt.toISOString() } });
    await settle(rows.map((r) => r.taskId));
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
  // Las que no avisan a nadie.
  const notifying = new Set([...byPerson.values()].flat().map((t) => t.id));
  await settle(rows.map((r) => r.taskId).filter((id) => !notifying.has(id)));
  const retrying = claimedAt < now;
  let sent = 0;
  for (const [key, list] of byPerson) {
    const first = list[0]!;
    const userId = key.slice(first.projectId.length + 1);
    const taskIds = list.map((t) => t.id);
    try {
      if (!(retrying && (await alreadyNotified(userId, taskIds, actorId, claimedAt)))) {
        const { recipients } = await notify({
          type: "ASSIGNED", actorId, taskId: first.id, projectId: first.projectId, recipientIds: [userId],
          excerpt: list.length === 1 ? makeExcerpt(first.title) : assignedBatchExcerpt(list.length),
          bucket: bucketKey && bucketLimit ? { key: bucketKey, limit: bucketLimit } : null,
          immediate: true,
        });
        sent += recipients.length;
      }
      await settle(taskIds);
    } catch (err) {
      onFail(err);
    }
  }
  return sent;
}

/**
 * En un reintento: ¿el intento anterior llegó a dejarle el aviso en la campana (se cortó después, al enviarlo o al borrar la
 * fila)? Entonces no se crea otro; si no consta que saliera nada por fuera, sale ahora.
 */
async function alreadyNotified(userId: string, taskIds: string[], actorId: string | null, since: Date): Promise<boolean> {
  const n = await db.notification.findFirst({
    where: { type: "ASSIGNED", userId, actorId, taskId: { in: taskIds }, createdAt: { gte: since } },
    select: { id: true, readAt: true, emailSentAt: true, emailRetryAt: true, whatsappSentAt: true, telegramSentAt: true, pushSentAt: true, deliveryError: true },
  });
  if (!n) return false;
  const { id, ...tried } = n;
  if (Object.values(tried).every((v) => v === null)) await deliver([id]);
  return true;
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

const armAssignedNotices = noticeTimer("assigned-notices", () => deliverAssignedNotices(), async () =>
  (await db.pendingAssignedNotice.findFirst({ orderBy: { sendAfter: "asc" }, select: { sendAfter: true } }))?.sendAfter ?? null);
