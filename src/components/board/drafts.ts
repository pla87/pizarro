"use client";

import { useEffect, useRef } from "react";
import type { FieldsForm } from "@/lib/fields-form";
import type { RecurrenceRule } from "@/lib/recurrence-date";
import { draftSlot, type DraftSlot } from "./draft-storage";

// Almacenamiento (sin React, compartido con los borradores de comentarios): ver draft-storage.ts.
export { clearDraftsOnLogout, editDraftKey, latestEditDraft, readDraft, readEditDraft, type EditTaskDraft } from "./draft-storage";
export { purgeExpiredCommentDrafts, readCommentDraft, saveCommentDraft, type CommentDraft } from "./draft-storage";
export { bulkDraftKey, commentDraftKey, readBulkDraft, storedRetryKeys, subtaskDraftKey, type BulkTaskDraft } from "./draft-storage";
export { planDraftKey, readPlanDraft, readReleaseDraft, releaseDraftKey, type PlanDraft, type ReleaseDraft } from "./draft-storage";
export { readCommentEditDraft, readSubtaskDraft, saveCommentEditDraft, saveSubtaskDraft, type CommentEditDraft } from "./draft-storage";

// Borradores locales de las tareas que se están creando (una o varias) o editando: se guardan cada 5 s en el
// navegador (la nueva, una por usuario y proyecto; en edición, una por tarea). Si la página se cierra sin cancelar ni guardar, al volver
// al tablero se reabre el modal con lo escrito. Cerrar el modal (cancelar o guardar) los borra.

const SAVE_MS = 5000;

export interface NewTaskDraft {
  title: string;
  kindId: string;
  description: string;
  columnId: string;
  assigneeId: string;
  dueDate: string;
  deliverableId: string;
  evergreen: boolean;
  subtasks: string[];
  subtaskDraft: string;
  /** Proyecto elegido en el diálogo (si no es el del tablero). */
  projectId?: string;
  /** Campos opcionales activados (coste, horas, prioridad, cliente, inicio). */
  fields?: FieldsForm;
  /** Repetir: regla y día (semana 1-7 o mes 1-31); el servidor los deja coherentes al crear. */
  recurrence?: RecurrenceRule;
  recurrenceDay?: number | null;
  /** El día se eligió a mano (si no, al recuperar el borrador sigue a la fecha límite, como antes de cerrarlo). */
  recurrenceDayPicked?: boolean;
  /** Etiquetas elegidas (ids del proyecto del borrador), color de la tarjeta y enlace externo tal como se escribió. */
  labelIds?: string[];
  color?: string | null;
  linkUrl?: string;
}

export const newDraftKey = (userId: string, projectId: string) => `pz-draft-new:${userId}:${projectId}`;

/**
 * Guarda `get()` cada 5 s y al ocultar o cerrar la página (null = nada que guardar, se borra;
 * undefined = este modal no guarda borrador). `restored`: el borrador con el que se ha abierto. Con otra pestaña en lo mismo,
 * ninguna borra ni pisa lo que se ha escrito en la otra (ver draftSlot).
 * Devuelve una función que borra el borrador y detiene el guardado (para cancelar o guardar).
 */
export function useDraftAutosave(key: string, restored: unknown, get: () => unknown): () => void {
  const getter = useRef(get);
  const stopped = useRef(false);
  const opened = useRef(restored);
  const slot = useRef<DraftSlot | null>(null);
  useEffect(() => {
    getter.current = get;
  });
  useEffect(() => {
    stopped.current = false;
    const draft = (slot.current = draftSlot(key, opened.current, getter.current()));
    const save = (leaving: boolean) => {
      const value = getter.current();
      if (stopped.current || value === undefined) return;
      draft.save(value, leaving);
    };
    const timer = setInterval(() => save(false), SAVE_MS);
    const onHide = () => {
      if (document.visibilityState === "hidden") save(true);
    };
    const onLeave = () => save(true);
    window.addEventListener("pagehide", onLeave);
    document.addEventListener("visibilitychange", onHide);
    return () => {
      // Al cerrarse el modal por otra vía (tarea borrada o archivada, cambio de página) se guarda
      // el estado final: si no queda nada pendiente, el borrador desaparece.
      save(true);
      clearInterval(timer);
      window.removeEventListener("pagehide", onLeave);
      document.removeEventListener("visibilitychange", onHide);
    };
  }, [key]);
  return () => {
    stopped.current = true;
    slot.current?.clear();
  };
}
