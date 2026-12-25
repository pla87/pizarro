// Filtros rápidos del tablero y texto del buscador: lógica pura, sin React.
import { weekBoundsIso } from "@/lib/dates";
import { mentionsToPlain } from "@/lib/mentions";
import { normalizeSearch } from "@/lib/search-accents";
import type { BoardTask } from "@/lib/types";

/** Valor de `assigneeId` para «solo las que no tienen responsable». */
export const NO_ASSIGNEE = "none";

export interface BoardFilters {
  /** Asignadas a mí. */
  mine: boolean;
  /** Con la fecha límite pasada y sin estar en una columna terminada. */
  overdue: boolean;
  /** Con fecha límite entre el lunes y el domingo de esta semana. */
  week: boolean;
  /** Cualquiera de estas etiquetas. */
  labelIds: string[];
  /** Cualquiera de estos tipos. */
  kindIds: string[];
  /** "" = cualquiera, NO_ASSIGNEE o el id de una persona. */
  assigneeId: string;
  /** Campo opcional «prioridad»: cualquiera de estas. */
  priorities: string[];
  /** Campo opcional «cliente»: cualquiera de estos (texto exacto). */
  clients: string[];
}

export const EMPTY_FILTERS: BoardFilters = { mine: false, overdue: false, week: false, labelIds: [], kindIds: [], assigneeId: "", priorities: [], clients: [] };

/** Cuántos filtros hay activos (cada grupo cuenta una vez). */
export function activeFilterCount(f: BoardFilters): number {
  return [f.mine, f.overdue, f.week, f.labelIds.length > 0, f.kindIds.length > 0, f.assigneeId !== "", f.priorities.length > 0, f.clients.length > 0].filter(Boolean).length;
}

export function filtersKey(userId: string, projectId: string): string {
  return `pz:board-filters:${userId}:${projectId}`;
}

const searchKey = (userId: string, projectId: string): string => `pz:board-search:${userId}:${projectId}`;

/**
 * Lo escrito en el buscador del tablero: vuelve al recargar, como los filtros, por persona y proyecto. A diferencia de ellos,
 * solo en esta pestaña (sessionStorage): una búsqueda de otro día no esconde tarjetas al volver.
 */
export function readBoardSearch(userId: string, projectId: string): string {
  try {
    return window.sessionStorage.getItem(searchKey(userId, projectId)) ?? "";
  } catch {
    return "";
  }
}

export function saveBoardSearch(userId: string, projectId: string, text: string): void {
  try {
    if (text.trim()) window.sessionStorage.setItem(searchKey(userId, projectId), text);
    else window.sessionStorage.removeItem(searchKey(userId, projectId));
  } catch {
    // Sin almacenamiento: la búsqueda vale igualmente hasta recargar.
  }
}

const strings = (v: unknown, max = 100): string[] => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === "string"))].slice(0, max) : []);

/** Lee lo guardado en localStorage; cualquier cosa rara da «sin filtros». */
export function parseStoredFilters(raw: string | null): BoardFilters {
  if (!raw) return EMPTY_FILTERS;
  try {
    const v = JSON.parse(raw) as Record<string, unknown> | null;
    if (!v || typeof v !== "object") return EMPTY_FILTERS;
    return {
      mine: v.mine === true,
      overdue: v.overdue === true,
      week: v.week === true,
      labelIds: strings(v.labelIds),
      kindIds: strings(v.kindIds),
      assigneeId: typeof v.assigneeId === "string" ? v.assigneeId : "",
      priorities: strings(v.priorities, 4),
      clients: strings(v.clients, 200),
    };
  } catch {
    return EMPTY_FILTERS;
  }
}

/** Quita lo que ya no existe (etiqueta borrada, tipo oculto, persona que dejó el proyecto) para que no oculte tarjetas sin motivo visible. */
export function sanitizeFilters(f: BoardFilters, valid: { labels: Set<string>; kinds: Set<string>; users: Set<string>; priorities?: Set<string>; clients?: Set<string> }): BoardFilters {
  const labelIds = f.labelIds.filter((id) => valid.labels.has(id));
  const kindIds = f.kindIds.filter((id) => valid.kinds.has(id));
  const assigneeId = f.assigneeId === NO_ASSIGNEE || valid.users.has(f.assigneeId) ? f.assigneeId : "";
  // Prioridad y cliente solo filtran si el proyecto tiene activado el campo (valid.priorities / valid.clients vacíos = desactivado).
  const priorities = valid.priorities ? f.priorities.filter((p) => valid.priorities!.has(p)) : f.priorities;
  const clients = valid.clients ? f.clients.filter((c) => valid.clients!.has(c)) : f.clients;
  if (labelIds.length === f.labelIds.length && kindIds.length === f.kindIds.length && assigneeId === f.assigneeId && priorities.length === f.priorities.length && clients.length === f.clients.length) return f;
  return { ...f, labelIds, kindIds, assigneeId, priorities, clients };
}

interface FilterContext {
  currentUserId: string;
  /** Hoy, YYYY-MM-DD. */
  today: string;
  /** Columnas terminadas (las tareas en ellas no están «vencidas»). */
  doneColumnIds: Set<string>;
}

/** Todos los filtros activos deben cumplirse (Y); dentro de etiquetas y de tipos basta uno (O). */
export function taskMatchesFilters(task: BoardTask, f: BoardFilters, ctx: FilterContext): boolean {
  if (f.mine && task.assigneeId !== ctx.currentUserId) return false;
  if (f.overdue && !(task.dueDate && task.dueDate < ctx.today && !ctx.doneColumnIds.has(task.columnId))) return false;
  if (f.week) {
    const { start, end } = weekBoundsIso(ctx.today);
    if (!task.dueDate || task.dueDate < start || task.dueDate > end) return false;
  }
  if (f.labelIds.length && !task.labelIds.some((id) => f.labelIds.includes(id))) return false;
  if (f.kindIds.length && !f.kindIds.includes(task.kindId)) return false;
  if (f.priorities.length && !(task.priority && f.priorities.includes(task.priority))) return false;
  if (f.clients.length && !(task.client && f.clients.includes(task.client))) return false;
  if (f.assigneeId === NO_ASSIGNEE ? task.assigneeId !== null : f.assigneeId !== "" && task.assigneeId !== f.assigneeId) return false;
  return true;
}

/** Nombres con los que también se encuentra una tarea (tipo, responsable, etiquetas) y si cuenta su cliente. */
export interface SearchNames {
  kindName: ReadonlyMap<string, string>;
  userName: ReadonlyMap<string, string>;
  labelName: ReadonlyMap<string, string>;
  clientEnabled: boolean;
}

// Texto ya normalizado de cada tarea, por juego de nombres y por versión de la tarea. Las tareas son inmutables (un cambio
// crea otro objeto, y mergeTasks conserva el de las que no cambian), así que el objeto hace de id + versión: al escribir
// en el buscador no se vuelve a normalizar nada y, cuando cambia una tarea, solo se recalcula la suya. Con otros nombres
// (etiqueta renombrada, persona nueva…) se empieza un juego nuevo; los anteriores los libera el recolector.
const searchTexts = new WeakMap<SearchNames, WeakMap<BoardTask, string>>();

/** Lo que busca el buscador del tablero en una tarea (título, tipo, responsable, etiquetas y cliente), en minúsculas y sin tildes. */
export function taskSearchText(task: BoardTask, names: SearchNames): string {
  let byTask = searchTexts.get(names);
  if (!byTask) searchTexts.set(names, (byTask = new WeakMap()));
  let text = byTask.get(task);
  if (text === undefined) {
    const parts = [mentionsToPlain(task.title), names.kindName.get(task.kindId), task.assigneeId ? names.userName.get(task.assigneeId) : "", ...task.labelIds.map((id) => names.labelName.get(id)), names.clientEnabled ? task.client : ""];
    text = normalizeSearch(parts.join(" "));
    byTask.set(task, text);
  }
  return text;
}

/** Palabras de lo buscado, normalizadas igual que el texto de las tareas (deben aparecer todas). */
export function searchTerms(query: string): string[] {
  return normalizeSearch(query).split(/\s+/).filter(Boolean);
}
