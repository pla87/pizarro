import "server-only";
import { normalizeTaskFields } from "@/lib/task-fields";
import { createHash } from "node:crypto";
import { Prisma } from "@/generated/prisma/client";
import { actionContext } from "./action-context";
import { columnsLockName } from "./advisory-locks";
import { forgetAttachments } from "./attachment-cache";
import { AppError } from "./errors";
import { isConnectionError } from "./log-clean";
import { isUniqueColumnRole, liveColumnRole, MAX_LABELS_PER_PROJECT, type ColumnRoleValue } from "./constants";
import { externalUndoWhere, revokeUnsharedLinks } from "./share-out-core";
import { excerpt } from "./mentions";
import { setCommentNoticesText } from "./notify";
import { db } from "./db";
import { assertTaskCapacity, lockProject, touchProject } from "./caps";
import { labelKey } from "./name-spaces";
import { releaseNumberFree } from "./release-number";
import { blockProblem, lockBlocking } from "./blocking";
import { lockAssignable } from "./access";
import { COLUMN_ORDER, lockColumnTaskRows, lockTaskRows, lockTaskRowsForDelete, resolveColumnPositionTies, resolvePositionTies } from "./task-positions";
import { removeAttachmentFiles, removeReleaseAttachmentFiles } from "./uploads";

// Deshacer: cada acción deshacible deja sus operaciones inversas (addUndo) y runAction las guarda
// como una entrada del usuario en ese proyecto. Se conservan las 10 últimas; deshacer aplica la
// más reciente en orden inverso. Los ficheros de adjuntos borrados se conservan mientras su
// entrada exista, para poder devolverlos.
//
// Rehacer: al deshacer una entrada se captura el estado actual de todo lo que sus operaciones van
// a tocar (mirrorOps) y se guarda como entrada REDO; rehacerla hace lo mismo a la inversa y deja
// otra entrada UNDO, así que se puede alternar. Cualquier acción nueva del usuario en el proyecto
// vacía su pila de rehacer. Cada pila guarda 10 entradas por usuario y proyecto (más, en la de deshacer, como mucho una
// de lo hecho desde fuera con «Compartir fuera», que no cuenta: ver externalUndoWhere).

const UNDO_LIMIT = 10;
const UNDO_MAX_AGE_DAYS = 7;
/** Desde cuándo vale una entrada: la limpieza que borra las caducadas es diaria, así que se mira también al usarlas. */
export const undoSince = (now = Date.now()): Date => new Date(now - UNDO_MAX_AGE_DAYS * 86_400_000);

/** Campos de una tarea que se pueden restaurar (fechas en ISO). */
interface TaskData {
  title?: string;
  description?: string;
  kindId?: string;
  color?: string | null;
  linkUrl?: string | null;
  position?: number;
  columnId?: string;
  assigneeId?: string | null;
  dueDate?: string | null;
  deliverableId?: string | null;
  archivedAt?: string | null;
  archivedFromColumnId?: string | null;
  evergreen?: boolean;
  evergreenEvery?: number;
  recurrence?: "NONE" | "DAILY" | "WEEKLY" | "MONTHLY";
  recurrenceDay?: number | null;
  contentUpdatedAt?: string | null;
  contentUpdatedById?: string | null;
  /** Campos opcionales (lib/task-fields.ts): decimales como texto, fecha en ISO. */
  cost?: string | null;
  costPaid?: boolean;
  estimatedHours?: string | null;
  actualHours?: string | null;
  priority?: "BAJA" | "MEDIA" | "ALTA" | "URGENTE" | null;
  client?: string | null;
  startDate?: string | null;
  /** Recurrencia: de qué tarea salió y la columna de rutinas de la que cuelga. */
  recurrenceFromId?: string | null;
  routineColumnId?: string | null;
  /** Tarea (del mismo proyecto) que bloquea a esta. */
  blockedById?: string | null;
}
export type TaskField = keyof TaskData;

type SubtaskRow = { id: string; taskId: string; title: string; done: boolean; position: number };
/** `authorName`: autor de un comentario importado de otra herramienta (sin usuario en Pizarro). */
type CommentRow = { id: string; taskId: string; authorId: string | null; authorName?: string | null; body: string; createdAt: string; editedAt: string | null; parentId?: string | null; deletedAt?: string | null };
type AttachmentRow = {
  id: string; taskId: string; originalName: string; mimeType: string; isImage: boolean;
  width: number | null; height: number | null; size: number; createdById: string | null; createdAt: string;
};
type LinkRow = { id: string; taskId: string; kind: string; title: string; url: string; externalId: string | null; createdById: string | null; shareStatus?: string | null; shareFailed?: number; createdAt: string };
/** Etiqueta del proyecto (para devolverla al rehacer lo que la creó). */
type LabelRow = { id: string; projectId: string; name: string; color: string };
/** Una release tal como estaba al deshacerla (texto, número y fecha incluidos), con sus tareas y sus copias de adjuntos. */
type ReleaseRow = {
  id: string; number: number; title: string; content: string; createdById: string | null; deployedAt: string;
  tasks: { id: string; taskId: string | null; title: string; kindName: string }[];
  attachments: { id: string; fileName: string; size: number; isImage: boolean; position: number; createdAt: string }[];
};
type ColumnRow = { id: string; projectId: string; name: string; position: number; role: string; isDone: boolean; waitingDays?: number | null; routineTargetColumnId?: string | null; wipLimit?: number | null; planCount?: number; assigneeId?: string | null; assignDueDays?: number | null; defaultKindId?: string | null };

/**
 * Desde cuándo está la tarea en su columna y si ya se avisó de que espera («Esperando · N días»). Un disparador lo pone a
 * cero al cambiar de columna: al deshacer el cambio vuelve con ella (restoreEntered). Va aparte de `data`: no entra en la huella.
 */
type ColumnEntered = { at: string; notified: string | null };

/** Todo lo necesario para recrear una tarea borrada con sus hijos. */
interface TaskSnapshot {
  entered?: ColumnEntered;
  task: TaskData & { id: string; projectId: string; title: string; columnId: string; kindId: string; position: number; createdById: string | null; createdAt: string };
  labelIds: string[];
  subtasks: SubtaskRow[];
  comments: CommentRow[];
  attachments: AttachmentRow[];
  links: LinkRow[];
  releaseTaskIds: string[];
  /**
   * Lo que se va con la tarea (borrado en cascada) y no se ve en ella: quién la sigue (y quién dejó de seguirla: sin su fila,
   * volvía a recibir avisos), su historial, los avisos de la campana y el cambio de fecha a la espera de avisarse. Las entradas
   * anteriores a la ronda 90 no lo llevan.
   */
  followers?: { userId: string; muted: boolean; createdAt: string }[];
  events?: { id: string; userId: string | null; userName: string; code: string; label: string; createdAt: string }[];
  notices?: Record<string, unknown>[];
  pendingDue?: Record<string, unknown>[];
  /** El aviso de asignación a la espera (como mucho uno). */
  pendingAssigned?: Record<string, unknown>[];
}

export type UndoOp =
  /**
   * `relink`: devuelve el bloqueo (`data.blockedById`) o el origen de una repetida (`data.recurrenceFromId`) que perdió la
   * tarea al borrarse la otra (SetNull), solo si sigue vacío: si entretanto alguien le puso otro, no se pisa; el origen,
   * además, solo si la tarea que vuelve no tiene ya otra siguiente (ver dependentLinkOps); ese no cuenta como conflicto ni
   * entra en la huella.
   */
  | { t: "task.set"; id: string; data: TaskData; labelIds?: string[]; relink?: true; entered?: ColumnEntered }
  /** `next`: nació sola al terminar una repetida (recurrence.ts). Si esa siguiente ya se terminó también, no se quita (ver applyOne). */
  | { t: "task.remove"; id: string; next?: true }
  /** `next`: su contraria es un `task.remove` con esa marca (rehacer y volver a deshacer lo que terminó la repetida). */
  | { t: "task.restore"; snap: TaskSnapshot; next?: true }
  | { t: "subtask.set"; id: string; data: { title?: string; done?: boolean; position?: number } }
  | { t: "subtask.remove"; id: string }
  | { t: "subtask.restore"; row: SubtaskRow }
  /** `follow`: su autor empezó a seguir la tarea al enviarlo; al quitarlo deja de seguirla (removeComment) y al devolverlo, vuelve. */
  | { t: "comment.remove"; id: string; follow?: true }
  | { t: "comment.restore"; row: CommentRow; follow?: true }
  /** Borrado «blando» (el comentario tenía respuestas): vuelve el texto y desaparece la marca de borrado. */
  | { t: "comment.undelete"; id: string; body: string }
  | { t: "comment.softdelete"; id: string }
  /** Edición de un comentario: vuelve el texto y la marca de editado que tenía. */
  | { t: "comment.set"; id: string; body: string; editedAt: string | null }
  | { t: "attachment.remove"; id: string }
  | { t: "attachment.restore"; row: AttachmentRow }
  | { t: "link.remove"; id: string }
  | { t: "link.restore"; row: LinkRow }
  /**
   * `costOff`: la acción que se deshace activó el campo Coste al dar a esta columna el rol «Presupuesto»; al devolverle su
   * rol anterior se vuelve a desactivar, si ya no queda ninguna columna de presupuesto en el proyecto.
   */
  | { t: "column.set"; id: string; data: { name?: string; position?: number; role?: string; isDone?: boolean; waitingDays?: number | null; routineTargetColumnId?: string | null; wipLimit?: number | null; assigneeId?: string | null; assignDueDays?: number | null; defaultKindId?: string | null }; costOff?: true; left?: ColumnLeft; /** Cuánto llevaba en la columna cada tarea: al pasar a «Esperando» la cuenta empieza de cero, y al deshacer vuelve. */ entered?: ({ id: string } & ColumnEntered)[] }
  | { t: "column.remove"; id: string; left?: ColumnLeft }
  | { t: "column.restore"; row: ColumnRow }
  | { t: "release.remove"; id: string }
  /**
   * Rehacer una release deshecha: vuelve igual que estaba (aunque entretanto hayan cambiado las cabeceras o el texto que
   * se generaría ahora). Las copias de sus adjuntos se quedan en el disco mientras exista esta entrada (discardEntries).
   */
  | { t: "release.restore"; row: ReleaseRow }
  /**
   * Etiqueta que creó la acción (pegar o importar tareas en JSON): al deshacer se borra si ya no la usa ninguna tarea (si
   * otra persona la ha puesto entretanto, se queda). `taskId`: la tarea en la que se pegó (para «Cancelar» del detalle).
   * Al deshacer va después de las operaciones de tarea (se anota antes que ellas), y rehacer la devuelve antes que ellas.
   */
  | { t: "label.remove"; id: string; taskId?: string }
  | { t: "label.restore"; row: LabelRow };

/** Anota operaciones inversas de la acción en curso (se guardan solo si la acción termina bien). */
export function addUndo(...ops: UndoOp[]): void {
  const store = actionContext.getStore();
  if (store) (store.undo ??= []).push(...ops);
}

const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);

// La copia de una fila hija para deshacer: una función por tipo, para que un campo nuevo no se olvide en alguno de sus sitios.
type WithDates<T, K extends keyof T> = Omit<T, K> & { [P in K]: null extends T[P] ? Date | null : Date };
export const commentRow = (c: WithDates<Required<CommentRow>, "createdAt" | "editedAt" | "deletedAt">): CommentRow => ({
  id: c.id, taskId: c.taskId, authorId: c.authorId, authorName: c.authorName, body: c.body, parentId: c.parentId,
  createdAt: c.createdAt.toISOString(), editedAt: iso(c.editedAt), deletedAt: iso(c.deletedAt),
});
export const attachmentRow = (a: WithDates<AttachmentRow, "createdAt">): AttachmentRow => ({
  id: a.id, taskId: a.taskId, originalName: a.originalName, mimeType: a.mimeType, isImage: a.isImage,
  width: a.width, height: a.height, size: a.size, createdById: a.createdById, createdAt: a.createdAt.toISOString(),
});
export const linkRow = (l: WithDates<Required<LinkRow>, "createdAt">): LinkRow => ({
  id: l.id, taskId: l.taskId, kind: l.kind, title: l.title, url: l.url, externalId: l.externalId, createdById: l.createdById,
  shareStatus: l.shareStatus, shareFailed: l.shareFailed, createdAt: l.createdAt.toISOString(),
});
const date = (s: string | null | undefined) => (s ? new Date(s) : null);

const TASK_SELECT = {
  title: true, description: true, kindId: true, color: true, linkUrl: true, position: true, columnId: true, assigneeId: true,
  dueDate: true, deliverableId: true, archivedAt: true, archivedFromColumnId: true, evergreen: true, evergreenEvery: true, recurrence: true, recurrenceDay: true, contentUpdatedAt: true, contentUpdatedById: true,
  cost: true, costPaid: true, estimatedHours: true, actualHours: true, priority: true, client: true, startDate: true, recurrenceFromId: true, routineColumnId: true, blockedById: true,
} as const;
type TaskRowFull = Prisma.TaskGetPayload<{ select: typeof TASK_SELECT }>;

function toTaskData(row: TaskRowFull, fields: readonly TaskField[]): TaskData {
  const out: Record<string, unknown> = {};
  for (const f of fields) {
    const v = row[f];
    // Los decimales (Prisma.Decimal) viajan como texto «12.50».
    out[f] = v instanceof Date ? v.toISOString() : v !== null && typeof v === "object" && "toFixed" in v ? (v as { toFixed(n: number): string }).toFixed(2) : v;
  }
  return out as TaskData;
}

/** Estado actual de esos campos de varias tareas, para restaurarlos al deshacer. */
export async function captureTasks(ids: string[], fields: readonly TaskField[], withLabels = false, client: Pick<Prisma.TransactionClient, "task"> = db): Promise<UndoOp[]> {
  if (!ids.length) return [];
  // Solo los campos pedidos: un «Mover a…» de 300 tarjetas no trae sus descripciones (hasta 20 KB cada una).
  const only = Object.fromEntries(fields.filter((f) => f in TASK_SELECT).map((f) => [f, true])) as Partial<Record<TaskField, true>>;
  const rows = await client.task.findMany({
    where: { id: { in: ids } },
    select: { id: true, ...only, ...(fields.includes("columnId") ? ENTERED_SELECT : {}), ...(withLabels ? { labels: { select: { labelId: true } } } : {}) },
  });
  return rows.map((r) => taskSetOp(r as unknown as TaskRowFull & { id: string }, fields, withLabels ? (r as unknown as { labels: { labelId: string }[] }).labels : undefined));
}

/** Campos que necesita taskSetOp: quien ya ha leído la tarea los incluye en su consulta y se ahorra captureTasks. */
export const TASK_UNDO_SELECT = TASK_SELECT;

/** Lo de ColumnEntered, para leerlo con la tarea. */
export const ENTERED_SELECT = { columnEnteredAt: true, waitingNotifiedAt: true } as const;
type EnteredRow = { columnEnteredAt: Date; waitingNotifiedAt: Date | null };
export const enteredOf = (row: EnteredRow): ColumnEntered => ({ at: row.columnEnteredAt.toISOString(), notified: iso(row.waitingNotifiedAt) });

/**
 * Tras devolver tareas a su columna, los días que llevaban en ella. Solo si están en la columna guardada (si ya no existe
 * y han ido a otra, cuentan desde ahora) y si de verdad ha cambiado (reordenar dentro de la columna no reinicia nada).
 */
async function restoreEntered(tx: Prisma.TransactionClient, ops: { id: string; columnId?: string; entered?: ColumnEntered }[]): Promise<void> {
  const rows = ops.filter((op) => op.entered && op.columnId);
  if (!rows.length) return;
  const values = Prisma.join(rows.map((op) => Prisma.sql`(${op.id}::text, ${op.columnId!}::text, ((${op.entered!.at}::text)::timestamptz AT TIME ZONE 'UTC'), ((${op.entered!.notified}::text)::timestamptz AT TIME ZONE 'UTC'))`));
  await tx.$executeRaw`
    UPDATE "Task" AS t SET "columnEnteredAt" = v."at", "waitingNotifiedAt" = v."notified"
    FROM (VALUES ${values}) AS v("id", "columnId", "at", "notified")
    WHERE t."id" = v."id" AND t."columnId" = v."columnId" AND t."columnEnteredAt" IS DISTINCT FROM v."at"`;
}

/** Desde cuándo está en la columna cada una de sus tareas activas, y si ya se avisó de la espera (para `column.set`). */
export async function columnEntered(client: Pick<Prisma.TransactionClient, "task">, columnId: string): Promise<({ id: string } & ColumnEntered)[]> {
  const rows = await client.task.findMany({ where: { columnId, archivedAt: null }, select: { id: true, ...ENTERED_SELECT } });
  return rows.map((r) => ({ id: r.id, ...enteredOf(r) }));
}

/** Lo mismo que captureTasks para una fila ya leída (con TASK_UNDO_SELECT y, si se pasan, sus etiquetas). */
export function taskSetOp(row: TaskRowFull & { id: string } & Partial<EnteredRow>, fields: readonly TaskField[], labels?: { labelId: string }[]): UndoOp {
  return {
    t: "task.set" as const,
    id: row.id,
    data: toTaskData(row, fields),
    ...(row.columnEnteredAt && fields.includes("columnId") ? { entered: enteredOf(row as EnteredRow) } : {}),
    ...(labels ? { labelIds: labels.map((l) => l.labelId) } : {}),
  };
}

/** Fila tal cual, con las fechas como texto (el JSON de la entrada). */
const plainRow = (row: object): Record<string, unknown> => Object.fromEntries(Object.entries(row).map(([k, v]) => [k, v instanceof Date ? v.toISOString() : v]));
/** Lo contrario de plainRow: vuelven a ser fechas las columnas `…At`, `sendAfter`. */
const rowDates = (row: Record<string, unknown>): Record<string, unknown> =>
  Object.fromEntries(Object.entries(row).map(([k, v]) => [k, typeof v === "string" && (k.endsWith("At") || k === "sendAfter") ? new Date(v) : v]));

/** Instantánea completa de tareas que se van a borrar. Con `tx`, dentro de la transacción que las borra y con sus filas ya bloqueadas. */
export async function snapshotTasks(ids: string[], tx: Prisma.TransactionClient | typeof db = db): Promise<UndoOp[]> {
  if (!ids.length) return [];
  const rows = await tx.task.findMany({
    where: { id: { in: ids } },
    select: {
      id: true, projectId: true, createdById: true, createdAt: true, ...ENTERED_SELECT, ...TASK_SELECT,
      labels: { select: { labelId: true } },
      subtasks: true,
      comments: true,
      attachments: true,
      links: true,
      releases: { select: { id: true } },
      followers: { select: { userId: true, muted: true, createdAt: true } },
      events: { select: { id: true, userId: true, userName: true, code: true, label: true, createdAt: true } },
      notifications: true,
      pendingDueNotices: true,
      pendingAssigned: true,
    },
  });
  // En el orden pedido: findMany sin orderBy las devuelve en el orden físico de la tabla, que cambia de una vez a otra.
  const order = new Map(ids.map((id, i) => [id, i]));
  rows.sort((x, y) => (order.get(x.id) ?? 0) - (order.get(y.id) ?? 0));
  return rows.map((r) => ({
    t: "task.restore" as const,
    snap: {
      task: {
        ...toTaskData(r, Object.keys(TASK_SELECT) as TaskField[]),
        id: r.id, projectId: r.projectId, title: r.title, columnId: r.columnId, kindId: r.kindId, position: r.position,
        createdById: r.createdById, createdAt: r.createdAt.toISOString(),
      },
      entered: enteredOf(r),
      labelIds: r.labels.map((l) => l.labelId),
      subtasks: r.subtasks.map((s) => ({ id: s.id, taskId: s.taskId, title: s.title, done: s.done, position: s.position })),
      comments: r.comments.map(commentRow),
      attachments: r.attachments.map(attachmentRow),
      links: r.links.map(linkRow),
      releaseTaskIds: r.releases.map((x) => x.id),
      followers: r.followers.map((f) => ({ ...f, createdAt: f.createdAt.toISOString() })),
      events: r.events.map((e) => ({ ...e, createdAt: e.createdAt.toISOString() })),
      notices: r.notifications.map(plainRow),
      pendingDue: r.pendingDueNotices.map(plainRow),
      ...(r.pendingAssigned ? { pendingAssigned: [plainRow(r.pendingAssigned)] } : {}),
    },
  }));
}

/**
 * Tareas que dependen de alguna de `ids` (blockedById) o que son su siguiente aparición (recurrenceFromId) sin estar
 * entre ellas: al borrar esas, la base de datos les quita el enlace (SetNull). Devuelve las operaciones que se lo vuelven
 * a poner cuando vuelvan (`relink`). Van ANTES de las que recrean las tareas borradas (se aplican en orden inverso). Una
 * sola consulta.
 */
export async function dependentLinkOps(ids: string[], tx: Prisma.TransactionClient | typeof db = db): Promise<Extract<UndoOp, { t: "task.set" }>[]> {
  if (!ids.length) return [];
  // También la siguiente aparición de una repetida (recurrenceFromId, SetNull): sin el enlace, archivar o volver a
  // terminar la tarea que vuelve crearía otra siguiente y la serie quedaría duplicada.
  const rows = await tx.task.findMany({
    where: { id: { notIn: ids }, OR: [{ blockedById: { in: ids } }, { recurrenceFromId: { in: ids } }] },
    select: { id: true, blockedById: true, recurrenceFromId: true },
    orderBy: { id: "asc" },
  });
  const set = new Set(ids);
  const ops: Extract<UndoOp, { t: "task.set" }>[] = [];
  for (const r of rows) {
    if (r.blockedById && set.has(r.blockedById)) ops.push({ t: "task.set", id: r.id, data: { blockedById: r.blockedById }, relink: true });
    if (r.recurrenceFromId && set.has(r.recurrenceFromId)) ops.push({ t: "task.set", id: r.id, data: { recurrenceFromId: r.recurrenceFromId }, relink: true });
  }
  return ops;
}

export type UndoKind = "UNDO" | "REDO";

type SubtaskKey = "title" | "done" | "position";
/**
 * Fila borrada en el rato. `byUndo`: alguna entrada de deshacer la anota (la borró una acción suya); si solo la anotan
 * las de rehacer, la quitó su «Deshacer» (deshizo algo suyo, p. ej. haberla creado).
 */
type Deleted<R> = { row: R; byUndo: boolean };

/** Lo que una persona tocó de una tarea según sus entradas de deshacer y rehacer de un rato (ver touchedTask). */
interface TouchedTask {
  /** Campos de la tarjeta (claves de TaskData) y si cambió sus etiquetas. */
  fields: Set<string>;
  labels: boolean;
  /**
   * Subtareas: campos que cambió, su valor antes del primer cambio del rato (solo de las entradas de deshacer: las de
   * rehacer guardan el valor previo a su «Deshacer», que ya era suyo), creadas (ids) y borradas (fila al borrarla).
   */
  subtaskFields: Map<string, Set<SubtaskKey>>;
  subtaskBefore: Map<string, Partial<Record<SubtaskKey, unknown>>>;
  subtasksCreated: Set<string>;
  /** De las creadas, las que seguro que no estaban antes: su primera entrada del rato es de haberla creado (no de devolverla). */
  subtasksMade: Set<string>;
  subtasksDeleted: Map<string, Deleted<SubtaskRow>>;
  attachmentsCreated: Set<string>;
  attachmentsDeleted: Map<string, Deleted<AttachmentRow>>;
  linksCreated: Set<string>;
  linksDeleted: Map<string, Deleted<LinkRow>>;
  /** Tareas que nacieron en la misma acción que movió esta (la siguiente aparición de una recurrente). */
  spawned: Set<string>;
  /** Etiquetas que creó un pegado en JSON sobre esta tarea (se borran al cancelar si ya no las usa nadie). */
  labelsCreated: Set<string>;
}

function noteDeleted<R extends { id: string }>(map: Map<string, Deleted<R>>, row: R, kind: UndoKind): void {
  map.set(row.id, { row, byUndo: (map.get(row.id)?.byUndo ?? false) || kind === "UNDO" });
}

/**
 * Qué hizo una persona en la tarea `taskId` según sus entradas (las más antiguas primero). Cada operación es la
 * inversa de lo que hizo: `task.set` lleva los campos que cambió; `subtask.remove`/`attachment.remove`/`link.remove`,
 * lo que creó; `*.restore`, lo que borró. Las de rehacer valen igual: son la inversa de lo que hizo su «Deshacer».
 * Las subtareas y adjuntos sin tarea en la operación se filtran después por pertenencia a la tarea.
 */
export function touchedTask(entries: { kind: UndoKind; ops: unknown }[], taskId: string): TouchedTask {
  const out: TouchedTask = {
    fields: new Set(), labels: false, subtaskFields: new Map(), subtaskBefore: new Map(), subtasksCreated: new Set(), subtasksMade: new Set(), subtasksDeleted: new Map(),
    attachmentsCreated: new Set(), attachmentsDeleted: new Map(), linksCreated: new Set(), linksDeleted: new Map(), spawned: new Set(), labelsCreated: new Set(),
  };
  for (const e of entries) {
    const ops = e.ops as UndoOp[];
    let moved = false;
    const removed: string[] = [];
    for (const op of ops) {
      switch (op.t) {
        case "task.set":
          if (op.id !== taskId) break;
          for (const k of Object.keys(op.data)) out.fields.add(k);
          if (op.labelIds) out.labels = true;
          if (op.data.columnId !== undefined) moved = true;
          break;
        case "task.remove":
          if (op.id !== taskId) removed.push(op.id);
          break;
        case "subtask.set": {
          const keys = out.subtaskFields.get(op.id) ?? new Set<SubtaskKey>();
          const before = out.subtaskBefore.get(op.id) ?? {};
          for (const [k, val] of Object.entries(op.data) as [SubtaskKey, unknown][]) {
            keys.add(k);
            if (e.kind === "UNDO" && !(k in before)) before[k] = val;
          }
          out.subtaskFields.set(op.id, keys);
          out.subtaskBefore.set(op.id, before);
          break;
        }
        case "subtask.remove":
          out.subtasksCreated.add(op.id);
          if (e.kind === "UNDO" && !out.subtasksDeleted.has(op.id)) out.subtasksMade.add(op.id);
          break;
        case "subtask.restore": if (op.row.taskId === taskId) noteDeleted(out.subtasksDeleted, op.row, e.kind); break;
        case "attachment.remove": out.attachmentsCreated.add(op.id); break;
        case "attachment.restore": if (op.row.taskId === taskId) noteDeleted(out.attachmentsDeleted, op.row, e.kind); break;
        case "link.remove": out.linksCreated.add(op.id); break;
        case "link.restore": if (op.row.taskId === taskId) noteDeleted(out.linksDeleted, op.row, e.kind); break;
        case "label.remove": if (op.taskId === taskId && e.kind === "UNDO") out.labelsCreated.add(op.id); break;
        default: break;
      }
    }
    // Solo en las de deshacer: una de rehacer con task.remove es una tarea que su «Deshacer» devolvió, no una que naciera.
    if (moved && e.kind === "UNDO") for (const id of removed) out.spawned.add(id);
  }
  return out;
}

/**
 * ¿Pudo recortarse lo que touchedTask ve? Cada pila guarda UNDO_LIMIT entradas por persona y proyecto: si las de un
 * rato la llenan (de deshacer o de rehacer), las más antiguas de ese rato pueden haberse descartado.
 */
export function entriesMayBeTrimmed(entries: { kind: UndoKind }[]): boolean {
  return (["UNDO", "REDO"] as const).some((k) => entries.filter((e) => e.kind === k).length >= UNDO_LIMIT);
}

/**
 * Lo que otras personas hicieron en la tarea en el mismo rato (para no pisarlo en touchEverything): lo que dicen sus
 * entradas de deshacer y rehacer (`touched`), si esas entradas lo cuentan todo (`complete`: ninguna pila llena y ningún
 * cambio sin autor) y si su historial (TaskEvent) registra cambios en la tarjeta (`fields`) o en las subtareas (`subtasks`).
 */
export interface OthersActivity {
  touched: TouchedTask;
  complete: boolean;
  fields: boolean;
  subtasks: boolean;
}

/** Sin actividad de otras personas. */
const NO_OTHERS: OthersActivity = { touched: touchedTask([], ""), complete: true, fields: false, subtasks: false };

/**
 * Cuando las entradas pudieron recortarse (entriesMayBeTrimmed), lo que hizo la persona ya no se sabe entero: se da por
 * tocado lo que la instantánea del detalle permite devolver (campos, etiquetas, las subtareas que había, que vuelven a su
 * estado; las que no había se quitan), MENOS lo que hicieron otras personas en ese rato (`others`): sus campos, sus
 * subtareas nuevas y las que borraron no se tocan. Si no se puede saber qué hicieron (sus pilas también se llenaron o
 * hay cambios sin autor), en esa parte (tarjeta o subtareas) solo vuelve lo que las entradas conservadas atribuyen a esta
 * persona: antes que deshacer de más, se deshace de menos. Adjuntos y enlaces siguen por su autor y fecha.
 */
export function touchEverything(
  out: TouchedTask,
  taskId: string,
  snapSubtasks: { id: string; title: string; done: boolean; position: number }[] | undefined,
  currentSubtaskIds: string[],
  others: OthersActivity = NO_OTHERS,
): void {
  if (!others.fields || others.complete) {
    for (const k of TASK_DATA_KEYS) if (!others.touched.fields.has(k)) out.fields.add(k);
    if (!others.touched.labels) out.labels = true;
  }
  if (!snapSubtasks) return;
  // ¿Se sabe qué subtareas tocaron otras personas? (o no tocaron ninguna)
  if (others.subtasks && !others.complete) return;
  const theirs = others.touched;
  const before = new Set(snapSubtasks.map((s) => s.id));
  for (const id of currentSubtaskIds) if (!before.has(id) && !theirs.subtasksCreated.has(id)) out.subtasksCreated.add(id);
  const now = new Set(currentSubtaskIds);
  for (const s of snapSubtasks) {
    const keys = out.subtaskFields.get(s.id) ?? new Set<SubtaskKey>();
    const changedByOthers = theirs.subtaskFields.get(s.id);
    for (const k of ["title", "done", "position"] as const) if (!changedByOthers?.has(k)) keys.add(k);
    if (keys.size) out.subtaskFields.set(s.id, keys);
    out.subtasksCreated.delete(s.id);
    if (!now.has(s.id) && !out.subtasksDeleted.has(s.id) && !theirs.subtasksDeleted.has(s.id)) out.subtasksDeleted.set(s.id, { row: { ...s, taskId }, byUndo: true });
  }
}

/** Cómo quedó la columna tras la acción (solo lo que la acción tocó): si al deshacer está de otra forma, la cambió otra persona. */
type ColumnLeft = Partial<Record<(typeof COLUMN_LEFT_KEYS)[number], string | number | boolean | null>>;
/** La posición, solo si la acción la cambió: de una columna que se quita no importa dónde la pusieron. */
export const COLUMN_LEFT_KEYS = ["name", "position", "role", "isDone", "waitingDays", "routineTargetColumnId", "wipLimit", "assigneeId", "assignDueDays", "defaultKindId"] as const;

async function withColumnLeft(projectId: string, ops: UndoOp[]): Promise<UndoOp[]> {
  const ids = ops.flatMap((op) => (op.t === "column.set" || op.t === "column.remove" ? [op.id] : []));
  if (!ids.length) return ops;
  const rows = new Map((await db.column.findMany({ where: { id: { in: ids }, projectId } })).map((c) => [c.id, c]));
  return ops.map((op) => {
    if (op.t !== "column.set" && op.t !== "column.remove") return op;
    const row = rows.get(op.id);
    if (!row) return op;
    const keys = COLUMN_LEFT_KEYS.filter((k) => (op.t === "column.remove" ? k !== "position" : k in op.data));
    return keys.length ? { ...op, left: Object.fromEntries(keys.map((k) => [k, row[k]])) } : op;
  });
}

/** Entrada de historial (TaskEvent) tal como se guarda en la entrada de rehacer para poder recrearla. */
export interface SavedEvent {
  taskId: string;
  projectId: string;
  userId: string | null;
  userName: string;
  code: string;
  label: string;
  createdAt: string;
}

/**
 * Guarda una entrada en la pila `kind` y descarta las que pasen del límite (liberando sus ficheros
 * pendientes). Una acción nueva (UNDO sin `fromRedo`) vacía además la pila de rehacer del usuario.
 * `history`: ids del historial que registró la acción (se borran al deshacer) o copia para recrearlo al rehacer.
 */
export async function saveUndo(
  userId: string, projectId: string, label: string, ops: UndoOp[], taskId: string | null = null,
  kind: UndoKind = "UNDO", clearRedo = kind === "UNDO", fingerprint: string | null = null,
  history: { eventIds?: string[]; events?: SavedEvent[] } = {},
): Promise<string> {
  if (clearRedo) await discardUndo({ userId, projectId, kind: "REDO" });
  // Las columnas no dejan historial por persona (TaskEvent): sin esto no se sabría si otra las cambió después.
  if (kind === "UNDO") ops = await withColumnLeft(projectId, ops);
  const created = await db.undoEntry.create({
    data: {
      userId, projectId, taskId, kind, label: label.slice(0, 300), ops: ops as unknown as Prisma.InputJsonValue, fingerprint,
      eventIds: history.eventIds ?? [],
      ...(history.events?.length ? { events: history.events as unknown as Prisma.InputJsonValue } : {}),
    },
    select: { id: true },
  });
  const old = await db.undoEntry.findMany({
    // Lo hecho desde fuera («Compartir fuera»: una entrada como mucho) no cuenta: no echa de la pila lo propio.
    where: { userId, projectId, kind, ...(kind === "UNDO" ? { NOT: externalUndoWhere() } : {}) },
    orderBy: { createdAt: "desc" },
    skip: UNDO_LIMIT,
    // Solo el id: los adjuntos que se liberan los saca la propia base al borrar (discardEntries); las ops pueden pesar MB.
    select: { id: true },
  });
  if (old.length) await discardEntries(old);
  return created.id;
}

/**
 * De esos adjuntos, los que otra entrada (deshacer o rehacer, de cualquier persona) aún puede devolver: su fichero
 * debe seguir en el disco. Una sola pasada por UndoEntry: se sacan con jsonb_path_query los ids que retiene cada
 * entrada (adjuntos borrados que devuelve `attachment.restore` o `task.restore`, como en discardEntries) y se cruzan
 * con los pedidos. Antes era un EXISTS con `@>` por
 * cada id, que recorría la tabla entera por adjunto (segundos con miles de entradas, pagados al recortar la pila).
 */
async function stillRetained(ids: string[]): Promise<Set<string>> {
  if (!ids.length) return new Set();
  const rows = await db.$queryRaw<{ id: string }[]>`
    SELECT DISTINCT r."id" FROM "UndoEntry" u
    CROSS JOIN LATERAL (
      SELECT jsonb_path_query(u."ops", '$[*] ? (@.t == "attachment.restore").row.id') #>> '{}'
      UNION ALL
      SELECT jsonb_path_query(u."ops", '$[*] ? (@.t == "task.restore").snap.attachments[*].id') #>> '{}'
    ) AS r("id")
    JOIN unnest(${ids}::text[]) AS a("id") ON a."id" = r."id"`;
  return new Set(rows.map((r) => r.id));
}

/**
 * Borra entradas y los ficheros que solo ellas retenían (ni un adjunto vivo ni otra entrada los necesitan). Los ficheros
 * candidatos salen solo de las entradas que este DELETE ha borrado de verdad (RETURNING): si un deshacer en curso ya la
 * había retirado para aplicarla (applyEntry, en actions/undo.ts), sus ficheros siguen haciendo falta y no se tocan. Pasaba
 * con la limpieza de las entradas de más de 7 días justo en el límite.
 */
export async function discardEntries(entries: { id: string }[]): Promise<void> {
  if (!entries.length) return;
  // `rel`: copias de adjuntos de una release deshecha que la entrada podía rehacer (release.restore).
  const rows = await db.$queryRaw<{ id: string | null; rel: string | null }[]>`
    WITH gone AS (DELETE FROM "UndoEntry" WHERE "id" = ANY(${entries.map((e) => e.id)}::text[]) RETURNING "ops")
    SELECT DISTINCT r."id", r."rel" FROM gone u
    CROSS JOIN LATERAL (
      SELECT jsonb_path_query(u."ops", '$[*] ? (@.t == "attachment.restore").row.id') #>> '{}', NULL::text
      UNION ALL
      SELECT jsonb_path_query(u."ops", '$[*] ? (@.t == "task.restore").snap.attachments[*].id') #>> '{}', NULL::text
      UNION ALL
      SELECT NULL::text, jsonb_path_query(u."ops", '$[*] ? (@.t == "release.restore").row.attachments[*].id') #>> '{}'
    ) AS r("id", "rel")`;
  const candidates = rows.map((r) => r.id).filter((id): id is string => !!id);
  const releaseCandidates = rows.flatMap((r) => (r.rel ? [r.rel] : []));
  if (releaseCandidates.length) await removeUnretainedReleaseFiles(releaseCandidates);
  if (!candidates.length) return;
  const alive = new Set((await db.taskAttachment.findMany({ where: { id: { in: candidates } }, select: { id: true } })).map((a) => a.id));
  const orphans = candidates.filter((id) => !alive.has(id));
  const retained = await stillRetained(orphans);
  await removeAttachmentFiles(orphans.filter((id) => !retained.has(id)));
}

/**
 * Copias de adjuntos de una release deshecha que guardaba una entrada ya descartada: se borran del disco si la release no
 * ha vuelto (su fila no existe) y ninguna otra entrada puede rehacerla.
 */
async function removeUnretainedReleaseFiles(ids: string[]): Promise<void> {
  const alive = new Set((await db.releaseAttachment.findMany({ where: { id: { in: ids } }, select: { id: true } })).map((a) => a.id));
  const orphans = ids.filter((id) => !alive.has(id));
  if (!orphans.length) return;
  const rows = await db.$queryRaw<{ id: string }[]>`
    SELECT DISTINCT r."id" FROM "UndoEntry" u
    CROSS JOIN LATERAL (SELECT jsonb_path_query(u."ops", '$[*] ? (@.t == "release.restore").row.attachments[*].id') #>> '{}') AS r("id")
    JOIN unnest(${orphans}::text[]) AS a("id") ON a."id" = r."id"`;
  const retained = new Set(rows.map((r) => r.id));
  await removeReleaseAttachmentFiles(orphans.filter((id) => !retained.has(id)));
}

/** Descarta las entradas que cumplan la condición (al borrar un proyecto o un usuario, o por antigüedad). */
export async function discardUndo(where: Prisma.UndoEntryWhereInput): Promise<number> {
  const entries = await db.undoEntry.findMany({ where, select: { id: true } });
  await discardEntries(entries);
  return entries.length;
}

/**
 * Estado actual de todo lo que `ops` va a tocar, como operaciones que lo devuelven a ese estado:
 * aplicarlas con applyUndo deshace lo que haga applyUndo(ops). Se llama justo antes de aplicarlas.
 * Lo que no existe ahora no se captura (applyUndo lo saltaría igualmente). Una release se captura entera
 * (`release.restore`), salvo si aún está copiando sus adjuntos: esa no se puede rehacer.
 */
export async function mirrorOps(projectId: string, ops: UndoOp[]): Promise<UndoOp[]> {
  // Cada operación deja su hueco en `out`, en orden. Las de tarea (las que llegan a cientos en una acción masiva) se
  // leen después por lotes y rellenan su hueco: nada cambia en la BD mientras tanto, así que da lo mismo que leerlas
  // una a una, con 2-3 consultas por juego de campos en vez de 2 por tarjeta.
  const out: UndoOp[][] = [];
  const push = (...o: UndoOp[]) => void out.push(o);
  const seen = new Set<string>();
  const once = (key: string) => (seen.has(key) ? false : (seen.add(key), true));
  const inProject = { task: { projectId } };
  const sets = new Map<string, { fields: TaskField[]; withLabels: boolean; slots: { id: string; slot: UndoOp[] }[] }>();
  const removes: { id: string; slot: UndoOp[]; next?: true }[] = [];
  // Etiquetas: las que vuelven (label.restore) se aplican antes que nada (van al final: se aplica de la última a la
  // primera) y las que se quitan (label.remove), después de todo (van al principio), cuando ya no las usa ninguna tarea.
  const labelsFirst: UndoOp[] = [];
  const labelsLast: UndoOp[] = [];
  for (const op of ops) {
    switch (op.t) {
      case "task.set": {
        // Devolver un bloqueo perdido no necesita contraria: la acompaña siempre la tarea que vuelve (task.restore), cuya
        // contraria la borra y le quita el bloqueo otra vez; al recrearla de nuevo, task.remove vuelve a capturarlo.
        if (op.relink) break;
        const fields = Object.keys(op.data).join(",");
        if (!once(`task.set:${op.id}:${fields}:${!!op.labelIds}`)) break;
        const slot: UndoOp[] = [];
        out.push(slot);
        const key = `${fields}:${!!op.labelIds}`;
        const g = sets.get(key) ?? { fields: Object.keys(op.data) as TaskField[], withLabels: !!op.labelIds, slots: [] };
        g.slots.push({ id: op.id, slot });
        sets.set(key, g);
        break;
      }
      case "task.remove":
        if (once(`task:${op.id}`)) {
          const slot: UndoOp[] = [];
          out.push(slot);
          removes.push({ id: op.id, slot, ...(op.next ? { next: true } : {}) });
        }
        break;
      case "task.restore":
        if (once(`task:${op.snap.task.id}`)) push({ t: "task.remove", id: op.snap.task.id, ...(op.next ? { next: true } : {}) });
        break;
      case "subtask.set": {
        if (!once(`subtask.set:${op.id}`)) break;
        const r = await db.subtask.findFirst({ where: { id: op.id, ...inProject } });
        if (r) push({ t: "subtask.set", id: op.id, data: Object.fromEntries(Object.keys(op.data).map((k) => [k, r[k as keyof typeof r]])) });
        break;
      }
      case "subtask.remove": {
        const r = once(`subtask:${op.id}`) && (await db.subtask.findFirst({ where: { id: op.id, ...inProject } }));
        if (r) push({ t: "subtask.restore", row: { id: r.id, taskId: r.taskId, title: r.title, done: r.done, position: r.position } });
        break;
      }
      case "subtask.restore":
        if (once(`subtask:${op.row.id}`)) push({ t: "subtask.remove", id: op.row.id });
        break;
      case "comment.remove": {
        const c = once(`comment:${op.id}`) && (await db.taskComment.findFirst({ where: { id: op.id, ...inProject } }));
        if (!c) break;
        // Con respuestas no se quita: se queda su marca de borrado (removeComment), y rehacer devuelve el texto.
        if (await db.taskComment.count({ where: { parentId: c.id } })) {
          if (!c.deletedAt) push({ t: "comment.undelete", id: c.id, body: c.body });
          break;
        }
        push({ t: "comment.restore", row: commentRow(c), ...(op.follow ? { follow: true } : {}) });
        // Era la última respuesta de un comentario borrado: su marca se va con ella, y vuelve antes que ella.
        const parent = c.parentId ? await db.taskComment.findFirst({ where: { id: c.parentId, deletedAt: { not: null } } }) : null;
        if (parent && (await db.taskComment.count({ where: { parentId: parent.id } })) === 1) push({ t: "comment.restore", row: commentRow(parent) });
        break;
      }
      case "comment.restore":
        if (once(`comment:${op.row.id}`)) push({ t: "comment.remove", id: op.row.id, ...(op.follow ? { follow: true } : {}) });
        break;
      case "comment.undelete":
        if (once(`comment:${op.id}`)) push({ t: "comment.softdelete", id: op.id });
        break;
      case "comment.softdelete": {
        const c = once(`comment:${op.id}`) && (await db.taskComment.findFirst({ where: { id: op.id, deletedAt: null, ...inProject }, select: { id: true, body: true } }));
        if (c) push({ t: "comment.undelete", id: c.id, body: c.body });
        break;
      }
      case "comment.set": {
        const c = once(`comment:${op.id}`) && (await db.taskComment.findFirst({ where: { id: op.id, deletedAt: null, ...inProject }, select: { id: true, body: true, editedAt: true } }));
        if (c) push({ t: "comment.set", id: c.id, body: c.body, editedAt: iso(c.editedAt) });
        break;
      }
      case "attachment.remove": {
        const a = once(`attachment:${op.id}`) && (await db.taskAttachment.findFirst({ where: { id: op.id, ...inProject } }));
        if (a) push({ t: "attachment.restore", row: attachmentRow(a) });
        break;
      }
      case "attachment.restore":
        if (once(`attachment:${op.row.id}`)) push({ t: "attachment.remove", id: op.row.id });
        break;
      case "link.remove": {
        const l = once(`link:${op.id}`) && (await db.taskLink.findFirst({ where: { id: op.id, ...inProject } }));
        if (l) push({ t: "link.restore", row: linkRow(l) });
        break;
      }
      case "link.restore":
        if (once(`link:${op.row.id}`)) push({ t: "link.remove", id: op.row.id });
        break;
      case "column.set": {
        if (!once(`column.set:${op.id}`)) break;
        const c = await db.column.findFirst({ where: { id: op.id, projectId } });
        // Un rol único que ahora tiene otra columna se le quita al aplicarla (applyOne): la contraria se lo devuelve.
        if (c && op.data.role && isUniqueColumnRole(op.data.role)) {
          const holder = await db.column.findFirst({ where: { projectId, role: op.data.role as "NEXT_RELEASE" | "IN_PRODUCTION", id: { not: op.id } }, select: { id: true, role: true } });
          if (holder && !ops.some((o) => o.t === "column.set" && o.id === holder.id)) push({ t: "column.set", id: holder.id, data: { role: holder.role } });
        }
        // Si al aplicarla la columna pasa a «Presupuesto» y eso activa el campo Coste, la contraria lo vuelve a desactivar.
        const costOff = c && op.data.role === "BUDGET" && c.role !== "BUDGET" && !(await db.project.count({ where: { id: projectId, taskFields: { has: "cost" } } }));
        if (c) push({ t: "column.set", id: op.id, data: Object.fromEntries(Object.keys(op.data).map((k) => [k, c[k as keyof typeof c]])), ...(costOff ? { costOff: true as const } : {}), ...(c && op.entered ? { entered: await columnEntered(db, op.id) } : {}) });
        break;
      }
      case "column.remove": {
        const c = once(`column:${op.id}`) && (await db.column.findFirst({ where: { id: op.id, projectId } }));
        if (c) push({ t: "column.restore", row: { id: c.id, projectId: c.projectId, name: c.name, position: c.position, role: c.role, isDone: c.isDone, waitingDays: c.waitingDays, routineTargetColumnId: c.routineTargetColumnId, wipLimit: c.wipLimit, planCount: c.planCount, assigneeId: c.assigneeId, assignDueDays: c.assignDueDays, defaultKindId: c.defaultKindId } });
        break;
      }
      case "column.restore":
        if (once(`column:${op.row.id}`)) push({ t: "column.remove", id: op.row.id });
        break;
      case "release.remove": {
        const r = once(`release:${op.id}`) && (await db.release.findFirst({
          where: { id: op.id, projectId, attachmentsPending: { equals: Prisma.DbNull } },
          select: {
            id: true, number: true, title: true, content: true, createdById: true, deployedAt: true,
            tasks: { select: { id: true, taskId: true, title: true, kindName: true } },
            attachments: { select: { id: true, fileName: true, size: true, isImage: true, position: true, createdAt: true } },
          },
        }));
        if (r) {
          push({
            t: "release.restore",
            row: { ...r, deployedAt: r.deployedAt.toISOString(), attachments: r.attachments.map((a) => ({ ...a, createdAt: a.createdAt.toISOString() })) },
          });
        }
        break;
      }
      case "release.restore":
        if (once(`release:${op.row.id}`)) push({ t: "release.remove", id: op.row.id });
        break;
      case "label.remove": {
        const l = once(`label:${op.id}`) && (await db.label.findFirst({ where: { id: op.id, projectId }, select: { id: true, projectId: true, name: true, color: true } }));
        if (l) labelsLast.push({ t: "label.restore", row: l });
        break;
      }
      case "label.restore":
        if (once(`label:${op.row.id}`)) labelsFirst.push({ t: "label.remove", id: op.row.id });
        break;
    }
  }
  const taskIds = [...new Set([...[...sets.values()].flatMap((g) => g.slots.map((x) => x.id)), ...removes.map((x) => x.id)])];
  if (taskIds.length) {
    const present = new Set((await db.task.findMany({ where: { id: { in: taskIds }, projectId }, select: { id: true } })).map((t) => t.id));
    for (const g of sets.values()) {
      const ids = [...new Set(g.slots.map((x) => x.id).filter((id) => present.has(id)))];
      const byId = new Map((await captureTasks(ids, g.fields, g.withLabels)).map((op) => [(op as TaskSetOp).id, op]));
      for (const x of g.slots) {
        const op = byId.get(x.id);
        if (op) x.slot.push(op);
      }
    }
    const removedIds = removes.map((x) => x.id).filter((id) => present.has(id));
    const snaps = new Map((await snapshotTasks(removedIds)).map((op) => [(op as TaskRestoreOp).snap.task.id, op]));
    // Las que dependen de una tarea que se va a quitar (p. ej. otra persona hizo que dependiera de la que se creó): el
    // borrado les quita el bloqueo, así que su contraria se lo devuelve tras recrearla (antes en la lista, después al aplicar).
    const links = new Map<string, UndoOp[]>();
    for (const op of await dependentLinkOps(removedIds)) {
      const field = op.data.recurrenceFromId ? "recurrence" : "blocked";
      if (!once(`relink:${op.id}:${field}`)) continue;
      const blocker = (op.data.blockedById ?? op.data.recurrenceFromId)!;
      links.set(blocker, [...(links.get(blocker) ?? []), op]);
    }
    for (const x of removes) {
      const op = snaps.get(x.id);
      if (op) x.slot.push(...(links.get(x.id) ?? []), x.next && op.t === "task.restore" ? { ...op, next: true } : op);
    }
  }
  return [...labelsFirst, ...out.flat(), ...labelsLast];
}

/** Repone lo que se fue con las tareas sin verse en ellas (ver TaskSnapshot): solo de quien sigue existiendo. Un alta por tabla. */
async function restoreAround(tx: Prisma.TransactionClient, snaps: TaskSnapshot[], users: ReadonlySet<string>): Promise<void> {
  const known = (id: unknown) => (typeof id === "string" && users.has(id) ? id : null);
  const followers = snaps.flatMap((s) => (s.followers ?? []).filter((f) => users.has(f.userId)).map((f) => ({ taskId: s.task.id, userId: f.userId, muted: f.muted, createdAt: new Date(f.createdAt) })));
  if (followers.length) await tx.taskFollower.createMany({ data: followers, skipDuplicates: true });
  // De una cuenta borrada entretanto no vuelve el nombre (user-delete lo vacía en el historial).
  const events = snaps.flatMap((s) => (s.events ?? []).map((e) => ({ ...e, userName: e.userId && !users.has(e.userId) ? "" : e.userName, taskId: s.task.id, projectId: s.task.projectId, createdAt: new Date(e.createdAt) })));
  if (events.length) await tx.taskEvent.createMany({ data: events, skipDuplicates: true });
  const rows = (of: (s: TaskSnapshot) => Record<string, unknown>[] | undefined, to: "userId" | "recipientId") =>
    snaps.flatMap((s) => of(s) ?? []).filter((n) => users.has(n[to] as string)).map((n) => ({ ...rowDates(n), actorId: known(n.actorId) }));
  const notices = rows((s) => s.notices, "userId");
  if (notices.length) await tx.notification.createMany({ data: notices as unknown as Prisma.NotificationCreateManyInput[], skipDuplicates: true });
  const due = rows((s) => s.pendingDue, "recipientId");
  if (due.length) await tx.pendingDueNotice.createMany({ data: due as unknown as Prisma.PendingDueNoticeCreateManyInput[], skipDuplicates: true });
  const assigned = snaps.flatMap((s) => s.pendingAssigned ?? []).map((n) => ({ ...rowDates(n), actorId: known(n.actorId) }));
  if (assigned.length) await tx.pendingAssignedNotice.createMany({ data: assigned as unknown as Prisma.PendingAssignedNoticeCreateManyInput[], skipDuplicates: true });
}

/** Una columna de presupuesto exige el campo Coste: si al deshacer vuelve una, se reactiva. */
async function ensureCostField(projectId: string): Promise<void> {
  await db.$transaction(async (tx) => {
    // Con el proyecto bloqueado (como setTaskFields): los campos que otra persona activa a la vez se quedan.
    await lockProject(tx, projectId);
    const p = await tx.project.findUnique({ where: { id: projectId }, select: { taskFields: true } });
    if (p && !p.taskFields.includes("cost")) await tx.project.update({ where: { id: projectId }, data: { taskFields: normalizeTaskFields([...p.taskFields, "cost"]) } });
  });
}

/** Lo contrario de ensureCostField: quita el campo Coste si ya no queda ninguna columna de presupuesto. */
async function dropCostField(projectId: string): Promise<void> {
  await db.$transaction(async (tx) => {
    await lockProject(tx, projectId);
    const p = await tx.project.findUnique({ where: { id: projectId }, select: { taskFields: true } });
    const budgets = await tx.column.count({ where: { projectId, role: "BUDGET" } });
    if (p && !budgets && p.taskFields.includes("cost")) await tx.project.update({ where: { id: projectId }, data: { taskFields: p.taskFields.filter((f) => f !== "cost") } });
  });
}

/**
 * Una tarea fija solo existe en la columna de la release del proyecto o en una de plan de trabajo para IA
 * (EVERGREEN_COLUMN_ROLES). Lo que devuelve una entrada (la marca de una
 * tarea, el rol de una columna, una tarea borrada) puede dejar alguna fuera de ella si entretanto cambió otra cosa:
 * esas pasan a normales (una lectura y, solo si hay alguna, un UPDATE con sus filas bloqueadas en orden de id).
 */
async function clearStrayEvergreen(projectId: string): Promise<void> {
  // Lo normal es que no haya ninguna: una lectura sin candados y, solo si las hay, la transacción.
  const stray = await db.$queryRaw<{ id: string }[]>`
    SELECT t."id" FROM "Task" AS t
    WHERE t."projectId" = ${projectId} AND t."evergreen"
      AND NOT EXISTS (SELECT 1 FROM "Column" AS c WHERE c."id" = t."columnId" AND c."role" IN ('NEXT_RELEASE', 'AI_PLAN'))`;
  if (!stray.length) return;
  const ids = stray.map((r) => r.id);
  await db.$transaction(async (tx) => {
    // Filas en orden de id antes del UPDATE (que las bloquearía en el orden en que las recorre): otra acción en bloque
    // sobre las mismas tareas espera en vez de cruzarse (40P01). Las condiciones se vuelven a comprobar ya bloqueadas.
    await lockTaskRows(tx, ids);
    await tx.$executeRaw`
      UPDATE "Task" AS t SET "evergreen" = false, "evergreenEvery" = 1, "updatedAt" = ${new Date()}
      WHERE t."id" = ANY(${ids}::text[]) AND t."projectId" = ${projectId} AND t."evergreen"
        AND NOT EXISTS (SELECT 1 FROM "Column" AS c WHERE c."id" = t."columnId" AND c."role" IN ('NEXT_RELEASE', 'AI_PLAN'))`;
  });
}

/**
 * Una tarea que otra persona archivó y a la que se le deshace (o rehace) un movimiento: al restaurarla va a la columna de la
 * que se archivó (archivedFromColumnId), así que esa pasa a ser la que dice el aviso.
 */
async function rehomeArchived(projectId: string, ops: UndoOp[]): Promise<void> {
  const sets = ops.flatMap((op) => (op.t === "task.set" ? [op] : []));
  const archiving = new Set(sets.flatMap((op) => (op.data.archivedAt !== undefined || op.data.archivedFromColumnId !== undefined ? [op.id] : [])));
  const moved = [...new Set(sets.flatMap((op) => (op.data.columnId !== undefined && !archiving.has(op.id) ? [op.id] : [])))];
  if (!moved.length) return;
  const archived = await db.$queryRaw<{ id: string }[]>`
    SELECT "id" FROM "Task" WHERE "id" = ANY(${moved}::text[]) AND "projectId" = ${projectId} AND "archivedAt" IS NOT NULL AND "archivedFromColumnId" IS DISTINCT FROM "columnId"`;
  if (!archived.length) return;
  const ids = archived.map((t) => t.id);
  await db.$transaction(async (tx) => {
    await lockTaskRows(tx, ids);
    await tx.$executeRaw`UPDATE "Task" SET "archivedFromColumnId" = "columnId" WHERE "id" = ANY(${ids}::text[]) AND "archivedAt" IS NOT NULL`;
  });
}

/** Campos que taskUpdateData acepta: las entradas antiguas pueden traer otros (p. ej. externalUrl) y se ignoran. */
const TASK_DATA_KEYS: ReadonlySet<string> = new Set<keyof TaskData>([
  "title", "description", "kindId", "color", "linkUrl", "position", "columnId", "assigneeId", "dueDate", "deliverableId",
  "archivedAt", "archivedFromColumnId", "evergreen", "evergreenEvery", "recurrence", "recurrenceDay", "contentUpdatedAt",
  "contentUpdatedById", "cost", "costPaid", "estimatedHours", "actualHours", "priority", "client", "startDate",
  "recurrenceFromId", "routineColumnId", "blockedById",
]);

export function taskUpdateData(d: TaskData): Prisma.TaskUncheckedUpdateInput {
  const out: Prisma.TaskUncheckedUpdateInput = {};
  for (const [k, v] of Object.entries(d)) {
    if (!TASK_DATA_KEYS.has(k)) continue;
    if (k === "dueDate" || k === "startDate" || k === "archivedAt" || k === "contentUpdatedAt") (out as Record<string, unknown>)[k] = date(v as string | null);
    else (out as Record<string, unknown>)[k] = v;
  }
  return out;
}

/** Tareas activas que aplicar `ops` añadiría: las que se vuelven a crear y las archivadas que se desarchivan. */
async function countReturningTasks(projectId: string, ops: UndoOp[]): Promise<number> {
  const restoreIds = new Set<string>();
  const unarchiveIds = new Set<string>();
  for (const op of ops) {
    if (op.t === "task.restore") restoreIds.add(op.snap.task.id);
    else if (op.t === "task.set" && op.data.archivedAt === null) unarchiveIds.add(op.id);
  }
  if (!restoreIds.size && !unarchiveIds.size) return 0;
  const [existing, archived] = await Promise.all([
    restoreIds.size ? db.task.count({ where: { id: { in: [...restoreIds] } } }) : 0,
    unarchiveIds.size ? db.task.count({ where: { id: { in: [...unarchiveIds] }, projectId, archivedAt: { not: null } } }) : 0,
  ]);
  return restoreIds.size - existing + archived;
}

type TaskSetOp = Extract<UndoOp, { t: "task.set" }>;
type TaskRemoveOp = Extract<UndoOp, { t: "task.remove" }>;
type TaskRestoreOp = Extract<UndoOp, { t: "task.restore" }>;

/** Operaciones de tarea que se aplican por lotes cuando van seguidas (deshacer un archivado o un movimiento de 500). */
const BATCHED: ReadonlySet<UndoOp["t"]> = new Set(["task.set", "task.remove", "task.restore"]);
/** Tamaño máximo de un lote (filas por sentencia). */
const BATCH_CHUNK = 500;
/**
 * Quita un comentario como al borrarlo a mano (deleteComment, tasks.ts): si tiene respuestas se queda su marca de borrado
 * (quitarlo del todo dejaba las respuestas sueltas, como comentarios nuevos), y si era la última respuesta de uno ya
 * borrado, la marca de ese también se va. Devuelve false si ya no existe.
 * `follow`: su autor empezó a seguir la tarea por este comentario y deja de seguirla, salvo que tenga otro motivo (otro
 * comentario suyo o una mención). Si entretanto pulsó «Dejar de seguir», su fila (`muted`) no se toca.
 */
async function removeComment(projectId: string, id: string, follow?: boolean): Promise<boolean> {
  return db.$transaction(async (tx) => {
    const found = await tx.taskComment.findFirst({ where: { id, task: { projectId } }, select: { taskId: true } });
    if (!found) return false;
    await lockTaskRows(tx, [found.taskId]);
    await tx.$queryRaw`SELECT 1 FROM "TaskComment" WHERE "id" = ${id} FOR UPDATE`;
    const c = await tx.taskComment.findUnique({ where: { id }, select: { ...COMMENT_NOTICE_SELECT, parentId: true, deletedAt: true } });
    if (!c) return false;
    if (!c.deletedAt) await setCommentNoticesText(tx, c, "");
    if (await tx.taskComment.count({ where: { parentId: id } })) {
      if (!c.deletedAt) await tx.taskComment.update({ where: { id }, data: { body: "", deletedAt: new Date() }, select: { id: true } });
      return true;
    }
    await tx.taskComment.delete({ where: { id } });
    if (c.parentId) await tx.taskComment.deleteMany({ where: { id: c.parentId, deletedAt: { not: null }, replies: { none: {} } } });
    if (follow && c.authorId) {
      const mine = { taskId: c.taskId, userId: c.authorId };
      const more = (await tx.taskComment.count({ where: { taskId: c.taskId, authorId: c.authorId, deletedAt: null } })) || (await tx.notification.count({ where: { ...mine, type: "MENTION" } }));
      if (!more) await tx.taskFollower.deleteMany({ where: { ...mine, muted: false } });
    }
    return true;
  });
}

/** Lo que commentNoticesWhere necesita de un comentario para encontrar sus avisos. */
const COMMENT_NOTICE_SELECT = { id: true, taskId: true, authorId: true, createdAt: true, body: true } as const satisfies Prisma.TaskCommentSelect;

/** Tipo SQL de cada campo restaurable, para el UPDATE … FROM (VALUES …) de los lotes (los valores viajan como texto). */
const TASK_SQL_TYPE: Record<TaskField, string> = {
  title: "text", description: "text", kindId: "text", color: "text", linkUrl: "text", position: "float8", columnId: "text", assigneeId: "text",
  dueDate: "date", deliverableId: "text", archivedAt: "timestamp", archivedFromColumnId: "text", evergreen: "boolean", evergreenEvery: "int4",
  recurrence: '"Recurrence"', recurrenceDay: "int4", contentUpdatedAt: "timestamp", contentUpdatedById: "text", cost: "numeric", costPaid: "boolean",
  estimatedHours: "numeric", actualHours: "numeric", priority: '"TaskPriority"', client: "text", startDate: "date", recurrenceFromId: "text",
  routineColumnId: "text", blockedById: "text",
};

/**
 * Un valor de TaskData como expresión SQL tipada. Las fechas guardadas en ISO se pasan a UTC igual que hace Prisma
 * (timestamp sin zona en UTC; las de solo día, su fecha en UTC).
 */
function taskValueSql(field: TaskField, value: unknown): Prisma.Sql {
  const text = value === null || value === undefined ? null : String(value);
  const type = TASK_SQL_TYPE[field];
  if (type === "timestamp") return Prisma.sql`((${text}::text)::timestamptz AT TIME ZONE 'UTC')`;
  if (type === "date") return Prisma.sql`(((${text}::text)::timestamptz AT TIME ZONE 'UTC')::date)`;
  return Prisma.sql`(${text}::text)::${Prisma.raw(type)}`;
}

/**
 * Parte una racha de operaciones en lotes aplicables de una vez: sin repetir tarea dentro de un lote (la segunda
 * operación sobre la misma tarea depende de la primera) y como mucho BATCH_CHUNK. Las que `alone` marca se aplican
 * solas, en su sitio: el orden de la racha se respeta siempre.
 */
function batchesOf<T extends UndoOp>(run: T[], idOf: (op: T) => string, alone: (op: T) => boolean): T[][] {
  const out: T[][] = [];
  let cur: T[] = [];
  let ids = new Set<string>();
  const flush = () => {
    if (cur.length) out.push(cur);
    cur = [];
    ids = new Set();
  };
  for (const op of run) {
    if (alone(op)) {
      flush();
      out.push([op]);
      continue;
    }
    if (ids.has(idOf(op)) || cur.length >= BATCH_CHUNK) flush();
    cur.push(op);
    ids.add(idOf(op));
  }
  flush();
  return out;
}

/**
 * ¿El fallo es de la base en ese momento (corte, interbloqueo, transacción caducada) y no de lo que guardó la entrada? Entonces
 * se puede repetir: contarlo como «ya no existe» tiraba la entrada y con ella, por ejemplo, la tarea borrada.
 */
function passing(err: unknown): boolean {
  if (err instanceof AppError || err instanceof TypeError) return false;
  return isConnectionError(err) || ["P2024", "P2028", "P2034"].includes(String((err as { code?: unknown }).code));
}

/** Por qué algo no ha vuelto, para decirlo en el aviso (undoneText); sin motivo propio, «parte ya no existía». */
export type UndoMiss = "columnInUse" | "columnLimit" | "labelLimit" | "noAccess" | "block";
/**
 * `partial`: de lo no aplicado, cuánto era solo una parte de una operación que sí se aplicó (su columna, su tipo…).
 * `gone`: las tareas que había que devolver a como estaban y ya no existen.
 */
export interface UndoReport { why: Set<UndoMiss>; partial: number; gone: Set<string> }

/**
 * Aplica las operaciones inversas (de la última a la primera). Lo que ya no existe se salta;
 * devuelve cuántas operaciones (o partes: el tipo, el entregable, una etiqueta…) no se pudieron aplicar. Con `keepFiles` no borra los ficheros de los
 * adjuntos que quita: la entrada contraria (rehacer/deshacer) los retiene y los libera al descartarse.
 *
 * Las rachas de operaciones de tarea del mismo tipo (task.set, task.remove, task.restore) se aplican por lotes, con
 * unas pocas consultas en vez de ~5 por tarjeta, y el mismo resultado que una a una (lo comprueba tests/db/undo-batch):
 * mismas comprobaciones (tarea en el proyecto, columna, tipo, entregable, responsable, etiquetas), `updatedAt`,
 * ficheros y caché de adjuntos. Lo que depende del orden dentro de la racha (un bloqueo que vuelve, que se comprueba
 * contra el estado de ese momento por los ciclos, y la tarea de origen de una recurrente, que es única) se aplica solo,
 * en su sitio. Si un lote falla (p. ej. una clave foránea que desapareció entretanto) no deja nada a medias: se repite
 * una a una. `batch: false` fuerza el camino de una en una (pruebas).
 */
export async function applyUndo(projectId: string, ops: UndoOp[], opts: { keepFiles?: boolean; batch?: boolean; report?: UndoReport } = {}): Promise<number> {
  let skipped = 0;
  const report = opts.report ?? { why: new Set<UndoMiss>(), partial: 0, gone: new Set<string>() };
  /** Una parte de una operación que se aplica no vuelve: se cuenta (el aviso lo dice), con su motivo si lo tiene. */
  const lost = (why?: UndoMiss): number => {
    report.partial++;
    if (why) report.why.add(why);
    return 1;
  };
  // Deshacer la creación de columnas que ya tienen tarjetas: se quedan, y las de al lado tampoco se recolocan (su hueco ya
  // no se cierra; antes volvían a su posición y la que se quedaba saltaba de sitio).
  const made = ops.flatMap((op) => (op.t === "column.remove" ? [op.id] : []));
  if (made.length && ops.every((op) => op.t === "column.remove" || (op.t === "column.set" && Object.keys(op.data).join() === "position"))) {
    const used = await db.task.findMany({ where: { columnId: { in: made }, archivedAt: null }, distinct: ["columnId"], select: { columnId: true } });
    if (used.length === made.length) {
      report.why.add("columnInUse");
      return ops.length;
    }
  }
  // Tope de tareas activas: si deshacer/rehacer va a crear (o desarchivar) tareas y no caben, falla entero
  // antes de tocar nada (la entrada se conserva, ver applyLast).
  const returning = await countReturningTasks(projectId, ops);
  if (returning) await assertTaskCapacity(db, projectId, returning);
  const filesToRemove: string[] = [];
  const releaseFiles: string[] = [];
  // Tareas que vuelven a una posición guardada: al terminar se comprueba que no coincidan con otra (ver resolvePositionTies).
  const placed: string[] = [];
  // Columnas que vuelven a una posición guardada (recreadas o recolocadas): lo mismo, con resolveColumnPositionTies.
  const placedColumns: string[] = [];
  const columnIds = new Set((await db.column.findMany({ where: { projectId }, select: { id: true } })).map((c) => c.id));
  const firstColumn = async () => (await db.column.findFirst({ where: { projectId }, orderBy: COLUMN_ORDER, select: { id: true } }))?.id;
  /** Una columna borrada entretanto: la tarea va a la primera. */
  const safeColumn = async (id: string | undefined) => (id && columnIds.has(id) ? id : await firstColumn());
  // Quién puede seguir siendo responsable (activo y con acceso al proyecto) y quién existe aún (autor):
  // se leen una vez para toda la entrada, no por tarea.
  const project = await db.project.findUnique({ where: { id: projectId }, select: { isPrivate: true } });
  const existingIds = new Set((await db.user.findMany({ select: { id: true } })).map((u) => u.id));
  const assignableIds = new Set(
    (await db.user.findMany({
      where: { active: true, ...(project?.isPrivate ? { memberships: { some: { projectId } } } : { OR: [{ role: "ADMIN" }, { memberships: { some: { projectId } } }] }) },
      select: { id: true },
    })).map((u) => u.id),
  );
  const known = (id: string | null | undefined) => (id && existingIds.has(id) ? id : null);
  const assignable = (id: string | null | undefined) => (id && assignableIds.has(id) ? id : null);
  /** Los tipos que tiene el proyecto: un general desactivado en él entretanto cuenta como borrado (la tarea quedaba sin tipo a la vista). */
  const ownKinds = { OR: [{ projectId: null, hiddenIn: { none: { projectId } } }, { projectId }] } satisfies Prisma.TaskKindWhereInput;
  const existingKind = async (id: string | null | undefined) => (id && (await db.taskKind.count({ where: { id, ...ownKinds } })) ? id : null);

  // Bloqueos entre tareas que vuelven en esta misma entrada: si la bloqueada se recrea antes que la que la bloquea
  // (el orden de las operaciones no lo garantiza: la entrada de un rehacer deshecho solo trae las tareas), su bloqueo
  // espera aquí y se pone en cuanto vuelve la otra, con las mismas comprobaciones.
  const returningIds = new Set(ops.flatMap((op) => (op.t === "task.restore" ? [op.snap.task.id] : [])));
  const awaitingBlocker = new Map<string, string[]>();
  /** Lo mismo con la siguiente aparición de una repetida (recurrenceFromId): origen → siguiente. */
  const awaitingOrigin = new Map<string, string>();
  const linkOrigins = async (originIds: string[]): Promise<void> => {
    for (const originId of originIds) {
      const nextId = awaitingOrigin.get(originId);
      if (!nextId || (await db.task.count({ where: { recurrenceFromId: originId } }))) continue;
      await db.task.updateMany({ where: { id: nextId, projectId, recurrenceFromId: null }, data: { recurrenceFromId: originId } }).catch(() => undefined);
    }
  };
  const linkAwaiting = async (blockerIds: string[]): Promise<void> => {
    for (const blockerId of blockerIds) {
      const waiting = awaitingBlocker.get(blockerId);
      if (!waiting) continue;
      awaitingBlocker.delete(blockerId);
      for (const id of waiting) {
        try {
          await db.$transaction(async (tx) => {
            await lockBlocking(tx, projectId);
            if (!(await blockProblem(id, blockerId, projectId, tx))) await tx.task.updateMany({ where: { id, projectId, blockedById: null }, data: { blockedById: blockerId } });
          });
        } catch (err) {
          console.error("[undo] bloqueo pendiente", err);
        }
      }
    }
  };
  /** Una operación posterior fija el bloqueo de la tarea: ya no espera a nadie. */
  const blockSettled = (id: string): void => {
    for (const [blockerId, waiting] of awaitingBlocker) {
      const rest = waiting.filter((x) => x !== id);
      if (rest.length) awaitingBlocker.set(blockerId, rest);
      else awaitingBlocker.delete(blockerId);
    }
  };

  /**
   * Etiquetas que no vuelven porque entretanto se creó otra igual salvo, como mucho, en mayúsculas (ver label.restore): las
   * tareas de esta entrada que las llevaban se quedan con esa, una sola vez cada una.
   */
  const labelTwins = new Map<string, string>();
  const currentLabels = (ids: string[]) => (labelTwins.size ? [...new Set(ids.map((id) => labelTwins.get(id) ?? id))] : ids);

  /** Una operación suelta; devuelve 1 si no se pudo aplicar. Si la base falla (corte, interbloqueo…), lanza: no es que ya no exista. */
  const applyOne = async (op: UndoOp): Promise<number> => {
    let miss = 0;
    try {
      switch (op.t) {
        case "task.set": {
          const exists = await db.task.count({ where: { id: op.id, projectId } });
          // Un enlace que devolver a una tarea que ya no está no es una parte perdida: no había nada que deshacer en ella.
          if (!exists) { if (!op.relink) { miss++; report.gone.add(op.id); } break; }
          if (op.relink) {
            // La siguiente aparición vuelve a colgar de la tarea que vuelve: solo si sigue sin origen y ninguna otra es ya
            // la siguiente de esa tarea (recurrenceFromId es único).
            const fromId = op.data.recurrenceFromId;
            if (fromId) {
              const free = (await db.task.count({ where: { id: fromId, projectId } })) && !(await db.task.count({ where: { recurrenceFromId: fromId } }));
              if (free) await db.task.updateMany({ where: { id: op.id, projectId, recurrenceFromId: null }, data: { recurrenceFromId: fromId } }).catch(() => undefined);
              break;
            }
            // Solo si sigue sin bloqueo (no pisa uno puesto después) y la que bloqueaba está en el proyecto sin cerrar un ciclo.
            const blockerId = op.data.blockedById;
            if (blockerId) {
              await db.$transaction(async (tx) => {
                await lockBlocking(tx, projectId);
                if (!(await blockProblem(op.id, blockerId, projectId, tx))) await tx.task.updateMany({ where: { id: op.id, projectId, blockedById: null }, data: { blockedById: blockerId } });
              });
            }
            break;
          }
          const data = { ...op.data };
          if ("blockedById" in data && awaitingBlocker.size) blockSettled(op.id);
          if (data.columnId) {
            // Su columna ya no está: va a la primera, y se cuenta como parte que no se ha podido deshacer (el aviso lo dice).
            if (!columnIds.has(data.columnId)) miss += lost();
            data.columnId = await safeColumn(data.columnId);
          }
          if (data.kindId && !(await existingKind(data.kindId))) {
            delete data.kindId;
            if (!Object.keys(data).length && !op.labelIds) { miss++; break; } // solo devolvía el tipo: no hay nada que hacer
            miss += lost();
          }
          if (data.deliverableId && !(await db.deliverable.count({ where: { id: data.deliverableId } }))) { data.deliverableId = null; miss += lost(); }
          const wantedPerson = data.assigneeId;
          if (data.assigneeId) data.assigneeId = assignable(data.assigneeId);
          if (data.position !== undefined || data.columnId !== undefined) placed.push(op.id);
          const labelRows = op.labelIds ? await db.label.findMany({ where: { id: { in: currentLabels(op.labelIds) }, projectId }, select: { id: true } }) : null;
          if (labelRows && labelRows.length < new Set(currentLabels(op.labelIds!)).size) miss += lost();
          let blocked = false;
          await db.$transaction(async (tx) => {
            // El bloqueo solo vuelve si la tarea que bloqueaba sigue en el proyecto y no cierra un ciclo;
            // comprobación y escritura van juntas bajo el candado de bloqueos del proyecto.
            if (data.blockedById) {
              await lockBlocking(tx, projectId);
              if (await blockProblem(op.id, data.blockedById, projectId, tx)) { data.blockedById = null; blocked = true; }
            }
            // Etiquetas: borrar y volver a crear con la fila bloqueada (dos cambios a la vez creaban las mismas filas). Y el
            // responsable, siempre con la tarjeta ya bloqueada (ver lockAssignable).
            if (labelRows || data.assigneeId) await lockTaskRows(tx, [op.id]);
            if (data.assigneeId && !(await lockAssignable(tx, projectId, [data.assigneeId])).size) data.assigneeId = null;
            await tx.task.update({ where: { id: op.id }, data: taskUpdateData(data), select: { id: true } });
            await restoreEntered(tx, [{ id: op.id, columnId: op.data.columnId, entered: op.entered }]);
            if (labelRows) {
              await tx.taskLabel.deleteMany({ where: { taskId: op.id } });
              await tx.taskLabel.createMany({ data: labelRows.map((l) => ({ taskId: op.id, labelId: l.id })) });
            }
          });
          // Vuelve sin su responsable (ya no entra en el proyecto o se borró su cuenta) o sin su bloqueo.
          if (wantedPerson && !data.assigneeId) miss += lost("noAccess");
          if (blocked) miss += lost("block");
          break;
        }
        case "task.remove": {
          // La siguiente aparición de una repetida que ya se terminó (tiene a su vez la suya) se queda: quitarla borraba una
          // tarea terminada y, al volver a terminar la de origen, la serie salía duplicada. Solo la que nació así: rehacer un
          // borrado (o deshacer una importación) sí la quita.
          if (op.next && await db.task.count({ where: { id: op.id, projectId, recurrenceFromId: { not: null }, recurrenceNext: { isNot: null } } })) { miss++; break; }
          const atts = await db.taskAttachment.findMany({ where: { taskId: op.id }, select: { id: true } });
          const { count } = await db.$transaction(async (tx) => {
            await lockTaskRowsForDelete(tx, [op.id]);
            return tx.task.deleteMany({ where: { id: op.id, projectId } });
          });
          if (!count) miss++;
          else {
            filesToRemove.push(...atts.map((a) => a.id));
            forgetAttachments(atts.map((a) => a.id));
          }
          break;
        }
        case "task.restore": {
          const s = op.snap;
          if (await db.task.count({ where: { id: s.task.id } })) { miss++; break; }
          const t = s.task;
          // Rehacer «terminar» una repetida que entretanto terminó otra persona: su siguiente aparición ya está; otra más
          // duplicaba la serie.
          if (op.next && t.recurrenceFromId && (await db.task.count({ where: { recurrenceFromId: t.recurrenceFromId } }))) break;
          const kindId = (await existingKind(t.kindId)) ?? (await db.taskKind.findFirst({ where: ownKinds, orderBy: { position: "asc" }, select: { id: true } }))?.id;
          const columnId = await safeColumn(t.columnId);
          if (!kindId || !columnId) { miss++; break; }
          // La tarea de la que salió puede haberse borrado (clave foránea): entonces se queda sin origen. Tampoco lo
          // conserva si entretanto nació otra siguiente aparición de esa tarea (recurrenceFromId es único: el alta
          // fallaría y la tarea se perdería).
          const recurrenceFromId = t.recurrenceFromId
            && (await db.task.count({ where: { id: t.recurrenceFromId } }))
            && !(await db.task.count({ where: { recurrenceFromId: t.recurrenceFromId } }))
            ? t.recurrenceFromId
            : null;
          const deliverableId = t.deliverableId && (await db.deliverable.count({ where: { id: t.deliverableId } })) ? t.deliverableId : null;
          const labels = await db.label.findMany({ where: { id: { in: currentLabels(s.labelIds) }, projectId }, select: { id: true } });
          // Se crea sin bloqueo y se enlaza después (la que bloquea puede ser otra tarea que vuelve en esta misma entrada).
          const blockedById = t.blockedById ?? null;
          let linked = false;
          await db.$transaction(async (tx) => {
            const can = await lockAssignable(tx, projectId, [t.assigneeId]);
            if (blockedById) await lockBlocking(tx, projectId);
            await tx.task.create({
              data: {
                ...(taskUpdateData({ ...t, columnId, kindId, deliverableId, assigneeId: t.assigneeId && can.has(t.assigneeId) ? t.assigneeId : null, recurrenceFromId, blockedById: null }) as Prisma.TaskUncheckedCreateInput),
                id: t.id, projectId, title: t.title, position: t.position, createdById: known(t.createdById), createdAt: new Date(t.createdAt),
              },
            });
            await restoreEntered(tx, [{ id: t.id, columnId: t.columnId, entered: s.entered }]);
            await tx.taskLabel.createMany({ data: labels.map((l) => ({ taskId: t.id, labelId: l.id })) });
            await tx.subtask.createMany({ data: s.subtasks });
            await tx.taskComment.createMany({ data: s.comments.map((c) => ({ ...c, authorId: known(c.authorId), createdAt: new Date(c.createdAt), editedAt: date(c.editedAt), deletedAt: date(c.deletedAt) })) });
            await tx.taskAttachment.createMany({ data: s.attachments.map((a) => ({ ...a, createdById: known(a.createdById), createdAt: new Date(a.createdAt) })) });
            await tx.taskLink.createMany({ data: s.links.map((l) => ({ ...l, kind: l.kind as Prisma.TaskLinkCreateManyInput["kind"], createdById: known(l.createdById), createdAt: new Date(l.createdAt) })) });
            await tx.releaseTask.updateMany({ where: { id: { in: s.releaseTaskIds } }, data: { taskId: t.id } });
            await restoreAround(tx, [s], existingIds);
            if (blockedById && !(await blockProblem(t.id, blockedById, projectId, tx))) {
              await tx.task.update({ where: { id: t.id }, data: { blockedById }, select: { id: true } });
              linked = true;
            }
          });
          if (!columnIds.has(t.columnId)) miss += lost(); // vuelve en la primera columna: se cuenta, como en task.set
          placed.push(t.id);
          // La tarea de origen de una repetida, si vuelve después en esta misma entrada: se enlaza entonces.
          if (t.recurrenceFromId && !recurrenceFromId && returningIds.has(t.recurrenceFromId)) awaitingOrigin.set(t.recurrenceFromId, t.id);
          if (awaitingOrigin.size) await linkOrigins([t.id]);
          if (blockedById && !linked && returningIds.has(blockedById)) awaitingBlocker.set(blockedById, [...(awaitingBlocker.get(blockedById) ?? []), t.id]);
          if (awaitingBlocker.size) await linkAwaiting([t.id]);
          break;
        }
        case "subtask.set": {
          const { count } = await db.subtask.updateMany({ where: { id: op.id, task: { projectId } }, data: op.data });
          if (!count) miss++;
          break;
        }
        case "subtask.remove": {
          const { count } = await db.subtask.deleteMany({ where: { id: op.id, task: { projectId } } });
          if (!count) miss++;
          break;
        }
        case "subtask.restore": {
          if (!(await db.task.count({ where: { id: op.row.taskId, projectId } })) || (await db.subtask.count({ where: { id: op.row.id } }))) { miss++; break; }
          await db.subtask.create({ data: op.row });
          break;
        }
        // Como deleteComment: al quitar o vaciar un comentario se vacía el extracto de los avisos que creó (si no,
        // seguirían mostrando su texto), y al devolverlo vuelven a mostrarlo. Se buscan por commentId (sin clave ajena:
        // sobrevive al borrado) y, los antiguos sin él, por la heurística de commentNoticesWhere (con extracto vacío
        // cuando ya se vaciaron).
        case "comment.remove": {
          if (!(await removeComment(projectId, op.id, op.follow))) miss++;
          break;
        }
        case "comment.restore": {
          const r = op.row;
          if (!(await db.task.count({ where: { id: r.taskId, projectId } })) || (await db.taskComment.count({ where: { id: r.id } }))) { miss++; break; }
          const author = r.authorId && (await db.user.count({ where: { id: r.authorId } })) ? r.authorId : null;
          const parentId = r.parentId && (await db.taskComment.count({ where: { id: r.parentId } })) ? r.parentId : null;
          await db.taskComment.create({ data: { ...r, parentId, authorId: author, createdAt: new Date(r.createdAt), editedAt: date(r.editedAt), deletedAt: date(r.deletedAt) } });
          if (!r.deletedAt) await setCommentNoticesText(db, { ...r, createdAt: new Date(r.createdAt), body: "" }, excerpt(r.body));
          if (op.follow && author) await db.taskFollower.createMany({ data: { taskId: r.taskId, userId: author }, skipDuplicates: true });
          break;
        }
        case "comment.undelete": {
          const c = await db.taskComment.findFirst({ where: { id: op.id, deletedAt: { not: null }, task: { projectId } }, select: COMMENT_NOTICE_SELECT });
          const { count } = await db.taskComment.updateMany({ where: { id: op.id, deletedAt: { not: null }, task: { projectId } }, data: { body: op.body, deletedAt: null } });
          if (!count) miss++;
          else if (c) await setCommentNoticesText(db, { ...c, body: "" }, excerpt(op.body));
          break;
        }
        case "comment.softdelete": {
          const c = await db.taskComment.findFirst({ where: { id: op.id, deletedAt: null, task: { projectId } }, select: COMMENT_NOTICE_SELECT });
          const { count } = await db.taskComment.updateMany({ where: { id: op.id, deletedAt: null, task: { projectId } }, data: { body: "", deletedAt: new Date() } });
          if (!count) miss++;
          else if (c) await setCommentNoticesText(db, c, "");
          break;
        }
        case "comment.set": {
          const c = await db.taskComment.findFirst({ where: { id: op.id, deletedAt: null, task: { projectId } }, select: COMMENT_NOTICE_SELECT });
          const { count } = await db.taskComment.updateMany({ where: { id: op.id, deletedAt: null, task: { projectId } }, data: { body: op.body, editedAt: date(op.editedAt) } });
          if (!count) miss++;
          // Los avisos del comentario vuelven a mostrar el texto que queda (si no, al borrarlo seguirían con el deshecho).
          else if (c) await setCommentNoticesText(db, c, excerpt(op.body));
          break;
        }
        case "attachment.remove": {
          const { count } = await db.taskAttachment.deleteMany({ where: { id: op.id, task: { projectId } } });
          if (!count) miss++;
          else {
            filesToRemove.push(op.id);
            forgetAttachments([op.id]);
          }
          break;
        }
        case "attachment.restore": {
          // Deshacer un borrado recrea lo que existía hace nada: no se comprueba la cuota de almacenamiento (igual que
          // task.restore y el «Cancelar» de tasks.ts). Puede dejar el proyecto algo por encima; se libera desde sus ajustes.
          const r = op.row;
          if (!(await db.task.count({ where: { id: r.taskId, projectId } })) || (await db.taskAttachment.count({ where: { id: r.id } }))) { miss++; break; }
          const creator = r.createdById && (await db.user.count({ where: { id: r.createdById } })) ? r.createdById : null;
          await db.taskAttachment.create({ data: { ...r, createdById: creator, createdAt: new Date(r.createdAt) } });
          break;
        }
        case "link.remove": {
          const { count } = await db.taskLink.deleteMany({ where: { id: op.id, task: { projectId } } });
          if (!count) miss++;
          break;
        }
        case "link.restore": {
          const r = op.row;
          if (!(await db.task.count({ where: { id: r.taskId, projectId } })) || (await db.taskLink.count({ where: { id: r.id } }))) { miss++; break; }
          const creator = r.createdById && (await db.user.count({ where: { id: r.createdById } })) ? r.createdById : null;
          await db.taskLink.create({ data: { ...r, kind: r.kind as Prisma.TaskLinkCreateInput["kind"], createdById: creator, createdAt: new Date(r.createdAt) } });
          break;
        }
        case "column.set": {
          // Un rol único (siguiente salto, en producción) solo lo tiene una columna: si otra lo conserva ahora,
          // se le quita antes; la operación de esa columna en la misma entrada le devuelve el suyo.
          const uniqueRole = op.data.role && isUniqueColumnRole(op.data.role) ? (op.data.role as "NEXT_RELEASE" | "IN_PRODUCTION") : null;
          // La persona de una columna «Asignación a persona» puede haberse borrado entretanto: la columna vuelve sin ella.
          // Un rol retirado (Agenda, Entrega al cliente) que guardó la entrada vuelve como «Sin rol».
          const withRole = op.data.role ? { ...op.data, role: liveColumnRole(op.data.role as ColumnRoleValue) } : op.data;
          const withPerson = withRole.assigneeId ? { ...withRole, assigneeId: known(withRole.assigneeId) } : withRole;
          // El tipo por defecto puede haberse borrado entretanto: la columna vuelve sin él.
          const data = withPerson.defaultKindId ? { ...withPerson, defaultKindId: await existingKind(withPerson.defaultKindId) } : withPerson;
          const [{ count }] = (await db.$transaction([
            ...(data.name !== undefined ? [touchProject(db, projectId)] : []),
            db.column.updateMany({ where: uniqueRole ? { projectId, role: uniqueRole, id: { not: op.id } } : { id: "" }, data: { role: "NONE" } }),
            db.column.updateMany({ where: { id: op.id, projectId }, data: data as Prisma.ColumnUncheckedUpdateManyInput }),
          ])).slice(-1) as [{ count: number }];
          if (count && op.entered?.length) await db.$transaction((tx) => restoreEntered(tx, op.entered!.map(({ id, ...entered }) => ({ id, columnId: op.id, entered }))));
          if (!count) miss++;
          else if (op.data.role === "BUDGET") await ensureCostField(projectId);
          else if (op.costOff) await dropCostField(projectId);
          if (count && op.data.position !== undefined) placedColumns.push(op.id);
          // «Compartir fuera»: si la columna deja de serlo (otro rol, «Asignación a persona»), su enlace se revoca; si un
          // rehacer o otro deshacer la vuelve a hacer «Compartir fuera», sale «Generar web» y el enlace es otro.
          if (count && (op.data.role !== undefined || op.data.assigneeId !== undefined || op.data.assignDueDays !== undefined)) await revokeUnsharedLinks(db, projectId);
          break;
        }
        case "column.remove": {
          // Con el bloqueo de las columnas del proyecto (el de crear y borrar columnas) y todo comprobado dentro: deshacer
          // la creación de una columna mientras alguien borra otra no deja el proyecto sin columnas.
          const moved = await db.$transaction(async (tx) => {
            await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${columnsLockName(projectId)}))`;
            if (await tx.task.count({ where: { columnId: op.id, archivedAt: null } })) { report.why.add("columnInUse"); return null; }
            const other = await tx.column.findFirst({ where: { projectId, id: { not: op.id } }, orderBy: COLUMN_ORDER, select: { id: true } });
            if (!other) return null;
            await lockColumnTaskRows(tx, op.id);
            const ids = (await tx.task.findMany({ where: { columnId: op.id }, select: { id: true } })).map((r) => r.id);
            await tx.task.updateMany({ where: { columnId: op.id }, data: { columnId: other.id } });
            await tx.column.deleteMany({ where: { id: op.id, projectId } });
            return ids;
          });
          if (!moved) { miss++; break; }
          placed.push(...moved);
          columnIds.delete(op.id);
          break;
        }
        case "column.restore": {
          if (await db.column.count({ where: { id: op.row.id } })) { miss++; break; }
          // El destino de rutinas puede haberse borrado entre tanto: entonces la columna vuelve sin él.
          const routineTargetColumnId = op.row.routineTargetColumnId && (await db.column.count({ where: { id: op.row.routineTargetColumnId, projectId } })) ? op.row.routineTargetColumnId : null;
          const defaultKindId = await existingKind(op.row.defaultKindId);
          // Con el candado de columnas del proyecto, como al crearlas: como mucho 30, y un rol único (siguiente salto, en
          // producción) que entretanto se dio a otra columna se queda en esa (la que vuelve lo hace «Sin rol»; si no, el
          // índice único hacía fallar la restauración y la columna no volvía).
          const created = await db.$transaction(async (tx) => {
            await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${columnsLockName(projectId)}))`;
            if ((await tx.column.count({ where: { projectId } })) >= 30) { report.why.add("columnLimit"); return false; }
            let role = liveColumnRole(op.row.role as ColumnRoleValue);
            if (isUniqueColumnRole(role) && (await tx.column.count({ where: { projectId, role } }))) role = "NONE";
            await tx.column.create({ data: { ...op.row, routineTargetColumnId, projectId, role, assigneeId: known(op.row.assigneeId), defaultKindId } });
            return true;
          });
          if (!created) { miss++; break; }
          if (op.row.role === "BUDGET") await ensureCostField(projectId);
          columnIds.add(op.row.id);
          placedColumns.push(op.row.id);
          break;
        }
        case "label.remove":
          // Solo si ya no la usa ninguna tarea; si alguien la ha puesto en otra, se queda (no cuenta como fallo).
          await db.label.deleteMany({ where: { id: op.id, projectId, tasks: { none: {} } } });
          break;
        case "label.restore": {
          // Bajo el bloqueo del proyecto, como al crear etiquetas (assertLabelCapacity): si sigue existiendo (otra persona
          // la usó y por eso deshacer no la borró), no hay nada que hacer y no es un fallo. Tampoco si entretanto se creó
          // otra con el mismo nombre, aunque cambie en mayúsculas: las tareas que la llevaban se quedan con esa. Si el
          // proyecto ya tiene el máximo de etiquetas, no vuelve y se quedan sin ella (cuenta como parte no aplicada).
          const done = await db.$transaction(async (tx) => {
            await lockProject(tx, projectId);
            const now = await tx.label.findMany({ where: { projectId }, orderBy: { name: "asc" }, select: { id: true, name: true } });
            if (now.some((l) => l.id === op.row.id)) return true;
            const twin = now.find((l) => labelKey(l.name) === labelKey(op.row.name));
            if (twin) { labelTwins.set(op.row.id, twin.id); return true; }
            if (now.length >= MAX_LABELS_PER_PROJECT) { report.why.add("labelLimit"); return false; }
            const { count } = await tx.label.createMany({ data: [{ ...op.row, projectId }], skipDuplicates: true });
            return count > 0;
          });
          if (!done) miss++;
          break;
        }
        case "release.remove": {
          const atts = await db.releaseAttachment.findMany({ where: { releaseId: op.id }, select: { id: true } });
          const { count } = await db.release.deleteMany({ where: { id: op.id, projectId } });
          if (!count) miss++;
          else releaseFiles.push(...atts.map((a) => a.id));
          break;
        }
        case "release.restore": {
          const r = op.row;
          // Su número ya lo tiene otra release (desplegada entretanto por otra persona): no vuelve.
          const done = await db.$transaction(async (tx) => {
            await lockProject(tx, projectId);
            if (await tx.release.count({ where: { id: r.id } })) return false;
            if (!(await releaseNumberFree(tx, projectId, r.number))) return false;
            const alive = new Set((await tx.task.findMany({ where: { id: { in: r.tasks.flatMap((x) => (x.taskId ? [x.taskId] : [])) }, projectId }, select: { id: true } })).map((x) => x.id));
            await tx.release.create({
              data: {
                id: r.id, projectId, number: r.number, title: r.title, content: r.content, createdById: known(r.createdById), deployedAt: new Date(r.deployedAt),
                tasks: { createMany: { data: r.tasks.map((x) => ({ id: x.id, taskId: x.taskId && alive.has(x.taskId) ? x.taskId : null, title: x.title, kindName: x.kindName })) } },
                attachments: { createMany: { data: r.attachments.map((a) => ({ ...a, createdAt: new Date(a.createdAt) })) } },
              },
            });
            return true;
          });
          if (!done) miss++;
          break;
        }
      }
    } catch (err) {
      if (passing(err)) throw err;
      console.error("[undo]", op.t, err);
      return 1;
    }
    return miss;
  };
  const oneByOne = async (run: UndoOp[]): Promise<number> => {
    let s = 0;
    for (const op of run) s += await applyOne(op);
    return s;
  };

  /** Lote de task.set de tareas distintas: las comprobaciones de applyOne, leídas de una vez; un UPDATE por juego de campos. */
  const setTasks = async (run: TaskSetOp[]): Promise<number> => {
    let s = 0;
    const kindIds = [...new Set(run.flatMap((op) => (op.data.kindId ? [op.data.kindId] : [])))];
    const deliverableIds = [...new Set(run.flatMap((op) => (op.data.deliverableId ? [op.data.deliverableId] : [])))];
    const labelIds = [...new Set(run.flatMap((op) => currentLabels(op.labelIds ?? [])))];
    const [present, kinds, deliverables, labels] = await Promise.all([
      db.task.findMany({ where: { id: { in: run.map((op) => op.id) }, projectId }, select: { id: true } }),
      kindIds.length ? db.taskKind.findMany({ where: { id: { in: kindIds }, ...ownKinds }, select: { id: true } }) : [],
      deliverableIds.length ? db.deliverable.findMany({ where: { id: { in: deliverableIds } }, select: { id: true } }) : [],
      labelIds.length ? db.label.findMany({ where: { id: { in: labelIds }, projectId }, select: { id: true } }) : [],
    ]);
    const presentIds = new Set(present.map((t) => t.id));
    const kindOk = new Set(kinds.map((k) => k.id));
    const deliverableOk = new Set(deliverables.map((d) => d.id));
    const labelOk = new Set(labels.map((l) => l.id));
    let first: Promise<string | undefined> | null = null;
    // Por juego de campos (los que quedan tras las comprobaciones) y si lleva etiquetas: cada grupo, una sentencia.
    const groups = new Map<string, { keys: TaskField[]; withLabels: boolean; rows: { op: TaskSetOp; data: TaskData; labelIds: string[]; person: string | null; gone: number }[] }>();
    for (const op of run) {
      if (!presentIds.has(op.id)) { s++; report.gone.add(op.id); continue; }
      const data = { ...op.data };
      if ("blockedById" in data && awaitingBlocker.size) blockSettled(op.id);
      let gone = 0; // las partes que no vuelven cuentan como no deshechas, como en applyOne
      if (data.columnId && !columnIds.has(data.columnId)) { data.columnId = await (first ??= firstColumn()); gone++; }
      if (data.kindId && !kindOk.has(data.kindId)) { delete data.kindId; gone++; }
      if (data.deliverableId && !deliverableOk.has(data.deliverableId)) { data.deliverableId = null; gone++; }
      const person = data.assigneeId ?? null;
      if (data.assigneeId) data.assigneeId = assignable(data.assigneeId);
      if (data.position !== undefined || data.columnId !== undefined) placed.push(op.id);
      const keys = (Object.keys(data) as TaskField[]).filter((k) => TASK_DATA_KEYS.has(k) && data[k] !== undefined).sort();
      const key = `${keys.join(",")}|${op.labelIds ? "L" : ""}`;
      const g = groups.get(key) ?? { keys, withLabels: !!op.labelIds, rows: [] };
      const wanted = [...new Set(currentLabels(op.labelIds ?? []))];
      const back = wanted.filter((id) => labelOk.has(id));
      if (back.length < wanted.length) gone++;
      g.rows.push({ op, data, labelIds: back, person, gone });
      groups.set(key, g);
    }
    const now = new Date();
    for (const g of groups.values()) {
      // Sin campos que escribir (todo filtrado), una a una: es lo que hace task.update con datos vacíos.
      if (!g.keys.length) { s += await oneByOne(g.rows.map((r) => r.op)); continue; }
      try {
        const count = await db.$transaction(async (tx) => {
          // En orden de id antes del UPDATE … FROM (VALUES …), que las bloquearía en el orden en que recorre la tabla:
          // otra persona moviendo o archivando esas mismas tarjetas en bloque (también en orden de id) espera en vez de
          // cruzarse (40P01). Después, sus responsables (lockAssignable); ningún otro candado (ni de proyecto ni de columna).
          await lockTaskRows(tx, g.rows.map((r) => r.op.id));
          const can = await lockAssignable(tx, projectId, g.rows.map((r) => r.data.assigneeId));
          for (const r of g.rows) if (r.data.assigneeId && !can.has(r.data.assigneeId)) r.data.assigneeId = null;
          const cols = Prisma.raw(g.keys.map((k) => `"${k}"`).join(", "));
          const sets = Prisma.raw(g.keys.map((k) => `"${k}" = v."${k}"`).join(", "));
          const values = Prisma.join(g.rows.map((r) => Prisma.sql`(${r.op.id}::text, ${Prisma.join(g.keys.map((k) => taskValueSql(k, r.data[k])))})`));
          const n = await tx.$executeRaw`UPDATE "Task" AS t SET ${sets}, "updatedAt" = ${now} FROM (VALUES ${values}) AS v("id", ${cols}) WHERE t."id" = v."id"`;
          await restoreEntered(tx, g.rows.map((r) => ({ id: r.op.id, columnId: r.op.data.columnId, entered: r.op.entered })));
          if (g.withLabels) {
            await tx.taskLabel.deleteMany({ where: { taskId: { in: g.rows.map((r) => r.op.id) } } });
            await tx.taskLabel.createMany({ data: g.rows.flatMap((r) => r.labelIds.map((labelId) => ({ taskId: r.op.id, labelId }))) });
          }
          return n;
        });
        // Una tarea borrada justo entre la comprobación y el UPDATE: como el P2025 de task.update, cuenta como no aplicada.
        s += g.rows.length - count;
        for (const r of g.rows) {
          for (let i = 0; i < r.gone; i++) s += lost();
          if (r.person && !r.data.assigneeId) s += lost("noAccess");
        }
      } catch (err) {
        console.error("[undo] lote task.set: se repite una a una", err);
        s += await oneByOne(g.rows.map((r) => r.op));
      }
    }
    return s;
  };

  /** Lote de task.remove: un DELETE … RETURNING; ficheros y caché, solo de las que de verdad se borran. */
  const removeTasks = async (run: TaskRemoveOp[]): Promise<number> => {
    try {
      // Las apariciones de una repetida que ya se terminaron se quedan (ver applyOne).
      const kept = new Set((await db.task.findMany({ where: { id: { in: run.flatMap((op) => (op.next ? [op.id] : [])) }, projectId, recurrenceFromId: { not: null }, recurrenceNext: { isNot: null } }, select: { id: true } })).map((t) => t.id));
      const ids = run.map((op) => op.id).filter((id) => !kept.has(id));
      const atts = await db.taskAttachment.findMany({ where: { taskId: { in: ids } }, select: { id: true, taskId: true } });
      const deleted = new Set(
        await db.$transaction(async (tx) => {
          // Como en setTasks: filas en orden de id antes del DELETE … ANY (que las bloquea en el orden en que las encuentra),
          // y ya con FOR UPDATE, el bloqueo del DELETE (ver lockTaskRowsForDelete).
          await lockTaskRowsForDelete(tx, ids);
          return (await tx.$queryRaw<{ id: string }[]>`DELETE FROM "Task" WHERE "id" = ANY(${ids}::text[]) AND "projectId" = ${projectId} RETURNING "id"`).map((r) => r.id);
        }),
      );
      const gone = atts.filter((a) => deleted.has(a.taskId)).map((a) => a.id);
      filesToRemove.push(...gone);
      forgetAttachments(gone);
      return run.length - deleted.size;
    } catch (err) {
      console.error("[undo] lote task.remove: se repite una a una", err);
      return oneByOne(run);
    }
  };

  /** Lote de task.restore (sin bloqueo ni tarea de origen): las comprobaciones de applyOne, leídas de una vez, y un createMany por tabla. */
  const restoreTasks = async (run: TaskRestoreOp[]): Promise<number> => {
    let s = 0;
    const snaps = run.map((op) => op.snap);
    const deliverableIds = [...new Set(snaps.flatMap((x) => (x.task.deliverableId ? [x.task.deliverableId] : [])))];
    const [existing, kinds, deliverables, labels] = await Promise.all([
      db.task.findMany({ where: { id: { in: snaps.map((x) => x.task.id) } }, select: { id: true } }),
      db.taskKind.findMany({ where: { id: { in: [...new Set(snaps.map((x) => x.task.kindId))] }, ...ownKinds }, select: { id: true } }),
      deliverableIds.length ? db.deliverable.findMany({ where: { id: { in: deliverableIds } }, select: { id: true } }) : [],
      db.label.findMany({ where: { id: { in: [...new Set(snaps.flatMap((x) => currentLabels(x.labelIds)))] }, projectId }, select: { id: true } }),
    ]);
    const exists = new Set(existing.map((t) => t.id));
    const kindOk = new Set(kinds.map((k) => k.id));
    const deliverableOk = new Set(deliverables.map((d) => d.id));
    const labelOk = new Set(labels.map((l) => l.id));
    let fallbackKind: Promise<string | undefined> | null = null;
    let first: Promise<string | undefined> | null = null;
    const rows: { op: TaskRestoreOp; data: Prisma.TaskCreateManyInput }[] = [];
    for (const op of run) {
      const t = op.snap.task;
      if (exists.has(t.id)) { s++; continue; }
      const kindId = kindOk.has(t.kindId)
        ? t.kindId
        : await (fallbackKind ??= db.taskKind.findFirst({ where: ownKinds, orderBy: { position: "asc" }, select: { id: true } }).then((k) => k?.id));
      const columnId = t.columnId && columnIds.has(t.columnId) ? t.columnId : await (first ??= firstColumn());
      if (!kindId || !columnId) { s++; continue; }
      const deliverableId = t.deliverableId && deliverableOk.has(t.deliverableId) ? t.deliverableId : null;
      rows.push({
        op,
        data: {
          ...(taskUpdateData({ ...t, columnId, kindId, deliverableId, assigneeId: assignable(t.assigneeId), recurrenceFromId: null, blockedById: null }) as Prisma.TaskCreateManyInput),
          id: t.id, projectId, title: t.title, position: t.position, createdById: known(t.createdById), createdAt: new Date(t.createdAt),
        },
      });
    }
    if (!rows.length) return s;
    const ok = rows.map((r) => r.op.snap);
    try {
      await db.$transaction(async (tx) => {
        const can = await lockAssignable(tx, projectId, rows.map((r) => r.data.assigneeId));
        await tx.task.createMany({ data: rows.map((r) => ({ ...r.data, assigneeId: r.data.assigneeId && can.has(r.data.assigneeId) ? r.data.assigneeId : null })) });
        await restoreEntered(tx, ok.map((x) => ({ id: x.task.id, columnId: x.task.columnId, entered: x.entered })));
        await tx.taskLabel.createMany({ data: ok.flatMap((x) => currentLabels(x.labelIds).filter((id) => labelOk.has(id)).map((labelId) => ({ taskId: x.task.id, labelId }))) });
        await tx.subtask.createMany({ data: ok.flatMap((x) => x.subtasks) });
        await tx.taskComment.createMany({ data: ok.flatMap((x) => x.comments.map((c) => ({ ...c, authorId: known(c.authorId), createdAt: new Date(c.createdAt), editedAt: date(c.editedAt), deletedAt: date(c.deletedAt) }))) });
        await tx.taskAttachment.createMany({ data: ok.flatMap((x) => x.attachments.map((a) => ({ ...a, createdById: known(a.createdById), createdAt: new Date(a.createdAt) }))) });
        await tx.taskLink.createMany({ data: ok.flatMap((x) => x.links.map((l) => ({ ...l, kind: l.kind as Prisma.TaskLinkCreateManyInput["kind"], createdById: known(l.createdById), createdAt: new Date(l.createdAt) }))) });
        await restoreAround(tx, ok, existingIds);
        for (const x of ok) if (x.releaseTaskIds.length) await tx.releaseTask.updateMany({ where: { id: { in: x.releaseTaskIds } }, data: { taskId: x.task.id } });
      });
      for (const x of ok) if (!columnIds.has(x.task.columnId)) s += lost(); // como en applyOne
      placed.push(...ok.map((x) => x.task.id));
      if (awaitingBlocker.size) await linkAwaiting(ok.map((x) => x.task.id));
      if (awaitingOrigin.size) await linkOrigins(ok.map((x) => x.task.id));
    } catch (err) {
      console.error("[undo] lote task.restore: se repite una a una", err);
      s += await oneByOne(rows.map((r) => r.op));
    }
    return s;
  };

  const seq = [...ops].reverse();
  for (let i = 0; i < seq.length; ) {
    const op = seq[i]!;
    let j = i + 1;
    if (opts.batch !== false && BATCHED.has(op.t)) while (j < seq.length && seq[j]!.t === op.t) j++;
    const run = seq.slice(i, j);
    i = j;
    if (run.length < 2) {
      skipped += await applyOne(op);
      continue;
    }
    if (op.t === "task.set") {
      // Un bloqueo que vuelve se comprueba contra el estado de ese momento (ciclos) y la tarea de origen es única: solas.
      for (const b of batchesOf(run as TaskSetOp[], (o) => o.id, (o) => !!o.data.blockedById || "recurrenceFromId" in o.data)) {
        skipped += b.length > 1 ? await setTasks(b) : await applyOne(b[0]!);
      }
    } else if (op.t === "task.remove") {
      for (const b of batchesOf(run as TaskRemoveOp[], (o) => o.id, () => false)) skipped += b.length > 1 ? await removeTasks(b) : await applyOne(b[0]!);
    } else {
      for (const b of batchesOf(run as TaskRestoreOp[], (o) => o.snap.task.id, (o) => !!o.snap.task.blockedById || !!o.snap.task.recurrenceFromId)) {
        skipped += b.length > 1 ? await restoreTasks(b) : await applyOne(b[0]!);
      }
    }
  }
  await rehomeArchived(projectId, ops);
  await clearStrayEvergreen(projectId);
  await resolvePositionTies(placed);
  await resolveColumnPositionTies(projectId, placedColumns);
  if (filesToRemove.length && !opts.keepFiles) await removeAttachmentFiles(filesToRemove);
  // Con keepFiles (deshacer y rehacer desde la pila) las copias se quedan: la entrada contraria puede devolver la release
  // (release.restore) y las borra discardEntries cuando ya no; si no se pudo capturar, las recoge la limpieza de huérfanos.
  if (releaseFiles.length && !opts.keepFiles) await removeReleaseAttachmentFiles(releaseFiles);
  return skipped;
}

/**
 * Huella del estado actual de lo que `ops` va a tocar (lo que no existe cuenta como «ausente»): de una tarea que se va a
 * quitar o a crear, todo (campos, etiquetas, subtareas, comentarios, adjuntos y enlaces, que se irían con ella); si solo se
 * le devuelven campos, sus campos y etiquetas; si son subtareas, las subtareas; de un comentario, un adjunto o un enlace, ese.
 * Así un comentario ajeno, que no se pierde, no cuenta como cambio (ver findUndoConflicts, que mira lo mismo la primera vez).
 * Se calcula al crear la entrada contraria y se compara antes de aplicarla: si difiere, otra persona
 * ha cambiado esas filas entretanto (las acciones propias vacían la pila de rehacer).
 *
 * Todas llevan el prefijo de su formato (FP_CURRENT). Una huella guardada con otro formato no se puede comparar con el
 * estado actual: la entrada se rechaza sin aplicar nada (isObsoleteFingerprint).
 */
export async function fingerprintOps(projectId: string, ops: UndoOp[]): Promise<string> {
  return (await fingerprintsOf(projectId, [{ ops }]))[0]!;
}

/** Prefijo de las huellas actuales: formato 3 (de cada tarea, solo lo que la entrada puede pisar). */
const FP_CURRENT = "v3:";

/**
 * ¿Es una huella de un formato que ya no se calcula? Las de antes de la versión 2 no llevaban prefijo y las v2
 * cubrían siempre la tarea entera; no se guarda compatibilidad (las entradas duran 7 días). Si aún aparece alguna (una copia de seguridad antigua restaurada, una instalación que salta
 * varias versiones), no hay forma de saber si lo que toca ha cambiado: la entrada se descarta con un «ya no se puede
 * deshacer», nunca se aplica (ni confirmando).
 */
export const isObsoleteFingerprint = (fingerprint: string | null | undefined): boolean => !!fingerprint && !fingerprint.startsWith(FP_CURRENT);
/** Ids por consulta al leer el estado (una entrada puede tocar 500 tareas y se leen varias a la vez). */
const FP_CHUNK = 1000;

type FpModel = "subtask" | "taskComment" | "taskAttachment" | "taskLink";

/** Lo que cubre la huella de una tarea: todo, sus campos y etiquetas, sus subtareas o solo que siga existiendo. */
type FpFacet = "all" | "fields" | "subtasks" | "exists";

/** Lo que cubre la huella de una lista de operaciones (las filas hijas, por su id: su tarea se busca después). */
function fingerprintSubjects(ops: UndoOp[]) {
  const tasks = new Map<string, Set<FpFacet>>();
  const cover = (id: string, facet: FpFacet) => void (tasks.get(id) ?? tasks.set(id, new Set()).get(id)!).add(facet);
  const columnIds = new Set<string>();
  const releaseIds = new Set<string>();
  const labelIds = new Set<string>();
  const lookups: { model: FpModel; id: string }[] = [];
  for (const op of ops) {
    switch (op.t) {
      // El origen que vuelve a una siguiente aparición no pisa nada (solo escribe si sigue vacío): esa tarea no entra en la
      // huella (es la viva de la serie y se toca a menudo). El bloqueo que vuelve sí, para avisar si ya no vuelve.
      case "task.set": if (!(op.relink && op.data.recurrenceFromId)) cover(op.id, "fields"); break;
      case "task.remove": cover(op.id, "all"); break;
      case "task.restore": cover(op.snap.task.id, "all"); break;
      case "subtask.restore": cover(op.row.taskId, "subtasks"); break;
      case "comment.restore": cover(op.row.taskId, "exists"); lookups.push({ model: "taskComment", id: op.row.id }); break;
      case "attachment.restore": cover(op.row.taskId, "exists"); lookups.push({ model: "taskAttachment", id: op.row.id }); break;
      case "link.restore": cover(op.row.taskId, "exists"); lookups.push({ model: "taskLink", id: op.row.id }); break;
      case "subtask.set": case "subtask.remove": lookups.push({ model: "subtask", id: op.id }); break;
      case "comment.remove": case "comment.undelete": case "comment.softdelete": case "comment.set": lookups.push({ model: "taskComment", id: op.id }); break;
      case "attachment.remove": lookups.push({ model: "taskAttachment", id: op.id }); break;
      case "link.remove": lookups.push({ model: "taskLink", id: op.id }); break;
      case "column.set": case "column.remove": columnIds.add(op.id); break;
      case "column.restore": columnIds.add(op.row.id); break;
      case "release.remove": releaseIds.add(op.id); break;
      case "release.restore": releaseIds.add(op.row.id); break;
      case "label.remove": labelIds.add(op.id); break;
      case "label.restore": labelIds.add(op.row.id); break;
    }
  }
  return { tasks, cover, columnIds, releaseIds, labelIds, lookups };
}

/** Lo que se lee de cada tarea, menos la descripción (va aparte, por su hash). Contenido, no la hora de escritura. */
const FP_TASK_SELECT = {
  id: true, title: true, kindId: true, color: true, linkUrl: true, position: true, columnId: true, assigneeId: true,
  dueDate: true, deliverableId: true, archivedAt: true, archivedFromColumnId: true, evergreen: true, evergreenEvery: true, recurrence: true, recurrenceDay: true,
  cost: true, costPaid: true, estimatedHours: true, actualHours: true, priority: true, client: true, startDate: true, blockedById: true,
  labels: { select: { labelId: true }, orderBy: { labelId: "asc" } },
  subtasks: { select: { id: true, title: true, done: true, position: true }, orderBy: { id: "asc" } },
  comments: { select: { id: true, editedAt: true, deletedAt: true }, orderBy: { id: "asc" } },
  attachments: { select: { id: true }, orderBy: { id: "asc" } },
  links: { select: { id: true, title: true, url: true }, orderBy: { id: "asc" } },
} as const satisfies Prisma.TaskSelect;

/** De cada fila hija suelta, lo que su operación pisa: el texto de un comentario por cuándo se editó o se borró. */
const FP_ROW_SELECT = {
  subtask: { id: true, taskId: true },
  taskComment: { id: true, taskId: true, editedAt: true, deletedAt: true },
  taskAttachment: { id: true, taskId: true },
  taskLink: { id: true, taskId: true, title: true, url: true },
} as const satisfies Record<FpModel, Record<string, true>>;

function chunks<T>(items: T[]): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += FP_CHUNK) out.push(items.slice(i, i + FP_CHUNK));
  return out;
}

/**
 * Las huellas de varias entradas con una sola lectura del estado: cada fila (tarea, columna, release, fila hija) se
 * lee una vez aunque la cubran varias entradas, por lotes (`id IN (…)`) y una consulta detrás de otra, sin saturar el
 * pool. Cada huella sale igual que si se calculara sola (fingerprintOps). La descripción entra por su sha256,
 * calculado en PostgreSQL: un cambio en ella cambia la huella igual que antes, sin traer 20 KB por tarjeta.
 */
export async function fingerprintsOf(projectId: string, items: { ops: UndoOp[] }[]): Promise<string[]> {
  const subjects = items.map((it) => fingerprintSubjects(it.ops));
  // Filas hijas: entran ellas y que su tarea siga ahí (de una subtarea, todas las de su tarea); las que ya no existen, como ausentes.
  const byModel = new Map<FpModel, Set<string>>();
  for (const s of subjects) for (const l of s.lookups) (byModel.get(l.model) ?? byModel.set(l.model, new Set()).get(l.model)!).add(l.id);
  const children = new Map<string, { taskId: string; state: string }>();
  for (const [model, ids] of byModel) {
    for (const part of chunks([...ids])) {
      const rows = await (db[model] as unknown as { findMany: (a: unknown) => Promise<{ id: string; taskId: string }[]> }).findMany({
        where: { id: { in: part } }, select: FP_ROW_SELECT[model],
      });
      for (const r of rows) children.set(`${model}:${r.id}`, { taskId: r.taskId, state: JSON.stringify(r) });
    }
  }
  const lines = subjects.map((s) => {
    const out: string[] = [];
    for (const l of s.lookups) {
      const key = `${l.model}:${l.id}`;
      const child = children.get(key);
      out.push(`${key}:${child?.state ?? "absent"}`);
      if (child) s.cover(child.taskId, l.model === "subtask" ? "subtasks" : "exists");
    }
    return out;
  });

  const current = new Set<string>();
  for (const s of subjects) for (const id of s.tasks.keys()) current.add(id);
  const tasks = new Map<string, Record<FpFacet, string>>();
  for (const part of chunks([...current])) {
    const rows = await db.task.findMany({ where: { id: { in: part }, projectId }, select: FP_TASK_SELECT });
    const hashes = await db.$queryRaw<{ id: string; d: string }[]>`
      SELECT "id", encode(sha256(convert_to("description", 'UTF8')), 'hex') AS "d" FROM "Task" WHERE "id" = ANY(${part}::text[]) AND "projectId" = ${projectId}`;
    const hashById = new Map(hashes.map((h) => [h.id, h.d]));
    for (const r of rows) {
      const { subtasks, comments, attachments, links, ...row } = r;
      const fields = { ...row, description: hashById.get(r.id) ?? null };
      tasks.set(r.id, {
        all: JSON.stringify({ ...fields, subtasks, comments, attachments, links }), fields: JSON.stringify(fields),
        subtasks: JSON.stringify(subtasks), exists: "present",
      });
    }
  }
  const columnIds = [...new Set(subjects.flatMap((s) => [...s.columnIds]))];
  const cols = new Map<string, string>();
  for (const part of chunks(columnIds)) for (const c of await db.column.findMany({ where: { id: { in: part }, projectId } })) cols.set(c.id, JSON.stringify(c));
  const releaseIds = [...new Set(subjects.flatMap((s) => [...s.releaseIds]))];
  const rels = new Set<string>();
  for (const part of chunks(releaseIds)) for (const r of await db.release.findMany({ where: { id: { in: part }, projectId }, select: { id: true } })) rels.add(r.id);
  const labelIds = [...new Set(subjects.flatMap((s) => [...s.labelIds]))];
  const labels = new Map<string, string>();
  for (const part of chunks(labelIds)) for (const l of await db.label.findMany({ where: { id: { in: part }, projectId }, select: { id: true, name: true, color: true } })) labels.set(l.id, JSON.stringify(l));

  return subjects.map((s, i) => {
    const out = lines[i]!;
    for (const [id, facets] of s.tasks) for (const f of facets) out.push(`task:${id}:${f}:${tasks.get(id)?.[f] ?? "absent"}`);
    for (const id of s.columnIds) out.push(`column:${id}:${cols.get(id) ?? '"absent"'}`);
    for (const id of s.releaseIds) out.push(`release:${id}:${rels.has(id) ? "present" : "absent"}`);
    for (const id of s.labelIds) out.push(`label:${id}:${labels.get(id) ?? '"absent"'}`);
    const hash = createHash("sha256").update(out.sort().join("\n")).digest("hex");
    return `${FP_CURRENT}${hash}`;
  });
}
