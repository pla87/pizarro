"use client";

/**
 * Un campo no válido dentro de un bloque plegado (<details>): el navegador no puede enseñar su mensaje y no envía el
 * formulario, así que el botón parecía no hacer nada. Se despliega antes de que lo intente. Se instala una vez para toda
 * la app (AppShell); devuelve cómo quitarlo.
 */
export function installInvalidReveal(): () => void {
  const onInvalid = (e: Event) => {
    for (let el = (e.target as Element).closest("details"); el; el = el.parentElement?.closest("details") ?? null) el.open = true;
  };
  window.addEventListener("invalid", onInvalid, true);
  return () => window.removeEventListener("invalid", onInvalid, true);
}
