import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { suggestionsPlacement } from "@/lib/popup-place";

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
export function scrollActiveOption(el: HTMLElement | null): void {
  el?.scrollIntoView({ block: "nearest" });
}
