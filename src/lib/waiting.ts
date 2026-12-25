import "server-only";
import { DEFAULT_WAITING_DAYS } from "./constants";
import { calendarDaysSince } from "./dates";
import { appTimeZone } from "./format";
import { Prisma } from "@/generated/prisma/client";
import { db } from "./db";
import { getInstanceSettings } from "./instance";
import { logEvent, logText } from "./log";
import { deliver, notifyTask } from "./notify";
import { isShuttingDown, trackInFlight } from "./shutdown";

// Recordatorio de tareas que esperan a alguien: en una columna con rol WAITING, cuando una tarea lleva
// `waitingDays` días (por defecto 3) desde que entró (Task.columnEnteredAt, que mantiene un disparador de la
// BD al cambiar de columna), se avisa a su responsable (o, sin él, a quien la creó). Se avisa una sola vez por
// estancia: Task.waitingNotifiedAt se anota al avisar y el disparador lo borra si la tarea cambia de columna. En la campana,
// un aviso por tarea; por email, uno solo por persona con todas las de la pasada.

const BATCH = 500;
/** Tope de tareas revisadas por pasada: acota el trabajo de una pasada aunque haya miles pendientes (el resto sale en la siguiente). */
const RUN_CAP = 5000;

/** Envía los recordatorios que toquen (`now` inyectable para los tests); devuelve cuántos avisos ha creado. */
export async function deliverWaitingReminders(now: Date = new Date()): Promise<number> {
  let sent = 0;
  // La zona horaria guardada en Ajustes (appTimeZone la lee de la copia en memoria que rellena getInstanceSettings).
  await getInstanceSettings();
  const tz = appTimeZone();
  // Solo se piden a la BD las tareas que ya cumplen el plazo (así las recientes no ocupan sitio y no hay inanición),
  // en lotes y con un cursor (columnEnteredAt, id): una tarea que falla y queda libre no se repite en la misma pasada.
  let cursor: { at: string; id: string } | null = null;
  let seen = 0;
  const byPerson = new Map<string, WaitingTask[]>();
  const failures: Failures = { count: 0, lastError: "" };
  while (seen < RUN_CAP && !isShuttingDown()) {
    const want = Math.min(BATCH, RUN_CAP - seen);
    const due: { id: string; at: Date }[] = await dueWaitingIds(now, tz, cursor, want);
    if (!due.length) break;
    seen += due.length;
    const last = due[due.length - 1]!;
    cursor = { at: last.at.toISOString(), id: last.id };
    const rows = await db.task.findMany({
      where: { id: { in: due.map((d) => d.id) }, archivedAt: null, waitingNotifiedAt: null, column: { role: "WAITING", isDone: false } },
      orderBy: [{ columnEnteredAt: "asc" }, { id: "asc" }],
      select: { id: true, projectId: true, columnId: true, assigneeId: true, createdById: true, columnEnteredAt: true, column: { select: { waitingDays: true } } },
    });
    for (const { column, columnEnteredAt, ...task } of rows) {
      // Días naturales en la zona de la app: la misma cuenta que resalta la tarjeta del tablero.
      const days = calendarDaysSince(columnEnteredAt, now, tz);
      if (days < (column.waitingDays ?? DEFAULT_WAITING_DAYS)) continue;
      const recipient = task.assigneeId ?? task.createdById ?? "";
      const list = byPerson.get(recipient) ?? [];
      list.push({ ...task, days });
      byPerson.set(recipient, list);
    }
    if (due.length < want) break;
  }
  for (const [recipient, tasks] of byPerson) {
    // Con el apagado en marcha no se reclama nada más (lo que quede sale en la primera pasada del proceso nuevo).
    if (isShuttingDown()) break;
    // Reclamar, avisar y, si falla, liberar: juntos como trabajo en curso, para que un apagado a mitad lo espere (dentro de
    // su plazo) en vez de salir con la tarea marcada como avisada sin haber avisado.
    sent += await trackInFlight(() => remindPerson(recipient, tasks, now, failures));
  }
  if (sent) logEvent({ category: "notify", action: "notify.waiting", label: { k: "{n} recordatorio(s) de tareas en espera enviados", p: { n: sent } }, details: { count: sent } });
  // Un solo error por pasada en el registro (además del console.error de cada fallo), para verlo en Administración → Logs.
  if (failures.count) {
    logEvent({ level: "error", category: "notify", action: "notify.waitingFailed", label: { k: "{n} recordatorio(s) de tareas en espera no se pudieron enviar (se reintentan en la siguiente pasada): {error}", p: { n: failures.count, error: logText(String(failures.lastError)) } }, details: { count: failures.count, lastError: failures.lastError } });
  }
  return sent;
}

/**
 * Tareas en una columna «Esperando» que ya llevan `waitingDays` (3 por defecto) días naturales en la zona de la app,
 * sin aviso, de más antigua a más nueva, a partir de `cursor`. Es la misma cuenta de calendarDaysSince (dates.ts).
 */
async function dueWaitingIds(now: Date, tz: string, cursor: { at: string; id: string } | null, limit: number): Promise<{ id: string; at: Date }[]> {
  const nowIso = now.toISOString();
  const after = cursor ? Prisma.sql`AND (t."columnEnteredAt", t."id") > (${cursor.at}::timestamp, ${cursor.id})` : Prisma.empty;
  const rows = await db.$queryRaw<{ id: string; at: Date }[]>`
    SELECT t."id" AS "id", t."columnEnteredAt" AS "at"
    FROM "Task" t JOIN "Column" c ON c."id" = t."columnId"
    WHERE t."archivedAt" IS NULL AND t."waitingNotifiedAt" IS NULL AND c."role" = 'WAITING' AND c."isDone" = false
      AND ((${nowIso}::timestamptz AT TIME ZONE ${tz})::date - ((t."columnEnteredAt" AT TIME ZONE 'UTC') AT TIME ZONE ${tz})::date) >= COALESCE(c."waitingDays", ${DEFAULT_WAITING_DAYS})
      ${after}
    ORDER BY t."columnEnteredAt" ASC, t."id" ASC
    LIMIT ${limit}`;
  return rows;
}

/** Fallos de una pasada: cuántos y el último error. */
interface Failures { count: number; lastError: string }

interface WaitingTask { id: string; projectId: string; columnId: string; assigneeId: string | null; createdById: string | null; days: number }

/** Los avisos de una persona, y al final su envío por fuera, junto (un solo email). Devuelve cuántos avisos ha creado. */
async function remindPerson(recipient: string, tasks: WaitingTask[], now: Date, failures: Failures): Promise<number> {
  let sent = 0;
  const outside: string[] = [];
  for (const task of tasks) {
    if (isShuttingDown()) break;
    sent += await remindOne(recipient, task, now, failures, outside);
  }
  await deliver(outside).catch((err) => console.error("[waiting] envío", err));
  return sent;
}

/** Reclama la tarea, avisa y devuelve a cuántos; si falla, libera la reclamación para la siguiente pasada. */
async function remindOne(recipient: string, task: WaitingTask, now: Date, failures: Failures, outside: string[]): Promise<number> {
  let claimed = false;
  try {
    // Se reclama la tarea antes de avisar: dos procesos a la vez (o una pasada solapada) no envían dos veces. Si entretanto ha
    // cambiado de columna o de responsable, se queda para la siguiente pasada.
    const claim = await db.task.updateMany({ where: { id: task.id, columnId: task.columnId, assigneeId: task.assigneeId, archivedAt: null, waitingNotifiedAt: null }, data: { waitingNotifiedAt: now } });
    if (!claim.count) return 0;
    claimed = true;
    if (!recipient) return 0;
    const r = await notifyTask({ type: "WAITING", actorId: null, taskId: task.id, projectId: task.projectId, recipientIds: [recipient], excerpt: String(task.days), collect: outside });
    return r.recipients.length;
  } catch (err) {
    console.error("[waiting]", err);
    failures.count++;
    failures.lastError = err instanceof Error ? err.message : String(err);
    // Si el aviso falló, se libera la reclamación para reintentarlo en la siguiente pasada.
    if (claimed) await db.task.updateMany({ where: { id: task.id, columnId: task.columnId, waitingNotifiedAt: now }, data: { waitingNotifiedAt: null } }).catch(() => {});
    return 0;
  }
}
