"use client";

import { Archive, ArrowRightLeft, Download, Rocket, Trash2, X } from "lucide-react";
import { useLayoutEffect, useRef } from "react";
import { useT } from "@/i18n/client";
import type { BoardColumn } from "@/lib/types";
import { cn } from "../ui/cn";
import { ExportMenu } from "./TaskTransfer";

interface Props {
  count: number;
  columns: BoardColumn[];
  nextReleaseColumn?: BoardColumn;
  onMove: (columnId: string) => void;
  /** Sin él (el proyecto no usa releases) no se ofrece «Release con selección». */
  onRelease?: () => void;
  onArchive: () => void;
  onDelete: () => void;
  onClear: () => void;
}

const BTN = "min-w-0 px-2 py-1.5 text-xs md:@max-[980px]:px-1.5 @min-[980px]:px-3 @min-[980px]:text-sm";
const ICON = "shrink-0 md:@max-[980px]:hidden";

/** El texto entero en las filas del móvil (si no es de los más estrechos) y el corto en lo demás. */
function Label({ full, short }: { full: string; short: string }) {
  return (
    <>
      <span className="truncate md:hidden @max-[340px]:hidden">{full}</span>
      <span className="truncate max-md:@min-[340px]:hidden">{short}</span>
    </>
  );
}

// En móvil: filas de dos botones del mismo ancho; en lo demás, todo en una línea. En una línea, los dos textos largos van
// cortos (el entero, en el nombre accesible y en el tooltip) y, si la barra es estrecha (el móvil en horizontal,
// una tableta, una ventana mediana), también con letra pequeña y sin los iconos que sobran: antes se quedaban en «Mo…».
// Flota sobre el tablero (fixed): no cambia el alto ni el contenido de las columnas, que dejan siempre un hueco fijo
// al final para que la última tarjeta pueda quedar por encima de la barra (ColumnView).
// El recuento es una región en vivo: el lector de pantalla dice «3 seleccionadas» al ampliar la selección con Mayús+flechas
// (o con la casilla de la columna), sin mover el foco de la tarjeta.
export function SelectionBar({ count, columns, nextReleaseColumn, onMove, onRelease, onArchive, onDelete, onClear }: Props) {
  const t = useT();
  // Lo que ocupa (su alto y un hueco de 0,5rem), en `--selection-bar-space` de la raíz: el aviso «Sin conexión»
  // (ConnectionNotice) se coloca por encima.
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const root = document.documentElement.style;
    const measure = () => root.setProperty("--selection-bar-space", `${el.offsetHeight + 8}px`);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => {
      observer.disconnect();
      root.removeProperty("--selection-bar-space");
    };
  }, []);
  return (
    <div ref={ref} data-selection-bar className="fixed inset-x-3 bottom-[calc(env(safe-area-inset-bottom)+1rem)] z-40 mx-auto @container flex max-w-5xl flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white p-2 shadow-2xl md:flex-nowrap lg:left-64 dark:border-slate-700 dark:bg-slate-900">
      <span className="shrink-0 px-1 text-sm font-semibold whitespace-nowrap max-md:flex-1 md:@max-[980px]:text-xs" aria-live="polite" aria-atomic="true">{count === 1 ? t("1 seleccionada") : t("{n} seleccionadas", { n: count })}</span>
      <div className="grid w-full grid-cols-2 gap-2 max-md:order-last md:flex md:w-auto md:min-w-0 md:flex-1 md:items-center md:@max-[980px]:gap-1.5">
        {nextReleaseColumn && (
          <button className={cn("btn-primary md:max-w-xs", BTN)} onClick={() => onMove(nextReleaseColumn.id)} aria-label={t("Mover a {name}", { name: nextReleaseColumn.name })} title={t("Mover a {name}", { name: nextReleaseColumn.name })}>
            <ArrowRightLeft size={15} className="shrink-0" /> <Label full={t("Mover a {name}", { name: nextReleaseColumn.name })} short={nextReleaseColumn.name} />
          </button>
        )}
        <label className={nextReleaseColumn ? "min-w-0 md:shrink-0" : "col-span-2 min-w-0 md:shrink-0"}>
          <span className="sr-only">{t("Mover a otra columna")}</span>
          <select className="input w-full py-1.5 text-xs md:w-36 md:@max-[980px]:w-28 @min-[980px]:text-sm" value="" onChange={(e) => e.target.value && onMove(e.target.value)}>
            <option value="">{t("Mover a…")}</option>
            {columns.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
        </label>
        {onRelease && (
          <button className={cn("btn-secondary md:shrink-0", BTN)} onClick={onRelease} aria-label={t("Release con selección")} title={t("Release con selección")}>
            <Rocket size={15} className={ICON} /> <Label full={t("Release con selección")} short={t("Release")} />
          </button>
        )}
        {/* Exportar a JSON: en el móvil y la tableta la cabecera (con «Exportar (N)») no se ve. */}
        <ExportMenu
          align="start"
          className="relative min-w-0 md:shrink-0"
          trigger={(props) => (
            <button type="button" className={cn("btn-secondary w-full", BTN)} data-selection-export {...props}>
              <Download size={15} className={ICON} /> <span className="truncate">{t("Exportar")}</span>
            </button>
          )}
        />
        <button className={cn("btn-secondary md:shrink-0", BTN)} onClick={onArchive}>
          <Archive size={15} className={ICON} /> <span className="truncate">{t("Archivar")}</span>
        </button>
        <button className={cn("btn-secondary text-red-600 md:shrink-0 dark:text-red-400", BTN)} onClick={onDelete}>
          <Trash2 size={15} className={ICON} /> <span className="truncate">{t("Borrar")}</span>
        </button>
      </div>
      <button className="btn-icon shrink-0" onClick={onClear} aria-label={t("Limpiar selección")}>
        <X size={17} />
      </button>
    </div>
  );
}
