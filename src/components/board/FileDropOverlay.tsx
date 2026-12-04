"use client";

import { cn } from "../ui/cn";

/**
 * Aviso «Suelta para …» mientras se arrastran archivos (useFileDrop): toda la pantalla con un solo diálogo; con dos
 * tareas abiertas lado a lado, solo encima del panel que los recibe (`state` es ese panel).
 */
export function FileDropOverlay({ state, children }: { state: boolean | HTMLElement; children: React.ReactNode }) {
  if (!state) return null;
  const rect = state instanceof HTMLElement ? state.getBoundingClientRect() : null;
  return (
    <div
      className={cn("pointer-events-none fixed z-[70] flex items-center justify-center bg-brand-500/15 p-4 backdrop-blur-[1px]", rect ? "rounded-2xl" : "inset-0")}
      style={rect ? { left: rect.left, top: rect.top, width: rect.width, height: rect.height } : undefined}
    >
      <div className="rounded-2xl border-2 border-dashed border-brand-500 bg-white/90 px-8 py-6 text-lg font-semibold text-brand-700 shadow-xl dark:bg-slate-900/90 dark:text-brand-300">
        {children}
      </div>
    </div>
  );
}
