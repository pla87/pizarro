"use client";

import { useCallback, useMemo, useState } from "react";
import { getProjectFormData } from "@/actions/tasks";
import { BoardContext } from "@/components/board/context";
import { stubBoard } from "@/components/board/stubBoard";
import { lazyDialog } from "@/components/lazyDialog";
import { PairLeftWidthContext } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import { useT } from "@/i18n/client";
import { actionThrowMessage } from "@/lib/stale-action";
import type { DocumentKindName } from "@/lib/document-kind";
import type { EditorModeValue, ProjectFormData } from "@/lib/types";
import { flushNote } from "./note-save";

// Los diálogos (con el editor de texto y el Markdown) no van en el código inicial de la Documentación: se piden al pulsar
// el botón, a la vez que las opciones del proyecto.
const loadNewTaskDialog = () => import("@/components/board/NewTaskDialog");
const loadBulkTaskDialog = () => import("@/components/board/BulkTaskDialog");
const NewTaskDialog = lazyDialog(loadNewTaskDialog, (m) => m.NewTaskDialog);
const BulkTaskDialog = lazyDialog(loadBulkTaskDialog, (m) => m.BulkTaskDialog);

interface Opts {
  projectId: string;
  currentUserId: string;
  editorMode: EditorModeValue;
  /** ¿Sigue abierto el visor? Si se cierra, el diálogo se queda, centrado (como el segundo del tablero). */
  viewerOpen: boolean;
}

/** El documento del visor desde el que se abre el diálogo. */
export interface DocForTask {
  id: string;
  name: string;
  kind?: DocumentKindName;
  note?: boolean;
  /** Ancho normal del visor (para colocar la pareja). */
  viewerWidth: string;
}

/**
 * «Nueva tarea» y «Varias tareas» abiertos al lado de un visor de documentos, con el visor abierto (como la pareja
 * de diálogos del tablero). Lo usa la página, no el visor: al cerrar el visor o mandar el documento a la papelera, lo
 * escrito en el diálogo sigue ahí. Devuelve cómo abrirlos, si hay uno abierto y los diálogos.
 */
export function useDocTaskDialogs({ projectId, currentUserId, editorMode, viewerOpen }: Opts) {
  const t = useT();
  const toast = useToast();
  const [second, setSecond] = useState<"new" | "bulk" | null>(null);
  const [doc, setDoc] = useState<DocForTask | null>(null);
  const [form, setForm] = useState<ProjectFormData | null>(null);
  const [loading, setLoading] = useState(false);

  async function open(kind: "new" | "bulk", from: DocForTask) {
    if (loading) return;
    // El código del diálogo llega mientras se piden las opciones (sin red espera; el fallo de la petición ya avisa).
    (kind === "new" ? loadNewTaskDialog : loadBulkTaskDialog)().catch(() => {});
    setLoading(true);
    try {
      const res = await getProjectFormData(projectId);
      if (!res.ok) return toast(res.error, "error");
      // Se piden en cada apertura: la columna de la última tarea cambia al crear una.
      setForm(res.data);
      setDoc(from);
      setSecond(kind);
    } catch (e) {
      // Sin red, con las opciones de la apertura anterior aún se puede ir escribiendo.
      if (!form) return toast(actionThrowMessage(e, t), "error");
      setDoc(from);
      setSecond(kind);
    } finally {
      setLoading(false);
    }
  }

  // La columna en la que esta persona creó su última tarea en el proyecto; sin ella, la primera.
  const columnId = form?.lastColumnId ?? form?.columns[0]?.id;
  // Aquí no llegan los cambios en vivo del tablero: si crear falla (p. ej. han borrado la columna elegida), el diálogo pide
  // las opciones otra vez y pasa a una que exista.
  const refresh = useCallback(() => {
    void getProjectFormData(projectId).catch(() => null).then((res) => res?.ok && setForm(res.data));
  }, [projectId]);
  const api = useMemo(() => (form ? stubBoard(form, currentUserId, editorMode, refresh) : null), [form, currentUserId, editorMode, refresh]);
  // Enlace al documento para la descripción de la tarea nueva (se abre en la documentación del proyecto).
  const link = typeof window === "undefined" || !doc ? "" : `[${doc.name.replace(/[[\]]/g, "")}](${window.location.origin}/p/${projectId}/docs?doc=${doc.id})`;

  const side = viewerOpen ? "right" : "center";
  const dialogs = api && second && doc && (
    <BoardContext.Provider value={api}>
    <PairLeftWidthContext.Provider value={doc.viewerWidth}>
      {second === "new" ? (
        <NewTaskDialog side={side} pickProject initialColumnId={columnId} initialDescription={link} attachDocument={doc} beforeAttach={doc.note ? () => flushNote(doc.id) : undefined} onClose={() => setSecond(null)} />
      ) : (
        <BulkTaskDialog side={side} pickProject initialColumnId={columnId} onClose={() => setSecond(null)} />
      )}
    </PairLeftWidthContext.Provider>
    </BoardContext.Provider>
  );

  return { open: second !== null, openFor: (kind: "new" | "bulk", from: DocForTask) => void open(kind, from), dialogs };
}
