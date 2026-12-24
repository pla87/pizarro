"use client";

// Doble clic (o doble toque) por costumbre: el primero abre un diálogo y el segundo caía dentro de él, sin verlo. Con la
// confirmación justo bajo el dedo la aceptaba («Borrar 2 tareas», desplegar una release) y sobre el fondo lo cerraba nada
// más abrirse («Nueva nota», «Varias tareas»). Ese segundo golpe no cuenta.

/** Lo que dura un doble clic. */
const WINDOW_MS = 500;
/** Lo que puede moverse el dedo entre los dos. */
const NEAR_PX = 24;

/** La regla, sin navegador: ¿este golpe es el segundo de uno que ha abierto un diálogo entretanto? */
export class DoubleTapRule {
  private openedAt = -Infinity;
  private last: { at: number; x: number; y: number } | null = null;
  private key: { at: number; name: string } | null = null;

  opened(at: number): void {
    this.openedAt = at;
  }

  /** Un toque o clic en (x, y). */
  press(at: number, x: number, y: number): boolean {
    const { last } = this;
    this.last = { at, x, y };
    this.key = null;
    return !!last && Math.hypot(x - last.x, y - last.y) <= NEAR_PX && this.repeats(last.at, at);
  }

  /** Intro o espacio (con el foco puesto solo en «Confirmar», la segunda pulsación aceptaba). */
  keyPress(at: number, name: string): boolean {
    const last = this.key;
    this.key = { at, name };
    this.last = null; // entre los dos toques no hay teclas (cerrar con Escape y volver a pulsar sí cuenta)
    return !!last && last.name === name && this.repeats(last.at, at);
  }

  private repeats(before: number, now: number): boolean {
    if (now - before >= WINDOW_MS || this.openedAt < before) return false;
    this.openedAt = now; // un tercero tampoco
    return true;
  }
}

const rule = new DoubleTapRule();

/** Se acaba de abrir un diálogo (lo llama Modal). */
export function noteDialogOpened(): void {
  rule.opened(performance.now());
}

/** Se instala una vez para toda la app (AppShell); devuelve cómo quitarlo. */
export function installDoubleTapGuard(): () => void {
  let dropping = false;
  const drop = (e: Event) => {
    e.preventDefault();
    e.stopImmediatePropagation();
  };
  const onPointerDown = (e: PointerEvent) => {
    dropping = e.isPrimary && e.button === 0 && rule.press(performance.now(), e.clientX, e.clientY);
    if (dropping) drop(e);
  };
  // Lo que sigue a ese toque hasta su clic (los que da el teclado no llevan `detail`).
  const onMouse = (e: MouseEvent) => {
    if (!dropping || (e.type === "click" && e.detail === 0)) return;
    if (e.type === "click") dropping = false;
    drop(e);
  };
  let droppedKey: string | null = null;
  const onKeyDown = (e: KeyboardEvent) => {
    dropping = false;
    droppedKey = null;
    if (e.repeat) return;
    if (!rule.keyPress(performance.now(), e.key) || (e.key !== "Enter" && e.key !== " ") || e.isComposing || e.ctrlKey || e.metaKey || e.altKey) return;
    droppedKey = e.key;
    drop(e);
  };
  // La barra espaciadora pulsa los botones al soltarla.
  const onKeyUp = (e: KeyboardEvent) => {
    if (droppedKey !== null && e.key === droppedKey) drop(e);
    droppedKey = null;
  };
  const mouse = ["mousedown", "mouseup", "click"] as const;
  window.addEventListener("pointerdown", onPointerDown, true);
  for (const type of mouse) window.addEventListener(type, onMouse, true);
  window.addEventListener("keydown", onKeyDown, true);
  window.addEventListener("keyup", onKeyUp, true);
  return () => {
    window.removeEventListener("pointerdown", onPointerDown, true);
    for (const type of mouse) window.removeEventListener(type, onMouse, true);
    window.removeEventListener("keydown", onKeyDown, true);
    window.removeEventListener("keyup", onKeyUp, true);
  };
}
