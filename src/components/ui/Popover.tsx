"use client";

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { MAIN_ID } from "../SkipToContent";
import { cn } from "./cn";
import { useBackToClose } from "./useBackToClose";
import { useEscapeClose } from "./useEscapeClose";
import { useMediaQuery } from "./useMediaQuery";

type PopoverAlign = "start" | "end";

const MARGIN = 8;
/** Elementos que reciben foco al abrir un panel con contenido libre (formularios, chips…). */
const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
/** Opciones de un menú. */
const MENU_ITEMS = '[role^="menuitem"]:not([disabled]):not([aria-disabled="true"])';

/**
 * A lo que llega Tab dentro de un panel, y lo que tiene ahora el foco. De una paleta de colores (se mueve con las flechas) solo
 * cuenta el elegido: contando los demás, Tab no llegaba nunca al «último» y salía de la página con el panel abierto.
 */
function focusables(panel: HTMLElement): HTMLElement[] {
  return Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => (el.offsetParent !== null && el.tabIndex >= 0) || el === document.activeElement);
}

/**
 * Coloca el panel (position: fixed) junto al ancla: debajo y alineado al borde elegido; si no cabe y arriba hay más
 * sitio, lo pone encima; la altura máxima es el hueco hasta el borde de la pantalla (menos un margen), así que solo
 * hay scroll propio si de verdad no cabe entero.
 */
function place(panel: HTMLElement, anchor: HTMLElement, align: PopoverAlign, gap: number, matchWidth: boolean) {
  const a = anchor.getBoundingClientRect();
  const scroll = panel.scrollTop;
  // Se mide la altura natural (sin el tope de las clases del panel): el espacio disponible manda, no un máximo fijo.
  panel.style.maxHeight = "none";
  if (matchWidth) panel.style.width = `${a.width}px`;
  const vw = document.documentElement.clientWidth;
  const vh = window.innerHeight;
  const w = panel.offsetWidth;
  const full = panel.offsetHeight;
  const below = vh - a.bottom - gap - MARGIN;
  const above = a.top - gap - MARGIN;
  const flip = full > below && above > below;
  const room = flip ? above : below;
  // El inline gana a cualquier `max-h-*` de las clases: se muestra la lista entera si cabe en pantalla.
  panel.style.maxHeight = `${Math.max(room, 96)}px`;
  const h = Math.min(full, Math.max(room, 96));
  const top = flip ? Math.max(MARGIN, a.top - gap - h) : a.bottom + gap;
  const left = align === "end" ? a.right - w : a.left;
  panel.style.top = `${Math.round(top)}px`;
  panel.style.left = `${Math.round(Math.min(Math.max(MARGIN, left), Math.max(MARGIN, vw - w - MARGIN)))}px`;
  panel.scrollTop = scroll;
  panel.style.visibility = "visible";
}

const HIDDEN_AT_FIRST = { position: "fixed", top: 0, left: 0, visibility: "hidden" } as const;

interface PanelProps {
  /** Elemento junto al que se coloca (el botón que lo abre, o una tarjeta). */
  anchor: HTMLElement;
  onClose: () => void;
  id?: string;
  role?: string;
  "aria-label"?: string;
  align?: PopoverAlign;
  /** Separación con el ancla, en px. */
  gap?: number;
  /** El panel mide lo mismo que el ancla. */
  matchWidth?: boolean;
  /**
   * Con fondo transparente a pantalla completa que se traga el clic de fuera (como un menú de toda la vida):
   * ese clic solo cierra. Sin él, un `pointerdown` fuera cierra y el clic llega a lo que haya debajo.
   */
  modal?: boolean;
  /**
   * Sin `modal`: qué hacer al pulsar fuera, en vez de `onClose` (p. ej. guardar lo escrito y cerrar). El panel se cierra
   * antes de que el campo enfocado pierda el foco, así que su `onBlur` no llega a ese clic.
   */
  onPointerOutside?: () => void;
  /** Sin `modal`: ¿un pulsar sobre el ancla cuenta como «fuera»? No si el ancla es el botón que alterna el panel. */
  anchorIsOutside?: boolean;
  /** A quién devolver el foco al cerrar (si el foco se perdió con el panel). */
  returnFocus?: HTMLElement | null;
  /** Qué enfocar al abrir. Por defecto, el primer elemento enfocable (o el panel). */
  initialFocus?: (panel: HTMLElement) => HTMLElement | null | undefined;
  /** Lo que se pulse dentro no sube a los componentes padres de React (p. ej. los atajos de una tarjeta). */
  isolate?: boolean;
  className?: string;
  onKeyDown?: (e: React.KeyboardEvent<HTMLDivElement>) => void;
  onClick?: (e: React.MouseEvent<HTMLDivElement>) => void;
  children: React.ReactNode;
}

/**
 * Panel flotante: se dibuja en el cuerpo de la página (nada lo recorta), se coloca junto al ancla, se recoloca al
 * cambiar el tamaño o hacer scroll, y se cierra con Escape, al pulsar fuera o, en pantallas táctiles, con «atrás» (como los
 * diálogos). Base de `Popover` y `Menu`; también se usa suelto cuando el ancla no es un botón (selector de fecha de una tarjeta).
 */
export function PopoverPanel({
  anchor, onClose, onPointerOutside, id, role, "aria-label": label, align = "start", gap = 4, matchWidth = false, modal = true, anchorIsOutside = false,
  returnFocus, initialFocus, isolate = false, className, onKeyDown, onClick, children,
}: PanelProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const live = useRef({ onClose, onPointerOutside, initialFocus, returnFocus });
  useEffect(() => {
    live.current = { onClose, onPointerOutside, initialFocus, returnFocus };
  });
  // Escape (en captura, marcando el evento): si hay un modal debajo, no se cierra también.
  useEscapeClose(true, onClose);
  // Con ratón, «atrás» es el botón del navegador: cambia de página, como siempre.
  useBackToClose(useMediaQuery("(pointer: coarse)"), () => live.current.onClose(), { links: true });

  // Colocación antes de pintar (sin parpadeo) y foco inicial.
  useLayoutEffect(() => {
    const panel = panelRef.current;
    if (!panel) return;
    place(panel, anchor, align, gap, matchWidth);
    const target = live.current.initialFocus ? live.current.initialFocus(panel) : (focusables(panel)[0] ?? panel);
    (target ?? panel).focus({ preventScroll: true });
    // Solo al abrir.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const panel = panelRef.current;
    if (!panel) return;
    let frame = 0;
    const reposition = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        // Al girar el teléfono el botón que lo abrió puede dejar de verse (cambia la cabecera): sin él, saltaba a la esquina.
        if (anchor.getClientRects().length === 0) live.current.onClose();
        else place(panel, anchor, align, gap, matchWidth);
      });
    };
    window.addEventListener("resize", reposition);
    // El scroll del propio panel (listas largas) no lo recoloca.
    const onScroll = (e: Event) => {
      if (!panel.contains(e.target as Node)) reposition();
    };
    window.addEventListener("scroll", onScroll, true);
    // Si cambia el contenido (lista que se filtra o crece), se recoloca; solo cuando cambia su altura
    // natural, para no entrar en bucle con el max-height que pone `place`.
    let lastHeight = panel.scrollHeight;
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => {
      if (panel.scrollHeight === lastHeight) return;
      lastHeight = panel.scrollHeight;
      reposition();
    });
    for (const child of Array.from(panel.children)) observer?.observe(child);
    return () => {
      cancelAnimationFrame(frame);
      observer?.disconnect();
      window.removeEventListener("resize", reposition);
      window.removeEventListener("scroll", onScroll, true);
    };
  }, [anchor, align, gap, matchWidth]);

  // Sin fondo propio: un pulsar fuera cierra.
  useEffect(() => {
    if (modal) return;
    const onDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (panelRef.current?.contains(target)) return;
      if (!anchorIsOutside && anchor.contains(target)) return;
      (live.current.onPointerOutside ?? live.current.onClose)();
    };
    document.addEventListener("pointerdown", onDown, true);
    return () => document.removeEventListener("pointerdown", onDown, true);
  }, [modal, anchor, anchorIsOutside]);

  // Al cerrar: si el foco estaba dentro (o se perdió con el panel), vuelve a donde estaba. Si el usuario
  // pasó a otro campo, ahí se queda.
  useEffect(() => {
    const panel = panelRef.current;
    return () => {
      const active = document.activeElement;
      if (active && active !== document.body && !panel?.contains(active)) return;
      // Si su botón ya no se ve (el teléfono se ha girado), al contenido de la página: el foco no se pierde.
      const back = live.current.returnFocus;
      if (back && back.getClientRects().length === 0) document.getElementById(MAIN_ID)?.focus({ preventScroll: true });
      else back?.focus({ preventScroll: true });
    };
  }, []);

  const stop = isolate ? (e: React.SyntheticEvent) => e.stopPropagation() : undefined;
  if (typeof document === "undefined") return null;
  return createPortal(
    <>
      {modal && <div className="fixed inset-0 z-[59]" onClick={(e) => { e.stopPropagation(); onClose(); }} aria-hidden />}
      <div
        ref={panelRef}
        id={id}
        role={role}
        aria-label={label}
        tabIndex={-1}
        style={HIDDEN_AT_FIRST}
        className={cn("z-[60] overflow-y-auto outline-none", className)}
        onKeyDown={(e) => {
          onKeyDown?.(e);
          stop?.(e);
        }}
        onClick={(e) => {
          onClick?.(e);
          stop?.(e);
        }}
        onPointerDown={stop}
      >
        {children}
      </div>
    </>,
    document.body,
  );
}

interface TriggerProps {
  ref: (el: HTMLElement | null) => void;
  "aria-haspopup": "menu" | "dialog";
  "aria-expanded": boolean;
  "aria-controls": string | undefined;
  onClick: () => void;
  onKeyDown: (e: React.KeyboardEvent) => void;
}

export interface PopoverProps {
  /** Dibuja el botón que lo abre: `trigger={({ open, props }) => <button {...props}>…</button>}`. */
  trigger: (state: { open: boolean; props: TriggerProps }) => React.ReactNode;
  children: React.ReactNode | ((api: { close: () => void }) => React.ReactNode);
  /** Controlado desde fuera (p. ej. el atajo Alt+P abre el menú de proyectos). */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** «menu»: opciones con flechas (ver Menu). «dialog»: contenido libre (formularios, filtros). */
  kind?: "menu" | "dialog";
  align?: PopoverAlign;
  matchWidth?: boolean;
  /** Etiqueta accesible del panel. */
  label?: string;
  /** Clases del contenedor del botón (para el diseño de la página). */
  className?: string;
  wrapperRef?: React.Ref<HTMLDivElement>;
  /** Clases del panel: aspecto (borde, fondo, sombra, ancho…). La posición la pone el componente. */
  panelClassName?: string;
}

/**
 * Desplegable genérico: botón + panel flotante. Cierra con Escape, clic fuera, y al salir con Tab; el foco vuelve al botón.
 * `Menu` (Menu.tsx) lo usa para listas de opciones.
 */
export function Popover({ trigger, children, open: controlled, onOpenChange, kind = "dialog", align = "start", matchWidth, label, className, wrapperRef, panelClassName }: PopoverProps) {
  const [inner, setInner] = useState(false);
  const open = controlled ?? inner;
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  // Con qué opción empieza el foco en un menú: la primera (abierto con clic o ↓) o la última (↑).
  const [startAt, setStartAt] = useState<"first" | "last">("first");
  const panelId = useId();
  const setOpen = useCallback(
    (next: boolean) => {
      setInner(next);
      onOpenChange?.(next);
    },
    [onOpenChange],
  );
  const close = useCallback(() => setOpen(false), [setOpen]);
  const isMenu = kind === "menu";

  const props: TriggerProps = {
    ref: setAnchor,
    "aria-haspopup": isMenu ? "menu" : "dialog",
    "aria-expanded": open,
    "aria-controls": open ? panelId : undefined,
    onClick: () => {
      setStartAt("first");
      setOpen(!open);
    },
    onKeyDown: (e) => {
      if (!isMenu || open || (e.key !== "ArrowDown" && e.key !== "ArrowUp")) return;
      e.preventDefault();
      setStartAt(e.key === "ArrowUp" ? "last" : "first");
      setOpen(true);
    },
  };

  const onPanelKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.defaultPrevented) return;
    const panel = e.currentTarget;
    if (e.key === "Tab") {
      if (isMenu) {
        // Tab sale del menú: se cierra y el foco sigue desde el botón.
        anchor?.focus({ preventScroll: true });
        close();
        return;
      }
      // Panel libre: Tab recorre su contenido y, al salir por un extremo, lo cierra y sigue desde el botón.
      const items = focusables(panel);
      const first = items[0];
      const last = items[items.length - 1];
      const current = document.activeElement;
      if (e.shiftKey && (current === first || current === panel)) {
        e.preventDefault();
        anchor?.focus({ preventScroll: true });
        close();
      } else if (!e.shiftKey && (current === last || current === panel)) {
        anchor?.focus({ preventScroll: true });
        close();
      }
      return;
    }
    if (!isMenu) return;
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) return;
    // Solo las opciones del nivel en el que está el foco (el menú o un submenú abierto, ver MenuSub en Menu.tsx).
    const scope = (document.activeElement as HTMLElement | null)?.closest<HTMLElement>('[role="menu"]');
    const level = scope && panel.contains(scope) ? scope : panel;
    const items = Array.from(level.querySelectorAll<HTMLElement>(MENU_ITEMS)).filter((el) => (el.parentElement?.closest('[role="menu"]') ?? panel) === level);
    if (!items.length) return;
    e.preventDefault();
    const index = items.indexOf(document.activeElement as HTMLElement);
    let next: number;
    if (e.key === "Home") next = 0;
    else if (e.key === "End") next = items.length - 1;
    else if (e.key === "ArrowDown") next = index < 0 ? 0 : (index + 1) % items.length;
    else next = index < 0 ? items.length - 1 : (index - 1 + items.length) % items.length;
    items[next]!.focus({ preventScroll: true });
  };

  return (
    <div ref={wrapperRef} className={className}>
      {trigger({ open, props })}
      {open && anchor && (
        <PopoverPanel
          anchor={anchor}
          id={panelId}
          role={isMenu ? "menu" : "dialog"}
          aria-label={label}
          align={align}
          matchWidth={matchWidth}
          returnFocus={anchor}
          onClose={close}
          className={panelClassName}
          initialFocus={isMenu ? (panel) => {
            const items = panel.querySelectorAll<HTMLElement>(MENU_ITEMS);
            return startAt === "last" ? items[items.length - 1] : items[0];
          } : undefined}
          onKeyDown={onPanelKeyDown}
          onClick={(e) => {
            // Elegir una opción cierra el menú (después de que la opción haga lo suyo).
            if (isMenu && (e.target as HTMLElement).closest(MENU_ITEMS) && !(e.target as HTMLElement).closest("[data-keep-open]")) close();
          }}
        >
          {typeof children === "function" ? children({ close }) : children}
        </PopoverPanel>
      )}
    </div>
  );
}
