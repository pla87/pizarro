"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { getProjectFormData } from "@/actions/tasks";
import { useT } from "@/i18n/client";
import { loadWhenOnline } from "@/lib/connection";
import { actionThrowResult } from "@/lib/stale-action";
import type { ProjectFormData } from "@/lib/types";
import { useToast } from "../ui/Toast";
import { boardClients, useBoard, useTasks } from "./context";

/**
 * Proyecto en el que crean «Nueva tarea» y «Crear varias tareas» y sus opciones (columnas, tipos, personas…): las del
 * abierto salen del tablero; las de otro se piden al servidor y se guardan mientras el diálogo siga abierto. Cada diálogo
 * ajusta sus campos en `apply`, que recibe las opciones del proyecto que queda elegido.
 */
export function useProjectForm(initialProject?: string) {
  const board = useBoard();
  const toast = useToast();
  const t = useT();
  const openProject = board.project.id;
  const [projectId, setProjectId] = useState(initialProject ?? openProject);
  const [other, setOther] = useState<ProjectFormData | null>(null);
  const cache = useRef(new Map<string, ProjectFormData>());
  // El último elegido: una respuesta que llega tarde, con otro ya elegido, no se aplica.
  const wanted = useRef(projectId);
  const boardTasks = useTasks();
  const boardForm = useMemo<ProjectFormData>(
    () => ({ project: board.project, columns: board.columns, users: board.users, kinds: board.kinds, deliverables: board.deliverables, labels: board.labels, clients: boardClients(boardTasks) }),
    [board.project, board.columns, board.users, board.kinds, board.deliverables, board.labels, boardTasks],
  );
  const current = projectId === openProject ? boardForm : other?.project.id === projectId ? other : null;

  const keep = (id: string, data: ProjectFormData) => {
    cache.current.set(id, data);
    setOther(data);
  };
  /** No se han podido pedir las opciones: se vuelve al proyecto abierto. */
  const backToBoard = (apply: (f: ProjectFormData) => void) => {
    wanted.current = openProject;
    setProjectId(openProject);
    apply(boardForm);
  };
  const selectProject = async (id: string, apply: (f: ProjectFormData) => void) => {
    if (id === projectId) return;
    setProjectId(id);
    wanted.current = id;
    const ready = id === openProject ? boardForm : cache.current.get(id);
    if (ready) {
      if (id !== openProject) setOther(ready);
      return apply(ready);
    }
    const res = await getProjectFormData(id).catch((e) => actionThrowResult(e, t));
    if (wanted.current !== id) return;
    if (!res.ok) {
      toast(res.error, "error");
      return backToBoard(apply);
    }
    keep(id, res.data);
    apply(res.data);
  };
  /** Al abrir con otro proyecto (un borrador): pide sus opciones; sin red, al volver la conexión. Devuelve cómo cancelarlo. */
  const loadInitial = (apply: (f: ProjectFormData) => void) => {
    const id = projectId;
    return loadWhenOnline(() => getProjectFormData(id), (res) => {
      if (wanted.current !== id) return;
      if (!res.ok) return backToBoard(apply);
      keep(id, res.data);
      apply(res.data);
    }, () => {
      if (wanted.current === id) backToBoard(apply);
    });
  };
  /**
   * Crear ha fallado: puede que otra persona haya quitado la columna, el tipo, la persona… con el diálogo abierto. Se piden
   * otra vez las opciones: en el tablero, su refresco; de otro proyecto, las suyas. Lo que ya no esté se cambia solo.
   */
  const refreshForm = async () => {
    if (projectId === openProject) return board.refresh();
    const res = await getProjectFormData(projectId).catch(() => null);
    if (res?.ok && wanted.current === projectId) keep(projectId, res.data);
  };
  // Mientras llegan las opciones de otro proyecto se muestran las del abierto, sin poder crear.
  return { projectId, form: current ?? boardForm, loading: !current, boardForm, selectProject, loadInitial, refreshForm };
}

/**
 * La columna elegida ya no existe (otra persona la borró con el diálogo abierto): el selector mostraba otra, pero se seguía
 * enviando la borrada y crear fallaba siempre. Se pasa a una que exista (la de partida o la primera) y se avisa.
 */
export function useLostColumn({ form, loading, columnId, setColumnId, initialColumnId, several = false }: {
  form: ProjectFormData;
  loading: boolean;
  columnId: string;
  setColumnId: (id: string) => void;
  initialColumnId?: string;
  /** El diálogo crea varias tareas (solo cambia el aviso). */
  several?: boolean;
}): void {
  const board = useBoard();
  const toast = useToast();
  const t = useT();
  const [lost, setLost] = useState<{ name: string } | null>(null);
  if (!loading && columnId && form.columns.length && !form.columns.some((c) => c.id === columnId)) {
    const next = (form.project.id === board.project.id ? form.columns.find((c) => c.id === initialColumnId) : undefined) ?? form.columns[0]!;
    setColumnId(next.id);
    setLost({ name: next.name });
  }
  useEffect(() => {
    if (!lost) return;
    toast(several ? t("La columna elegida ya no existe. Las tareas se crearán en «{name}».", { name: lost.name }) : t("La columna elegida ya no existe. La tarea se creará en «{name}».", { name: lost.name }), "error");
  }, [lost, several, toast, t]);
}
