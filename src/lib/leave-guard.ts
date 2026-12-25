// Aviso del navegador al recargar o cerrar la pestaña con algo en marcha que se perdería (subidas en cola o a la espera
// de la red). Cuenta lo pendiente; el oyente solo existe mientras hay algo (un `beforeunload` puesto siempre impide que el
// navegador guarde la página para volver al instante con «Atrás»).

let held = 0;

function warn(e: BeforeUnloadEvent): void {
  e.preventDefault();
  e.returnValue = "";
}

/** Formularios de la página con algo escrito sin guardar (useUnsavedChangesGuard): cada uno dice si lo tiene ahora. */
const drafts = new Set<() => boolean>();

export function trackDraft(dirty: () => boolean): () => void {
  drafts.add(dirty);
  return () => void drafts.delete(dirty);
}

/** ¿Hay algo en marcha, o escrito sin guardar, que se perdería al salir de la página? */
export const pageIsHeld = (): boolean => held > 0 || [...drafts].some((dirty) => dirty());

/** ¿Hay algo a medias (un diálogo abierto, un campo con foco o una subida en cola)? Entonces la página no se recarga sola. */
export function pageIsBusy(): boolean {
  const active = document.activeElement as HTMLElement | null;
  return pageIsHeld() || !!document.querySelector("[role=dialog]") || !!active?.closest("input, textarea, select, [contenteditable=true]");
}

/** Algo en marcha que se perdería al salir. Devuelve cómo soltarlo (llamarlo más de una vez no resta de más). */
export function holdPage(): () => void {
  if (held++ === 0 && typeof window !== "undefined") window.addEventListener("beforeunload", warn);
  let done = false;
  return () => {
    if (done) return;
    done = true;
    if (--held === 0 && typeof window !== "undefined") window.removeEventListener("beforeunload", warn);
  };
}
