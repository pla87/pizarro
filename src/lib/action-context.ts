import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";
import type { UndoOp } from "./undo";
import { fitsTemplate, renderLabelEs, type Label, type Params } from "./undo-label";

/** Cambio que se anota en el historial de una tarea (ver task-events.ts). */
export interface TaskEventInput {
  taskId: string;
  /** create, update, move, done, archive, restore, subtask, comment, other… */
  code: string;
  label: Label;
}

// Contexto de la acción en curso, para que el registro de actividad diga qué pasó y en qué proyecto.
export interface ActionContext {
  message?: string;
  /** Plantilla traducible de la acción (para el texto del deshacer en el idioma del usuario). */
  label?: Label;
  projectId?: string | null;
  /** El proyecto anotado es privado: los logs lo ocultan aunque se borre antes de escribirse. */
  projectIsPrivate?: boolean;
  /** Quien actúa no está en el proyecto (pedir acceso): sus registros no le marcan como presente en el tablero. */
  noPresence?: boolean;
  details?: Record<string, unknown>;
  /** Operaciones inversas para deshacer la acción (ver undo.ts). */
  undo?: UndoOp[];
  /** Tarea afectada si es solo una (null si son varias): contexto del deshacer. */
  taskId?: string | null;
  /**
   * Todas las tarjetas que la acción ha creado, cambiado o quitado del tablero (noteTask y noteTasks). El canal en vivo
   * las anuncia y las demás pestañas piden solo esas en vez del tablero entero (ver livePatch.ts).
   */
  liveTaskIds?: Set<string>;
  /** Historial de tareas: si la acción lo fija, sustituye al que se deduce de la etiqueta; [] = no anotar nada. */
  events?: TaskEventInput[];
  /** La acción cambió datos que el cliente no recibe en su resultado (p. ej. posiciones de otras tarjetas): su propia pestaña también debe refrescarse. */
  refreshOwnTab?: boolean;
  /** Se rellena con el id de la entrada de deshacer que cree runAction (ver trackUndoEntry). */
  undoRef?: { id?: string };
  /** La acción no cambió nada (p. ej. un deshacer que espera confirmación): no se avisa a las demás pestañas. */
  noPublish?: boolean;
  /**
   * Cubo propio del tope de envíos externos de los avisos que provoca la acción (notify.ts), en lugar del de su autor o
   * del sistema, con su tope por hora: lo hecho desde «Compartir fuera» cuenta por enlace (`share:<id>`).
   */
  notifyBucket?: { key: string; limit: number };
}

export const actionContext = new AsyncLocalStorage<ActionContext>();

/**
 * Texto legible de lo que ha hecho la acción («Movió «X» de A a B»), con datos extra opcionales.
 * Con plantilla traducible: `describeAction("Movió «{task}» a «{col}»", { task, col }, details)`.
 * El registro guarda el texto en español; la etiqueta del deshacer se traduce al leerla.
 * Sin variables, `describeAction(texto, details)` sigue valiendo (texto plano, sin traducir).
 */
export function describeAction(message: string, details?: Record<string, unknown>): void;
export function describeAction(template: string, params: Params, details?: Record<string, unknown>): void;
export function describeAction(message: string, a?: Record<string, unknown> | Params, b?: Record<string, unknown>): void {
  const store = actionContext.getStore();
  if (!store) return;
  const isParams = b !== undefined || (a !== undefined && fitsTemplate(message, a));
  if (isParams) {
    const label: Label = { k: message, p: a as Params };
    store.label = label;
    store.message = renderLabelEs(label);
  } else {
    store.label = undefined;
    store.message = message;
  }
  const details = isParams ? b : (a as Record<string, unknown> | undefined);
  if (details) store.details = { ...store.details, ...details };
}

/** Tarea afectada por la acción; si se anotan dos distintas, la acción no es de una sola tarea. */
export function noteTask(taskId: string | null | undefined): void {
  const store = actionContext.getStore();
  if (!store || !taskId) return;
  if (store.taskId === undefined) store.taskId = taskId;
  else if (store.taskId !== taskId) store.taskId = null;
  (store.liveTaskIds ??= new Set()).add(taskId);
}

/**
 * Otras tarjetas que la acción ha creado, cambiado o quitado (las de una acción en bloque, la copia de un duplicado, la
 * siguiente aparición de una repetición): solo para el canal en vivo, sin tocar la tarea del deshacer (`taskId`).
 */
export function noteTasks(taskIds: Iterable<string>): void {
  const store = actionContext.getStore();
  if (!store) return;
  const set = (store.liveTaskIds ??= new Set());
  for (const id of taskIds) set.add(id);
}

/** Proyecto afectado por la acción (lo anotan las comprobaciones de acceso). */
export function noteProject(projectId: string | null | undefined, isPrivate?: boolean): void {
  const store = actionContext.getStore();
  if (!store || !projectId) return;
  if (!store.projectId) store.projectId = projectId;
  if (isPrivate && store.projectId === projectId) store.projectIsPrivate = true;
}

/**
 * La acción la hace alguien de fuera del proyecto (p. ej. pedir acceso): no cuenta como presencia en su tablero ni hace
 * refrescar los tableros de sus miembros (no cambia nada que vean).
 */
export function noteOutsider(): void {
  const store = actionContext.getStore();
  if (!store) return;
  store.noPresence = true;
  store.noPublish = true;
}

/** La acción no cambió nada al final (p. ej. «Mover a…» la columna en la que ya estaban): no refresca otros tableros. */
export function skipPublish(): void {
  const store = actionContext.getStore();
  if (store) store.noPublish = true;
}

/**
 * Anota un cambio en el historial de la tarea (con varias llamadas, solo cuentan las explícitas). `first`: delante de los
 * ya anotados (la línea que resume una acción que se decide al final, p. ej. «Pegó el contenido de una tarea en JSON»).
 */
export function recordTaskEvent(taskId: string, code: string, label: Label, first = false): void {
  const store = actionContext.getStore();
  if (!store) return;
  const events = (store.events ??= []);
  if (first) events.unshift({ taskId, code, label });
  else events.push({ taskId, code, label });
}

/** La acción no deja rastro en el historial (p. ej. reordenar sin cambiar de columna). */
export function skipTaskEvents(): void {
  const store = actionContext.getStore();
  if (store) store.events ??= [];
}

/**
 * Referencia que runAction rellenará con el id de la entrada de deshacer de esta acción (se guarda
 * después de ejecutarla). La acción la devuelve en su resultado y el cliente la lee ya rellena.
 */
export function trackUndoEntry(): { id?: string } {
  const ref: { id?: string } = {};
  const store = actionContext.getStore();
  if (store) store.undoRef = ref;
  return ref;
}

/** Avisa de que la acción tocó datos ajenos a su resultado: la pestaña que la lanzó no puede saltarse el refresco. */
export function needOwnRefresh(): void {
  const store = actionContext.getStore();
  if (store) store.refreshOwnTab = true;
}
