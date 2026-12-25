import "server-only";
import { isUniqueColumnRole, type ColumnRoleValue } from "./constants";
import { db } from "./db";
import { mentionsToPlain } from "./mentions";
import { COLUMN_LEFT_KEYS, fingerprintOps, type UndoOp } from "./undo";
import { decodeLabel, type Label } from "./undo-label";

// Antes de deshacer (o rehacer) se mira si otra persona cambió después lo que la entrada va a tocar: su historial
// (TaskEvent) en esas tareas desde que se creó la entrada y, si la entrada quita una tarea entera (deshacer su
// creación o rehacer su borrado), lo que otros le añadieron (subtareas, comentarios, adjuntos, enlaces), que se iría con
// ella, y las tareas que otros pusieron como bloqueadas por ella, que perderían el bloqueo.
// No se aplica nada: quien llama pide confirmación y, si la persona acepta, aplica la entrada (ver actions/undo.ts).

/** Códigos del historial que son de las filas hijas, no de los campos de la tarjeta. */
const CHILD_CODES = ["comment", "subtask"];

export interface UndoConflicts {
  /** Quiénes (nombre en el momento del cambio), por orden de aparición. Vacío con `generic`. */
  names: string[];
  /** El último de esos cambios, como lo cuenta el historial («Modificó «X»: fecha límite»); null con `generic`. */
  last: string | null;
  /** En cuántas de las tareas afectadas hubo cambios ajenos. */
  tasks: number;
  /** Cuántas tareas toca la entrada (para decir «esta tarea» o «N de estas tareas»). */
  affected: number;
  /** De esas, cuántas ya no existen (las borró alguien después): no volverán. Solo si la entrada toca varias. */
  missing: number;
  /** Lo que otros añadieron a tareas que la entrada va a quitar (se borraría con ellas). */
  added: { subtasks: number; comments: number; attachments: number; links: number };
  /** La huella de la entrada cambió pero el historial no dice quién (cambios que no dejan historial). */
  generic: boolean;
  /** Un rol que solo tiene una columna («Siguiente salto», «En producción») lo tiene ahora otra, que lo perdería. */
  roleFrom: { column: string; role: ColumnRoleValue } | null;
  /** Tareas a las que se les ha puesto un coste desde que la acción activó el campo Coste, que se apagaría para todos. */
  costTasks: number;
  /** Otra persona generó después la web de «Compartir fuera» de una columna que dejaría de serlo: su enlace se perdería. */
  shareLink: boolean;
  /** Tareas que otras personas pusieron después como bloqueadas por una que se va a quitar: perderían ese bloqueo. */
  blocked: { tasks: number; title: string; names: string[] } | null;
}

/** Lo que deja en el historial de una tarea quien le pone «Bloqueada por» (recordUpdateEvents) o le pega un JSON que la trae. */
const BLOCK_LABELS = ["Marcó la tarea como bloqueada por «{title}»", "Pegó el contenido de una tarea en JSON"];

/** Las que otra persona bloqueó después con alguna de `removed`: la base les quita el bloqueo al borrarla, sin tocar nada más. */
async function blockedByOthers(removed: ReadonlySet<string>, userId: string, projectId: string, since: Date): Promise<UndoConflicts["blocked"]> {
  if (!removed.size) return null;
  const ids = [...removed];
  const rows = await db.task.findMany({
    where: { projectId, blockedById: { in: ids }, id: { notIn: ids } },
    select: { id: true, title: true, createdAt: true, createdById: true, createdBy: { select: { name: true } } },
    orderBy: { id: "asc" },
  });
  if (!rows.length) return null;
  const events = await db.taskEvent.findMany({
    where: { taskId: { in: rows.map((r) => r.id) }, projectId, createdAt: { gt: since } },
    orderBy: { createdAt: "asc" },
    select: { taskId: true, userId: true, userName: true, label: true },
  });
  // Quién le puso el bloqueo que tiene: el último que lo tocó o, si nació ya bloqueada (duplicada, importada), quien la creó.
  const setBy = new Map(events.filter((e) => BLOCK_LABELS.includes(decodeLabel(e.label)?.k ?? "")).map((e) => [e.taskId, { id: e.userId, name: e.userName }]));
  const names = new Set<string>();
  const hit = rows.filter((r) => {
    const by = setBy.get(r.id) ?? (r.createdAt > since ? { id: r.createdById, name: r.createdBy?.name ?? "" } : null);
    if (!by || by.id === userId) return false;
    if (by.name) names.add(by.name);
    return true;
  });
  return hit.length ? { tasks: hit.length, title: mentionsToPlain(hit[0]!.title), names: [...names] } : null;
}

/** ¿Han cambiado después las columnas que toca la entrada? (y si alguna comparte fuera con un enlace de otra persona). */
async function columnConflicts(ops: UndoOp[], userId: string, projectId: string, since: Date): Promise<{ changed: boolean; shareLink: boolean; roleFrom: UndoConflicts["roleFrom"] }> {
  const columnOps = ops.flatMap((op) => (op.t === "column.set" || op.t === "column.remove" ? [op] : []));
  if (!columnOps.length) return { changed: false, shareLink: false, roleFrom: null };
  const rows = new Map((await db.column.findMany({ where: { id: { in: columnOps.map((op) => op.id) }, projectId } })).map((c) => [c.id, c]));
  const changed = columnOps.some((op) => {
    const row = rows.get(op.id);
    return !!row && !!op.left && COLUMN_LEFT_KEYS.some((k) => op.left![k] !== undefined && op.left![k] !== row[k]);
  });
  const unshared = columnOps.filter((op) => op.t === "column.remove" || (op.data.role ?? "NONE") !== "NONE" || !!op.data.assigneeId).map((op) => op.id);
  const shareLink = unshared.length > 0 && (await db.columnShare.count({
    where: { columnId: { in: unshared }, tokenHash: { not: null }, revokedAt: null, generatedAt: { gt: since }, OR: [{ generatedById: null }, { generatedById: { not: userId } }] },
  })) > 0;
  const own = new Set(columnOps.map((op) => op.id));
  const wanted = columnOps.flatMap((op) => (op.t === "column.set" && op.data.role && isUniqueColumnRole(op.data.role) ? [op.data.role as "NEXT_RELEASE" | "IN_PRODUCTION"] : []));
  const holder = wanted.length ? await db.column.findFirst({ where: { projectId, role: { in: wanted }, id: { notIn: [...own] } }, select: { name: true, role: true } }) : null;
  return { changed, shareLink, roleFrom: holder ? { column: holder.name, role: holder.role as ColumnRoleValue } : null };
}

/**
 * Quitar el rol «Presupuesto» a la columna que activó el campo Coste (`costOff`) lo apaga en todo el proyecto si no queda otra
 * de presupuesto (dropCostField): cuántas tareas tienen ya un coste puesto desde entonces, en cualquier columna.
 */
async function costConflicts(ops: UndoOp[], projectId: string, since: Date): Promise<number> {
  const off = ops.flatMap((op) => (op.t === "column.set" && op.costOff ? [op.id] : []));
  if (!off.length || !(await db.project.count({ where: { id: projectId, taskFields: { has: "cost" } } }))) return 0;
  if (await db.column.count({ where: { projectId, role: "BUDGET", id: { notIn: off } } })) return 0;
  return db.task.count({ where: { projectId, updatedAt: { gt: since }, OR: [{ cost: { not: null } }, { costPaid: true }] } });
}

/** Subtareas que añadió esa línea del historial: el nombre de una suelta o cuántas se pegaron; null si no añadió ninguna. */
function subtasksAdded(label: Label | null): string | number | null {
  if (!label?.p) return null;
  if (label.k === "Añadió la subtarea «{subtask}» en «{task}»") return String(label.p.subtask);
  if (label.k !== "Añadió {subs} en «{task}»" && label.k !== "Sustituyó las subtareas por las pegadas ({subs})") return null;
  const subs = label.p.subs as Label; // subtasksN
  return Number(subs.p?.n ?? 1);
}

/**
 * Cuántas subtareas de esas tareas las pusieron otras personas. Una subtarea no guarda quién la añadió: se cuentan las del
 * historial (`events`, los de otros) que siguen ahí. Las sueltas, por su nombre; las pegadas de una vez, por cuántas eran.
 * Nunca más de las que tiene la tarea.
 */
async function foreignSubtasks(events: readonly { taskId: string; label: string }[]): Promise<number> {
  if (!events.length) return 0;
  const left = new Map<string, string[]>();
  for (const s of await db.subtask.findMany({ where: { taskId: { in: [...new Set(events.map((e) => e.taskId))] } }, select: { taskId: true, title: true } })) {
    (left.get(s.taskId) ?? left.set(s.taskId, []).get(s.taskId)!).push(s.title);
  }
  let total = 0;
  const pasted: { taskId: string; n: number }[] = [];
  for (const e of events) {
    const change = subtasksAdded(decodeLabel(e.label));
    const titles = left.get(e.taskId);
    if (!change || !titles) continue;
    if (typeof change === "number") {
      pasted.push({ taskId: e.taskId, n: change });
      continue;
    }
    // El historial recorta los nombres muy largos (encodeLabel): vale el que empieza igual.
    const at = titles.findIndex((x) => x === change || (change.endsWith("…") && x.startsWith(change.slice(0, -1))));
    if (at < 0) continue; // ya la borraron o la renombraron
    titles.splice(at, 1);
    total++;
  }
  for (const { taskId, n } of pasted) total += left.get(taskId)!.splice(0, n).length;
  return total;
}

/**
 * Cambios de otras personas, posteriores a la entrada, en lo que esta va a tocar; null si no hay ninguno.
 * `fingerprint`: la huella guardada en la entrada (las de rehacer y las que deja un rehacer), que también delata
 * cambios que no pasan por el historial (p. ej. reordenar).
 */
export async function findUndoConflicts(
  entry: { ops: unknown; createdAt: Date; fingerprint: string | null },
  userId: string,
  projectId: string,
): Promise<UndoConflicts | null> {
  const ops = entry.ops as UndoOp[];
  const fieldTasks = new Set<string>();
  const removedTasks = new Set<string>();
  const subtaskTasks = new Set<string>();
  const subtaskIds: string[] = [];
  for (const op of ops) {
    // Devolver el origen a la siguiente aparición de una repetida (`relink` de recurrenceFromId) solo escribe si sigue vacío
    // y esa tarea es la viva de la serie (se toca a menudo): no se pregunta por ella. El bloqueo sí (se avisa si no vuelve).
    if (op.t === "task.set") { if (!(op.relink && op.data.recurrenceFromId)) fieldTasks.add(op.id); }
    else if (op.t === "task.remove") removedTasks.add(op.id);
    else if (op.t === "subtask.set" || op.t === "subtask.remove") subtaskIds.push(op.id);
    else if (op.t === "subtask.restore") subtaskTasks.add(op.row.taskId);
  }
  if (subtaskIds.length) {
    for (const s of await db.subtask.findMany({ where: { id: { in: subtaskIds } }, select: { taskId: true } })) subtaskTasks.add(s.taskId);
  }
  const all = [...new Set([...fieldTasks, ...removedTasks, ...subtaskTasks])];
  const since = entry.createdAt;
  const [events, comments, attachments, links] = all.length
    ? await Promise.all([
        db.taskEvent.findMany({
          where: { taskId: { in: all }, projectId, createdAt: { gt: since }, OR: [{ userId: null }, { userId: { not: userId } }] },
          orderBy: { createdAt: "asc" },
          select: { taskId: true, userName: true, code: true, label: true },
        }),
        removedTasks.size
          ? db.taskComment.findMany({ where: { taskId: { in: [...removedTasks] }, createdAt: { gt: since }, deletedAt: null, OR: [{ authorId: null }, { authorId: { not: userId } }] }, select: { taskId: true, authorName: true, author: { select: { name: true } } } })
          : [],
        removedTasks.size
          ? db.taskAttachment.findMany({ where: { taskId: { in: [...removedTasks] }, createdAt: { gt: since }, AND: [{ createdById: { not: null } }, { createdById: { not: userId } }] }, select: { taskId: true, createdBy: { select: { name: true } } } })
          : [],
        removedTasks.size
          ? db.taskLink.findMany({ where: { taskId: { in: [...removedTasks] }, createdAt: { gt: since }, AND: [{ createdById: { not: null } }, { createdById: { not: userId } }] }, select: { taskId: true, createdBy: { select: { name: true } } } })
          : [],
      ])
    : [[], [], [], []];
  const names: string[] = [];
  const hit = new Set<string>();
  const note = (taskId: string, name: string | null | undefined) => {
    hit.add(taskId);
    if (name && !names.includes(name)) names.push(name);
  };
  let last: string | null = null;
  for (const e of events) {
    // (userId null: la web de «Compartir fuera», siempre otra persona; su userName es «<columna> (fuera)».)
    // Lo que cuenta en cada tarea: quitarla entera, cualquier cambio; devolver sus campos, los de la tarjeta; sus subtareas, las subtareas.
    const relevant = removedTasks.has(e.taskId) || (fieldTasks.has(e.taskId) && !CHILD_CODES.includes(e.code)) || (subtaskTasks.has(e.taskId) && e.code === "subtask");
    if (!relevant) continue;
    note(e.taskId, e.userName);
    // Lo añadido a una tarea que se va a quitar ya se dice aparte («También se borrará lo que añadieron»).
    if (e.label && (!CHILD_CODES.includes(e.code) || !removedTasks.has(e.taskId))) last = e.label;
  }
  for (const c of comments) note(c.taskId, c.author?.name ?? c.authorName);
  for (const a of attachments) note(a.taskId, a.createdBy?.name);
  for (const l of links) note(l.taskId, l.createdBy?.name);
  const added = {
    subtasks: removedTasks.size ? await foreignSubtasks(events.filter((e) => e.code === "subtask" && removedTasks.has(e.taskId))) : 0,
    comments: comments.length,
    attachments: attachments.length,
    links: links.length,
  };
  const affected = all.length;
  const { changed, shareLink, roleFrom } = await columnConflicts(ops, userId, projectId, since);
  const costTasks = await costConflicts(ops, projectId, since);
  const missing = affected > 1 && fieldTasks.size ? fieldTasks.size - (await db.task.count({ where: { id: { in: [...fieldTasks] }, projectId } })) : 0;
  const blocked = await blockedByOthers(removedTasks, userId, projectId, since);
  const found = { affected, missing, added, shareLink, roleFrom, costTasks, blocked };
  const generic = !hit.size && (changed || shareLink || !!roleFrom || !!costTasks || (!!entry.fingerprint && (await fingerprintOps(projectId, ops)) !== entry.fingerprint));
  if (!hit.size && !generic && !blocked) return null;
  return { ...found, names, last, tasks: hit.size, generic };
}
