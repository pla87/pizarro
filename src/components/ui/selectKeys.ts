"use client";

const MOVES = new Set(["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End", "PageUp", "PageDown"]);

/**
 * En Windows y Linux, una flecha sobre un desplegable cerrado elige ya la opción de al lado: con «Mover a…» se movían las
 * tarjetas a la primera columna y en el detalle cada parada se guardaba (y asignaba, ponía fecha o creaba la repetición de
 * las columnas por las que se pasaba). Una letra elegía igual la primera opción que empieza por ella. Aquí la flecha o la
 * letra abre la lista, como la flecha en macOS: se elige con Intro y Escape la deja igual.
 * Se instala una vez para toda la app (AppShell); devuelve cómo quitarlo.
 */
export function installSelectKeys(): () => void {
  const onKeyDown = (e: KeyboardEvent) => {
    const el = e.target;
    if (!(el instanceof HTMLSelectElement) || el.disabled || el.multiple || el.size > 1) return;
    if ((!MOVES.has(e.key) && !(e.key.length === 1 && e.key !== " ")) || e.altKey || e.ctrlKey || e.metaKey || e.defaultPrevented || typeof el.showPicker !== "function") return;
    try {
      el.showPicker();
      e.preventDefault();
    } catch {
      // Sin permiso para abrirla: se queda como hace el navegador.
    }
  };
  document.addEventListener("keydown", onKeyDown);
  return () => document.removeEventListener("keydown", onKeyDown);
}
