"use client";

import { createContext, useContext, useSyncExternalStore } from "react";
import type { BoardColumn, BoardData, BoardTask, CardStyleValue, DeliverableOption, EditorModeValue, KindOption, LabelOption, UserOption } from "@/lib/types";

import { countSelected, tasksById, type BoardStores } from "./stores";
import type { MoveTurns } from "./moveTurns";

/**
 * Contexto estable del tablero: datos casi estáticos y funciones. NO cambia al seleccionar ni al editar una tarea,
 * así que usarlo no obliga a redibujar. El estado rápido va aparte: `useTask(id)`, `useIsSelected(id)`, etc.
 */
export interface BoardApi {
  project: BoardData["project"];
  users: UserOption[];
  currentUserId: string;
  columns: BoardColumn[];
  labels: LabelOption[];
  deliverables: DeliverableOption[];
  kinds: KindOption[];
  kindById: Map<string, KindOption>;
  cardStyle: CardStyleValue;
  editorMode: EditorModeValue;
  /** Táctil: las tarjetas se arrastran solo desde su asa. */
  dragHandle: boolean;
  google: { enabled: boolean; connected: boolean };
  today: string;
  /** Puede añadir personas al proyecto (Ajustes del proyecto → General): administradores y, si es privado, sus miembros. */
  canManageMembers: boolean;
  setLabels: React.Dispatch<React.SetStateAction<LabelOption[]>>;
  /** Almacenes del estado rápido (tareas y selección); se leen con los hooks del final de este archivo. */
  stores: BoardStores;
  /** Lectura puntual (en manejadores, no al dibujar): una tarea por id o todas. Para dibujar, `useTask`. */
  getTask: (id: string) => BoardTask | undefined;
  getTasks: () => BoardTask[];
  upsertTask: (task: BoardTask) => void;
  /** Admite un parche o una función (para actualizaciones concurrentes sin perder cambios). */
  patchTask: (id: string, patch: Partial<BoardTask> | ((task: BoardTask) => Partial<BoardTask>)) => void;
  removeTask: (id: string) => void;
  /** Turnos de los movimientos de tarjetas (moveTurns.ts): también el cambio de columna desde el detalle pasa por ellos. */
  moveTurns: MoveTurns;
  setColumns: React.Dispatch<React.SetStateAction<BoardColumn[]>>;
  openTask: (id: string) => void;
  /** `evergreen`: crear la tarea como fija en la columna (la de la release o una de plan para IA). */
  openNewTask: (columnId?: string, evergreen?: boolean, files?: File[]) => void;
  /** Tras crear una tarea: en móvil muestra su columna; en todas partes lleva la tarjeta a la vista (sin mover lo que ya se ve) con un destello breve. */
  revealTask: (id: string) => void;
  /** ¿La oculta ahora el buscador o el filtro activo? (lectura puntual, para avisarlo al crear). */
  hiddenByFilter: (task: BoardTask) => boolean;
  openRelease: (columnId: string) => void;
  /** Selección actual, lectura puntual. Para dibujar, `useIsSelected` / `useSelectionSize`. */
  getSelected: () => ReadonlySet<string>;
  clearSelection: () => void;
  toggleSelected: (id: string) => void;
  /** Mayús+clic en una tarjeta: selecciona desde la última marcada hasta ella (en su columna, las que se ven). */
  selectRangeTo: (id: string) => void;
  /** Mayús+↓/↑ en una tarjeta: amplía (o, al volver, encoge) la selección hacia la siguiente/anterior de su columna y le pasa el foco. */
  extendSelection: (id: string, dir: -1 | 1) => void;
  /** Marca (o desmarca) de golpe varias tareas, p. ej. todas las de una columna. */
  setSelectedMany: (ids: string[], on: boolean) => void;
  /** Atajos de tarjeta (ver cardActions.ts): cada uno hace el cambio optimista, avisa y deshace si falla. */
  assignToMe: (id: string) => void;
  moveToAdjacentColumn: (id: string, dir: -1 | 1) => void;
  /** Sube (-1) o baja (1) la tarjeta un puesto dentro de su columna. */
  moveWithinColumn: (id: string, dir: -1 | 1) => void;
  /** Antes de mover tarjetas a otra columna: avisa si salen de una de «Revisión» con subtareas sin marcar. `true` = seguir. */
  confirmLeaveReview: (taskIds: string[], toColumnId: string) => Promise<boolean>;
  setDueDate: (id: string, day: string | null) => Promise<void>;
  /** Cadencia de una tarea fija en las releases (1, 2 o 3). */
  setEvergreenEvery: (id: string, every: number) => Promise<void>;
  /** `true` si se guardó (o no hacía falta). */
  renameTask: (id: string, title: string) => Promise<boolean>;
  duplicateTask: (id: string) => Promise<void>;
  /** Marca una mutación en curso (evita que un refresco pise el estado optimista). */
  track: <T>(p: Promise<T>) => Promise<T>;
  /** Como `track`, pero deja pasar las excepciones (subidas de archivos). */
  trackRaw: <T>(p: Promise<T>) => Promise<T>;
  /** Espera a que terminen las mutaciones en curso (p. ej. un guardado al salir de un campo). */
  settle: () => Promise<void>;
  refresh: () => void;
}

export const BoardContext = createContext<BoardApi | null>(null);

export function useBoard(): BoardApi {
  const ctx = useContext(BoardContext);
  if (!ctx) throw new Error("useBoard fuera de <Board>");
  return ctx;
}

/** La tarea con ese id; el componente solo se redibuja cuando cambia ESA tarea. */
export function useTask(id: string): BoardTask | undefined {
  const { stores } = useBoard();
  const snapshot = () => tasksById(stores.tasks.get()).get(id);
  return useSyncExternalStore(stores.tasks.subscribe, snapshot, snapshot);
}

/** Lista completa de tareas (se redibuja con cualquier cambio: solo para paneles que la necesitan entera). */
export function useTasks(): BoardTask[] {
  const { stores } = useBoard();
  return useSyncExternalStore(stores.tasks.subscribe, stores.tasks.get, stores.tasks.get);
}

/** Clientes distintos de las tareas del tablero (sugerencias del campo opcional «Cliente»), por orden alfabético. */
export function boardClients(tasks: readonly BoardTask[]): string[] {
  return [...new Set(tasks.map((x) => x.client).filter((c): c is string => Boolean(c)))].sort((a, b) => a.localeCompare(b));
}

/** ¿Está seleccionada esta tarjeta? Solo se redibuja la tarjeta cuyo estado cambia. */
export function useIsSelected(id: string): boolean {
  const { stores } = useBoard();
  const snapshot = () => stores.selection.get().has(id);
  return useSyncExternalStore(stores.selection.subscribe, snapshot, () => false);
}

/** Cuántas tarjetas hay seleccionadas. */
export function useSelectionSize(): number {
  const { stores } = useBoard();
  const snapshot = () => stores.selection.get().size;
  return useSyncExternalStore(stores.selection.subscribe, snapshot, () => 0);
}

/** Cuántos de estos ids están seleccionados (cabecera de columna). */
export function useSelectedCount(ids: string[]): number {
  const { stores } = useBoard();
  const snapshot = () => countSelected(stores.selection.get(), ids);
  return useSyncExternalStore(stores.selection.subscribe, snapshot, () => 0);
}
