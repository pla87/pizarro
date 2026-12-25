"use client";

import { retryKeys } from "@/lib/retry-key";
import { useEffect, useMemo, useRef } from "react";
import { duplicateTask, moveTask, updateTask } from "@/actions/tasks";
import { MAX_TITLE } from "@/lib/constants";
import { positionBetween } from "@/lib/positions";
import { clampTitle } from "@/lib/title-clamp";
import type { BoardColumn, BoardTask } from "@/lib/types";
import type { T } from "@/i18n/core";
import type { useToast } from "../ui/Toast";
import { focusCard } from "./shortcuts";
import { isPendingCopy, keyboardBlock, selectionGroup, stepWithin, withoutPendingCopies, type BlockMove, type BlockPlacement } from "./groupDrag";
import type { MoveTurns } from "./moveTurns";
import { toastTypedNotSaved } from "./typedText";

type Toast = ReturnType<typeof useToast>;

/**
 * Aviso al duplicar (detalle, Alt+Mayús+D y Ctrl al soltar en el tablero): «Tarea duplicada» o, si la original se repetía,
 * que la copia se ha creado sin repetición (`repeatDropped`, de duplicateTask: la repetición no se copia).
 */
export function duplicatedMessage(res: { repeatDropped?: true }, t: T): string {
  return res.repeatDropped ? t("Copia creada sin repetición: la repetición no se copia") : t("Tarea duplicada");
}

interface Deps {
  currentUserId: string;
  getTask: (id: string) => BoardTask | undefined;
  sortedColumns: BoardColumn[];
  /**
   * Ids por columna, sin filtrar y en orden, de lo último guardado (como getTask): no del último dibujo, que puede no
   * tener aún el movimiento anterior si se pulsan dos atajos seguidos.
   */
  getItems: () => Record<string, string[]>;
  /** Ids que deja ver el buscador o el filtro (null: sin filtro): Alt+↑/↓ cuenta los puestos entre estas. */
  visibleIds: ReadonlySet<string> | null;
  /** Turnos de los movimientos: la respuesta de uno no pisa lo que ya ha pintado otro posterior (moveTurns.ts). */
  moveTurns: MoveTurns;
  patchTask: (id: string, patch: Partial<BoardTask>) => void;
  upsertTask: (task: BoardTask) => void;
  track: <R>(p: Promise<R>) => Promise<R>;
  toast: Toast;
  t: T;
  /** Avisa si salen de una columna de revisión con subtareas sin marcar; `false` = cancelado. */
  confirmLeaveReview: (taskIds: string[], toColumnId: string) => Promise<boolean>;
  /** Selección actual (lectura puntual). */
  getSelected: () => ReadonlySet<string>;
  /** Mueve el grupo en bloque (Board.tsx, lo mismo que soltar una selección arrastrada); `focusId`: la tarjeta con el foco. */
  moveBlock: (group: string[], columnId: string, placement: BlockPlacement, focusId?: string) => Promise<void>;
  /** Aviso «Asignada a X · vence el …» con «Deshacer» tras entrar en una columna «Asignación a persona» (false: no había nada). */
  assignedNotice: (assigned: readonly { id: string; assigneeId: string; dueDate: string | null }[], undoId: string | undefined) => boolean;
}

/**
 * Acciones rápidas sobre una tarjeta (atajos de teclado en la tarjeta enfocada y «Duplicar» del diálogo).
 * Las funciones son estables y leen siempre el estado más reciente.
 */
export function useCardActions(deps: Deps) {
  const ref = useRef(deps);
  useEffect(() => {
    ref.current = deps;
  });

  return useMemo(() => {
    /**
     * Ids por columna sin las copias provisionales de un arrastre con Ctrl (aún no existen en el servidor): las vecinas
     * que se envían son siempre tareas de verdad.
     */
    const realItems = () => Object.fromEntries(Object.entries(ref.current.getItems()).map(([c, ids]) => [c, withoutPendingCopies(ids)]));

    /** Guarda campos con cambio optimista; si el servidor lo rechaza, vuelve a como estaba (`typed`: lo escrito, para copiarlo). */
    const saveFields = async (id: string, patch: Parameters<typeof updateTask>[1], optimistic: Partial<BoardTask>, since?: string | null, typed?: string): Promise<boolean> => {
      const { getTask, patchTask, upsertTask, track, toast, t } = ref.current;
      const before = getTask(id);
      // Una copia provisional no se guarda: aún no existe en el servidor.
      if (!before || isPendingCopy(id)) return false;
      patchTask(id, optimistic);
      const res = await track(updateTask(id, patch, since));
      if (!res.ok) {
        upsertTask(before);
        if (typed) toastTypedNotSaved(typed, res.error, toast, t);
        else toast(res.error, "error");
        return false;
      }
      // El servidor recorta un título demasiado largo: se avisa, y el aviso no se guarda en la tarea.
      const { titleClipped, undo: _undo, ...saved } = res.data;
      upsertTask(saved);
      if (titleClipped) ref.current.toast(ref.current.t("Título recortado a {max} caracteres", { max: titleClipped }));
      return true;
    };

    /**
     * Alt+flechas sobre una tarjeta seleccionada con otras: se mueve toda la selección, junta (groupDrag.ts). `true` si lo
     * ha hecho (o no había adónde ir); `false` si la tarjeta no forma parte de una selección de varias.
     */
    const moveGroup = async (id: string, move: BlockMove): Promise<boolean> => {
      const { getSelected, sortedColumns, moveBlock, visibleIds } = ref.current;
      const baseItems = realItems();
      const columnOrder = sortedColumns.map((c) => c.id);
      const group = selectionGroup(getSelected(), id, columnOrder, baseItems);
      if (!group) return false;
      const placement = keyboardBlock(baseItems, columnOrder, group, id, move, visibleIds);
      if (placement) await moveBlock(group, placement.columnId, placement, id);
      return true;
    };

    const duplicating = new Set<string>();
    const copyRetry = retryKeys();
    return {
      /** Cadencia de una tarea fija (1 = todas, 2 = cada dos, 3 = cada tres releases). */
      setEvergreenEvery: async (id: string, every: number) => {
        await saveFields(id, { evergreenEvery: every }, { evergreenEvery: every });
      },
      assignToMe: async (id: string) => {
        const { getTask, currentUserId, toast, t } = ref.current;
        const task = getTask(id);
        if (!task) return;
        // Alterna: si ya es mía, la libera.
        const assigneeId = task.assigneeId === currentUserId ? null : currentUserId;
        if (await saveFields(id, { assigneeId }, { assigneeId })) toast(assigneeId ? t("Asignada a ti") : t("Responsable quitado"));
      },

      moveToAdjacentColumn: async (id: string, dir: -1 | 1) => {
        if (isPendingCopy(id)) return;
        if (await moveGroup(id, dir < 0 ? "left" : "right")) return;
        const { getTask, sortedColumns, moveTurns, patchTask, upsertTask, track, toast, t } = ref.current;
        const task = getTask(id);
        if (!task) return;
        const target = sortedColumns[sortedColumns.findIndex((c) => c.id === task.columnId) + dir];
        if (!target) return;
        if (!(await ref.current.confirmLeaveReview([id], target.id))) return focusCard(id);
        // Al final de la columna destino.
        const prevId = realItems()[target.id]?.at(-1) ?? null;
        const position = positionBetween(prevId ? getTask(prevId)?.position : null, null);
        patchTask(id, { columnId: target.id, position, evergreen: false, evergreenEvery: 1, columnEnteredAt: new Date().toISOString() });
        focusCard(id);
        const turn = moveTurns.start([id]);
        const res = await track(moveTask(id, target.id, prevId, null));
        const latest = moveTurns.isLatest(id, turn);
        if (!res.ok) {
          if (latest) {
            upsertTask(task);
            focusCard(id);
          }
          return toast(res.error, "error");
        }
        if (latest) patchTask(id, { position: res.data.position });
        res.data.spawned.forEach(upsertTask);
        if (res.data.spawnNotice) toast(res.data.spawnNotice, "error");
        for (const a of res.data.assigned) patchTask(a.id, { assigneeId: a.assigneeId, dueDate: a.dueDate });
        if (!ref.current.assignedNotice(res.data.assigned, res.data.undo.id)) toast(t("Movida a «{name}»", { name: target.name }));
      },

      moveWithinColumn: async (id: string, dir: -1 | 1) => {
        if (isPendingCopy(id)) return;
        if (await moveGroup(id, dir < 0 ? "up" : "down")) return;
        const { getTask, moveTurns, patchTask, upsertTask, track, toast, visibleIds } = ref.current;
        const task = getTask(id);
        if (!task) return;
        // Lista completa de la columna (sin filtrar, salvo las copias provisionales): los vecinos enviados al servidor son los reales.
        const step = stepWithin(realItems()[task.columnId] ?? [], id, dir, visibleIds);
        if (!step) return;
        const { prevId, nextId } = step;
        const position = positionBetween(prevId ? getTask(prevId)?.position : null, nextId ? getTask(nextId)?.position : null);
        patchTask(id, { position });
        focusCard(id);
        const turn = moveTurns.start([id]);
        const res = await track(moveTask(id, task.columnId, prevId, nextId));
        if (!moveTurns.isLatest(id, turn)) return res.ok ? undefined : toast(res.error, "error");
        if (!res.ok) {
          upsertTask(task);
          focusCard(id);
          return toast(res.error, "error");
        }
        patchTask(id, { position: res.data.position });
        focusCard(id);
      },

      setDueDate: async (id: string, day: string | null) => {
        const { toast, t, getTask } = ref.current;
        // La misma fecha que ya tiene: nada que guardar (ni aviso, ni Logs, ni deshacer).
        if ((getTask(id)?.dueDate ?? null) === day) return;
        if (await saveFields(id, { dueDate: day }, { dueDate: day })) toast(day ? t("Fecha límite guardada") : t("Fecha límite quitada"));
      },

      renameTask: async (id: string, title: string) => {
        const task = ref.current.getTask(id);
        if (isPendingCopy(id)) return true;
        // Más largo que el máximo: se guarda recortado (sin partir emojis ni menciones) y se avisa.
        const { value, clipped, limit } = clampTitle(title.trim());
        if (!task || !value || value === task.title) return true;
        // `since`: si otra persona cambió el texto mientras tanto, el servidor avisa en vez de pisarlo.
        const ok = await saveFields(id, { title: value }, { title: value }, task.textVersion, title);
        if (ok && clipped) ref.current.toast(ref.current.t("Título recortado a {max} caracteres", { max: limit ?? MAX_TITLE }));
        return ok;
      },

      duplicateTask: async (id: string) => {
        if (isPendingCopy(id)) return;
        const { upsertTask, track, toast, t } = ref.current;
        // Un segundo clic mientras se crea la copia (o justo después) no hace otra; reintentar tras un corte, tampoco.
        if (duplicating.has(id)) return;
        duplicating.add(id);
        const res = await track(duplicateTask(id, undefined, copyRetry.keyFor(id))).finally(() => setTimeout(() => duplicating.delete(id), 600));
        if (!res.ok) return toast(res.error, "error");
        copyRetry.done();
        const { copyNotice, repeatDropped, ...copy } = res.data;
        upsertTask(copy);
        toast(duplicatedMessage({ repeatDropped }, t), "undo");
        // Adjuntos que no cupieron (cuota, tope por tarea) o cuyo archivo faltaba: la copia existe, sin ellos.
        if (copyNotice) toast(copyNotice, "error");
      },
    };
  }, []);
}
