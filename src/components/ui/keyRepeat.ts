"use client";

/**
 * Tecla mantenida: la repetición de Intro solo vale donde se pulsó y si allí se está escribiendo. Sin esto, mantenerla un
 * instante de más sobre «Restaurar» restauraba también las filas siguientes (el foco pasa a la de al lado), y abrir la
 * descripción con Intro metía en ella una línea en blanco. Se instala una vez para toda la app (AppShell); devuelve cómo quitarlo.
 */
export function installKeyRepeatGuard(): () => void {
  let pressedOn: EventTarget | null = null;
  const onKeyDown = (e: KeyboardEvent) => {
    // Escape a mitad de una composición (japonés, chino, tildes muertas) solo la cancela, y eso lo hace el sistema: ningún
    // menú, diálogo ni editor debe darse por aludido (cerraba la tarea con el título a medias).
    if (e.key === "Escape" && (e.isComposing || e.keyCode === 229)) return e.stopImmediatePropagation();
    if (e.key !== "Enter" || e.isComposing) return;
    if (!e.repeat) {
      pressedOn = e.target;
      return;
    }
    const el = e.target instanceof HTMLElement ? e.target : null;
    if (el && e.target === pressedOn && !e.ctrlKey && !e.metaKey && (el.isContentEditable || el.tagName === "TEXTAREA")) return;
    e.preventDefault();
    e.stopImmediatePropagation();
  };
  window.addEventListener("keydown", onKeyDown, true);
  return () => window.removeEventListener("keydown", onKeyDown, true);
}
