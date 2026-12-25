// Almacenamiento de los borradores locales (localStorage, `pz-draft-*`), sin React: lo usan drafts.ts (tareas nuevas
// y en edición) y la caja de comentarios. Cada entrada guarda { at, value } y caduca a los 7 días (los comentarios, al día).

import { cutText } from "@/lib/graphemes";
import { newRetryKey, type RetryKeys } from "@/lib/retry-key";
import { textHash } from "@/lib/text-version";

const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

/** Borra todos los borradores locales (`pz-draft-*`); las preferencias de filtros del tablero se conservan. */
function clearAllDrafts(): void {
  try {
    for (const key of Object.keys(localStorage)) if (key.startsWith("pz-draft-")) localStorage.removeItem(key);
  } catch {
    // Sin acceso a localStorage no hay borradores que borrar.
  }
}

/** Lee un borrador; si tiene más de `maxAgeMs` (o la fecha es ilegible) lo borra y devuelve null. */
export function readDraft<T>(key: string, maxAgeMs = MAX_AGE_MS): T | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const { at, value } = JSON.parse(raw) as { at: number; value: T };
    if (!(Date.now() - at <= maxAgeMs)) {
      localStorage.removeItem(key);
      return null;
    }
    return value;
  } catch {
    return null;
  }
}

/** Guarda un borrador con la hora actual (null lo borra). */
export function writeDraft(key: string, value: unknown): void {
  try {
    if (value == null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify({ at: Date.now(), value }));
  } catch {
    // Sin almacenamiento (modo privado, cuota): no hay borrador.
  }
}

/** Borradores locales de las notas de Documentación (por persona y nota; los usa NoteEditor). */
const NOTE_DRAFT_PREFIX = "pz-draft-note:";
const RELEASE_DRAFT_PREFIX = "pz-draft-release:";
const PLAN_DRAFT_PREFIX = "pz-draft-plan:";
export const noteDraftKey = (userId: string, docId: string) => `${NOTE_DRAFT_PREFIX}${userId}:${docId}`;

/**
 * Lo que hay que borrar al cerrar sesión: los borradores de comentarios (nuevos o en edición), de notas, de la release y del plan siempre (los de
 * comentarios pueden contener menciones y texto a medio escribir de una tarea ajena; los otros, cientos de miles de caracteres de un
 * proyecto que puede ser privado, y en un equipo compartido sobrevivirían al cierre de sesión); el resto de borradores, solo si
 * la persona lo pidió en su perfil.
 */
export function clearDraftsOnLogout(all: boolean): void {
  if (all) return clearAllDrafts();
  try {
    const always = [COMMENT_PREFIX, COMMENT_EDIT_PREFIX, NOTE_DRAFT_PREFIX, RELEASE_DRAFT_PREFIX, PLAN_DRAFT_PREFIX, KEY_PREFIX];
    for (const key of Object.keys(localStorage)) if (always.some((p) => key.startsWith(p))) localStorage.removeItem(key);
  } catch {
    // Sin acceso a localStorage no hay borradores que borrar.
  }
}

export function clearDraft(key: string): void {
  writeDraft(key, null);
}

// --- El mismo borrador con dos pestañas abiertas --------------------------------------------------------------
// Título y descripción de una tarea y «Nueva tarea» se guardan cada pocos segundos: con la misma tarea abierta en dos
// pestañas, la que no se toca borraba el borrador de la otra (o le ponía encima el texto de antes).

const stored = (key: string): string | null => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};

/** Lo escrito, para saber si ha cambiado (la versión de partida, `base`, no es algo que se escriba). */
const typed = (value: unknown): string | null => (value == null ? null : JSON.stringify({ ...(value as object), base: undefined }));

export interface DraftSlot {
  /** Guarda lo escrito en esta pestaña (null: nada pendiente). `leaving`: la página se oculta o el diálogo se cierra. */
  save: (value: unknown, leaving?: boolean) => void;
  /** Quita el borrador (guardado o descartado) si es el de esta pestaña. */
  clear: () => void;
}

/**
 * El borrador `key` visto desde una pestaña. Solo escribe lo que se ha cambiado en ella (o lo repone si ya no está y aquí sigue
 * a medias) y solo borra el que ha escrito o recuperado ella. `restored`: el borrador con el que se ha abierto, si lo hay, y
 * `now` lo que se ve al abrir.
 */
export function draftSlot(key: string, restored: unknown, now: unknown): DraftSlot {
  let mine: string | null = null;
  let last: string | null = null;
  if (restored) {
    last = typed(now);
    const raw = stored(key);
    if (raw !== null && JSON.stringify(readDraft(key)) === JSON.stringify(restored)) mine = raw;
  }
  let touched = false;
  const clear = () => {
    if (mine !== null && stored(key) === mine) clearDraft(key);
    mine = null;
  };
  return {
    clear,
    save: (value, leaving = false) => {
      const text = typed(value);
      const changed = text !== last;
      last = text;
      if (text === null) return clear();
      touched ||= changed;
      if (!touched) return;
      const there = stored(key);
      if (!changed && (leaving ? there === mine : there) && there !== null) return;
      writeDraft(key, value);
      mine = stored(key);
    },
  };
}

// --- Clave de reintento, junto al borrador ---------------------------------------------------------------------
// Un envío que llega al servidor pero cuya respuesta se pierde deja el borrador: al recargar se vuelve a proponer y, con una
// clave nueva, se guardaba otra vez. Aquí la clave (lib/retry-key.ts) sobrevive a la recarga y a cerrar la tarea.

const KEY_PREFIX = "pz-draft-key:";
const KEY_MAX_AGE_MS = 24 * 60 * 60 * 1000;

/**
 * Como `retryKeys`, para lo que tiene borrador (`draftKey`). Se guarda una huella del contenido, no el contenido. `done` se
 * llama también al vaciar o descartar lo escrito: lo mismo escrito otra vez más tarde es otro envío.
 */
export function storedRetryKeys(draftKey: string): RetryKeys {
  const slot = KEY_PREFIX + draftKey;
  let current: { sig: string; key: string } | null = null;
  return {
    keyFor(content) {
      const sig = textHash(JSON.stringify(content));
      const saved = current ?? readDraft<{ sig: string; key: string }>(slot, KEY_MAX_AGE_MS);
      current = saved?.sig === sig && typeof saved.key === "string" ? saved : { sig, key: newRetryKey() };
      writeDraft(slot, current);
      return current.key;
    },
    done() {
      current = null;
      clearDraft(slot);
    },
  };
}

// --- «Varias tareas» --------------------------------------------------------------------

/** «Varias tareas»: la lista a medio escribir y lo elegido para todas. */
export interface BulkTaskDraft {
  text: string;
  columnId: string;
  kindId: string;
  /** El tipo se eligió a mano (no es el de la columna). */
  kindPicked: boolean;
  /** Tipo propio de cada línea (ver BulkTaskDialog). */
  overrides: Record<string, string>;
  assigneeId: string;
  dueDate: string;
  deliverableId: string;
  labelIds: string[];
  withSubtasks: boolean;
  priority: string;
  client: string;
}

export const bulkDraftKey = (userId: string, projectId: string) => `pz-draft-bulk:${userId}:${projectId}`;

/** La lista guardada, si la hay y tiene forma de lista (lo leído de localStorage puede venir incompleto). */
export function readBulkDraft(userId: string, projectId: string): BulkTaskDraft | null {
  const d = readDraft<Partial<BulkTaskDraft>>(bulkDraftKey(userId, projectId));
  if (!d || typeof d.text !== "string" || !d.text.trim()) return null;
  const str = (v: unknown) => (typeof v === "string" ? v : "");
  return {
    text: d.text, columnId: str(d.columnId), kindId: str(d.kindId), kindPicked: d.kindPicked === true,
    overrides: d.overrides && typeof d.overrides === "object" ? d.overrides : {},
    assigneeId: str(d.assigneeId), dueDate: str(d.dueDate), deliverableId: str(d.deliverableId),
    labelIds: Array.isArray(d.labelIds) ? d.labelIds.filter((x) => typeof x === "string") : [],
    withSubtasks: d.withSubtasks === true, priority: str(d.priority), client: str(d.client),
  };
}

// --- «Generar release» ------------------------------------------------------------------

/** El texto retocado del paso 2 y lo que hace falta para seguir desde ahí (desplegar comprueba en el servidor que siga valiendo). */
export interface ReleaseDraft {
  text: string;
  title: string;
  titleEdited: boolean;
  headerId: string;
  footerId: string;
  destination: "IN_PRODUCTION" | "ARCHIVE";
  /** Número con el que se generó el texto. */
  number: number;
  /** Tareas de la lista del paso 1 y, tal como estaban al generar, las del texto. */
  taskIds: string[];
  tasks: { taskId: string; columnId: string; title: string; kindId: string; evergreen: boolean }[];
  codes: { taskId: string; code: string }[];
  zipItems: { taskId: string; code: string; count: number }[];
  zipFiles: [string, string][];
}

export const releaseDraftKey = (userId: string, projectId: string) => `${RELEASE_DRAFT_PREFIX}${userId}:${projectId}`;

/** La release a medias, si la hay entera (lo leído de localStorage puede venir incompleto). */
export function readReleaseDraft(userId: string, projectId: string): ReleaseDraft | null {
  const d = readDraft<Partial<ReleaseDraft>>(releaseDraftKey(userId, projectId));
  if (!d || typeof d.text !== "string" || !d.text.trim() || typeof d.title !== "string" || typeof d.number !== "number") return null;
  return [d.taskIds, d.tasks, d.codes, d.zipItems, d.zipFiles].every(Array.isArray) ? (d as ReleaseDraft) : null;
}

// --- «Generar plan de trabajo» ------------------------------------------------------------

/** El texto retocado del paso 2 del plan de una columna y lo elegido para él. */
export interface PlanDraft {
  text: string;
  headerId: string;
  footerId: string;
  /** Tareas del plan. */
  chosen: string[];
  zipItems: { taskId: string; folder: string; count: number }[];
  zipTooMany: boolean;
  moveOn: boolean;
  moveTo: string;
}

export const planDraftKey = (userId: string, columnId: string) => `${PLAN_DRAFT_PREFIX}${userId}:${columnId}`;

/** El plan a medias de esa columna, si lo hay entero (como readReleaseDraft). */
export function readPlanDraft(userId: string, columnId: string): PlanDraft | null {
  const d = readDraft<Partial<PlanDraft>>(planDraftKey(userId, columnId));
  if (!d || typeof d.text !== "string" || !d.text.trim() || typeof d.moveTo !== "string") return null;
  return [d.chosen, d.zipItems].every(Array.isArray) ? (d as PlanDraft) : null;
}

// --- Borradores de tareas en edición ---------------------------------------------------
// Uno por tarea: con dos pestañas abiertas, o al pasar a otra tarea con la primera sin guardar, el de una ya no pisa el
// de la otra (hasta la v1.84 había uno solo por proyecto).

export interface EditTaskDraft {
  taskId: string;
  /** Título escrito y no guardado (si difiere del de la tarea). */
  title?: string;
  /** Descripción en edición (si se estaba editando). */
  description?: string;
  /**
   * Versión del texto sobre la que se escribió (TaskDetail.textVersion). Al recuperar el borrador se guarda contra ella:
   * si otra persona cambió el texto entretanto, se avisa del conflicto en vez de pisar su cambio.
   */
  base?: string | null;
}

const EDIT_PREFIX = "pz-draft-edit:";
export const editDraftKey = (userId: string, projectId: string, taskId: string) => `${EDIT_PREFIX}${userId}:${projectId}:${taskId}`;

/** El borrador de una tarea, si guarda título o descripción (lo leído de localStorage puede venir incompleto). */
export function readEditDraft(userId: string, projectId: string, taskId: string): EditTaskDraft | null {
  adoptOldEditDraft(userId, projectId);
  const draft = readDraft<EditTaskDraft>(editDraftKey(userId, projectId, taskId));
  return draft && draft.taskId === taskId && (draft.title !== undefined || draft.description !== undefined) ? draft : null;
}

/** El último guardado en el proyecto de una tarea que siga en el tablero (`exists`): el que se reabre al volver. */
export function latestEditDraft(userId: string, projectId: string, exists: (taskId: string) => boolean): EditTaskDraft | null {
  adoptOldEditDraft(userId, projectId);
  const prefix = editDraftKey(userId, projectId, "");
  let latest: { at: number; draft: EditTaskDraft } | null = null;
  try {
    for (const key of Object.keys(localStorage)) {
      if (!key.startsWith(prefix)) continue;
      // Al leerlos se van los caducados.
      const draft = readEditDraft(userId, projectId, key.slice(prefix.length));
      if (!draft || !exists(draft.taskId)) continue;
      const { at } = JSON.parse(localStorage.getItem(key) ?? "") as { at: number };
      if (!latest || at > latest.at) latest = { at, draft };
    }
  } catch {
    // Sin acceso a localStorage no hay borradores.
  }
  return latest?.draft ?? null;
}

/** El único por proyecto de antes pasa al sitio de su tarea (sin pisar el que ya haya). */
function adoptOldEditDraft(userId: string, projectId: string): void {
  try {
    const old = `${EDIT_PREFIX}${userId}:${projectId}`;
    const raw = localStorage.getItem(old);
    if (raw === null) return;
    localStorage.removeItem(old);
    const taskId = (JSON.parse(raw) as { value?: { taskId?: unknown } }).value?.taskId;
    if (typeof taskId !== "string" || !taskId) return;
    const key = editDraftKey(userId, projectId, taskId);
    if (localStorage.getItem(key) === null) localStorage.setItem(key, raw);
  } catch {
    // Ilegible: no se recupera.
  }
}

// --- Borradores de comentarios -------------------------------------------------------
// Lo escrito en la caja de comentario (y a quién se responde) se guarda en el navegador al momento, por usuario y
// tarea: cerrar el detalle, recargar o un error al enviar no lo pierden. Caducan al día; enviar o vaciar la caja los borra.

const COMMENT_PREFIX = "pz-draft-comment:";
export const COMMENT_DRAFT_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export interface CommentDraft {
  /** Texto en formato guardado (con las menciones como @[Nombre](user:ID)). */
  text: string;
  /** Comentario al que se respondía (lo justo para pintar «Respondiendo a…»). */
  replyTo?: { id: string; authorName: string | null; body: string } | null;
}

export const commentDraftKey = (userId: string, taskId: string) => `${COMMENT_PREFIX}${userId}:${taskId}`;

export function readCommentDraft(userId: string, taskId: string): CommentDraft | null {
  const value = readDraft<CommentDraft>(commentDraftKey(userId, taskId), COMMENT_DRAFT_MAX_AGE_MS);
  if (!value || typeof value.text !== "string" || !value.text.trim()) return null;
  const r = value.replyTo;
  const replyTo = r && typeof r.id === "string" && typeof r.body === "string" ? { id: r.id, authorName: typeof r.authorName === "string" ? r.authorName : null, body: r.body } : null;
  return { text: value.text, replyTo };
}

/** Guarda el borrador; sin texto (caja vacía o solo espacios) lo borra. */
export function saveCommentDraft(userId: string, taskId: string, draft: CommentDraft | null): void {
  const key = commentDraftKey(userId, taskId);
  if (!draft || !draft.text.trim()) return clearDraft(key);
  const replyTo = draft.replyTo ? { id: draft.replyTo.id, authorName: draft.replyTo.authorName, body: cutText(draft.replyTo.body, 200) } : null;
  writeDraft(key, { text: draft.text, replyTo });
}

// El de un comentario propio que se está editando, con las mismas reglas que el nuevo (uno por persona y tarea).

const COMMENT_EDIT_PREFIX = "pz-draft-comment-edit:";

export interface CommentEditDraft {
  /** Comentario que se edita y su fecha (para saber si es de los que aún no se han cargado). */
  id: string;
  createdAt: string;
  /** Texto en formato guardado, como en CommentDraft. */
  text: string;
  /** Huella (`textHash`) del texto sobre el que se escribió: si el comentario ha cambiado entretanto, se elige qué se queda. */
  base: string;
}

export const commentEditDraftKey = (userId: string, taskId: string) => `${COMMENT_EDIT_PREFIX}${userId}:${taskId}`;

export function readCommentEditDraft(userId: string, taskId: string): CommentEditDraft | null {
  const value = readDraft<CommentEditDraft>(commentEditDraftKey(userId, taskId), COMMENT_DRAFT_MAX_AGE_MS);
  if (!value || [value.id, value.createdAt, value.text, value.base].some((x) => typeof x !== "string") || !value.text.trim()) return null;
  return { id: value.id, createdAt: value.createdAt, text: value.text, base: value.base };
}

/** Guarda el borrador; null o sin texto lo borra. */
export function saveCommentEditDraft(userId: string, taskId: string, draft: CommentEditDraft | null): void {
  writeDraft(commentEditDraftKey(userId, taskId), draft?.text.trim() ? draft : null);
}

// --- Borrador de la subtarea nueva ----------------------------------------------------
// Lo escrito en «Añadir subtarea…», al momento, por persona y tarea. Caduca y se borra al cerrar sesión como el del título.

const SUBTASK_PREFIX = "pz-draft-subtask:";
export const subtaskDraftKey = (userId: string, taskId: string) => `${SUBTASK_PREFIX}${userId}:${taskId}`;

export function readSubtaskDraft(userId: string, taskId: string): string {
  const value = readDraft<unknown>(subtaskDraftKey(userId, taskId));
  return typeof value === "string" ? value : "";
}

/** Guarda el borrador; sin texto lo borra. */
export function saveSubtaskDraft(userId: string, taskId: string, title: string): void {
  writeDraft(subtaskDraftKey(userId, taskId), title.trim() ? title : null);
}

/** Borra las claves de reintento y los borradores de comentario y de subtarea caducados (o ilegibles) de todas las tareas. */
export function purgeExpiredCommentDrafts(now = Date.now()): void {
  const ages = [[COMMENT_PREFIX, COMMENT_DRAFT_MAX_AGE_MS], [COMMENT_EDIT_PREFIX, COMMENT_DRAFT_MAX_AGE_MS], [SUBTASK_PREFIX, MAX_AGE_MS], [KEY_PREFIX, KEY_MAX_AGE_MS]] as const;
  try {
    for (const key of Object.keys(localStorage)) {
      const maxAge = ages.find(([p]) => key.startsWith(p))?.[1];
      if (maxAge === undefined) continue;
      let at: unknown = null;
      try {
        at = (JSON.parse(localStorage.getItem(key) ?? "") as { at?: unknown }).at;
      } catch {
        // Ilegible: se borra.
      }
      if (typeof at !== "number" || !(now - at <= maxAge)) localStorage.removeItem(key);
    }
  } catch {
    // Sin acceso a localStorage no hay nada que limpiar.
  }
}
