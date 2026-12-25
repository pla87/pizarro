"use client";

import { Plus, X } from "lucide-react";
import { createContext, useContext, useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { useT } from "@/i18n/client";
import { PlusStack } from "./PlusStack";
import { cn } from "./cn";
import { noteDialogOpened } from "./doubleTap";
import { trapTab } from "./focusTrap";
import { useBackToClose } from "./useBackToClose";

interface ModalProps {
  open: boolean;
  /** Cerrar (X, Escape, clic fuera, atrás). Puede devolver (o resolver) `false` si al final no se cierra (ver useBackToClose). */
  onClose: () => void | boolean | Promise<void | boolean>;
  title?: React.ReactNode;
  children: React.ReactNode;
  footer?: React.ReactNode;
  size?: "sm" | "md" | "lg" | "xl" | "wide" | "2xl";
  /** Clases extra para el área central (p. ej. sin scroll propio cuando el contenido reparte su altura y hace scroll por zonas). */
  bodyClassName?: string;
  /** Contenido que reemplaza la cabecera estándar. */
  header?: React.ReactNode;
  /** Botones de la cabecera estándar, justo a la izquierda de la X (p. ej. «Copiar tarea» e «Importar tarea»). */
  headerActions?: React.ReactNode;
  /** Nombre accesible del diálogo cuando no hay `title` que lo dé (p. ej. con `header` propio). */
  ariaLabel?: string;
  /** `id` del texto que hay que oír al abrirlo (la pregunta de una confirmación): el lector lo lee tras el título. */
  describedBy?: string;
  /** En móvil: "bottom" (por defecto) es una hoja inferior; "top" ancla el panel arriba para que el teclado no lo tape. */
  placement?: "bottom" | "top";
  /**
   * Con `placement="top"`, también en tableta y escritorio (sm+) va anclado arriba en lugar de centrado: un diálogo que
   * cambia de alto mientras se escribe («Crear varias tareas») crece hacia abajo y su cabecera no se mueve (centrado,
   * crecía hacia arriba y hacia abajo a la vez). En pareja de escritorio (`side` "left"/"right", lg+) no: va centrado
   * como el otro diálogo.
   */
  topOnDesktop?: boolean;
  /** Clases extra para el panel (p. ej. una altura fija en escritorio). */
  panelClassName?: string;
  /** Escritorio (lg+): "left"/"right" colocan el modal en una mitad de la pantalla (pareja de modales); "center" por defecto. */
  side?: "left" | "right" | "center";
  /**
   * Pareja (side "left"/"right"): ancho normal del modal de la izquierda (p. ej. "64rem" del visor de documentos); se pasa
   * igual a los dos. La pareja se centra junta: la izquierda conserva ese ancho si cabe y solo se encoge si no hay sitio
   * (hasta media pantalla). Por defecto 44rem, como en el tablero.
   */
  pairLeftWidth?: string;
  /** Escritorio (lg+): si se pasa, muestra un «+» fuera del panel (esquina inferior derecha) que lo llama. */
  onAddSecond?: () => void;
  /** Escritorio (lg+): con `onAddSecond`, un segundo botón encima del «+» que abre «Varias tareas» al lado. */
  onAddSecondBulk?: () => void;
  /** Con `onAddSecond`, muestra también en móvil y tableta los dos botones redondos del tablero, en el pie de la hoja. */
  mobileAdd?: boolean;
}

/** Pila de modales abiertos (el último es el de más arriba): solo él responde a Escape y al clic en el fondo. */
const modalStack: { close: () => void; panel: () => HTMLElement | null }[] = [];
/** Hay algún Modal abierto (para que un menú que no está dentro de él no se lleve el Escape). */
export function hasOpenModal(): boolean {
  return modalStack.length > 0;
}
/** Cuántos Modal hay abiertos, uno encima de otro (useEscapeClose: ¿se ha abierto alguno encima de un menú?). */
export function modalDepth(): number {
  return modalStack.length;
}
/** Modales pintados ahora mismo (para las copias flotantes de botones que quedan debajo del fondo: useAnyModalOpen). */
let shownModals = 0;
const shownListeners = new Set<() => void>();
function setShownModals(delta: number) {
  shownModals += delta;
  for (const l of shownListeners) l();
}
/** ¿Hay algún Modal en pantalla? (el botón de informar de un error se copia entonces encima del fondo). */
export function useAnyModalOpen(): boolean {
  return useSyncExternalStore(
    (cb) => {
      shownListeners.add(cb);
      return () => shownListeners.delete(cb);
    },
    () => shownModals > 0,
    () => false,
  );
}
let scrollLocks = 0;
let savedBody: { overflow: string; position: string; top: string; width: string; htmlOverflow: string; scrollY: number } | null = null;

/** Bloquea el scroll del fondo. En móvil `overflow: hidden` no basta (Android deja desplazar la página con el teclado abierto): se fija el body y se recuerda el scroll. */
function lockBodyScroll() {
  const b = document.body.style;
  const h = document.documentElement.style;
  savedBody = { overflow: b.overflow, position: b.position, top: b.top, width: b.width, htmlOverflow: h.overflow, scrollY: window.scrollY };
  b.overflow = "hidden";
  h.overflow = "hidden";
  b.position = "fixed";
  b.top = `-${savedBody.scrollY}px`;
  b.width = "100%";
}

function unlockBodyScroll() {
  if (!savedBody) return;
  const b = document.body.style;
  b.overflow = savedBody.overflow;
  b.position = savedBody.position;
  b.top = savedBody.top;
  b.width = savedBody.width;
  document.documentElement.style.overflow = savedBody.htmlOverflow;
  window.scrollTo(0, savedBody.scrollY);
  savedBody = null;
}

const SIZES = { sm: "sm:max-w-md", md: "sm:max-w-xl", lg: "sm:max-w-3xl", xl: "sm:max-w-5xl", wide: "sm:max-w-6xl", "2xl": "sm:max-w-[90rem]" };
/** Ancho máximo de cada tamaño (para combinarlo con el límite de media pantalla en lg). */
const SIZE_REM = { sm: "28rem", md: "36rem", lg: "48rem", xl: "64rem", wide: "72rem", "2xl": "90rem" };

/** Ancho de cada tamaño, para `pairLeftWidth`. */
export const MODAL_SIZE_REM = SIZE_REM;
/** Permite fijar `pairLeftWidth` a los modales de una pareja sin pasarlo por cada diálogo. */
export const PairLeftWidthContext = createContext<string | undefined>(undefined);
/** Ancho del modal de la derecha de una pareja. */
const PAIR_RIGHT = "44rem";

/** Botones redondos de «Nueva tarea» (grande, relleno) y «Varias tareas» (más pequeño): los mismos en móvil y escritorio. */
const NEW_BTN_LOOK = "items-center justify-center rounded-full bg-brand-600 text-on-brand shadow-lg shadow-brand-600/30 hover:bg-brand-700 active:scale-95";
const BULK_BTN_LOOK = "items-center justify-center rounded-full border border-slate-200 bg-white text-brand-600 shadow-lg hover:bg-slate-50 active:scale-95 dark:border-slate-700 dark:bg-slate-800 dark:text-brand-300";
const NEW_BTN = `h-14 w-14 ${NEW_BTN_LOOK}`;
const BULK_BTN = `h-11 w-11 ${BULK_BTN_LOOK}`;

const noopSubscribe = () => () => {};

/** Veces que cada elemento de <body> está «inert» por un Modal abierto (varios modales pueden dejar fuera el mismo). */
const inertCounts = new Map<HTMLElement, number>();

/**
 * Con un Modal abierto, lo de debajo deja de existir para el teclado y los lectores de pantalla: cada hijo de <body> que
 * no contiene el modal pasa a `inert` (aria-modal solo no basta: el resto seguía en el árbol de accesibilidad). Se salvan
 * las regiones vivas (los avisos emergentes y el de sin conexión: `aria-live`), lo marcado con `data-pz-layer` y, en una
 * pareja de modales (side «left»/«right»), el otro modal. Lo que se abra después desde el propio modal (un menú, el visor
 * de imágenes, otro modal) se pinta en <body> más tarde y no queda dentro. Devuelve la función que lo deshace.
 */
function inertBackground(keep: HTMLElement, keepModals: boolean): () => void {
  const touched: HTMLElement[] = [];
  for (const el of Array.from(document.body.children)) {
    if (!(el instanceof HTMLElement) || el === keep || el.contains(keep)) continue;
    if (el.tagName === "SCRIPT" || el.tagName === "STYLE" || el.tagName === "TEMPLATE" || el.tagName === "NEXT-ROUTE-ANNOUNCER") continue;
    if (el.hasAttribute("aria-live") || el.hasAttribute("data-pz-layer") || (keepModals && el.hasAttribute("data-pz-modal"))) continue;
    const n = inertCounts.get(el) ?? 0;
    if (n === 0 && el.inert) continue; // ya lo estaba por otro motivo: no se toca
    if (n === 0) el.inert = true;
    inertCounts.set(el, n + 1);
    touched.push(el);
  }
  return () => {
    for (const el of touched) {
      const n = (inertCounts.get(el) ?? 1) - 1;
      if (n > 0) inertCounts.set(el, n);
      else {
        inertCounts.delete(el);
        el.inert = false;
      }
    }
  };
}

export function Modal({ open, onClose, title, children, footer, size = "md", header, headerActions, ariaLabel, describedBy, placement = "bottom", topOnDesktop = false, panelClassName, bodyClassName, side = "center", pairLeftWidth: pairLeftProp, onAddSecond, onAddSecondBulk, mobileAdd = false }: ModalProps) {
  const t = useT();
  const pairLeftCtx = useContext(PairLeftWidthContext);
  const pairLeftWidth = pairLeftProp ?? pairLeftCtx ?? PAIR_RIGHT;
  // El portal solo existe en el navegador: durante la hidratación se pinta como en el servidor (nada) y
  // justo después aparece. Sin esto, un modal abierto desde el primer render (?task=) daba el error #418.
  const hydrated = useSyncExternalStore(noopSubscribe, () => true, () => false);
  const panelRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });

  useBackToClose(open, () => onCloseRef.current());

  // En móvil el contenedor sigue al viewport visual (alto y desplazamiento): con el teclado abierto el diálogo ocupa justo
  // la zona visible y no se puede "subir" dejando ver el tablero debajo.
  const [vv, setVv] = useState<{ h: number; top: number } | null>(null);
  // Queda poca altura (en Android la página entera encoge con el teclado; en iOS, solo la zona visible).
  const [low, setLow] = useState(false);
  useEffect(() => {
    if (!open) return;
    const v = window.visualViewport;
    if (!v) return;
    const mq = window.matchMedia("(max-width: 639px)");
    const sync = () => {
      // Solo en móvil, y solo si el viewport visual difiere del layout (teclado abierto); si no, el CSS normal basta.
      setLow(mq.matches && v.height < 480);
      const differs = mq.matches && Math.abs(v.height - window.innerHeight) > 1;
      setVv((prev) => {
        if (!differs) return prev === null ? prev : null;
        const next = { h: Math.round(v.height), top: Math.round(v.offsetTop) };
        return prev && prev.h === next.h && prev.top === next.top ? prev : next;
      });
    };
    sync();
    v.addEventListener("resize", sync);
    v.addEventListener("scroll", sync);
    return () => {
      v.removeEventListener("resize", sync);
      v.removeEventListener("scroll", sync);
      setVv(null);
    };
  }, [open]);

  // Fondo «inert» mientras está abierto (ver inertBackground). Va antes que el efecto que devuelve el foco al cerrar: React
  // deshace los efectos en este orden, y un elemento «inert» no puede recibir el foco. Espera al portal (`hydrated`).
  useEffect(() => {
    const root = rootRef.current;
    if (!open || !hydrated || !root) return;
    const restore = inertBackground(root, side !== "center");
    setShownModals(1);
    noteDialogOpened();
    return () => {
      setShownModals(-1);
      restore();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `side` no cambia mientras está abierto
  }, [open, hydrated]);

  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement as HTMLElement | null;
    const entry = { close: () => onCloseRef.current(), panel: () => panelRef.current };
    modalStack.push(entry);
    const onKey = (e: KeyboardEvent) => {
      if (modalStack[modalStack.length - 1] !== entry) return;
      if (e.key === "Escape" && !e.defaultPrevented) onCloseRef.current();
      // Trampa de foco: Tab desde el último campo vuelve al primero (y Mayús+Tab al revés), sin salir al tablero de debajo.
      else if (e.key === "Tab" && !e.defaultPrevented) trapTab(e, panelRef.current);
    };
    document.addEventListener("keydown", onKey);
    if (scrollLocks++ === 0) lockBodyScroll();
    // Enfoca el primer campo, o el panel; si antes del siguiente fotograma el usuario ya ha entrado en otro campo del
    // diálogo (clic o atajo rápido), no le roba el foco.
    const raf = requestAnimationFrame(() => {
      const panel = panelRef.current;
      const active = document.activeElement;
      if (panel && active && active !== panel && panel.contains(active)) return;
      const first = panel?.querySelector<HTMLElement>("[data-autofocus]");
      (first ?? panel)?.focus();
    });
    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener("keydown", onKey);
      modalStack.splice(modalStack.indexOf(entry), 1);
      if (--scrollLocks === 0) unlockBodyScroll();
      previous?.focus?.();
      // Lo que lo abrió ya no está (una opción de menú, un botón que se ha ido): el foco se queda en el diálogo de debajo, no en <body>.
      if (!document.activeElement || document.activeElement === document.body) modalStack[modalStack.length - 1]?.panel()?.focus({ preventScroll: true });
    };
  }, [open]);

  const top = placement === "top";
  // Anchos de la pareja (100% = ancho del contenedor, hueco de 1rem y 1rem de margen a cada lado): la izquierda mantiene su
  // ancho normal si caben las dos; si no, cede hasta media pantalla; la derecha toma lo que queda (máx. 44rem).
  const pairStyle =
    side === "center"
      ? undefined
      : ({
          "--wl": `max(min(${pairLeftWidth}, calc(100% - 3rem - ${PAIR_RIGHT})), min(${pairLeftWidth}, calc(50% - 1.5rem)))`,
          "--wr": `min(${PAIR_RIGHT}, calc(100% - 3rem - var(--wl)))`,
          "--x0": "calc((100% - var(--wl) - var(--wr) - 1rem) / 2)",
        } as React.CSSProperties);
  // Móvil y tableta (`mobileAdd`): los mismos dos botones que el tablero («Crear varias tareas» y «Nueva tarea»), en el pie
  // de la hoja y no flotando encima: flotantes tapaban lo que se estaba viendo (la vista previa de un documento) y los botones
  // del pie. En escritorio van al lado del panel (abajo).
  const mobileButtons = mobileAdd && onAddSecond && side === "center" ? (
    <span className="ml-auto flex items-center gap-2 in-data-pz-short:hidden lg:hidden">
      {onAddSecondBulk && (
        <button type="button" onClick={onAddSecondBulk} className={cn(BULK_BTN_LOOK, "flex h-10 w-10")} aria-label={t("Crear varias tareas")}>
          <PlusStack size={20} />
        </button>
      )}
      <button type="button" onClick={onAddSecond} className={cn(NEW_BTN_LOOK, "flex h-11 w-11")} aria-label={t("Nueva tarea o captura")}>
        <Plus size={22} />
      </button>
    </span>
  ) : null;
  if (!open || !hydrated) return null;
  return createPortal(
    <div
      ref={rootRef}
      data-pz-modal=""
      // Para globals.css: un diálogo centrado encima de otro oculta las copias flotantes (data-pz-layer).
      data-pz-side={side}
      className={cn(
        "fixed inset-0 z-50 flex justify-center overscroll-contain sm:items-center sm:p-4",
        top ? "items-start pt-[env(safe-area-inset-top)] sm:pt-4" : "items-end",
        // Pareja de modales: los dos paneles forman un bloque centrado (anchos y márgenes en CSS, ver --wl/--wr/--x0).
        side !== "center" && "lg:justify-start lg:p-0",
        // El segundo modal no tapa al primero: solo su panel recibe clics.
        side === "right" && "lg:pointer-events-none",
      )}
      style={vv ? { ...pairStyle, top: vv.top, height: vv.h, bottom: "auto" } : pairStyle}
    >
      {/* Un solo fondo para la pareja (lo pone el modal de la izquierda o el único); cierra el de más arriba. */}
      {side !== "right" && (
        <div
          className="fixed inset-0 bg-slate-900/50 backdrop-blur-[2px]"
          onMouseDown={() => (modalStack[modalStack.length - 1]?.close ?? onClose)()}
          aria-hidden
        />
      )}
      <div
        ref={panelRef}
        role="dialog"
        data-testid="modal-panel"
        aria-modal="true"
        // Nombre accesible del diálogo: su título (con la cabecera estándar) o, con una cabecera propia, `ariaLabel`.
        aria-labelledby={!ariaLabel && !header && title ? titleId : undefined}
        aria-label={ariaLabel}
        aria-describedby={describedBy}
        tabIndex={-1}
        // Con el teclado en pantalla: lo prescindible del pie se oculta (`in-data-pz-short:hidden`).
        data-pz-short={low ? "" : undefined}
        style={{ "--mw": SIZE_REM[size], ...(vv ? { "--vvh": `${vv.h}px` } : {}) } as React.CSSProperties}
        className={cn(
          "relative flex w-full flex-col border border-slate-200 bg-white shadow-2xl outline-none sm:rounded-2xl dark:border-slate-600/70 dark:bg-slate-900",
          top ? "max-h-[calc(var(--vvh,100dvh)-env(safe-area-inset-top))] rounded-b-2xl" : "max-h-[min(92dvh,var(--vvh,100dvh))] rounded-t-2xl",
          top && !topOnDesktop && "sm:max-h-[calc(100dvh-2rem)]",
          // Arriba, a un 8 % de la altura (como mucho 4rem), y el alto máximo descuenta ese margen.
          top && topOnDesktop && "sm:mt-[min(8dvh,4rem)] sm:max-h-[calc(100dvh-2rem-min(8dvh,4rem))] sm:self-start",
          // En pareja (lg+, uno al lado del otro) va centrado como el otro: si no, quedaba más arriba y no formaban un bloque.
          top && topOnDesktop && side !== "center" && "lg:mt-0 lg:max-h-[calc(100dvh-2rem)] lg:self-auto",
          SIZES[size],
          // Hueco para el «+» y «Varias tareas» de fuera del panel (1,25rem de separación + 3,5rem del botón, a cada lado).
          side === "center" && onAddSecond && "lg:max-w-[min(var(--mw),calc(100vw-11rem))]",
          // En pareja, los dos juntos forman un bloque centrado.
          side !== "center" && "lg:max-w-none lg:pointer-events-auto",
          side === "left" && "lg:ml-[var(--x0)] lg:w-[var(--wl)]",
          side === "right" && "lg:ml-[calc(var(--x0)+var(--wl)+1rem)] lg:w-[var(--wr)]",
          panelClassName,
        )}
      >
        {header ?? (
          <div className="flex items-center justify-between gap-3 border-b border-slate-200 px-5 py-3 dark:border-slate-800">
            <h2 id={titleId} className="min-w-0 flex-1 truncate text-base font-semibold">{title}</h2>
            {headerActions ? (
              // Como en la cabecera del detalle de una tarea: los botones y la X juntos, con la misma separación.
              <div className="flex shrink-0 items-center gap-2">
                {headerActions}
                <button type="button" className="btn-icon" onClick={onClose} aria-label={t("Cerrar")}>
                  <X size={18} />
                </button>
              </div>
            ) : (
              <button type="button" className="btn-icon" onClick={onClose} aria-label={t("Cerrar")}>
                <X size={18} />
              </button>
            )}
          </div>
        )}
        <div className={cn("min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4 [--sticky-top:-1rem]", bodyClassName)}>{children}</div>
        {(footer || mobileButtons) && (
          <div className={cn("flex flex-wrap items-center justify-end gap-2 border-t border-slate-200 px-5 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] dark:border-slate-800", !footer && "lg:hidden")}>
            {footer}
            {mobileButtons}
          </div>
        )}
        {onAddSecond && onAddSecondBulk && side === "center" && (
          <button
            type="button"
            onClick={onAddSecondBulk}
            // Centrado sobre el «+» (0,375rem más a la derecha: es 0,75rem más estrecho).
            className={cn("absolute bottom-[4.25rem] left-full ml-[1.625rem]", BULK_BTN, "hidden lg:flex")}
            aria-label={t("Abrir «Varias tareas» al lado")}
            title={t("Abrir «Varias tareas» al lado")}
          >
            <PlusStack size={22} />
          </button>
        )}
        {onAddSecond && side === "center" && (
          <button
            type="button"
            onClick={onAddSecond}
            // Separado del borde del panel (con 0,75rem quedaba pegado y su sombra caía sobre el diálogo).
            className={cn("absolute bottom-0 left-full ml-5", NEW_BTN, "hidden lg:flex")}
            aria-label={t("Abrir otra tarea nueva al lado")}
            title={t("Abrir otra tarea nueva al lado")}
          >
            <Plus size={26} />
          </button>
        )}
      </div>
    </div>,
    document.body,
  );
}
