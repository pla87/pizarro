/**
 * Teclado en pantalla: lo que tapa por abajo, en `--keyboard-inset` (en la raíz), para que los avisos salgan por encima. En
 * iOS la página no encoge al abrirse y un `bottom: 0` queda detrás del teclado. Devuelve cómo quitarlo.
 */
export function installKeyboardInset(): () => void {
  const vv = window.visualViewport;
  if (!vv) return () => {};
  const root = document.documentElement;
  let last = 0;
  const sync = () => {
    // Con zoom (`scale`) también encoge la zona visible, y por debajo de 80 px es la barra del navegador, no el teclado.
    const covered = vv.scale > 1.01 ? 0 : Math.round(window.innerHeight - vv.height - vv.offsetTop);
    const next = covered > 80 ? covered : 0;
    if (next === last) return;
    last = next;
    if (next) root.style.setProperty("--keyboard-inset", `${next}px`);
    else root.style.removeProperty("--keyboard-inset");
  };
  sync();
  vv.addEventListener("resize", sync);
  vv.addEventListener("scroll", sync);
  return () => {
    vv.removeEventListener("resize", sync);
    vv.removeEventListener("scroll", sync);
    root.style.removeProperty("--keyboard-inset");
  };
}
