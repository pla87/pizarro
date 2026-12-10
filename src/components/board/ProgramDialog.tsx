"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { FileDown, FolderOpen, Loader2 } from "lucide-react";
import { useT } from "@/i18n/client";
import { todayIso } from "@/lib/dates";
import { appTimeZone } from "@/lib/format";
import { PROGRAM_MAX_SESSIONS } from "@/lib/program-limit";
import { retryKeys } from "@/lib/retry-key";
import type { BoardColumn } from "@/lib/types";
import { Modal } from "../ui/Modal";
import { useToast } from "../ui/Toast";
import { downloadErrorText } from "./download-error";
import { useBoard, useTasks } from "./context";

type State =
  | { status: "form" }
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; url: string; filename: string; savedId: string | null; savedName: string | null; version: number | null; omitted: number; saveError: string | null };

const header = (res: Response, name: string) => {
  const raw = res.headers.get(name);
  if (!raw) return null;
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
};

/**
 * «Publicar programa (PDF)» de una columna con rol «Programa»: cada tarjeta es una sesión. Genera el PDF (número, fecha,
 * título, descripción y, si se marca, responsable), lo ofrece para descargar o abrir y, si se marca, guarda una copia en
 * la Documentación del proyecto como una versión nueva («Programa – fecha_vN.pdf»; no sustituye a las anteriores) y dice
 * qué versión es. Como mucho PROGRAM_MAX_SESSIONS sesiones: con más, avisa antes y después. La descarga es un enlace (no una descarga automática) para que funcione también en el
 * móvil y en la app instalada, como el informe PDF.
 */
export function ProgramDialog({ column, onClose }: { column: BoardColumn; onClose: () => void }) {
  const { project } = useBoard();
  const t = useT();
  const toast = useToast();
  const sessions = useTasks().filter((x) => x.columnId === column.id).length;
  const [withAssignee, setWithAssignee] = useState(false);
  const [save, setSave] = useState(true);
  const [state, setState] = useState<State>({ status: "form" });
  const urlRef = useRef<string | null>(null);
  // Clave de reintento (lib/retry-key.ts): si la respuesta se pierde (sin red a medias) y se publica otra vez lo mismo, el
  // servidor devuelve el documento que ya guardó en vez de guardar otra versión.
  const [retry] = useState(retryKeys);
  const endpoint = (assignee: boolean) => `/api/projects/${project.id}/columns/${column.id}/program?assignee=${assignee ? 1 : 0}`;
  // La versión (N) la da el servidor al guardar: antes de publicar no se sabe (otra persona puede publicar a la vez).
  const docName = `${t("Programa")} – ${todayIso(appTimeZone())}_vN.pdf`;

  // Si se cierra mientras se genera, la respuesta que llega después no crea un enlace al PDF (se quedaría en memoria).
  const alive = useRef(true);
  useEffect(() => {
    // De nuevo vivo al montar: el modo estricto de React (desarrollo) monta, desmonta y vuelve a montar.
    alive.current = true;
    return () => {
      alive.current = false;
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    };
  }, []);

  const publish = async () => {
    setState({ status: "loading" });
    try {
      const headers: Record<string, string> = save ? { "X-Pizarro-Request-Key": retry.keyFor({ withAssignee, save }) } : {};
      const res = await fetch(`${endpoint(withAssignee)}&save=${save ? 1 : 0}`, { method: "POST", cache: "no-store", headers });
      if (!res.ok) {
        // Como los demás PDF de columna (downloadErrorText): sin sesión, el aviso de sesión caducada con «Iniciar sesión»
        // (antes, el JSON del proxy tal cual), y el tope por minuto dice qué hacer.
        const message = downloadErrorText(res.status, await res.text().catch(() => ""), t("No se pudo generar el programa."), t);
        if (res.status === 401) {
          toast(message, "error");
          return setState({ status: "form" });
        }
        throw new Error(message);
      }
      const blob = await res.blob();
      // Llegó entera: la siguiente publicación (si se vuelve a abrir el diálogo) es otra versión.
      retry.done();
      if (!alive.current) return;
      const filename = /filename="?([^";]+)"?/i.exec(res.headers.get("Content-Disposition") ?? "")?.[1] ?? docName;
      const url = URL.createObjectURL(blob);
      urlRef.current = url;
      const version = Number(res.headers.get("X-Pizarro-Document-Version")) || null;
      const omitted = Number(res.headers.get("X-Pizarro-Program-Omitted")) || 0;
      setState({ status: "ready", url, filename, savedId: header(res, "X-Pizarro-Document-Id"), savedName: header(res, "X-Pizarro-Document-Name"), version, omitted, saveError: header(res, "X-Pizarro-Document-Error") });
    } catch (err) {
      setState({ status: "error", message: err instanceof TypeError ? t("Sin conexión: no se ha podido generar el programa.") : err instanceof Error ? err.message : t("No se pudo generar el programa.") });
    }
  };

  const busy = state.status === "loading";
  const footer =
    state.status === "ready" ? (
      <button type="button" className="btn-secondary" onClick={onClose}>{t("Cerrar")}</button>
    ) : (
      <>
        <button type="button" className="btn-secondary" onClick={onClose}>{t("Cancelar")}</button>
        <button type="button" className="btn-primary" onClick={() => void publish()} disabled={busy}>
          {busy ? <Loader2 size={16} className="animate-spin" /> : <FileDown size={16} />} {t("Publicar")}
        </button>
      </>
    );

  return (
    <Modal open onClose={onClose} size="sm" title={t("Publicar programa (PDF)")} footer={footer}>
      {state.status === "ready" ? (
        <div className="space-y-3 text-sm" data-program-ready>
          <p className="text-slate-600 dark:text-slate-300">{t("El programa está listo.")}</p>
          <div className="flex flex-wrap gap-2">
            <a className="btn-primary" href={state.url} download={state.filename}>
              <FileDown size={16} /> {t("Descargar")}
            </a>
            <button type="button" className="btn-secondary" onClick={() => window.open(state.url, "_blank")}>{t("Abrir")}</button>
          </div>
          {state.omitted > 0 && (
            <p className="text-amber-700 dark:text-amber-300" role="alert" data-program-omitted>
              {state.omitted === 1
                ? t("El PDF incluye solo las {max} primeras sesiones: 1 se ha quedado fuera.", { max: PROGRAM_MAX_SESSIONS })
                : t("El PDF incluye solo las {max} primeras sesiones: {n} se han quedado fuera.", { max: PROGRAM_MAX_SESSIONS, n: state.omitted })}
            </p>
          )}
          {state.savedId && (
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-emerald-700 dark:text-emerald-300" role="status" data-program-version={state.version ?? undefined}>
              {state.version
                ? t("Guardado en Documentación como «{name}» (versión {n} del programa).", { name: state.savedName ?? docName, n: state.version })
                : t("Guardado en Documentación como «{name}».", { name: state.savedName ?? docName })}
              <Link className="inline-flex items-center gap-1 font-medium underline" href={`/p/${project.id}/docs?doc=${state.savedId}`}>
                <FolderOpen size={14} /> {t("Abrir Documentación")}
              </Link>
            </p>
          )}
          {state.saveError && (
            <p className="text-red-600 dark:text-red-400" role="alert">{t("No se ha guardado en Documentación: {reason}", { reason: state.saveError })}</p>
          )}
        </div>
      ) : (
        <div className="space-y-3 text-sm">
          <p className="text-slate-600 dark:text-slate-300">
            {sessions === 1
              ? t("Un PDF con la sesión de «{name}»: número, fecha, título y descripción.", { name: column.name })
              : t("Un PDF con las {n} sesiones de «{name}» en su orden: número, fecha, título y descripción.", { n: sessions, name: column.name })}
          </p>
          <label className="flex items-start gap-2">
            <input type="checkbox" className="mt-0.5" checked={withAssignee} onChange={(e) => setWithAssignee(e.target.checked)} disabled={busy} />
            <span>{t("Incluir el responsable de cada sesión (profesor)")}</span>
          </label>
          <label className="flex items-start gap-2">
            <input type="checkbox" className="mt-0.5" checked={save} onChange={(e) => setSave(e.target.checked)} disabled={busy} />
            <span>{t("Guardar también en Documentación como una versión nueva («{name}»)", { name: docName })}</span>
          </label>
          {sessions > PROGRAM_MAX_SESSIONS && (
            <p className="text-amber-700 dark:text-amber-300" role="alert" data-program-over>
              {t("La columna tiene {n} sesiones y el programa admite como mucho {max}: el PDF incluirá solo las {max} primeras.", { n: sessions, max: PROGRAM_MAX_SESSIONS })}
            </p>
          )}
          <p>
            <a className="text-brand-600 underline dark:text-brand-300" href={endpoint(withAssignee)} target="_blank" rel="noopener">{t("Vista previa sin guardar")}</a>
          </p>
          {state.status === "error" && <p className="text-red-600 dark:text-red-400" role="alert">{state.message}</p>}
        </div>
      )}
    </Modal>
  );
}
