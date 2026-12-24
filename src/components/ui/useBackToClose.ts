"use client";

import { useEffect, useRef } from "react";

let seq = 0;
type ModalState = { pzModals?: string[] } | null;

// Retrocesos propios para quitar la entrada de un modal cerrado con X/Escape/guardar: se
// silencian (captura en window, antes que el router de Next) porque vuelven al mismo estado
// y, si a la vez se navega a otra página, el router los interpretaría como «atrás» y la anularía.
let silentPops = 0;
let silencerInstalled = false;
/** Lo que espera a que terminen los retrocesos silenciosos en curso (no se puede añadir una entrada mientras tanto). */
let afterSilent: (() => void)[] = [];
function whenNoSilentPops(fn: () => void) {
  if (silentPops === 0) fn();
  else afterSilent.push(fn);
}
/**
 * Ejecuta `fn` cuando los modales ya cerrados han retirado su entrada del historial (al desmontarse hacen un «atrás»
 * silencioso que termina más tarde): para tocar la dirección de la página (p. ej. quitar `?task=`) en la entrada buena y
 * no en la del modal, que desaparece. Llamarla después de desmontarse el modal (en un efecto del padre).
 */
export function afterModalHistory(fn: () => void): void {
  whenNoSilentPops(fn);
}
// Eventos popstate provocados por nosotros: los modales los ignoran aunque otro escuchador se ejecute antes
// que el silenciador (no depende del orden de registro ni de la fase).
const silentEvents = new WeakSet<Event>();

/** Enlace que, pulsado, cambia de página dentro de la app (no abre otra pestaña ni descarga, y no es un ancla de la misma). */
export function inAppNavigation(e: MouseEvent): HTMLAnchorElement | null {
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return null;
  const a = (e.target as Element | null)?.closest?.("a[href]");
  if (!(a instanceof HTMLAnchorElement)) return null;
  if ((a.target && a.target !== "_self") || a.hasAttribute("download")) return null;
  const url = new URL(a.href, window.location.href);
  if (url.origin !== window.location.origin) return null;
  // Solo cambia el ancla: la página (y lo que se edita) sigue ahí.
  if (url.pathname === window.location.pathname && url.search === window.location.search && url.hash) return null;
  if (url.href === window.location.href) return null;
  return a;
}

/** Entradas puestas ahora mismo, de abajo arriba: la marca de cada una y dónde se puso (`here`). */
const entries = new Map<string, string>();
const here = () => `${window.location.pathname}${window.location.search} ${window.history.length}`;

/** Paneles abiertos que se cierran al pulsar un enlace suyo (`links`): cómo retira cada uno su entrada. */
const linkPanels = new Set<() => void>();
/**
 * Un «atrás» silencioso a la vez que una navegación la anula: el enlace pulsado espera a que terminen (los pendientes y el
 * del panel en el que está, que se adelanta aquí para no dejar una entrada de más) y entonces se vuelve a pulsar.
 */
function holdLink(e: MouseEvent) {
  const link = inAppNavigation(e);
  if (!link) return;
  linkPanels.forEach((retire) => retire());
  if (silentPops === 0) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  whenNoSilentPops(() => link.click());
}
function installSilencer() {
  if (silencerInstalled || typeof window === "undefined") return;
  silencerInstalled = true;
  window.addEventListener(
    "popstate",
    (e) => {
      if (silentPops > 0) {
        silentPops--;
        silentEvents.add(e);
        e.stopImmediatePropagation();
        if (silentPops === 0) {
          const queued = afterSilent;
          afterSilent = [];
          queued.forEach((fn) => fn());
        }
      }
    },
    true,
  );
  window.addEventListener("click", holdLink, true);
}
function silentBack() {
  installSilencer();
  silentPops++;
  window.history.back();
}

/**
 * Mientras `active`, añade una entrada al historial: el botón atrás del navegador (o del
 * móvil) cierra el modal en vez de salir de la página. Si se cierra de otro modo (X, Escape,
 * guardar), se retira esa entrada para que el historial quede como estaba.
 * Si `onClose` devuelve (o resuelve) `false`, el modal no se cerró (p. ej. se pidió confirmación y se dijo que no): la
 * entrada se vuelve a añadir, así el siguiente «atrás» vuelve a cerrar el modal en vez de salir de la página.
 */
export function useBackToClose(
  active: boolean,
  onClose: () => void | boolean | Promise<void | boolean>,
  /** Un enlace del propio panel lo cierra y navega (el menú del móvil, un desplegable): ver `holdLink`. */
  { links = false }: { links?: boolean } = {},
) {
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(() => {
    if (!active) return;
    // Instalado ya al abrir el primer modal: así va por delante de los escuchadores de los modales.
    installSilencer();
    // Con la hora: al recargar, el historial conserva las marcas de antes y la cuenta empieza otra vez en 1.
    const token = `m${++seq}-${Date.now()}`;
    const inState = () => ((window.history.state as ModalState)?.pzModals ?? []).includes(token);
    let pushed = false;
    let closedByBack = false;
    let alive = true;
    // La página entera se está yendo (`location.assign`, recargar): un «atrás» ahora anularía esa navegación.
    let leaving = false;
    const onLeave = () => {
      leaving = true;
    };
    // Un refresco (un cambio en vivo) reescribe el estado de la entrada y se lleva la marca; si la dirección y el largo del
    // historial son los mismos, sigue siendo la nuestra.
    const retire = () => {
      if (!pushed || closedByBack || !(inState() || (!leaving && here() === entries.get(token)))) return;
      pushed = false;
      entries.delete(token);
      silentBack();
    };
    const push = () => {
      let state = (window.history.state ?? {}) as NonNullable<ModalState>;
      // Si un refresco se llevó la marca del que está debajo, se repone: sin ella, «atrás» cerraría los dos.
      if (!state.pzModals?.length && [...entries.values()].at(-1) === here()) {
        state = { ...state, pzModals: [...entries.keys()] };
        window.history.replaceState(state, "");
      }
      window.history.pushState({ ...state, pzModals: [...(state.pzModals ?? []), token] }, "");
      pushed = true;
      entries.set(token, here());
    };
    // Diferido: el doble montaje de React en desarrollo no deja entradas huérfanas. Y tras los «atrás» silenciosos
    // pendientes: si este modal se abre al cerrarse otro (p. ej. el enlace de invitación al crear un usuario), el
    // retroceso del que se cierra es asíncrono y, si la entrada nueva llegara antes, la quitaría él.
    const timer = setTimeout(() => whenNoSilentPops(() => {
      if (alive) push();
    }), 0);
    const onPop = (e: PopStateEvent) => {
      if (silentEvents.has(e)) return;
      if (pushed && !inState()) {
        closedByBack = true;
        entries.delete(token);
        void Promise.resolve(onCloseRef.current()).then((closed) => {
          if (closed !== false || !alive) return;
          // No se cerró: vuelve la entrada (tras los retrocesos propios pendientes, p. ej. el del diálogo de confirmación).
          closedByBack = false;
          // Diferido: antes se cierra el diálogo de confirmación y retira su propia entrada.
          setTimeout(() => whenNoSilentPops(() => {
            if (alive && !inState()) push();
          }), 0);
        });
      }
    };
    window.addEventListener("popstate", onPop);
    window.addEventListener("beforeunload", onLeave);
    if (links) linkPanels.add(retire);
    return () => {
      alive = false;
      linkPanels.delete(retire);
      clearTimeout(timer);
      window.removeEventListener("popstate", onPop);
      window.removeEventListener("beforeunload", onLeave);
      // Cerrado sin el botón atrás: quitar nuestra entrada (si no se ha navegado a otra página).
      retire();
      entries.delete(token);
    };
  }, [active, links]);
}
