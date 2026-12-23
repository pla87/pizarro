"use client";

import { Loader2, Share2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { getProjectFormData } from "@/actions/tasks";
import { useT } from "@/i18n/client";
import { shareTaskDescription, shareTaskTitle, SHARE_MAX_FILES, type SharedText, type ShareError } from "@/lib/share-core";
import { loadWhenOnline } from "@/lib/connection";
import { actionThrowMessage } from "@/lib/stale-action";
import type { EditorModeValue, ProjectFormData } from "@/lib/types";
import { lazyDialog } from "../lazyDialog";
import { ProjectsContext } from "../ProjectMenu";
import { isSessionExpiredMessage, useToast } from "../ui/Toast";
import { SESSION_EXPIRED } from "../ui/session-expired";
import { afterModalHistory } from "../ui/useBackToClose";
import { BoardContext } from "./context";
import { stubBoard } from "./stubBoard";

const NewTaskDialog = lazyDialog(() => import("./NewTaskDialog"), (m) => m.NewTaskDialog);

interface Props {
  /** Último proyecto usado (o el primero); null sin proyectos. */
  projectId: string | null;
  /** `projectId`, si es de un administrador y no está en su lista: se añade al selector. */
  outside: { id: string; name: string } | null;
  currentUserId: string;
  editorMode: EditorModeValue;
  /** Lo guardado por api/share (sus archivos se piden a api/share/<id>/<n>). */
  share: { id: string; files: { name: string; type: string; size: number }[] } | null;
  text: SharedText;
  /** Había un envío pero ya no está (caducó o se usó en otra pestaña). */
  expired: boolean;
  error: ShareError | null;
  /** Archivos que no se guardaron por llegar sin sesión. */
  lostFiles: number;
  /** Llegó sin sesión (con un envío grande no se guardan ni los textos). */
  afterLogin: boolean;
  /** Archivos que pasaban del tope por envío. */
  skippedFiles: number;
}

/** Borra lo compartido del servidor (al crear la tarea o descartarla). */
function dropShare(id: string): void {
  void fetch(`/api/share/${encodeURIComponent(id)}`, { method: "DELETE", keepalive: true }).catch(() => {});
}

/**
 * «Compartir → Pizarro»: «Nueva tarea» (el diálogo de siempre, con selector de proyecto) con lo compartido. Los archivos
 * se suben a la tarea al crearla, por la ruta de siempre (límites del proyecto, cuota, deshacer con la creación).
 */
export function ShareTarget({ projectId, outside, currentUserId, editorMode, share, text, expired, error, lostFiles, afterLogin, skippedFiles }: Props) {
  const t = useT();
  const toast = useToast();
  const router = useRouter();
  const [form, setForm] = useState<ProjectFormData | null>(null);
  const [files, setFiles] = useState<File[] | null>(share ? null : []);
  const [failed, setFailed] = useState<{ text: string; retry: boolean } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [open, setOpen] = useState(true);
  const shell = useContext(ProjectsContext);
  const choices = useMemo(() => (outside ? { ...shell, projects: [outside, ...shell.projects] } : shell), [outside, shell]);
  const nothing = !share && !text.title && !text.text && !text.url;

  const messages: Record<ShareError, string> = {
    too_big: t("Lo compartido supera el tamaño máximo de una subida. Adjúntalo desde la tarea o compártelo en partes."),
    busy: t("Hay demasiadas subidas en curso. Inténtalo de nuevo en unos segundos."),
    slow: t("La subida iba demasiado lenta y se ha cortado. Inténtalo de nuevo con mejor conexión."),
    rate: t("Has compartido demasiadas veces seguidas. Espera un momento."),
    failed: t("No se ha podido guardar lo compartido. Inténtalo de nuevo."),
    empty: t("No ha llegado nada que compartir."),
  };
  const gone = t("Lo compartido ya no está disponible (se guarda 30 minutos). Vuelve a compartirlo.");
  const problem = error ? messages[error] : expired ? gone : null;

  // Avisos de lo que no ha llegado (una vez).
  const warned = useRef(false);
  useEffect(() => {
    if (warned.current) return;
    warned.current = true;
    if (problem && !nothing) toast(problem, "error");
    if (lostFiles > 0) toast(t("Sin sesión no se guardan los archivos compartidos ({n}). Vuelve a compartirlos ahora que has iniciado sesión.", { n: lostFiles }), "error");
    if (skippedFiles > 0) toast(t("Se admiten {max} archivos por envío: {n} no se han incluido.", { max: SHARE_MAX_FILES, n: skippedFiles }), "error");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Las opciones del proyecto y los archivos, a la vez. Sin red se piden solos al volver; con otro fallo, «Reintentar»: el
  // envío sigue guardado (solo un 404 es que ya no está).
  useEffect(() => {
    if (!projectId || nothing) return;
    const stops: (() => void)[] = [];
    if (!form) {
      stops.push(loadWhenOnline(
        () => getProjectFormData(projectId),
        (res) => (res.ok ? setForm(res.data) : setFailed({ text: res.error, retry: true })),
        (e) => setFailed({ text: actionThrowMessage(e, t), retry: true }),
      ));
    }
    if (share && !files) {
      stops.push(loadWhenOnline(() => Promise.all(
        share.files.map(async (f, i) => {
          const res = await fetch(`/api/share/${encodeURIComponent(share.id)}/${i}`, { cache: "no-store" });
          if (!res.ok) throw new Error(String(res.status));
          return new File([await res.blob()], f.name, { type: f.type });
        }),
      ), setFiles, (e) => {
        const status = (e as Error).message;
        if (status === "404") setFailed({ text: gone, retry: false });
        else setFailed({ text: status === "401" ? t(SESSION_EXPIRED) : t("No se ha podido cargar lo compartido. Inténtalo de nuevo."), retry: true });
      }));
    }
    return () => stops.forEach((stop) => stop());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId, attempt]);
  const retry = () => {
    // Sin sesión, recargar lleva a la pantalla de acceso y de vuelta aquí, con lo compartido.
    if (failed && isSessionExpiredMessage(failed.text, t)) return window.location.reload();
    setFailed(null);
    setAttempt((n) => n + 1);
  };

  // Si crear falla (p. ej. han borrado la columna elegida), el diálogo pide las opciones otra vez.
  const refresh = useCallback(() => {
    if (projectId) void getProjectFormData(projectId).catch(() => null).then((res) => res?.ok && setForm(res.data));
  }, [projectId]);
  const api = useMemo(() => (form ? stubBoard(form, currentUserId, editorMode, refresh) : null), [form, currentUserId, editorMode, refresh]);
  // Título y descripción de lo compartido. Van como textos de partida (no como un borrador recuperado) para que el tipo
  // preseleccionado aplique su plantilla (descripción y subtareas) sin sustituir el título compartido.
  const initialTitle = shareTaskTitle(text) || (share?.files[0]?.name.replace(/\.[^.]{1,8}$/, "") ?? "");
  const initialDescription = shareTaskDescription(text);

  // Proyecto al que ir al cerrar: el de la tarea creada (o el último elegido en el selector), no siempre el inicial.
  const [target, setTarget] = useState<string | null>(null);
  const close = (chosen: string) => {
    setTarget(chosen);
    setOpen(false);
    if (share) dropShare(share.id);
  };
  // Al tablero una vez cerrado el diálogo y retirada su entrada del historial (si no, ese «atrás» anulaba la navegación).
  useEffect(() => {
    const to = target ?? projectId;
    if (!open) afterModalHistory(() => router.replace(to ? `/p/${to}` : "/"));
  }, [open, projectId, target, router]);

  const panel = (body: React.ReactNode) => (
    <div className="mx-auto flex max-w-md flex-col items-center gap-3 p-6 text-center text-sm text-slate-600 dark:text-slate-300" data-share-page>
      <Share2 size={36} className="text-slate-300" />
      <h1 className="text-base font-semibold text-slate-800 dark:text-slate-100">{t("Compartir con Pizarro")}</h1>
      {body}
    </div>
  );

  if (!projectId) return panel(<p>{t("Todavía no tienes acceso a ningún proyecto.")}</p>);
  if (nothing || failed) {
    return panel(
      <>
        <p role="alert">{failed?.text ?? problem ?? (afterLogin ? t("Has tenido que iniciar sesión y lo compartido no se ha guardado. Vuelve a compartirlo ahora.") : t("No ha llegado nada que compartir."))}</p>
        {failed?.retry && <button type="button" className="btn-primary" onClick={retry}>{t("Reintentar")}</button>}
        <Link href={`/p/${projectId}`} className="btn-secondary">{t("Ir al tablero")}</Link>
      </>,
    );
  }
  if (!api || !files) return panel(<p className="flex items-center gap-2"><Loader2 size={16} className="animate-spin" /> {t("Preparando la nueva tarea…")}</p>);
  return (
    <>
      {panel(<p>{t("Elige el proyecto y crea la tarea con lo que has compartido.")}</p>)}
      {open && (
        <ProjectsContext.Provider value={choices}>
          <BoardContext.Provider value={api}>
            <NewTaskDialog pickProject initialColumnId={form?.lastColumnId ?? undefined} initialFiles={files} initialTitle={initialTitle} initialDescription={initialDescription} onClose={close} />
          </BoardContext.Provider>
        </ProjectsContext.Provider>
      )}
    </>
  );
}
