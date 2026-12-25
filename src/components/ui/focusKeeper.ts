"use client";

import { isPlaced, sameButtonNear, setPlaced } from "./keep-focus";

const POLL_MS = 100;
/** Con el foco perdido se espera esto antes de recogerlo: quien sabe adónde llevarlo (una lista, un diálogo) va primero. */
const LOST_MS = 300;
/** Tras cada tecla se vigila este rato: lo que tarda en guardar y volver a dibujarse. */
const WATCH_MS = 15_000;
/** Un botón apagado mientras guarda se espera; si pasado esto sigue apagado, es que ya no toca pulsarlo. */
const DISABLED_MS = 5000;
const AREAS = "li, tr, form, fieldset, section, [role=dialog], [role=group], main";

const canFocus = (el: Element): boolean => !el.matches(":disabled") && el.getClientRects().length > 0 && !el.closest("[inert]");

/** Lo primero que se puede leer del apartado más cercano que sigue en la página: su título o él mismo. */
function areaOf(path: Element[]): HTMLElement | null {
  const area = path.find((el) => el.isConnected && el.matches(AREAS) && el.getClientRects().length > 0);
  if (!area) return document.querySelector<HTMLElement>("main");
  if (area.matches("[role=dialog]")) return area as HTMLElement; // el lector dice su nombre
  return area.querySelector<HTMLElement>("h1, h2, h3, h4, legend") ?? (area as HTMLElement);
}

/**
 * Con el teclado, el foco no se queda en ningún sitio: un botón que se apaga mientras guarda, o que se va con su fila o su
 * paso, lo dejaba en <body> (el lector se callaba y Tab empezaba otra vez desde arriba). Vuelve al mismo botón en cuanto se
 * enciende, o pasa al de la fila de al lado, o al título de su apartado. Se instala una vez para toda la app (AppShell); con
 * el ratón o el dedo no hace nada. Devuelve cómo quitarlo.
 */
export function installFocusKeeper(): () => void {
  let last: HTMLElement | null = null;
  let path: Element[] = [];
  let near: (() => HTMLElement | null) | null = null;
  /** ¿Se apagó o se ocultó con el foco puesto? Si no, el foco se quitó a propósito (`blur()`, Escape) y no se devuelve. */
  let taken = false;
  let timer = 0;
  let until = 0;
  let lostAt = 0;

  const stop = () => {
    window.clearInterval(timer);
    timer = 0;
    lostAt = 0;
  };
  const check = () => {
    const now = performance.now();
    if (now > until) return stop();
    if (document.activeElement && document.activeElement !== document.body) {
      lostAt = 0;
      return;
    }
    if (!last) return;
    lostAt ||= now;
    if (last.isConnected && canFocus(last)) return taken ? last.focus({ preventScroll: true }) : stop();
    taken = true;
    if (now - lostAt < (last.isConnected && last.matches(":disabled") ? DISABLED_MS : LOST_MS)) return;
    const target = near?.() ?? areaOf(path);
    if (!target) return stop();
    if (target.tabIndex < 0 && !target.hasAttribute("tabindex")) {
      target.tabIndex = -1;
      target.style.outline = "none"; // no es algo que se pulse: sin marco alrededor de medio apartado
    }
    target.focus({ preventScroll: true });
    if (document.activeElement === target) setPlaced(target);
    stop();
  };
  const onFocus = (e: FocusEvent) => {
    if (!(e.target instanceof HTMLElement) || isPlaced(e.target)) return;
    setPlaced(null);
    taken = false;
    last = e.target;
    path = [];
    for (let el = last.parentElement; el; el = el.parentElement) path.push(el);
    near = sameButtonNear(last);
  };
  const onBlur = (e: FocusEvent) => {
    if (e.target === last && !e.relatedTarget) taken = !canFocus(last!);
  };
  const onKey = (e: KeyboardEvent) => {
    // Tab desde ningún sitio lleva el foco donde quiere la persona.
    if (e.key === "Tab" || e.key === "Escape") return;
    until = performance.now() + WATCH_MS;
    timer ||= window.setInterval(check, POLL_MS);
  };
  document.addEventListener("focusin", onFocus);
  document.addEventListener("focusout", onBlur);
  document.addEventListener("keydown", onKey, true);
  document.addEventListener("pointerdown", stop, true);
  return () => {
    stop();
    document.removeEventListener("focusin", onFocus);
    document.removeEventListener("focusout", onBlur);
    document.removeEventListener("keydown", onKey, true);
    document.removeEventListener("pointerdown", stop, true);
  };
}
