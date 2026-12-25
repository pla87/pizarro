"use client";

// Lista de «@» (personas y órdenes de Google) de los dos editores: el de la barra (RichTextEditor) y el campo de texto
// (MentionTextarea): cómo se pinta y dónde va. Lo que se sugiere, en lib/mention-options.ts.
import { AtSign } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useT } from "@/i18n/client";
import type { MentionOption } from "@/lib/mention-options";
import { suggestionsPlacement } from "@/lib/popup-place";
import { Avatar } from "./Avatar";
import { cn } from "./cn";
import { GoogleFileIcon } from "./googleFiles";

/** Ancho de la lista de sugerencias de «@» (`w-72`). */
const WIDTH = 288;

/**
 * Estilo (posición fija) de la lista de sugerencias de «@» junto al cursor, para pintarla en un portal sobre `<body>`:
 * así no la corta el borde del diálogo, y se abre hacia arriba cuando debajo no cabe (suggestionsPlacement).
 */
function suggestionsStyle(caret: { top: number; bottom: number; left: number }, options: readonly { kind: string }[]): React.CSSProperties {
  const vv = window.visualViewport;
  const top = vv?.offsetTop ?? 0;
  const view = { top, bottom: top + (vv?.height ?? window.innerHeight), width: window.innerWidth, height: window.innerHeight };
  // Alto de cada opción (medido en Chromium): 36 px por persona (avatar de 24 y una línea), 48 por orden de Google (dos
  // líneas: nombre y ayuda) y 32 de la línea de ayuda de abajo, el relleno y el borde. Con 40 para todas, las tres órdenes y la
  // ayuda no cabían en lo previsto y la lista se abría hacia abajo y quedaba con barra de desplazamiento.
  const wanted = options.reduce((h, o) => h + (o.kind === "command" ? 48 : 36), 32);
  return { position: "fixed", ...suggestionsPlacement(caret, view, wanted, WIDTH) };
}

/** Lo que cambia del estilo de la lista al recolocarla. */
const STYLE_KEYS = ["top", "bottom", "left", "maxHeight"] as const;

/**
 * Sitio de la lista de «@» mientras está abierta: el del cursor (`caret`; null si ahora no se sabe dónde está), que se vuelve a
 * mirar en cada cambio del texto y al desplazar o cambiar el tamaño de la ventana. `listRef`: la propia lista.
 */
export function useSuggestionsStyle(open: boolean, options: readonly { kind: string }[], caret: () => { top: number; bottom: number; left: number } | null | undefined) {
  const [style, setStyle] = useState<React.CSSProperties | null>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const place = useRef(() => {});
  useLayoutEffect(() => {
    place.current = () => {
      const at = caret();
      if (!at) return;
      const next = suggestionsStyle(at, options);
      // Sin cambios, el mismo objeto: no se vuelve a pintar el campo entero en cada evento de desplazamiento.
      setStyle((cur) => (cur && STYLE_KEYS.every((k) => cur[k] === next[k]) ? cur : next));
    };
    if (open) place.current();
  });
  useEffect(() => {
    if (!open) return;
    // El desplazamiento de la propia lista (rueda, o ↑↓ hasta una opción oculta) no mueve el «@»: no hace falta recolocarla.
    const again = (e?: Event) => {
      if (e?.type === "scroll" && e.target === listRef.current) return;
      place.current();
    };
    window.addEventListener("scroll", again, true);
    window.addEventListener("resize", again);
    window.visualViewport?.addEventListener("resize", again);
    return () => {
      window.removeEventListener("scroll", again, true);
      window.removeEventListener("resize", again);
      window.visualViewport?.removeEventListener("resize", again);
    };
  }, [open]);
  return { style, listRef };
}

/**
 * `ref` de la opción activa: al cambiarla con ↑↓ se desplaza la lista hasta ella (sin mover nada más si ya se ve). Si no
 * cabe entera, la lista tiene barra de desplazamiento y la opción elegida con el teclado quedaba fuera de la vista.
 */
function scrollActiveOption(el: HTMLElement | null): void {
  el?.scrollIntoView({ block: "nearest" });
}

/**
 * Lo que dice el campo mientras la lista está abierta: el foco no sale del texto, así que el lector de pantalla sabe por aquí
 * que hay una lista y cuál es la opción elegida (con ↑↓ no anunciaba nada, e Intro insertaba a alguien sin decir a quién).
 */
export function suggestionsAria(id: string, active: number | null): Record<string, string> {
  return active === null ? {} : { "aria-controls": id, "aria-haspopup": "listbox", "aria-activedescendant": `${id}-${active}` };
}

/** La lista en sí, para pintarla en un portal con el sitio de useSuggestionsStyle. Pulsar en ella no quita el foco del texto. */
export function SuggestionsList({ id, options, active, style, listRef, onActive, onChoose }: {
  /** Para el campo que la abre (suggestionsAria). */
  id: string;
  options: readonly MentionOption[];
  active: number;
  style: React.CSSProperties;
  listRef: React.Ref<HTMLUListElement>;
  onActive: (index: number) => void;
  onChoose: (option: MentionOption) => void;
}) {
  const t = useT();
  return (
    <ul
      ref={listRef}
      id={id}
      role="listbox"
      aria-label={t("Sugerencias")}
      style={style}
      data-dictation-keep
      className="z-[100] w-72 overflow-y-auto rounded-lg border border-slate-200 bg-white p-1 text-sm text-slate-900 shadow-xl dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
    >
      {options.map((o, i) => (
        <li key={`${o.kind}-${o.id}`} id={`${id}-${i}`} ref={i === active ? scrollActiveOption : undefined} role="option" aria-selected={i === active}>
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              onChoose(o);
            }}
            // onMouseMove y no onMouseEnter: al desplazar la lista con ↑↓, el navegador lanza mouseenter en la
            // opción que queda bajo el puntero quieto y la activa saltaría hacia atrás.
            onMouseMove={() => {
              if (i !== active) onActive(i);
            }}
            className={cn(
              "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left",
              i === active ? "bg-brand-50 dark:bg-brand-500/15" : "hover:bg-slate-50 dark:hover:bg-slate-800",
            )}
          >
            {o.kind === "user" ? <Avatar id={o.id} name={o.label} /> : <GoogleFileIcon kind={o.id} size={20} />}
            <span className="min-w-0">
              <span className="block truncate font-medium">{o.kind === "command" ? t(o.label) : o.label}</span>
              {o.kind === "command" && <span className="block truncate text-xs text-slate-500">{t(o.hint)}</span>}
            </span>
          </button>
        </li>
      ))}
      <li className="flex items-center gap-1 px-2 pt-1 pb-0.5 text-[11px] text-slate-500">
        <AtSign size={11} /> {t("↑↓ para elegir · Enter para insertar")}
      </li>
    </ul>
  );
}
