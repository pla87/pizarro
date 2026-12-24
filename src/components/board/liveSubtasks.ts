"use client";

import { useEffect, useLayoutEffect, useRef } from "react";
import { getSubtasks } from "@/actions/tasks";
import type { TaskDetail } from "@/lib/types";
import { keepFocusNear } from "../ui/keep-focus";
import { useBoard } from "./context";
import { REMOTE_CHANGE_EVENT, touchesSubtasks, type RemoteChange } from "./remoteChange";
import { mergeSubtasks, rebaseSubtasks, sameSubtasks } from "./subtask-merge";

/** Espera tras un aviso del canal en vivo antes de pedir las subtareas (se agrupan los seguidos), como los comentarios. */
const LIVE_DELAY_MS = 250;

/**
 * Subtareas del detalle al día con las demás personas: el canal en vivo avisa de que han cambiado y se vuelven a leer. No
 * pisa lo que se está haciendo aquí: con un cambio propio sin responder o una subtarea en el aire (`dragging`) se espera a
 * que termine, y la que se está renombrando (`editingId`) conserva su texto y su sitio hasta acabar. Devuelve el contexto del
 * tablero con un `track` que cuenta los cambios de aquí: los de la lista de subtareas pasan todos por él.
 */
export function useLiveSubtasks({ taskId, detail, setDetail, initialDetail, editingId, dragging }: {
  taskId: string;
  detail: TaskDetail | null;
  setDetail: React.Dispatch<React.SetStateAction<TaskDetail | null>>;
  /** El detalle al abrirlo: lo que cambian otras personas entra también ahí (no es algo tuyo que descartar). */
  initialDetail: React.RefObject<TaskDetail | null>;
  editingId: string | null;
  dragging: boolean;
}): ReturnType<typeof useBoard> {
  const board = useBoard();
  const shown = useRef({ subtasks: detail?.subtasks, editingId, dragging });
  useLayoutEffect(() => {
    shown.current = { subtasks: detail?.subtasks, editingId, dragging };
  });
  // Cambios de aquí sin responder y cuántos ha habido: lo leído mientras tanto puede ser anterior a ellos.
  const saving = useRef(0);
  const changes = useRef(0);
  /** Falta volver a leer: llegó un aviso cuando no se podía aplicar. */
  const stale = useRef(false);
  /** De lo que falta por leer, algo es de otra persona (o no se sabe): entra en cómo estaba al abrir. */
  const foreign = useRef(false);
  const me = board.currentUserId;
  const request = useRef<() => void>(() => {});
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let alive = true;
    const refresh = async () => {
      const before = shown.current.subtasks;
      if (!before || shown.current.dragging || saving.current) {
        stale.current = true;
        return;
      }
      stale.current = false;
      const at = changes.current;
      const res = await getSubtasks(taskId).catch(() => null);
      if (!alive || !res?.ok) return;
      const now = shown.current;
      if (now.subtasks !== before || now.dragging || changes.current !== at) return request.current();
      const theirs = foreign.current;
      // Con una a medio renombrar se vuelve a leer al terminar: lo ajeno que falte sigue siendo ajeno.
      foreign.current = theirs && !!now.editingId;
      const next = mergeSubtasks(before, res.data, now.editingId);
      if (now.editingId) stale.current = true;
      if (sameSubtasks(before, next)) return;
      // Un aviso de la propia persona (su Ctrl+Z, otra pestaña) no cambia cómo estaba al abrir: lo que ha hecho desde
      // entonces, también lo que acaba de pegar mientras se leía, sigue siendo suyo y «Cerrar sin guardar» lo deshace.
      if (theirs && initialDetail.current) initialDetail.current = { ...initialDetail.current, subtasks: rebaseSubtasks(initialDetail.current.subtasks, before, next) };
      // Si han borrado la que tiene el foco, pasa a la de al lado (caía en <body>).
      if (document.activeElement instanceof HTMLElement && before.some((s) => !next.some((x) => x.id === s.id))) keepFocusNear(document.activeElement);
      setDetail((d) => (d ? { ...d, subtasks: next } : d));
    };
    request.current = () => {
      clearTimeout(timer);
      timer = setTimeout(() => void refresh(), LIVE_DELAY_MS);
    };
    const onChange = (e: Event) => {
      const change = (e as CustomEvent<RemoteChange>).detail;
      if (!touchesSubtasks(change, taskId)) return;
      if (change.userId !== me) foreign.current = true;
      request.current();
    };
    window.addEventListener(REMOTE_CHANGE_EVENT, onChange);
    return () => {
      alive = false;
      clearTimeout(timer);
      request.current = () => {};
      window.removeEventListener(REMOTE_CHANGE_EVENT, onChange);
    };
  }, [taskId, setDetail, initialDetail, me]);
  const loaded = !!detail;
  useEffect(() => {
    if (stale.current && loaded && !editingId && !dragging) request.current();
  }, [loaded, editingId, dragging]);

  const track = async <T,>(p: Promise<T>): Promise<T> => {
    saving.current++;
    changes.current++;
    try {
      return await board.track(p);
    } finally {
      saving.current--;
      changes.current++;
      if (stale.current && !saving.current) request.current();
    }
  };
  return { ...board, track };
}
