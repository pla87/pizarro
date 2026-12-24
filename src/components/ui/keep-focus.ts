"use client";

const FOCUSABLE = "a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex='0']";

/**
 * El botón pulsado va a desaparecer con su fila (borrar, resolver, quitar…): cuando deja de estar, el foco pasa al mismo
 * botón de la fila de al lado o, si no queda ninguna, a lo primero de su apartado. Sin esto cae en <body>, y con teclado o
 * lector de pantalla se vuelve al principio de la página. Se llama justo antes de quitar la fila; si el foco ya está en
 * otro sitio (la persona ha seguido), no se toca.
 */
export function keepFocusNear(from: HTMLElement | null): void {
  const row = from?.closest<HTMLElement>("li, tr, [data-row]");
  if (!from || !row) return;
  const index = [...row.querySelectorAll<HTMLElement>("a[href], button")].indexOf(from);
  const next = row.nextElementSibling ?? row.previousElementSibling;
  const area = row.closest<HTMLElement>("[role=dialog], section, main") ?? document.body;
  focusWhenGone(from, () => {
    const same = next?.isConnected ? [...next.querySelectorAll<HTMLElement>("a[href], button")][index] : undefined;
    return same && !same.hasAttribute("disabled") ? same : (next?.isConnected ? next.querySelector<HTMLElement>(FOCUSABLE) : null) ?? area.querySelector<HTMLElement>(FOCUSABLE);
  });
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
    const now = document.activeElement;
    if (now && now !== document.body && !now.matches("[role=dialog]")) return;
    to()?.focus({ preventScroll: true });
  }, 25);
}
