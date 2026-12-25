import "server-only";
import { z } from "zod";
import { actionContext, type ActionContext } from "./action-context";
import { AppError, zodIssueMessage } from "./errors";
import { logEvent } from "./log";
import { pgErrorCodes } from "./log-clean";
import { READ_ACTIONS } from "./log-query";
import { publishChange } from "./realtime";
import { LIVE_PATCH_MAX } from "@/components/board/livePatch";
import { saveTaskEvents } from "./task-events";
import { discardUndo, saveUndo, type UndoOp } from "./undo";
import { encodeLabel, type Label } from "./undo-label";
import { once } from "./once";
import { rateIp, rateLimit } from "./rate-limit";
import { requestContext } from "./request-context";
import { getCurrentUser, getPendingUser } from "./session";
import { toLocale, translate } from "@/i18n/core";

/**
 * Acciones revisadas cuyo resultado basta para actualizar la pestaña que las lanza (ver `cid`). Los comentarios: el
 * detalle abierto aplica su resultado y el recuento de la tarjeta; sin cid, su propio aviso volvía a pedirlos. Las
 * subtareas: el detalle aplica su resultado y deriva de su lista el contador de la tarjeta (la lista consolidada de la
 * columna lo suma o lo resta); sin cid, cada casilla marcada pedía el tablero entero. Quitar un enlace de Google: el
 * detalle quita la fila y resta uno al contador de la tarjeta. Borrar un adjunto no: el detalle no lleva a la tarjeta los
 * contadores de adjuntos que devuelve (llegan con el refresco).
 */
const ECHO_SAFE_ACTIONS = new Set([
  "tasks.updateTask", "tasks.changeTaskKind", "tasks.moveTask", "tasks.moveTasks", "tasks.archiveTask", "tasks.archiveTasks",
  "tasks.deleteTask", "tasks.deleteTasks", "tasks.duplicateTask", "tasks.makeEvergreen",
  "tasks.addComment", "tasks.editComment", "tasks.deleteComment",
  "tasks.addSubtask", "tasks.addSubtasks", "tasks.updateSubtask", "tasks.reorderSubtask", "tasks.deleteSubtask",
  "tasks.deleteTaskLink",
]);

/**
 * Acciones que solo cambian datos personales de quien las lanza (nada que se vea en el tablero de los demás): se
 * registran como las demás, pero no se avisa a las otras pestañas del proyecto (cada aviso las haría recargar). También
 * las que no cambian nada del tablero aunque se registren: abrir el enlace de «Compartir fuera» (shareOut.getLink) solo
 * descifra la dirección para el diálogo. Y el guardado automático de una nota de Documentación (documents.saveNote):
 * el tablero no la enseña y cada pocos segundos haría recargar las pestañas.
 */
const UNPUBLISHED_ACTIONS: ReadonlySet<string> = new Set(["tasks.setTaskFollowing", "shareOut.getLink", "documents.saveNote", "projects.getPersonDuties"]);

/** `cid`: id del cambio publicado a las demás pestañas (solo en acciones que cambian datos de un proyecto). */
/** `code`: el de un AppError que lo lleve, para que la pantalla distinga un fallo concreto (p. ej. `edit_conflict`). */
type ActionResult<T = undefined> = { ok: true; data: T; cid?: string } | { ok: false; error: string; code?: string };

/** Nombre y argumentos de la acción, para el registro de actividad. */
interface ActionMeta {
  name: string;
  args?: ArrayLike<unknown>;
  /** Clave de reintento de un alta (la manda la pantalla, ver retry-key.ts): repetida, devuelve el resultado de la primera. */
  once?: string;
}

/**
 * Consultas que no se anotan en el registro cuando salen bien (los errores sí): abrir una tarea o desplegar una release del
 * histórico, abrir o buscar notas. También el guardado automático de una nota, que se repite mientras se escribe, y lo que
 * carga un diálogo al abrirse («Nueva tarea» de otro proyecto, la lista de una columna con requisitos o sus subtareas
 * pendientes al sacar una tarjeta): solo dejaban «OK».
 */
const UNLOGGED_READS: ReadonlySet<string> = new Set([
  "tasks.getTaskDetail", "tasks.getTaskHistory", "tasks.getOlderComments", "tasks.getRecentComments", "tasks.getSubtasks", "tasks.getProjectFormData",
  "columnViews.getColumnChecklist", "columnViews.getPendingSubtasks", "releases.getReleaseContent", "changelog.getOlderVersions",
  "documents.getNote", "documents.searchNotes", "documents.saveNote", "projects.getPersonDuties",
]);

/** Postgres abortó la transacción por un interbloqueo (40P01) o un fallo de serialización (40001). */
function isConcurrencyAbort(err: unknown): boolean {
  // P2034: el mismo caso con el código de Prisma (por si el adaptador deja de dar el de PostgreSQL).
  return (err as { code?: unknown } | null)?.code === "P2034" || pgErrorCodes(err).some((c) => c === "40P01" || c === "40001");
}

/**
 * Dato que PostgreSQL no admite y que solo puede venir de lo que escribió la persona: NUL o codificación inválida en un
 * texto (22021, 22P05) o una fecha fuera de rango (22008, 22007, 22009). El resto de la clase 22 (división por cero,
 * desbordamientos, conversiones) sería un fallo del servidor y sigue siendo un error.
 */
const USER_DATA_CODES: ReadonlySet<string> = new Set(["22021", "22P05", "22008", "22007", "22009"]);
function invalidDataMessage(err: unknown): string | null {
  const codes = pgErrorCodes(err).filter((c) => USER_DATA_CODES.has(c));
  if (!codes.length) return null;
  return codes.some((c) => c === "22008" || c === "22007" || c === "22009") ? "Fecha no válida." : "El texto contiene caracteres no válidos.";
}

const RETRY_KEY = /^[0-9a-f-]{36}$/i;

/** Ejecuta una acción, la registra en los logs y convierte los errores en un resultado serializable. */
export async function runAction<T>(fn: () => Promise<T>): Promise<ActionResult<T>>;
export async function runAction<T>(meta: ActionMeta, fn: () => Promise<T>): Promise<ActionResult<T>>;
export async function runAction<T>(a: ActionMeta | (() => Promise<T>), b?: () => Promise<T>): Promise<ActionResult<T>> {
  const meta = typeof a === "function" ? null : a;
  const fn = typeof a === "function" ? a : b!;
  if (meta && typeof meta.once === "string" && RETRY_KEY.test(meta.once)) {
    const { once: key, ...rest } = meta;
    const user = await getCurrentUser().catch(() => null);
    if (user) return once(`${user.id}:${meta.name}:${key}`, () => runAction(rest, fn));
  }
  const start = performance.now();
  let result: ActionResult<T>;
  let level: "info" | "warn" | "error" = "info";
  const ctx: ActionContext = {};
  // Lo que explica un fallo de validación en el registro (campo y motivo), también cuando los argumentos no se guardan.
  let failure: Record<string, unknown> | undefined;
  try {
    result = { ok: true, data: await actionContext.run(ctx, fn) };
    const tracked = !!meta && !!ctx.projectId && !READ_ACTIONS.includes(meta.name);
    const willUndo = !!ctx.undo?.length && !!ctx.projectId;
    const user = tracked || willUndo ? await getCurrentUser().catch(() => null) : null;
    // Aviso a las demás pestañas del proyecto (las consultas no cambian nada): ya está confirmada la transacción
    // principal y publishChange no depende del historial ni del deshacer, así que sale antes de guardarlos.
    // Con las tarjetas que tocó (si no son demasiadas), las demás pestañas piden solo esas; `full` si tocó algo más.
    const live = ctx.liveTaskIds;
    const cid = tracked && !ctx.noPublish && !UNPUBLISHED_ACTIONS.has(meta!.name)
      ? publishChange({
        projectId: ctx.projectId!, userId: user?.id ?? null, action: meta!.name, taskId: ctx.taskId ?? null,
        ...(live?.size && live.size <= LIVE_PATCH_MAX ? { taskIds: [...live] } : {}),
        ...(ctx.refreshOwnTab ? { full: true } : {}),
      })
      : undefined;
    // Solo las acciones cuyo resultado ya trae todo lo que cambian devuelven el id; en las demás (o si la acción tocó
    // más de lo que devuelve) la pestaña que la lanzó también se refresca con su propio aviso.
    if (cid && !ctx.refreshOwnTab && ECHO_SAFE_ACTIONS.has(meta!.name)) result.cid = cid;
    // Al guardar una entrada de deshacer se vacía la pila de rehacer: no depende del historial, va a la vez.
    let redoError: unknown = null;
    const redoCleared = willUndo && user
      ? discardUndo({ userId: user.id, projectId: ctx.projectId!, kind: "REDO" }).then(() => undefined, (err) => { redoError = err; })
      : Promise.resolve();
    // El historial se guarda antes que la entrada de deshacer: así ésta recuerda sus ids y deshacer los borra.
    const [eventIds] = await Promise.all([tracked ? saveTaskEvents(meta!.name, ctx, ctx.projectId!, user) : Promise.resolve([] as string[]), redoCleared]);
    if (willUndo) {
      const id = await recordUndo(user, meta?.name ?? "acción", ctx.projectId!, ctx.label ? encodeLabel(ctx.label) : ctx.message, ctx.undo!, ctx.taskId ?? null, eventIds, redoError);
      if (id && ctx.undoRef) ctx.undoRef.id = id;
    }
  } catch (err) {
    // Los errores de redirect()/notFound() de Next deben propagarse.
    if (err && typeof err === "object" && "digest" in err && !(err instanceof AppError)) throw err;
    if (err instanceof AppError) {
      level = "warn";
      result = err.code ? { ok: false, error: err.message, code: err.code } : { ok: false, error: err.message };
    } else if (err instanceof z.ZodError) {
      level = "warn";
      result = { ok: false, error: zodIssueMessage(err.issues[0]?.message) };
      failure = { issues: err.issues.slice(0, 10).map((i) => ({ path: i.path.map(String).join("."), code: i.code, message: i.message })) };
    } else if ((err && typeof err === "object" && "code" in err && (err.code === "P2003" || err.code === "P2002" || err.code === "P2025")) || isConcurrencyAbort(err)) {
      // Clave foránea o única violada, fila desaparecida o transacción abortada por interbloqueo (40P01) o fallo de
      // serialización (40001): otra persona cambió los datos a la vez.
      level = "warn";
      result = { ok: false, error: "Los datos han cambiado mientras tanto. Recarga e inténtalo de nuevo." };
      await announceMaybeSaved(meta, ctx);
    } else if (invalidDataMessage(err)) {
      level = "warn";
      result = { ok: false, error: invalidDataMessage(err)! };
    } else {
      level = "error";
      console.error("[action]", err);
      result = { ok: false, error: "Error inesperado. Inténtalo de nuevo." };
      await announceMaybeSaved(meta, ctx);
      if (meta) {
        await logAction(meta, ctx, start, level, result.error, { error: err instanceof Error ? `${err.name}: ${err.message}` : String(err) });
        return { ok: false, error: await translateError(result.error) };
      }
    }
  }
  // Con éxito, el texto que haya dejado la acción («Movió «X» de A a B»); si falla, el error. Abrir una tarea (y lo que
  // carga al abrirla) no deja rastro cuando sale bien: es lo más frecuente y solo llenaba el registro.
  if (meta && !(result.ok && UNLOGGED_READS.has(meta.name))) await logAction(meta, ctx, start, level, result.ok ? (ctx.message ?? "OK") : result.error, failure);
  // El registro queda en español; al usuario, el error en su idioma.
  if (!result.ok) result = { ...result, error: await translateError(result.error) };
  return result;
}

/**
 * Un fallo imprevisto o un choque puede llegar DESPUÉS de confirmar la transacción (avisos, historial…): el cambio está
 * guardado y las demás pestañas no se enterarían. Sin saber qué se escribió, se avisa de que recarguen todo (cuesta poco).
 */
async function announceMaybeSaved(meta: ActionMeta | null, ctx: ActionContext): Promise<void> {
  if (!meta || !ctx.projectId || ctx.noPublish || READ_ACTIONS.includes(meta.name) || UNPUBLISHED_ACTIONS.has(meta.name)) return;
  try {
    const user = await getCurrentUser().catch(() => null);
    publishChange({ projectId: ctx.projectId, userId: user?.id ?? null, action: meta.name, taskId: ctx.taskId ?? null, full: true });
  } catch (err) {
    console.error("[action] no se pudo avisar del cambio", err);
  }
}

/** Guarda lo necesario para deshacer la acción; si falla, la acción ya está hecha y solo se registra. */
async function recordUndo(
  user: { id: string } | null, name: string, projectId: string, message: string | undefined, ops: UndoOp[], taskId: string | null, eventIds: string[], redoError: unknown,
): Promise<string | null> {
  try {
    if (redoError) throw redoError;
    if (user) return await saveUndo(user.id, projectId, message ?? name, ops, taskId, "UNDO", false, null, { eventIds });
  } catch (err) {
    console.error("[undo] no se pudo guardar", err);
  }
  return null;
}

async function translateError(message: string): Promise<string> {
  try {
    const user = (await getCurrentUser()) ?? (await getPendingUser());
    return translate(toLocale(user?.locale), message);
  } catch {
    return message;
  }
}

const ANONYMOUS_PER_IP = 10;
const ANONYMOUS_PER_MINUTE = 60;

/** Una acción sin sesión que falla (una pestaña vieja, o alguien probando) se anota, pero sin llenar los Logs: con un tope por minuto. */
const anonymousFailureLogged = (ip: string | null): boolean =>
  rateLimit(`action-anonymous:ip:${rateIp(ip ?? "?")}`, ANONYMOUS_PER_IP, 60_000) && rateLimit("action-anonymous:all", ANONYMOUS_PER_MINUTE, 60_000);

async function logAction(
  meta: ActionMeta,
  actx: { projectId?: string | null; details?: Record<string, unknown>; message?: string; label?: Label; noPresence?: boolean },
  start: number,
  level: "info" | "warn" | "error",
  message: string,
  extra?: Record<string, unknown>,
) {
  try {
    const [user, ctx] = await Promise.all([getCurrentUser().catch(() => null), requestContext()]);
    if (!user && level !== "info" && !anonymousFailureLogged(ctx.ip)) return;
    const rawArgs = meta.args ? Array.from(meta.args) : [];
    const first = rawArgs[0];
    const projectId =
      actx.projectId ??
      (first && typeof first === "object" && "projectId" in first && typeof first.projectId === "string" ? first.projectId : null);
    // Una acción que falla antes de saber su proyecto (validación, sin acceso) no puede marcar el registro como de un
    // proyecto privado, y cualquier administrador lo vería: de los argumentos (títulos, descripciones…) solo se guardan
    // los nombres de los campos. El motivo va en el mensaje y, en los de validación, en `issues`.
    const hidden = level !== "info" && !actx.projectId;
    const args = hidden ? argShape(rawArgs) : rawArgs;
    const details = hidden ? (argShape(actx.details ?? {}) as Record<string, unknown>) : actx.details;
    // log-sin-plantilla: el mensaje de una acción fallida es el texto del error (un texto fijo del diccionario, que la
    // página de Logs ya traduce) o el de describeAction, que trae su plantilla.
    logEvent({
      level,
      category: "action",
      action: meta.name,
      message,
      // La plantilla de describeAction, si el mensaje es el suyo: la página de Logs lo pinta en el idioma de quien lee.
      label: actx.label && message === actx.message ? actx.label : undefined,
      userId: user?.id ?? null,
      userName: user?.name ?? null,
      projectId,
      path: ctx.path,
      ip: ctx.ip,
      durationMs: performance.now() - start,
      details: { args, ...details, ...extra },
      noPresence: actx.noPresence,
    });
  } catch {
    // El registro nunca debe romper la acción.
  }
}

/**
 * Forma de unos argumentos sin sus valores: los objetos conservan los nombres de sus campos y cada valor queda en su tipo
 * («texto», «número»…); las listas, la forma de cada elemento (como mucho 10).
 */
function argShape(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined) return null;
  if (typeof value === "string") return "texto";
  if (typeof value === "number" || typeof value === "bigint") return "número";
  if (typeof value === "boolean") return "sí/no";
  if (value instanceof Date) return "fecha";
  if (typeof File !== "undefined" && value instanceof File) return "fichero";
  if (typeof FormData !== "undefined" && value instanceof FormData) return argShape(Object.fromEntries(value.entries()), depth);
  if (depth >= 4) return "…";
  if (Array.isArray(value)) {
    const items = value.slice(0, 10).map((v) => argShape(v, depth + 1));
    return value.length > 10 ? [...items, `… y ${value.length - 10} más`] : items;
  }
  if (typeof value === "object") return Object.fromEntries(Object.entries(value as Record<string, unknown>).slice(0, 40).map(([k, v]) => [k, argShape(v, depth + 1)]));
  return typeof value;
}
