"use client";

import { useSyncExternalStore } from "react";
import { TYPING_SELECTOR } from "./earlyShortcut";

export function isTypingTarget(target: EventTarget | null): boolean {
  return !!(target as HTMLElement | null)?.closest?.(TYPING_SELECTOR);
}

/** Hay algún modal abierto. */
export function dialogOpen(): boolean {
  return !!document.querySelector("[role=dialog]");
}

/** Tarjeta que espera el foco (focusCard) hasta que pasen los dos fotogramas. */
let awaitingFocus: string | null = null;

/** Devuelve el foco a una tarjeta (p. ej. tras moverla de columna, que la vuelve a montar). */
export function focusCard(taskId: string): void {
  awaitingFocus = taskId;
  // Dos fotogramas: el primero deja que React pinte la tarjeta en su nueva columna. Si se vuelve a montar antes, la propia
  // tarjeta recoge el foco al montarse (takeCardFocus): un atajo pulsado justo después (Alt+→ y enseguida Alt+←) ya no
  // llega al cuerpo de la página y se pierde.
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      if (awaitingFocus === taskId) awaitingFocus = null;
      cardOf(taskId)?.focus({ preventScroll: false });
    }),
  );
}

const cardOf = (taskId: string) => document.querySelector<HTMLElement>(`[data-task-card="${CSS.escape(taskId)}"]`);

/** Adónde va el foco si la tarjeta desaparece: la de debajo, la de encima o, si era la única, la cabecera de su columna. */
function besideCard(taskId: string): () => HTMLElement | null {
  const card = cardOf(taskId);
  const list = card?.closest("[data-card-list], [data-list-view]");
  if (!card || !list) return () => null;
  const ids = [...list.querySelectorAll<HTMLElement>("[data-task-card]")].map((el) => el.dataset.taskCard!);
  const at = ids.indexOf(taskId);
  const near = [...ids.slice(at + 1), ...ids.slice(0, at).reverse()];
  const column = card.closest<HTMLElement>("[data-column-id]");
  return () => near.map(cardOf).find((el) => el !== null) ?? column?.querySelector<HTMLElement>("[data-column-handle]") ?? null;
}

/**
 * Tras cerrar el detalle de una tarea: devuelve el foco a su tarjeta si sigue en el tablero y a la vista (si se acaba de
 * archivar o borrar desde el detalle, a la de al lado: `besideCard`, que se mira antes de que se vaya), pero solo si el
 * foco se ha quedado «suelto» (cuerpo de la página o el contenido principal). Si el usuario ya lo ha puesto en otro sitio,
 * o `skip()` dice que se ha abierto otra tarea (p. ej. «Bloqueada por»), no se toca.
 */
export function restoreCardFocus(taskId: string, skip?: () => boolean): void {
  const beside = besideCard(taskId);
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      if (skip?.() || dialogOpen()) return;
      const a = document.activeElement;
      if (a && a !== document.body && a.id !== "contenido") return;
      const card = cardOf(taskId) ?? beside();
      if (!card || card.closest("[inert]") || card.getClientRects().length === 0) return;
      card.focus({ preventScroll: false });
    }),
  );
}

/** Al montarse una tarjeta (TaskCard): si es la que espera el foco, lo recibe ya. */
export function takeCardFocus(taskId: string, el: HTMLElement | null): void {
  if (awaitingFocus === taskId && el && document.activeElement !== el) el.focus({ preventScroll: false });
}

/** Evento para que el menú de proyectos (ProjectMenu) se abra desde un atajo. */
export const OPEN_PROJECT_MENU_EVENT = "pz:open-project-menu";

/** Mac (⌘ y ⌥ en vez de Ctrl y Alt). */
function detectMac(): boolean {
  if (typeof navigator === "undefined") return false;
  const nav = navigator as Navigator & { userAgentData?: { platform?: string } };
  return /mac|iphone|ipad/i.test(nav.userAgentData?.platform ?? navigator.platform ?? "");
}

const noopSubscribe = () => () => {};
/** `true` en Mac; en el servidor y durante la hidratación, `false` (sin desajustes). */
function useIsMac(): boolean {
  return useSyncExternalStore(noopSubscribe, detectMac, () => false);
}

/** Texto de un atajo según la plataforma: `shortcutLabel("Alt+N", mac)` da «⌥N» en Mac y «Alt+N» en el resto. */
export function shortcutLabel(keys: string, mac: boolean): string {
  if (!mac) return keys;
  return keys.replace(/Ctrl\+/g, "⌘").replace(/Alt\+/g, "⌥").replace(/(Shift|Mayús)\+/g, "⇧");
}

/** Texto de atajo para tooltips: `const sc = useShortcut(); title={`${t("Nueva tarea")} (${sc("Alt+N")})`}`. */
export function useShortcut(): (keys: string) => string {
  const mac = useIsMac();
  return (keys) => shortcutLabel(keys, mac);
}
