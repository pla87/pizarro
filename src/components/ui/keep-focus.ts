"use client";

const FOCUSABLE = "a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex='0']";

/** Lo último que se enfocó por no haber nada mejor (focusKeeper.ts): para quien busca un sitio propio, el foco sigue perdido. */
let placed: Element | null = null;
export const isPlaced = (el: EventTarget | null): boolean => !!el && el === placed;
export const setPlaced = (el: Element | null): void => void (placed = el);

/** ¿El foco no está en ningún sitio (el <body>) o solo donde lo dejó `installFocusKeeper`? */
export function focusIsLost(): boolean {
  const active = document.activeElement;
  return !active || active === document.body || active === placed;
}

/**
 * El botón pulsado va a desaparecer con su fila (borrar, resolver, quitar…): cuando deja de estar, el foco pasa al mismo
 * botón de la fila de al lado o, si no queda ninguna, a lo primero de su apartado. Sin esto cae en <body>, y con teclado o
 * lector de pantalla se vuelve al principio de la página. Se llama justo antes de quitar la fila; si el foco ya está en
 * otro sitio (la persona ha seguido), no se toca.
 */
export function keepFocusNear(from: HTMLElement | null): void {
  const row = from?.closest<HTMLElement>("li, tr, [data-row]");
  if (!from || !row) return;
  const near = sameButtonNear(from);
  const area = row.closest<HTMLElement>("[role=dialog], section, main") ?? document.body;
  focusWhenGone(from, () => near?.() ?? area.querySelector<HTMLElement>(FOCUSABLE));
}

/** El mismo botón que `from`, pero en la fila de al lado (o lo primero de esa fila), cuando la suya ya no está. Sin fila, `null`. */
export function sameButtonNear(from: HTMLElement): (() => HTMLElement | null) | null {
  const row = from.closest<HTMLElement>("li, tr, [data-row]");
  if (!row) return null;
  const index = [...row.querySelectorAll<HTMLElement>("a[href], button")].indexOf(from);
  const sides = [row.nextElementSibling, row.previousElementSibling];
  return () => {
    const next = row.isConnected ? null : sides.find((el) => el?.isConnected);
    if (!next) return null;
    const same = [...next.querySelectorAll<HTMLElement>("a[href], button")][index];
    return same && !same.hasAttribute("disabled") ? same : next.querySelector<HTMLElement>(FOCUSABLE);
  };
}

/**
 * `from` (el campo que se cierra, el botón de un diálogo que se quita) va a desaparecer: cuando ya no esté, el foco pasa a
 * lo que diga `to`, salvo que la persona ya lo tenga en otro sitio (el panel de un diálogo, donde cae al cerrarse otro, no cuenta).
 */
export function focusWhenGone(from: Element | null, to: () => HTMLElement | null | undefined): void {
  if (!from) return;
  let tries = 0;
  const wait = window.setInterval(() => {
    if (++tries > 200) return window.clearInterval(wait);
    if (from.isConnected) return;
    window.clearInterval(wait);
    if (!focusIsLost() && !document.activeElement!.matches("[role=dialog]")) return;
    to()?.focus({ preventScroll: true });
  }, 25);
}
