"use server";

import { Prisma } from "@/generated/prisma/client";
import { assertProjectAccess } from "@/lib/access";
import { runAction } from "@/lib/action";
import { describeAction } from "@/lib/action-context";
import { db } from "@/lib/db";
import { assigneesOf, settleUndoneAssignees } from "@/lib/assigned-notices";
import { dueStateOf, noticeUndoneDue } from "@/lib/due-notices";
import { AppError } from "@/lib/errors";
import { externalUndoWhere } from "@/lib/share-out-core";
import { releaseNumberFree } from "@/lib/release-number";
import { requireUser } from "@/lib/session";
import { removeTaskEvents, restoreTaskEvents } from "@/lib/task-events";
import { decodeLabel, renderLabel, renderStoredLabel, undoneLabel } from "@/lib/undo-label";
import { getT } from "@/i18n/server";
import type { T } from "@/i18n/core";
import { actionContext } from "@/lib/action-context";
import { findUndoConflicts, type UndoConflicts } from "@/lib/undo-conflicts";
import { COLUMN_ROLE_LABEL } from "@/lib/constants";
import { applyUndo, discardEntries, fingerprintsOf, isObsoleteFingerprint, mirrorOps, saveUndo, undoSince, type SavedEvent, type UndoKind, type UndoMiss, type UndoOp, type UndoReport } from "@/lib/undo";
import * as v from "@/lib/validation";

/**
 * `note`: por qué parte no ha vuelto, si tiene un motivo propio (missNote); con `skipped` y sin nota, «parte ya no existía».
 * `gone`: si lo que no ha vuelto son solo tareas que ya no existen, cuántas.
 * `done`: el texto entero del aviso («Deshecho el cambio de tipo de «X»»), si la acción tiene uno propio (undoneLabel). */
type Result = { label: string; done?: string; note?: string; gone?: number; remaining: number; skipped: number; redoable: number };

/** Lo que devuelve undoChecked/redoChecked: lo aplicado o, si otra persona cambió lo mismo después, qué preguntar. */
type CheckedResult =
  | { applied: Result; conflict?: undefined }
  | { applied?: undefined; conflict: { entryId: string; title: string; message: string; confirmLabel: string; danger: boolean } };

/**
 * Con una tarea abierta, Ctrl+Z deshace lo último de esa tarea. Si lo último que se hizo con ella fue un cambio de varias a
 * la vez (que no es de ninguna), saltárselo desharía lo de antes por debajo de él: se dice dónde se deshace.
 */
async function assertNoLaterBulk(userId: string, projectId: string, kind: UndoKind, taskId: string, since: Date | null, undo: boolean): Promise<void> {
  const bulk = await db.undoEntry.findMany({
    where: { userId, projectId, kind, taskId: null, createdAt: { gt: since ?? undoSince() } },
    orderBy: { createdAt: "desc" }, select: { label: true, ops: true },
  });
  const hit = bulk.find((e) => (e.ops as unknown as UndoOp[]).some((op) =>
    // Solo la posición: a la tarjeta la recolocó el movimiento de otra.
    (op.t === "task.set" && op.id === taskId && !op.relink && (!!op.labelIds || Object.keys(op.data).some((k) => k !== "position"))) ||
    (op.t === "task.remove" && op.id === taskId) || (op.t === "task.restore" && op.snap.task.id === taskId)));
  if (!hit) return;
  const t = await getT();
  const label = renderStoredLabel(hit.label, t);
  throw new AppError(undo
    ? t("Lo último que hiciste con esta tarea fue a varias a la vez ({label}): cierra la tarea y deshazlo desde el tablero.", { label })
    : t("Lo último que deshiciste con esta tarea fue de varias a la vez ({label}): cierra la tarea y rehazlo desde el tablero.", { label }));
}

/** La última entrada de la pila `kind` del usuario (con una tarea abierta, de esa tarea). */
async function lastEntry(kind: UndoKind, projectId: string, taskId?: string | null) {
  const undo = kind === "UNDO";
  const user = await requireUser();
  const pid = v.id.parse(projectId);
  await assertProjectAccess(user, pid);
  const tid = taskId ? v.id.parse(taskId) : null;
  const entry = await db.undoEntry.findFirst({ where: { userId: user.id, projectId: pid, kind, createdAt: { gt: undoSince() }, ...(tid ? { taskId: tid } : {}) }, orderBy: { createdAt: "desc" } });
  if (tid) await assertNoLaterBulk(user.id, pid, kind, tid, entry?.createdAt ?? null, undo);
  if (!entry) {
    throw new AppError(
      undo ? (tid ? "No hay nada que deshacer en esta tarea." : "No hay nada que deshacer.") : tid ? "No hay nada que rehacer en esta tarea." : "No hay nada que rehacer.",
    );
  }
  return { user, pid, entry };
}

/**
 * Aplica la última entrada de la pila `kind` del usuario y deja en la contraria (deshacer ↔ rehacer)
 * el estado previo, para poder alternar. Con una tarea abierta (`taskId`) el contexto es esa tarea.
 */
async function applyLast(kind: UndoKind, projectId: string, taskId?: string | null): Promise<Result> {
  const { user, pid, entry } = await lastEntry(kind, projectId, taskId);
  return applyEntry(kind, user, pid, entry);
}

/** Lista legible de lo que otros añadieron a una tarea que se va a quitar («2 comentarios, 1 adjunto»). */
function addedItems(a: UndoConflicts["added"], t: T): string {
  const parts: string[] = [];
  if (a.subtasks) parts.push(a.subtasks === 1 ? t("1 subtarea") : t("{n} subtareas", { n: a.subtasks }));
  if (a.comments) parts.push(a.comments === 1 ? t("1 comentario") : t("{n} comentarios", { n: a.comments }));
  if (a.attachments) parts.push(a.attachments === 1 ? t("1 adjunto") : t("{n} adjuntos", { n: a.attachments }));
  if (a.links) parts.push(a.links === 1 ? t("1 enlace") : t("{n} enlaces", { n: a.links }));
  return parts.join(", ");
}

/** Un título larguísimo no llena la pregunta. */
const short = (text: string, max = 160): string => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text);

/** El texto del diálogo de confirmación, en el idioma de quien deshace. */
function conflictDialog(c: UndoConflicts, redo: boolean, t: T): { title: string; message: string; confirmLabel: string; danger: boolean } {
  const question = redo ? t("¿Rehacer igualmente?") : t("¿Deshacer igualmente?");
  const several = c.affected > 1;
  const names = c.names.length > 3 ? `${c.names.slice(0, 3).join(", ")}…` : c.names.join(", ");
  const last = c.last ? ` ${t("Lo último: {change}.", { change: short(renderStoredLabel(c.last, t)) })}` : "";
  const missing = !c.missing ? "" : ` ${c.missing === 1 ? t("1 de ellas ya no existe y no volverá.") : t("{n} de ellas ya no existen y no volverán.", { n: c.missing })}`;
  const what = c.generic
    ? t("Esto ha cambiado después.")
    : !c.tasks ? "" // Solo hay bloqueos de otras tareas (`block`): esta nadie la ha cambiado.
    : c.names.length === 1
      ? several ? t("{name} cambió {n} de estas tareas después.", { name: names, n: c.tasks }) : t("{name} cambió esta tarea después.", { name: names })
      : several ? t("Otras personas ({names}) cambiaron {n} de estas tareas después.", { names, n: c.tasks }) : t("Otras personas ({names}) cambiaron esta tarea después.", { names });
  const items = addedItems(c.added, t);
  // Quitar la tarea entera (deshacer su creación, rehacer su borrado) se lleva también lo que otros le añadieron.
  const loses = items ? ` ${t("También se borrará lo que añadieron: {items}.", { items })}` : "";
  const b = c.blocked;
  const who = b ? b.names.slice(0, 3).join(", ") || t("Usuario eliminado") : "";
  // Otra persona hizo que la suya dependiera de esta: al quitarla, la base le quita el bloqueo sin decir nada.
  const block = !b ? "" : ` ${b.tasks === 1
    ? t("{name} puso después «{task}» como bloqueada por lo que se va a quitar: perderá ese bloqueo.", { name: who, task: short(b.title, 80) })
    : t("Hay {n} tareas que otras personas pusieron después como bloqueadas por lo que se va a quitar ({names}): perderán ese bloqueo.", { n: b.tasks, names: who })}`;
  const link = c.shareLink ? ` ${t("El enlace de «Compartir fuera» que se generó dejará de funcionar.")}` : "";
  const role = c.roleFrom ? ` ${t("La columna «{name}» dejará de ser «{role}».", { name: c.roleFrom.column, role: t(COLUMN_ROLE_LABEL[c.roleFrom.role]) })}` : "";
  const cost = c.costTasks ? ` ${c.costTasks === 1 ? t("El campo Coste se apagará en todo el proyecto, y 1 tarea ya lo usa.") : t("El campo Coste se apagará en todo el proyecto, y {n} tareas ya lo usan.", { n: c.costTasks })}` : "";
  return { title: c.generic ? t("Ha cambiado después") : t("Cambios de otras personas"), message: `${what}${last}${missing}${loses}${block}${role}${cost}${link} ${question}`.trim(), confirmLabel: redo ? t("Rehacer igualmente") : t("Deshacer igualmente"), danger: !!items || !!b || c.shareLink };
}

/** Por qué no ha vuelto todo, en el idioma de quien deshace; null si no hay un motivo propio («parte ya no existía»). */
function missNote(why: ReadonlySet<UndoMiss>, t: T): string | null {
  if (why.has("columnInUse")) return t("la columna se queda: ya tiene tarjetas");
  if (why.has("columnLimit")) return t("la columna no vuelve: el proyecto ya tiene 30");
  if (why.has("labelLimit")) return t("alguna etiqueta no vuelve: el proyecto ya tiene el máximo");
  if (why.has("noAccess")) return t("sin el responsable de antes, que ya no tiene acceso al proyecto");
  if (why.has("block")) return t("sin el bloqueo de antes, que ya no es posible");
  return null;
}

/**
 * Como undoLast, pero antes mira si otra persona cambió después lo que la entrada va a tocar (findUndoConflicts).
 * Si no, la aplica igual que siempre. Si sí, no aplica nada y devuelve el texto de la confirmación con el id de la
 * entrada; con `confirmEntryId` (la persona aceptó) la aplica sin preguntar, solo si sigue siendo la última de su pila
 * (si entretanto cambió, se pide volver a intentarlo para no aplicar otra cosa de la que se confirmó).
 */
async function applyLastChecked(kind: UndoKind, projectId: string, taskId: string | null | undefined, confirmEntryId: string | null | undefined): Promise<CheckedResult> {
  const { user, pid, entry } = await lastEntry(kind, projectId, taskId);
  return applyChecked(kind, user, pid, entry, confirmEntryId);
}

/** La entrada ya elegida: pregunta si otra persona cambió después lo que toca, o la aplica (ver applyLastChecked). */
async function applyChecked(kind: UndoKind, user: { id: string }, pid: string, entry: Entry, confirmEntryId: string | null | undefined): Promise<CheckedResult> {
  if (confirmEntryId) {
    if (v.id.parse(confirmEntryId) !== entry.id) throw new AppError("Ha cambiado entretanto lo que se iba a deshacer o rehacer: vuelve a intentarlo.");
    return { applied: await applyEntry(kind, user, pid, entry, { force: true }) };
  }
  // Una entrada con una huella de un formato antiguo no se pregunta: applyEntry la descarta con su aviso.
  const conflicts = isObsoleteFingerprint(entry.fingerprint) ? null : await findUndoConflicts(entry, user.id, pid);
  if (conflicts) {
    // No se ha aplicado nada: el registro lo dice así, sin historial de tareas ni aviso a las demás pestañas.
    const store = actionContext.getStore();
    if (store) {
      store.message = `${kind === "REDO" ? "Rehacer" : "Deshacer"} pendiente de confirmar: otra persona cambió lo mismo después`;
      store.events = [];
      store.noPublish = true;
    }
    return { conflict: { entryId: entry.id, ...conflictDialog(conflicts, kind === "REDO", await getT()) } };
  }
  return { applied: await applyEntry(kind, user, pid, entry) };
}

type Entry = NonNullable<Awaited<ReturnType<typeof db.undoEntry.findFirst>>>;

/** Ids de tareas, columnas y filas que nombra una entrada (y la tarea en la que se hizo). */
function idsIn(ops: unknown, taskId: string | null): Set<string> {
  const ids = new Set([...JSON.stringify(ops).matchAll(/"(?:id|taskId)":"([^"]+)"/g)].map((m) => m[1]!));
  if (taskId) ids.add(taskId);
  return ids;
}

/**
 * Lo que otras personas pueden deshacer, hecho después de `entry` y sobre lo mismo. Deshacer o rehacer no deja historial (lo
 * quita o lo devuelve con su fecha), así que a esas personas no se les preguntaba y volvía a poner lo que se acababa de quitar:
 * quien aplica `entry` les deja la huella de antes (ver markForeign).
 */
async function foreignLater(userId: string, projectId: string, entry: Entry): Promise<{ id: string; ops: UndoOp[] }[]> {
  const rows = await db.undoEntry.findMany({
    where: { projectId, userId: { not: userId }, kind: "UNDO", fingerprint: null, createdAt: { gt: entry.createdAt } },
    orderBy: { createdAt: "desc" }, take: 200, select: { id: true, taskId: true, ops: true },
  });
  if (!rows.length) return [];
  const mine = idsIn(entry.ops, entry.taskId);
  return rows.filter((r) => [...idsIn(r.ops, r.taskId)].some((id) => mine.has(id))).map((r) => ({ id: r.id, ops: r.ops as unknown as UndoOp[] }));
}

/** A las que ya no ven lo que dejaron, su huella de antes: al deshacerlas se pregunta («Esto ha cambiado después»). */
async function markForeign(projectId: string, foreign: { id: string; ops: UndoOp[] }[], before: string[]): Promise<void> {
  if (!foreign.length) return;
  const now = await fingerprintsOf(projectId, foreign);
  for (const [i, f] of foreign.entries()) if (now[i] !== before[i]) await db.undoEntry.updateMany({ where: { id: f.id, fingerprint: null }, data: { fingerprint: before[i] } });
}

/** Reintenta una escritura que falló porque la base no respondía: a los 2, 10, 30 y 60 segundos, sin retener la petición. */
async function insist(write: () => Promise<unknown>): Promise<void> {
  for (const seconds of [2, 10, 30, 60]) {
    await new Promise((done) => void setTimeout(done, seconds * 1000).unref());
    if (await write().then(() => true, () => false)) return;
  }
  console.error("[undo] no se ha podido devolver la entrada a la pila");
}

/** Aplica una entrada concreta de la pila (la última o una elegida) y deja la contraria para alternar. */
async function applyEntry(kind: UndoKind, user: { id: string }, pid: string, entry: Entry, opts: { force?: boolean } = {}): Promise<Result> {
  const undo = kind === "UNDO";
  // Huella de un formato que ya no se calcula (entradas guardadas por una versión antigua): no se puede saber si lo que
  // toca ha cambiado, así que no se aplica nunca, tampoco con `force`. Se descarta para no bloquear la pila.
  if (isObsoleteFingerprint(entry.fingerprint)) {
    await discardEntries([{ id: entry.id }]);
    throw new AppError(
      undo ? "Esta acción se guardó con una versión anterior de Pizarro: ya no se puede deshacer." : "Esta acción se guardó con una versión anterior de Pizarro: ya no se puede rehacer.",
    );
  }
  // Se retira primero: dos clics seguidos no aplican dos veces lo mismo.
  const { count } = await db.undoEntry.deleteMany({ where: { id: entry.id } });
  if (!count) throw new AppError(undo ? "Esa acción ya se ha deshecho." : "Esa acción ya se ha rehecho.");
  const ops = entry.ops as unknown as UndoOp[];
  // Si algo falla a medias, la entrada vuelve a su sitio (con su huella) para poder reintentarlo. Si la base tampoco responde
  // para eso, se sigue probando un rato: lo que se borró no puede perderse por un corte de unos segundos.
  const restore = async (fingerprint = entry.fingerprint) => {
    const put = () =>
      db.undoEntry.createMany({
        data: [{
          id: entry.id, userId: entry.userId, projectId: entry.projectId, taskId: entry.taskId, label: entry.label, kind: entry.kind,
          ops: entry.ops as Prisma.InputJsonValue, fingerprint, createdAt: entry.createdAt,
          eventIds: entry.eventIds, ...(entry.events ? { events: entry.events as Prisma.InputJsonValue } : {}),
        }],
        skipDuplicates: true,
      });
    await put().catch(() => void insist(put));
  };
  // Otras entradas con huella (de la misma persona y proyecto) que siguen intactas: este cambio es suyo, así que tras
  // aplicarlo se les actualiza la huella para que no cuente como ajeno. Las huellas de esta entrada y de las demás
  // salen de una sola lectura del estado (fingerprintsOf), antes y después de aplicar, no de una lectura por entrada.
  let siblings: { id: string; ops: unknown; fingerprint: string | null }[];
  let prints: string[];
  let foreign: { id: string; ops: UndoOp[] }[];
  let foreignPrints: string[];
  try {
    siblings = await db.undoEntry.findMany({ where: { userId: user.id, projectId: pid, fingerprint: { not: null }, id: { not: entry.id } }, select: { id: true, ops: true, fingerprint: true } });
    prints = await fingerprintsOf(pid, [...(entry.fingerprint ? [{ ops }] : []), ...siblings.map((s) => ({ ops: s.ops as unknown as UndoOp[] }))]);
    foreign = await foreignLater(user.id, pid, entry);
    foreignPrints = foreign.length ? await fingerprintsOf(pid, foreign) : [];
  } catch (err) {
    await restore();
    throw err;
  }
  const current = entry.fingerprint ? prints.shift()! : null;
  // Si otra persona ha cambiado lo afectado desde que se creó esta entrada, aplicarla pisaría su trabajo:
  // se descarta (para no bloquear la pila) y se avisa. Las acciones propias ya vacían la pila de rehacer.
  // Con `force` la persona ya lo ha confirmado (undoChecked/redoChecked): se aplica igualmente.
  if (entry.fingerprint && current !== entry.fingerprint && !opts.force) {
    await discardEntries([{ id: entry.id }]);
    throw new AppError(
      undo ? "Esto ha cambiado después de rehacerlo: no se puede deshacer." : "Esto ha cambiado después de deshacerlo: no se puede rehacer.",
    );
  }
  // Rehacer un despliegue cuyo número de release ya es de otra (desplegada o borrada entretanto): las tareas volverían
  // a producción con códigos de esa otra release. No se aplica nada; la entrada se descarta, como un cambio ajeno.
  for (const op of ops) {
    if (op.t !== "release.restore" || (await releaseNumberFree(db, pid, op.row.number))) continue;
    await discardEntries([{ id: entry.id }]);
    throw new AppError("Ya hay otra release con ese número o uno posterior: no se puede rehacer el despliegue.");
  }
  const intact = siblings.filter((s, i) => prints[i] === s.fingerprint);
  let counter: UndoOp[];
  let skipped: number;
  const report: UndoReport = { why: new Set(), partial: 0, gone: new Set() };
  try {
    // Antes de aplicar, el estado actual de lo que se va a tocar: es lo que hace la entrada contraria.
    counter = await mirrorOps(pid, ops);
    const assignees = await assigneesOf(ops.flatMap((op) => (op.t === "task.set" && op.data.assigneeId !== undefined ? [op.id] : [])));
    const due = await dueStateOf(ops.flatMap((op) => (op.t === "task.set" && op.data.dueDate !== undefined ? [op.id] : [])));
    skipped = await applyUndo(pid, ops, { keepFiles: true, report });
    await settleUndoneAssignees(assignees, user.id, entry.createdAt, !undo);
    await noticeUndoneDue(due, user.id, entry.createdAt);
  } catch (err) {
    // Lo que ya se aplicó cambia el estado: con la huella de antes, al repetir se daría por cambiado por otra persona.
    await restore(entry.fingerprint ? await fingerprintsOf(pid, [{ ops }]).then((now) => now[0]!, () => entry.fingerprint) : null);
    throw err;
  }
  const note = missNote(report.why, await getT());
  // No se ha aplicado nada (la tarea ya no existe, la columna tiene tarjetas…): se dice, en vez de «Deshecho», y la entrada
  // se descarta con los ficheros que retenía para que el siguiente Ctrl+Z siga con la anterior.
  if (ops.length && skipped - report.partial >= ops.length) {
    await restore();
    await discardEntries([{ id: entry.id }]);
    const t = await getT();
    const reason = note ?? t("ya no existe");
    throw new AppError(undo ? t("No se ha podido deshacer: {reason}.", { reason }) : t("No se ha podido rehacer: {reason}.", { reason }));
  }
  const settle = async () => {
    // Historial: deshacer borra las entradas que registró la acción (y guarda una copia en la de rehacer);
    // rehacer las recrea y la nueva entrada de deshacer recuerda sus ids.
    const history = undo
      ? { events: await removeTaskEvents(entry.eventIds, pid) }
      : { eventIds: await restoreTaskEvents((entry.events ?? []) as unknown as SavedEvent[], pid) };
    // Una release deshecha se rehace con su copia (release.restore). Si no se pudo copiar (aún estaba copiando sus adjuntos),
    // rehacer volvería a mover las tareas sin ella: entonces no hay entrada de rehacer.
    const restorable = new Set(counter.flatMap((op) => (op.t === "release.restore" ? [op.row.id] : [])));
    const recreatable = !(undo && ops.some((op) => op.t === "release.remove" && !restorable.has(op.id)));
    const saveCounter = recreatable && counter.length > 0;
    // Después de aplicar: la huella de la entrada contraria y la nueva de las intactas, otra vez con una sola lectura.
    // Se recalculan todas (no solo las que comparten tareas con esta): aplicar también puede mover otras filas
    // (renumerar una columna, quitar la marca de fija, llevar tareas de una columna borrada a otra). Solo se escriben
    // las que han cambiado. Una de un formato antiguo (isObsoleteFingerprint) nunca está intacta: no se pone al día.
    const after = await fingerprintsOf(pid, [...(saveCounter ? [{ ops: counter }] : []), ...intact.map((s) => ({ ops: s.ops as unknown as UndoOp[] }))]);
    if (saveCounter) await saveUndo(user.id, pid, entry.label, counter, entry.taskId, undo ? "REDO" : "UNDO", false, after.shift()!, history);
    const changed = intact.flatMap((s, i) => (after[i] !== s.fingerprint ? [Prisma.sql`(${s.id}::text, ${after[i]!}::text)`] : []));
    if (changed.length) {
      await db.$executeRaw`UPDATE "UndoEntry" AS u SET "fingerprint" = v."fp" FROM (VALUES ${Prisma.join(changed)}) AS v("id", "fp") WHERE u."id" = v."id"`;
    }
    await markForeign(pid, foreign, foreignPrints);
    const [left, back] = await Promise.all([
      db.undoEntry.count({ where: { userId: user.id, projectId: pid, kind: "UNDO", createdAt: { gt: undoSince() } } }),
      db.undoEntry.count({ where: { userId: user.id, projectId: pid, kind: "REDO", createdAt: { gt: undoSince() } } }),
    ]);
    return { remaining: left, redoable: back };
  };
  // Ya está aplicado: si falla lo que queda (la entrada contraria, los contadores), se dice igualmente que se ha deshecho. Con
  // «Inténtalo de nuevo», la siguiente vez se deshacía además la acción anterior.
  const { remaining, redoable } = await settle().catch((err: unknown) => {
    console.error("[undo] aplicado, pero sin la entrada contraria", err);
    return { remaining: 0, redoable: 0 };
  });
  // Plantilla anidada (la etiqueta guardada; las de versiones antiguas son texto plano): Logs la pinta en el idioma de quien lee.
  describeAction(
    undo ? "Deshizo: {action}{parts}" : "Rehízo: {action}{parts}",
    {
      action: decodeLabel(entry.label) ?? entry.label,
      parts: !skipped ? "" : skipped === 1 ? { k: " (1 parte ya no existía)" } : { k: " ({n} partes ya no existían)", p: { n: skipped } },
    },
    { [undo ? "undoneId" : "redoneId"]: entry.id },
  );
  const t = await getT();
  const decoded = decodeLabel(entry.label);
  // Las que ya no existen (las borró otra persona) no han vuelto a ninguna parte: «3 tareas vuelven a su columna (2 ya no existían)».
  const moved = new Set(ops.flatMap((op) => (op.t === "task.set" && op.data.columnId !== undefined && !report.gone.has(op.id) ? [op.id] : []))).size;
  const natural = decoded ? undoneLabel(decoded, !undo, moved) : null;
  const gone = skipped === report.gone.size ? report.gone.size : 0;
  return { label: renderStoredLabel(entry.label, t), ...(natural ? { done: renderLabel(natural, t) } : {}), ...(note && skipped ? { note } : {}), ...(gone ? { gone } : {}), remaining, skipped, redoable };
}

/**
 * Deshace la última acción deshacible del usuario en el proyecto (hasta 10 seguidas). Con una
 * tarea abierta (`taskId`), el contexto es esa tarea: solo sus acciones.
 */
export async function undoLast(projectId: string, taskId?: string | null) {
  return runAction({ name: "undo.undoLast", args: [projectId, taskId] }, () => applyLast("UNDO", projectId, taskId));
}

/**
 * Deshacer del botón y de Ctrl+Z: como undoLast, pero si otra persona cambió después lo que se va a deshacer, devuelve
 * `conflict` sin aplicar nada; se vuelve a llamar con `confirmEntryId` cuando la persona acepta. En el registro
 * cuenta como undo.undoLast (es la misma acción).
 */
export async function undoChecked(projectId: string, taskId?: string | null, confirmEntryId?: string | null) {
  return runAction({ name: "undo.undoLast", args: [projectId, taskId, confirmEntryId] }, () => applyLastChecked("UNDO", projectId, taskId, confirmEntryId));
}

/**
 * Rehacer (botón y Ctrl+Y): rehace lo último que se deshizo, en el mismo contexto que undoLast, con la misma pregunta si
 * otra persona cambió lo mismo después. Una acción nueva vacía esta pila. En el registro cuenta como undo.redoLast.
 */
export async function redoChecked(projectId: string, taskId?: string | null, confirmEntryId?: string | null) {
  return runAction({ name: "undo.redoLast", args: [projectId, taskId, confirmEntryId] }, () => applyLastChecked("REDO", projectId, taskId, confirmEntryId));
}


/**
 * Deshace exactamente una entrada (la que devolvió una acción, p. ej. el aviso «Adjunto borrado»), aunque
 * después se hayan hecho otros cambios. Pregunta como undoChecked si otra persona cambió después lo mismo (se vuelve a
 * llamar con `confirmed`); deja su entrada de rehacer.
 */
export async function undoEntry(entryId: string, confirmed = false) {
  return runAction({ name: "undo.undoEntry", args: [entryId, confirmed] }, async () => {
    const user = await requireUser();
    const entry = await db.undoEntry.findFirst({ where: { id: v.id.parse(entryId), userId: user.id, kind: "UNDO" } });
    if (!entry) throw new AppError("Esa acción ya se ha deshecho.");
    if (entry.createdAt <= undoSince()) throw new AppError("Esa acción es de hace más de 7 días: ya no se puede deshacer.");
    await assertProjectAccess(user, entry.projectId);
    // Fuera de orden solo se deshace un borrado de adjuntos (lo que ofrece el aviso): otras entradas antiguas podrían
    // pisar cambios posteriores del mismo usuario. Si es la última, vale cualquiera (igual que undoLast).
    const onlyAttachments = (entry.ops as unknown as UndoOp[]).every((op) => op.t === "attachment.restore");
    if (!onlyAttachments) {
      // Lo hecho desde fuera («Compartir fuera») no cuenta: no es un cambio de la persona ni lleva aviso con «Deshacer».
      const latest = await db.undoEntry.findFirst({ where: { userId: user.id, projectId: entry.projectId, kind: "UNDO", NOT: externalUndoWhere() }, orderBy: { createdAt: "desc" }, select: { id: true } });
      // El botón ↶ de la cabecera («Deshacer la última acción»): los avisos con «Deshacer» de antes se apagan solos al
      // llegar otro (placeToast, toast-queue.ts), pero puede haberse hecho otro cambio sin aviso entretanto.
      if (latest?.id !== entry.id) throw new AppError("Solo se puede deshacer el último cambio: usa la flecha ↶ de arriba.");
    }
    return applyChecked("UNDO", user, entry.projectId, entry, confirmed ? entry.id : null);
  });
}
