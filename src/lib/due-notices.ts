import "server-only";
import { db } from "./db";
import { logEvent, logText } from "./log";
import { dueChangeExcerpt } from "./notification-text";
import { notifyTask } from "./notify";
import { isShuttingDown } from "./shutdown";

// Avisos de cambio de fecha límite agrupados: mover una tarjeta varias veces seguidas (arrastrando en el
// calendario, Alt+flechas…) no genera un aviso por movimiento. Cada cambio actualiza una fila pendiente por
// tarea y destinatario (fecha original → última fecha) y retrasa su envío (debounce); cuando pasa el tiempo
// sin nuevos cambios, el planificador crea UN aviso con la fecha final. Si ésta coincide con la original, no avisa.

/** Tiempo sin nuevos cambios de fecha tras el cual se envía el aviso. */
export const DUE_NOTIFY_DELAY_MS = 5 * 60_000;
/** Cada cuánto mira el planificador si hay avisos que enviar (el aviso sale entre 5 y 6 min después del último cambio). */
const DUE_NOTIFY_POLL_MS = 60_000;

/**
 * Anota (o actualiza) el cambio de fecha pendiente de avisar a `recipientId`. Conserva la fecha original del
 * primer cambio y retrasa el envío. Si quien cambia la fecha es la propia persona asignada, no hay nada que
 * avisarle y se descarta lo pendiente (ya sabe cuál es la fecha final).
 */
export async function queueDueChange(opts: { taskId: string; recipientId: string; actorId: string; from: string | null; to: string | null; now?: Date }): Promise<void> {
  const { taskId, recipientId, actorId } = opts;
  if (recipientId === actorId) {
    await db.pendingDueNotice.deleteMany({ where: { taskId, recipientId } });
    return;
  }
  const sendAfter = new Date((opts.now ?? new Date()).getTime() + DUE_NOTIFY_DELAY_MS);
  await db.pendingDueNotice.upsert({
    where: { taskId_recipientId: { taskId, recipientId } },
    create: { taskId, recipientId, actorId, fromDue: opts.from, toDue: opts.to, sendAfter },
    // Un cambio nuevo empieza otra espera: sus reintentos cuentan desde su propio primer intento.
    update: { actorId, toDue: opts.to, sendAfter, claimedAt: null },
  });
}

type DueState = Map<string, { due: string | null; assigneeId: string | null }>;

/** Fecha límite y responsable de esas tareas ahora (antes de deshacer, para noticeUndoneDue). */
export async function dueStateOf(taskIds: string[]): Promise<DueState> {
  if (!taskIds.length) return new Map();
  const rows = await db.task.findMany({ where: { id: { in: taskIds } }, select: { id: true, dueDate: true, assigneeId: true } });
  return new Map(rows.map((r) => [r.id, { due: r.dueDate ? r.dueDate.toISOString().slice(0, 10) : null, assigneeId: r.assigneeId }]));
}

/**
 * Tras deshacer, rehacer o cancelar: si la fecha de una tarea vuelve a otra y a su responsable ya se le avisó de la que se
 * deshace (después de `since`), o el aviso está en espera, se anota el cambio como cualquier otro. Si no se le había
 * avisado (una columna que asigna y pone fecha no manda este aviso), tampoco se avisa de la vuelta. No lanza: lo deshecho ya está hecho.
 */
export async function noticeUndoneDue(before: DueState, actorId: string, since: Date): Promise<void> {
  try {
    const after = await dueStateOf([...before.keys()]);
    const changed = [...before].flatMap(([taskId, was]) => {
      const now = after.get(taskId);
      return now?.assigneeId && now.assigneeId === was.assigneeId && now.due !== was.due ? [{ taskId, recipientId: now.assigneeId, from: was.due, to: now.due }] : [];
    });
    if (!changed.length) return;
    const taskIds = changed.map((c) => c.taskId);
    const [told, pending] = await Promise.all([
      db.notification.findMany({ where: { type: "DUE_CHANGED", taskId: { in: taskIds }, actorId, createdAt: { gte: since } }, select: { taskId: true, userId: true } }),
      db.pendingDueNotice.findMany({ where: { taskId: { in: taskIds } }, select: { taskId: true, recipientId: true } }),
    ]);
    const known = new Set([...told.map((n) => `${n.taskId} ${n.userId}`), ...pending.map((n) => `${n.taskId} ${n.recipientId}`)]);
    for (const c of changed) if (known.has(`${c.taskId} ${c.recipientId}`)) await queueDueChange({ ...c, actorId });
  } catch (err) {
    console.error("[due-notices]", err);
  }
}

/** Descarta los avisos de fecha pendientes de la tarea (salvo los de `exceptRecipientId`), p. ej. al cambiar de responsable. */
export async function dropPendingDueChanges(taskId: string, exceptRecipientId?: string | null): Promise<void> {
  await db.pendingDueNotice.deleteMany({ where: { taskId, ...(exceptRecipientId ? { recipientId: { not: exceptRecipientId } } : {}) } });
}

/**
 * Filas que se reclaman de una vez. Pocas: se envían en serie y cada aviso puede tardar lo que el SMTP (o Telegram) en
 * contestar; con 100, un servidor de correo lento pasaba de DUE_NOTICE_CLAIM_MS antes de llegar a las últimas y otra
 * pasada (otra instancia) las volvía a reclamar y a enviar.
 */
const BATCH = 10;
/**
 * Al reclamar una fila se retrasa su `sendAfter` este tiempo (el «reclamo»), y se borra cuando su aviso ya ha salido.
 * Si el proceso cae a medias o notifyTask falla, la fila sigue ahí y vuelve a estar vencida al pasar el reclamo: otra
 * pasada la reintenta (el aviso puede llegar dos veces si el fallo fue después de crearlo, pero no se pierde).
 */
export const DUE_NOTICE_CLAIM_MS = 10 * 60_000;
/**
 * Una fila que lleva más que esto desde su primer intento de envío (`claimedAt`, el primer reclamo) se descarta sin
 * avisar: sus reintentos llevan un día fallando. Se cuenta desde el primer reclamo y no desde el cambio de fecha
 * para que un apagado de más de un día no tire los avisos que esperaban (al volver, su primer intento es entonces).
 */
export const DUE_NOTICE_GIVE_UP_MS = 24 * 60 * 60_000;

interface ClaimedNotice { id: string; taskId: string; recipientId: string; actorId: string | null; fromDue: string | null; toDue: string | null; sendAfter: Date; claimedAt: Date }

type Notify = typeof notifyTask;

/**
 * Envía los avisos de fecha cuyo plazo ya ha vencido (`now` inyectable para los tests); devuelve cuántos avisos
 * ha creado. Las filas se reclaman con UPDATE ... FOR UPDATE SKIP LOCKED (su `sendAfter` pasa a `now` +
 * DUE_NOTICE_CLAIM_MS), así que dos procesos a la vez nunca envían lo mismo, y cada una se borra al terminar con ella.
 * Se avisa solo si la tarea sigue existiendo, no está archivada ni terminada y la persona sigue asignada; si no (borrada,
 * archivada, en una columna «hecha», desasignada o reasignada), se descarta sin avisar. Los permisos del destinatario se vuelven a comprobar en
 * notifyTask y en el envío externo. `notify` es inyectable para los tests.
 */
export async function deliverDueNotices(now: Date = new Date(), notify: Notify = notifyTask): Promise<number> {
  let sent = 0;
  let failed = 0;
  let lastError = "";
  const started = Date.now();
  for (let batch = 0; ; batch++) {
    // El reclamo cuenta desde que se reclama cada lote, no desde el principio de la pasada.
    const claimUntil = new Date(now.getTime() + (batch ? Date.now() - started : 0) + DUE_NOTICE_CLAIM_MS);
    const rows = await db.$queryRaw<ClaimedNotice[]>`
      UPDATE "PendingDueNotice" SET "sendAfter" = ${claimUntil}, "claimedAt" = COALESCE("claimedAt", ${now}) WHERE "id" IN (
        SELECT "id" FROM "PendingDueNotice" WHERE "sendAfter" <= ${now} ORDER BY "sendAfter" LIMIT ${BATCH} FOR UPDATE SKIP LOCKED
      ) RETURNING "id", "taskId", "recipientId", "actorId", "fromDue", "toDue", "sendAfter", "claimedAt"`;
    for (const row of rows) {
      try {
        const projectId = await noticeProject(row, now);
        if (projectId && row.actorId) {
          const r = await notify({ type: "DUE_CHANGED", actorId: row.actorId, taskId: row.taskId, projectId, recipientIds: [row.recipientId], excerpt: dueChangeExcerpt(row.fromDue, row.toDue), immediate: true });
          sent += r.recipients.length;
        }
        // Hecho (enviado o descartado). Solo si nadie la ha tocado mientras: un cambio de fecha nuevo (queueDueChange)
        // le pone otro `sendAfter` y se queda para avisar de la fecha nueva.
        await db.pendingDueNotice.deleteMany({ where: { id: row.id, sendAfter: row.sendAfter } });
      } catch (err) {
        // Se queda reclamada: se reintenta al pasar DUE_NOTICE_CLAIM_MS.
        console.error("[due-notices]", err);
        failed++;
        lastError = err instanceof Error ? err.message : String(err);
      }
    }
    // Con el apagado en marcha no se reclaman más lotes (siguen pendientes para el proceso nuevo).
    if (rows.length < BATCH || isShuttingDown()) break;
  }
  if (sent) logEvent({ category: "notify", action: "notify.dueGrouped", label: { k: "{n} aviso(s) de cambio de fecha enviados tras esperar", p: { n: sent } }, details: { count: sent } });
  // Un solo error por pasada en el registro (además del console.error de cada fallo), para verlo en Administración → Logs.
  if (failed) {
    logEvent({ level: "error", category: "notify", action: "notify.dueFailed", label: { k: "{n} aviso(s) de cambio de fecha no se pudieron enviar (se reintentan pasados unos minutos): {error}", p: { n: failed, error: logText(String(lastError)) } }, details: { count: failed, lastError } });
  }
  return sent;
}

/** Proyecto de la tarea si el aviso sigue valiendo; null si no (la fila se borra sin avisar). */
async function noticeProject(row: ClaimedNotice, now: Date): Promise<string | null> {
  if (row.fromDue === row.toDue || !row.actorId) return null; // vuelta a la fecha original: nada que contar
  if (now.getTime() - row.claimedAt.getTime() > DUE_NOTICE_GIVE_UP_MS) {
    logEvent({ level: "warn", category: "notify", action: "notify.dueGaveUp", label: { k: "Aviso de cambio de fecha descartado: su envío lleva más de un día fallando desde el primer intento" }, details: { taskId: row.taskId, firstAttemptAt: row.claimedAt.toISOString() } });
    return null;
  }
  const task = await db.task.findUnique({ where: { id: row.taskId }, select: { projectId: true, archivedAt: true, assigneeId: true, dueDate: true, column: { select: { isDone: true } } } });
  if (!task || task.archivedAt || task.assigneeId !== row.recipientId) return null;
  // Ya terminada (en una columna «hecha»): el aviso de su fecha límite sobra.
  if (task.column.isDone) return null;
  // La fecha actual ya no es la que se iba a comunicar (Cancelar/deshacer/rehacer): el aviso sería falso.
  return (task.dueDate ? task.dueDate.toISOString().slice(0, 10) : null) === row.toDue ? task.projectId : null;
}

/** Arranca el planificador una sola vez por proceso; nunca lanza. */
export function startDueNoticeScheduler(): void {
  const g = globalThis as unknown as { __pzDueNotices?: boolean };
  if (g.__pzDueNotices) return;
  g.__pzDueNotices = true;
  let running = false;
  setInterval(() => {
    if (running || isShuttingDown()) return;
    running = true;
    deliverDueNotices().catch((err) => console.error("[due-notices]", err)).finally(() => { running = false; });
  }, DUE_NOTIFY_POLL_MS).unref?.();
}
