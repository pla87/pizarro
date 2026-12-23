"use client";

import { useRef } from "react";
import { Check } from "lucide-react";
import { useT } from "@/i18n/client";
import { COLOR_NAME, isWhite, PALETTE, swatchBorder } from "@/lib/constants";
import { cn } from "./cn";

/** Selector de color como grupo de radio: Tab entra en el color elegido (o el primero) y sale al siguiente Tab;
 *  las flechas, Inicio y Fin mueven el foco (con vuelta) y Espacio o Intro eligen el color enfocado. */
export function ColorPicker({ value, onChange, allowNone = true, label, colors = PALETTE, allowCustom = false, balancedRowsMd = false }: {
  value: string | null;
  onChange: (c: string | null) => void;
  allowNone?: boolean;
  label?: string;
  /** Colores a elegir; por defecto la paleta de tarjetas y etiquetas. */
  colors?: readonly string[];
  /** Añade al final «Otro color» (selector nativo) para un color que no está en la lista. */
  allowCustom?: boolean;
  /** Desde `md`: dos filas equilibradas (cuadrícula de ceil(n/2) columnas; la de arriba lleva una más si n es impar). Móvil no cambia. */
  balancedRowsMd?: boolean;
}) {
  const t = useT();
  const groupRef = useRef<HTMLDivElement>(null);
  const options: (string | null)[] = allowNone ? [null, ...colors] : [...colors];
  const current = value?.toLowerCase() ?? null;
  const checked = options.findIndex((c) => c === current);
  // Rodante: solo un color está en el orden de Tab (el elegido, o el primero si no hay ninguno).
  const tabIndexOf = Math.max(0, checked);

  function onKeyDown(e: React.KeyboardEvent<HTMLDivElement>) {
    const radios = Array.from(groupRef.current?.querySelectorAll<HTMLElement>("[role=radio]") ?? []);
    const i = radios.indexOf(document.activeElement as HTMLElement);
    if (i < 0) return;
    let next = -1;
    if (e.key === "ArrowRight" || e.key === "ArrowDown") next = (i + 1) % radios.length;
    else if (e.key === "ArrowLeft" || e.key === "ArrowUp") next = (i - 1 + radios.length) % radios.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = radios.length - 1;
    if (next < 0) return;
    e.preventDefault();
    radios[next]!.focus();
  }

  const count = options.length + (allowCustom ? 1 : 0);
  const base = "focus-visible:outline-offset-[3px]";
  const selectedRing = "ring-2 ring-brand-500 ring-offset-1 dark:ring-offset-slate-900";
  return (
    // Relleno con margen negativo: deja sitio al anillo de selección y al de foco (que un contenedor con scroll recortaría).
    <div
      className={cn("-m-[3px] flex flex-wrap items-center gap-1.5 p-1.5", balancedRowsMd && "md:grid md:grid-cols-[repeat(var(--color-cols),minmax(0,1fr))] md:justify-items-center md:gap-y-1.5")}
      style={balancedRowsMd ? ({ "--color-cols": Math.ceil(count / 2) } as React.CSSProperties) : undefined}
    >
    <div ref={groupRef} role="radiogroup" aria-label={label ?? t("Color")} onKeyDown={onKeyDown} className="contents">
      {options.map((c, i) => {
        const name = c === null ? t("Sin color") : COLOR_NAME[c] ? t(COLOR_NAME[c]) : c;
        return c === null ? (
          <button
            key="none"
            type="button"
            role="radio"
            aria-checked={current === null}
            tabIndex={i === tabIndexOf ? 0 : -1}
            onClick={() => onChange(null)}
            className={cn("forced-color-adjust-none touch-target h-7 w-7 rounded-full border-2 border-dashed border-slate-300 dark:border-slate-600", base, current === null && selectedRing)}
            aria-label={name}
            title={name}
          />
        ) : (
          <button
            key={c}
            type="button"
            role="radio"
            aria-checked={current === c}
            tabIndex={i === tabIndexOf ? 0 : -1}
            onClick={() => onChange(c)}
            className={cn("forced-color-adjust-none touch-target flex h-7 w-7 items-center justify-center rounded-full", swatchBorder(c), base, current === c && selectedRing)}
            style={{ backgroundColor: c }}
            aria-label={t("Color {name}", { name })}
            title={name}
          >
            {current === c && <Check size={14} className={isWhite(c) ? "text-slate-700" : "text-white"} />}
          </button>
        );
      })}
    </div>
      {allowCustom && (
        <label className={cn("forced-color-adjust-none touch-target relative h-7 w-7 cursor-pointer rounded-full border-2 border-dashed border-slate-300 dark:border-slate-600 has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-focus", value && checked < 0 && selectedRing)} title={t("Otro color")}>
          <input type="color" value={value ?? "#6366f1"} onChange={(e) => onChange(e.target.value)} className="absolute inset-0 h-full w-full cursor-pointer opacity-0" aria-label={t("Elegir otro color")} />
        </label>
      )}
    </div>
  );
}
