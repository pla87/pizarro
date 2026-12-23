// Aviso del navegador al recargar o cerrar la pestaña con algo en marcha que se perdería (subidas en cola o a la espera
// de la red). Cuenta lo pendiente; el oyente solo existe mientras hay algo (un `beforeunload` puesto siempre impide que el
// navegador guarde la página para volver al instante con «Atrás»).

let held = 0;

function warn(e: BeforeUnloadEvent): void {
  e.preventDefault();
  e.returnValue = "";
}

/** ¿Hay algo en marcha que se perdería al salir de la página? */
export const pageIsHeld = (): boolean => held > 0;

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
