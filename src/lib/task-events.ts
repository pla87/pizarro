import "server-only";
import type { ActionContext, TaskEventInput } from "./action-context";
import { db } from "./db";
import type { SavedEvent } from "./undo";
import { encodeLabel, decodeLabel, renderLabel, type Label } from "./undo-label";
import { formatDay } from "./dates";
import type { T } from "../i18n/core";

// Historial de cambios de cada tarea (tabla TaskEvent). A diferencia de los logs (7 días por defecto),
// se conserva un año. Lo escribe runAction junto al registro de actividad: o bien los eventos que la
// acción fija con recordTaskEvent, o bien, si no hay, la propia etiqueta de describeAction.

const TASK_EVENT_RETENTION_DAYS = 365;
/** Máximo de eventos que se devuelven al abrir el historial. */
const TASK_HISTORY_LIMIT = 200;
/** Líneas de historial que guarda una acción como mucho (importar 500 tareas deja una en cada una). */
const EVENTS_PER_ACTION = 500;

/** Acciones con etiqueta que no merecen una línea de historial. */
const IGNORED = new Set(["tasks.reorderSubtask", "undo.undoLast", "undo.redoLast", "undo.undoEntry"]);

const CODES: Record<string, string> = {
  "tasks.createTask": "create",
  "tasks.archiveTask": "archive",
  "tasks.restoreTask": "restore",
  "tasks.addComment": "comment",
  "tasks.deleteComment": "comment",
  "tasks.editComment": "comment",
  "tasks.addSubtask": "subtask",
  "tasks.addSubtasks": "subtask",
  "tasks.updateSubtask": "subtask",
  "tasks.deleteSubtask": "subtask",
  "tasks.makeEvergreen": "move",
};

/** Eventos de la acción: los explícitos o, si no los hay, uno con la etiqueta de describeAction. */
export function eventsOf(name: string, ctx: Pick<ActionContext, "events" | "label" | "taskId">): TaskEventInput[] {
  if (ctx.events) return ctx.events;
  if (IGNORED.has(name) || !ctx.label || !ctx.taskId) return [];
  return [{ taskId: ctx.taskId, code: CODES[name] ?? "other", label: ctx.label }];
}

/** Guarda los eventos de una acción ya hecha y devuelve sus ids. Nunca lanza: el historial no debe romper la acción. */
export async function saveTaskEvents(name: string, ctx: ActionContext, projectId: string, user: { id: string; name: string } | null): Promise<string[]> {
  try {
    const events = eventsOf(name, ctx);
    if (!events.length) return [];
    // Solo tareas que siguen existiendo (borrar una tarea borra su historial).
    const alive = new Set((await db.task.findMany({ where: { id: { in: [...new Set(events.map((e) => e.taskId))] }, projectId }, select: { id: true } })).map((t) => t.id));
    const data = events.filter((e) => alive.has(e.taskId)).slice(0, EVENTS_PER_ACTION).map((e) => ({
      taskId: e.taskId,
      projectId,
      userId: user?.id ?? null,
      userName: user?.name ?? "?",
      code: e.code,
      label: encodeLabel(e.label),
    }));
    if (!data.length) return [];
    return (await db.taskEvent.createManyAndReturn({ data, select: { id: true } })).map((e) => e.id);
  } catch (err) {
    console.error("[task-events] no se pudo guardar el historial", err);
    return [];
  }
}

/** Deshacer: borra del historial las entradas que registró la acción y devuelve una copia para poder rehacerlas. */
export async function removeTaskEvents(ids: string[], projectId: string): Promise<SavedEvent[]> {
  if (!ids.length) return [];
  const rows = await db.taskEvent.findMany({
    where: { id: { in: ids }, projectId },
    select: { id: true, taskId: true, projectId: true, userId: true, userName: true, code: true, label: true, createdAt: true },
  });
  if (rows.length) await db.taskEvent.deleteMany({ where: { id: { in: rows.map((r) => r.id) } } });
  return rows.map(({ id: _id, createdAt, ...r }) => ({ ...r, createdAt: createdAt.toISOString() }));
}

/** Rehacer: recrea las entradas de historial copiadas al deshacer (solo de tareas que existen) y devuelve sus ids nuevos. */
export async function restoreTaskEvents(events: SavedEvent[], projectId: string): Promise<string[]> {
  if (!events.length) return [];
  const alive = new Set((await db.task.findMany({ where: { id: { in: [...new Set(events.map((e) => e.taskId))] }, projectId }, select: { id: true } })).map((t) => t.id));
  const data = events.filter((e) => alive.has(e.taskId)).map((e) => ({ ...e, createdAt: new Date(e.createdAt) }));
  if (!data.length) return [];
  return (await db.taskEvent.createManyAndReturn({ data, select: { id: true } })).map((e) => e.id);
}

export interface TaskHistoryItem {
  id: string;
  /** Texto ya traducido al idioma de quien lo lee. */
  text: string;
  userName: string;
  createdAt: string;
}

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * La fecha de «Puso la fecha límite el {date}» se guarda como día ISO («2026-12-06», igual en todos los idiomas) y se
 * enseña como las demás fechas («6 dic 2026»; en inglés, «Dec 6, 2026»). En UTC (formatDay): un día no tiene zona, y
 * con la de la app (en UTC+13, a mediodía UTC ya es el día siguiente) saldría un día de más.
 */
function withReadableDate(label: Label, locale: string): Label {
  const date = label.p?.date;
  if (typeof date !== "string" || !ISO_DAY.test(date)) return label;
  return { ...label, p: { ...label.p, date: formatDay(date, undefined, locale) } };
}

/** Últimos cambios de la tarea, el más reciente primero, con el texto en el idioma de `t` (y las fechas en `locale`, de Intl). */
export async function loadTaskHistory(taskId: string, t: T, locale = "es-ES"): Promise<TaskHistoryItem[]> {
  const rows = await db.taskEvent.findMany({
    where: { taskId },
    orderBy: { createdAt: "desc" },
    take: TASK_HISTORY_LIMIT,
    select: { id: true, label: true, userName: true, createdAt: true },
  });
  return rows.map((r) => {
    const label = decodeLabel(r.label);
    // Sin nombre: la cuenta se borró (eraseUser, user-delete.ts).
    return { id: r.id, text: label ? renderLabel(withReadableDate(label, locale), t) : r.label, userName: r.userName || t("Usuario eliminado"), createdAt: r.createdAt.toISOString() };
  });
}

/** Borra el historial de más de un año. */
export async function purgeOldTaskEvents(now: Date = new Date()): Promise<number> {
  const { count } = await db.taskEvent.deleteMany({ where: { createdAt: { lt: new Date(now.getTime() - TASK_EVENT_RETENTION_DAYS * 86_400_000) } } });
  return count;
}
