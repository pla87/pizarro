"use client";

import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useT } from "@/i18n/client";
import { cn } from "./cn";
import { trapTab } from "./focusTrap";
import { useBackToClose } from "./useBackToClose";

interface LightboxImage {
  src: string;
  alt?: string;
  /** Enlace de descarga (opcional). */
  downloadHref?: string;
}

interface Props {
  images: LightboxImage[];
  index: number;
  onIndexChange: (index: number) => void;
  onClose: () => void;
}

/** Lo que hay que deslizar el dedo para pasar de imagen; menos, vuelve a su sitio. */
const SWIPE_PX = 50;
/** Lo que se mueve el dedo antes de saber si va de lado (pasar de imagen) o arriba y abajo (nada). */
const SWIPE_AXIS_PX = 8;

/**
 * Imagen a pantalla completa. Se cierra con la X, tocando fuera de la imagen o con Escape (solo ella, no el modal de debajo).
 * Con varias, las flechas o deslizar el dedo pasan de una a otra; ampliada con dos dedos, el dedo la recorre.
 */
export function Lightbox({ images, index, onIndexChange, onClose }: Props) {
  const t = useT();
  const stateRef = useRef({ images, index, onIndexChange, onClose });
  useEffect(() => {
    stateRef.current = { images, index, onIndexChange, onClose };
  });

  useBackToClose(true, () => stateRef.current.onClose());

  // Foco dentro al abrir y de vuelta al elemento anterior al cerrar.
  const closeRef = useRef<HTMLButtonElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const hasImage = !!images[index];
  useEffect(() => {
    if (!hasImage) return;
    const previous = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    return () => previous?.focus?.();
  }, [hasImage]);

  useEffect(() => {
    // En captura sobre window, antes del listener del Modal (document), que respeta defaultPrevented.
    const onKey = (e: KeyboardEvent) => {
      const s = stateRef.current;
      // Tab no sale del visor (el modal de debajo deja la trampa al diálogo que tiene el foco: este).
      if (e.key === "Tab") {
        trapTab(e, rootRef.current);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        s.onClose();
      } else if ((e.key === "ArrowLeft" || e.key === "ArrowRight") && s.images.length > 1) {
        const target = e.target as HTMLElement | null;
        if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
        e.preventDefault();
        e.stopPropagation();
        const step = e.key === "ArrowLeft" ? -1 : 1;
        s.onIndexChange((s.index + step + s.images.length) % s.images.length);
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);

  // Ampliada con dos dedos: el gesto de un dedo vuelve a ser del navegador (mover lo que se ve).
  const [pinched, setPinched] = useState(false);
  useEffect(() => {
    const view = window.visualViewport;
    if (!view) return;
    const onResize = () => setPinched(view.scale > 1.01);
    onResize();
    view.addEventListener("resize", onResize);
    return () => view.removeEventListener("resize", onResize);
  }, []);

  const imgRef = useRef<HTMLImageElement>(null);
  const swipe = useRef<{ id: number; x: number; y: number; dx: number; sideways: boolean } | null>(null);
  const place = (dx: number) => {
    const el = imgRef.current;
    if (!el) return;
    el.style.transition = dx ? "none" : "";
    el.style.transform = dx ? `translateX(${dx}px)` : "";
  };
  const endSwipe = (pass: boolean) => {
    const s = swipe.current;
    swipe.current = null;
    place(0);
    if (pass && s?.sideways && Math.abs(s.dx) >= SWIPE_PX) go(s.dx < 0 ? 1 : -1);
  };

  const image = images[index];
  if (!image || typeof document === "undefined") return null;
  const many = images.length > 1;
  const go = (step: number) => onIndexChange((index + step + images.length) % images.length);

  return createPortal(
    <div
      ref={rootRef}
      // Sin desplazamiento del navegador: deslizar a la derecha era su «atrás» y cerraba la imagen.
      className={cn("fixed inset-0 z-[70] flex items-center justify-center overflow-hidden bg-black/85 p-4 sm:p-8", !pinched && "touch-pinch-zoom")}
      role="dialog"
      aria-modal="true"
      aria-label={t("Imagen ampliada")}
      onClick={onClose}
      onPointerDown={(e) => {
        if (e.pointerType === "mouse") return;
        // Un segundo dedo es ampliar, no pasar de imagen.
        if (swipe.current || !e.isPrimary) return endSwipe(false);
        if (many && !pinched) swipe.current = { id: e.pointerId, x: e.clientX, y: e.clientY, dx: 0, sideways: false };
      }}
      onPointerMove={(e) => {
        const s = swipe.current;
        if (!s || e.pointerId !== s.id) return;
        const dx = e.clientX - s.x, dy = e.clientY - s.y;
        if (!s.sideways) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) < SWIPE_AXIS_PX) return;
          if (Math.abs(dy) >= Math.abs(dx)) return endSwipe(false);
          s.sideways = true;
        }
        s.dx = dx;
        place(dx);
      }}
      onPointerUp={(e) => { if (e.pointerId === swipe.current?.id) endSwipe(true); }}
      onPointerCancel={() => endSwipe(false)}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        ref={imgRef}
        src={image.src}
        alt={image.alt ?? ""}
        draggable={false}
        className="max-h-full max-w-full rounded-lg object-contain transition-transform duration-150 motion-reduce:transition-none"
        onClick={(e) => e.stopPropagation()}
      />
      <button
        ref={closeRef}
        type="button"
        className="absolute top-[max(1rem,env(safe-area-inset-top))] right-4 rounded-full bg-black/60 p-2 text-white hover:bg-black/80"
        onClick={(e) => {
          e.stopPropagation();
          onClose();
        }}
        aria-label={t("Cerrar imagen")}
      >
        <X size={22} />
      </button>
      {image.downloadHref && (
        <a
          href={image.downloadHref}
          onClick={(e) => e.stopPropagation()}
          className="btn-secondary absolute top-[max(1rem,env(safe-area-inset-top))] right-16"
        >
          {t("Descargar")}
        </a>
      )}
      {many && (
        <>
          <button
            type="button"
            className="absolute top-1/2 left-2 -translate-y-1/2 rounded-full bg-black/60 p-2 text-white hover:bg-black/80"
            onClick={(e) => { e.stopPropagation(); go(-1); }}
            aria-label={t("Imagen anterior")}
          >
            <ChevronLeft size={22} />
          </button>
          <button
            type="button"
            className="absolute top-1/2 right-2 -translate-y-1/2 rounded-full bg-black/60 p-2 text-white hover:bg-black/80"
            onClick={(e) => { e.stopPropagation(); go(1); }}
            aria-label={t("Imagen siguiente")}
          >
            <ChevronRight size={22} />
          </button>
        </>
      )}
    </div>,
    document.body,
  );
}
