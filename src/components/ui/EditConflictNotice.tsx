"use client";

import { Copy, RotateCcw } from "lucide-react";
import { useT } from "@/i18n/client";
import { copyText } from "./clipboard";
import { cn } from "./cn";
import { useToast } from "./Toast";

/** Caja ámbar de estos avisos. */
export const NOTICE_BOX = "space-y-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-700/60 dark:bg-amber-950/40 dark:text-amber-100";

/** Botón «Copiar lo que has escrito» de los avisos de conflicto. */
export function CopyMine({ text }: { text: string }) {
  const t = useT();
  const toast = useToast();
  return (
    <button type="button" className="btn-secondary py-1" onClick={() => void copyText(text).then((ok) => toast(ok ? t("Copiado al portapapeles") : t("No se ha podido copiar al portapapeles."), ok ? "success" : "error"))}>
      <Copy size={14} /> {t("Copiar lo que has escrito")}
    </button>
  );
}

/**
 * Aviso de un formulario de Administración que no se ha guardado porque otra persona cambió lo mismo mientras tanto
 * (ver edit-conflict-core.ts). Lo escrito sigue en el formulario: se puede copiar antes de recargar, que trae lo que
 * guardó la otra persona.
 */
export function EditConflictNotice({ draft, onReload }: { draft?: string; onReload?: () => void }) {
  const t = useT();
  return (
    <div role="alert" data-testid="edit-conflict" className={NOTICE_BOX}>
      <p>
        <strong className="font-semibold">{t("Otra persona ha cambiado esto mientras lo editabas.")}</strong>{" "}
        {draft !== undefined
          ? t("No se ha guardado, para no pisar su cambio. Lo que has escrito sigue aquí: cópialo si lo quieres conservar y recarga para ver lo guardado.")
          : t("No se ha guardado, para no pisar su cambio. Lo que has cambiado sigue aquí a la vista: al recargar verás lo que guardó la otra persona y podrás repetir tus cambios.")}
      </p>
      <div className="flex flex-wrap gap-2">
        {draft !== undefined && <CopyMine text={draft} />}
        <button type="button" className="btn-secondary py-1" onClick={onReload ?? (() => window.location.reload())}>
          <RotateCcw size={14} /> {t("Recargar")}
        </button>
      </div>
    </div>
  );
}

/**
 * Otra persona (u otra pestaña) ha guardado otra versión del texto que se estaba escribiendo: enseña la suya (`theirs`, un
 * apartado por campo) y deja elegir. Lo propio sigue en su campo, se puede copiar y no se ha guardado. `ref`: para darle el
 * foco cuando sale al guardar.
 */
export function VersionChoiceNotice({ ref, message, theirs, mine, busy, onKeepMine, onUseTheirs }: {
  ref?: React.Ref<HTMLDivElement>;
  message: string;
  theirs: { label?: string; text: string }[];
  mine: string;
  /** Guardando: los botones no hacen nada, sin perder el foco. */
  busy?: boolean;
  onKeepMine: (e: React.MouseEvent<HTMLButtonElement>) => void;
  onUseTheirs: (e: React.MouseEvent<HTMLButtonElement>) => void;
}) {
  const t = useT();
  return (
    <div ref={ref} tabIndex={-1} role="alert" data-testid="version-choice" className={cn(NOTICE_BOX, "outline-none focus-visible:ring-2 focus-visible:ring-amber-500")}>
      <p className="font-medium">{message}</p>
      {theirs.map((v, i) => (
        <div key={i}>
          <p>{v.label ?? t("La otra versión:")}</p>
          <p className="mt-1 max-h-40 overflow-auto whitespace-pre-wrap rounded bg-white p-2 text-slate-800 [overflow-wrap:anywhere] dark:bg-slate-900 dark:text-slate-100">{v.text || <em>{t("Sin texto")}</em>}</p>
        </div>
      ))}
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn-primary py-1 aria-busy:cursor-progress" aria-busy={busy || undefined} onClick={(e) => !busy && onKeepMine(e)}>{t("Quedarme con la mía")}</button>
        <button type="button" className="btn-secondary py-1 aria-busy:cursor-progress" aria-busy={busy || undefined} onClick={(e) => !busy && onUseTheirs(e)}>{t("Usar la otra")}</button>
        <CopyMine text={mine} />
      </div>
    </div>
  );
}
