// Textos de los avisos por tipo. Funciones puras, compartidas por el servidor (emails) y el cliente (lista de avisos).
import type { T } from "../i18n/core";
import { formatDay } from "./dates";

export type NotificationKind = "MENTION" | "ASSIGNED" | "DUE_CHANGED" | "COMMENT" | "REPLY" | "WAITING" | "PROJECT_TO_TEAM" | "REPORT_UNSUBSCRIBED" | "SHARE_REVOKED" | "ACCESS_REQUEST";

/** Avisos cuyo extracto es lo que alguien ha escrito (un comentario, una respuesta o el texto con la mención). */
export const quotesWriting = (kind: NotificationKind | undefined): boolean => kind === undefined || kind === "MENTION" || kind === "COMMENT" || kind === "REPLY";

/** Avisos de un proyecto, no de una tarea: llevan al proyecto y en `task` va el nombre del proyecto. */
export const isProjectNotice = (kind: NotificationKind): boolean => kind === "PROJECT_TO_TEAM" || kind === "REPORT_UNSUBSCRIBED" || kind === "SHARE_REVOKED" || kind === "ACCESS_REQUEST";

/**
 * Marca del extracto de un aviso ACCESS_REQUEST que va a quien pidió acceso («te ha dado acceso a…»). El de los
 * aprobadores («pide acceso a…») lleva el extracto vacío. Mismo tipo de enum para los dos: un valor nuevo exigiría otra versión.
 */
export const ACCESS_APPROVED_EXCERPT = "approved";

/** ¿Es el aviso de que te han dado acceso (y no el de que alguien lo pide)? */
export const isAccessApproved = (kind: NotificationKind, excerpt: string | undefined): boolean => kind === "ACCESS_REQUEST" && excerpt === ACCESS_APPROVED_EXCERPT;

/**
 * Adónde lleva un aviso de proyecto: al tablero (o a la tarea del enlace, si te han dado acceso), a Ajustes del proyecto →
 * Informes (la baja del informe semanal) o, la petición de acceso de otra persona, a Avisos, donde se aprueba.
 */
export function projectNoticePath(kind: NotificationKind, projectId: string, opts: { excerpt?: string; taskId?: string | null } = {}): string {
  if (kind === "ACCESS_REQUEST") {
    if (!isAccessApproved(kind, opts.excerpt)) return "/notifications";
    return opts.taskId ? `/p/${projectId}?task=${encodeURIComponent(opts.taskId)}` : `/p/${projectId}`;
  }
  return kind === "REPORT_UNSUBSCRIBED" ? `/p/${projectId}/settings?tab=informes` : `/p/${projectId}`;
}

const REVOKED_SEP = "";

/**
 * Extracto del aviso SHARE_REVOKED: quién revocó el enlace y de qué columna («quien␞columna», los dos con el separador
 * U+001E cambiado por un espacio y recortados para que la columna no se pierda al cortar el extracto). Lo escribe la
 * v1.75 al revocar el enlace a mano (notifyShareRevoked); la v1.74 ya sabe pintarlo.
 */
export function shareRevokedExcerpt(who: string, column: string): string {
  // Por puntos de código (no por unidades UTF-16): un emoji no se parte por la mitad.
  const part = (s: string, max: number) => [...s.replaceAll(REVOKED_SEP, " ")].slice(0, max).join("");
  return `${part(who, 80)}${REVOKED_SEP}${part(column, 110)}`;
}

/** Quién y qué columna de un aviso SHARE_REVOKED. */
export function shareRevokedParts(excerpt: string): { who: string; column: string } {
  const [who = "", ...rest] = excerpt.split(REVOKED_SEP);
  return { who, column: rest.join(" ") };
}

/** Quien provoca un aviso de proyecto: lo que guarda el extracto (la cuenta borrada, quien se dio de baja, quien revocó). */
export const projectNoticeActor = (kind: NotificationKind, excerpt: string): string => (kind === "SHARE_REVOKED" ? shareRevokedParts(excerpt).who : kind === "ACCESS_REQUEST" ? "" : excerpt);

/**
 * Frase de cabecera del aviso, con `{actor}` y `{task}` ya sustituidos por los textos recibidos. En un aviso de proyecto
 * `task` es el nombre del proyecto entre comillas y `actor`, lo que guarda el extracto: la cuenta borrada
 * (PROJECT_TO_TEAM) o quien se ha dado de baja del informe semanal (REPORT_UNSUBSCRIBED).
 * En SHARE_REVOKED la columna sale del extracto; quien escribe HTML (el email) la pasa ya escapada en `column`.
 * `note`: mención en una nota de Documentación (v1.77); `task` es entonces el nombre de la nota entre comillas.
 */
export function notificationHeadline(kind: NotificationKind, t: T, { note, ...vars }: { actor: string; task: string; excerpt?: string; column?: string; note?: boolean }): string {
  if (externalNotice(vars.excerpt)?.what === "done") return t("{actor} ha marcado como hecha {task}", vars);
  switch (kind) {
    case "PROJECT_TO_TEAM": return t("El proyecto {task} de {actor} ha pasado a ser de equipo al borrarse su cuenta", vars);
    case "REPORT_UNSUBSCRIBED": return t("{actor} se ha dado de baja del informe semanal de {task}", vars);
    case "SHARE_REVOKED": return t("{actor} ha revocado el enlace de la web de «{column}»", { actor: vars.actor, column: vars.column ?? shareRevokedParts(vars.excerpt ?? "").column });
    case "ACCESS_REQUEST": return isAccessApproved(kind, vars.excerpt) ? t("{actor} te ha dado acceso a {task}", vars) : t("{actor} pide acceso a {task}", vars);
    case "ASSIGNED": {
      // Un lote (alta masiva o importación): un solo aviso que enlaza a la primera tarea; la cabecera dice cuántas son.
      const n = vars.excerpt === undefined ? null : assignedBatchCount(vars.excerpt);
      return n !== null && n > 1 ? t("{actor} te ha asignado {n} tareas (entre ellas {task})", { ...vars, n }) : t("{actor} te ha asignado {task}", vars);
    }
    case "DUE_CHANGED": return t("{actor} ha cambiado la fecha límite de {task}", vars);
    case "COMMENT": return t("{actor} ha comentado en {task}", vars);
    case "WAITING": return t("{task} sigue esperando respuesta", vars);
    case "REPLY": return t("{actor} ha respondido a tu comentario en {task}", vars);
    default: return note ? t("{actor} te ha mencionado en la nota {task}", vars) : t("{actor} te ha mencionado en {task}", vars);
  }
}

/** El texto del aviso de cambio de fecha se guarda como «YYYY-MM-DD>YYYY-MM-DD» (vacío = sin fecha). */
export function dueChangeExcerpt(from: string | null, to: string | null): string {
  return `${from ?? ""}>${to ?? ""}`;
}

export function parseDueChange(excerpt: string): { from: string | null; to: string | null } {
  const [from = "", to = ""] = excerpt.split(">");
  return { from: from || null, to: to || null };
}

/** «3 oct → 5 oct», «Sin fecha → 5 oct»… en el idioma de quien lee. */
export function dueChangeText(excerpt: string, t: T, locale: string): string {
  const { from, to } = parseDueChange(excerpt);
  const show = (iso: string | null) => (iso ? formatDay(iso, undefined, locale) : t("Sin fecha"));
  return `${show(from)} → ${show(to)}`;
}

/** El aviso de espera guarda solo los días que lleva la tarea esperando. */
function waitingText(excerpt: string, t: T): string {
  const n = Number.parseInt(excerpt, 10);
  return Number.isFinite(n) ? t("Lleva {n} d en espera", { n }) : "";
}

/**
 * Aviso de asignación de un lote de tareas (alta masiva): se guarda solo el número, con un tabulador delante que el
 * extracto de un título nunca lleva (excerpt() convierte todo espacio en blanco en un espacio), y el texto «N tareas»
 * se pone al mostrarlo, en el idioma de quien lo lee.
 */
export function assignedBatchExcerpt(count: number): string {
  return `\t${count}`;
}

/** Número de tareas de un aviso de asignación en lote, o null si el aviso es de una sola tarea (el extracto es su título). */
export function assignedBatchCount(excerpt: string): number | null {
  const m = /^\t(\d+)$/.exec(excerpt);
  return m ? Number(m[1]) : null;
}

/** Texto bajo la cabecera del aviso, en el idioma de `t` (fechas con `locale`). */
export function notificationBody(kind: NotificationKind, excerpt: string, t: T, locale: string): string {
  const ext = externalNotice(excerpt);
  if (ext) excerpt = ext.text;
  switch (kind) {
    // El extracto guarda el nombre de la cuenta borrada (ya va en la cabecera).
    case "PROJECT_TO_TEAM": return t("Ahora lo ven los administradores. Ábrelo para darle miembros, añadirlo a tus proyectos o borrarlo.");
    // El extracto guarda quién se dio de baja (ya va en la cabecera).
    case "REPORT_UNSUBSCRIBED": return t("El informe ya no se envía. Solo esa persona puede volver a activarlo para sí misma; puedes elegir otro destinatario en Ajustes del proyecto → Informes.");
    case "SHARE_REVOKED": return t("Esa web ya no está disponible. Puedes generar otra desde la columna.");
    // El extracto de «te han dado acceso» es solo la marca; el de «pide acceso» va vacío.
    case "ACCESS_REQUEST": return isAccessApproved(kind, excerpt) ? "" : t("Apruébalo o recházalo en Avisos, en «Peticiones de acceso».");
    case "DUE_CHANGED": return dueChangeText(excerpt, t, locale);
    case "WAITING": return waitingText(excerpt, t);
    case "ASSIGNED": {
      const n = assignedBatchCount(excerpt);
      return n === null ? excerpt : n === 1 ? t("1 tarea") : t("{n} tareas", { n });
    }
    default: return excerpt;
  }
}

// --- Avisos de lo hecho desde «Compartir fuera» (sin cuenta) ---------------------------------------------------------
// Quien lo hace no es una persona de la app (actorId null): el extracto lleva delante su nombre («Proveedor (fuera)») y
// qué hizo, separados por un carácter de control que un extracto normal nunca trae. Los tipos de aviso son los de
// siempre (COMMENT para comentar y marcar como hecha, DUE_CHANGED para la fecha): sin valores nuevos del enum.

const EXT = "\u001E";
type ExternalWhat = "comment" | "done" | "due";
const EXT_WHAT: readonly ExternalWhat[] = ["comment", "done", "due"];

/** Extracto de un aviso de algo hecho desde fuera: «␞autor␞qué␞texto». */
export function externalExcerpt(author: string, what: ExternalWhat, text = ""): string {
  return `${EXT}${author.replaceAll(EXT, " ").slice(0, 200)}${EXT}${what}${EXT}${text}`;
}

/** Prefijo de los extractos de avisos hechos desde fuera (para buscarlos en la base de datos). */
export const EXTERNAL_EXCERPT_PREFIX = EXT;

/** Autor, qué hizo y el texto de un aviso hecho desde fuera; null si es un aviso normal. */
export function externalNotice(excerpt: string | undefined): { author: string; what: ExternalWhat; text: string } | null {
  if (!excerpt?.startsWith(EXT)) return null;
  const [, author = "", what = "", ...rest] = excerpt.split(EXT);
  return EXT_WHAT.includes(what as ExternalWhat) ? { author, what: what as ExternalWhat, text: rest.join(EXT) } : null;
}

/** Nombre de quien provoca el aviso: la persona, el autor de fuera o, si no se sabe, `fallback` («Alguien»). */
export function noticeActorName(actorName: string | null | undefined, excerpt: string, fallback: string): string {
  return actorName ?? externalNotice(excerpt)?.author ?? fallback;
}
