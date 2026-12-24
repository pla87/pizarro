"use client";

import { fullYear } from "@/lib/dates";

/** Mensaje cuando lo tecleado no es una fecha (falta el día, el mes o el año, o el año no es de cuatro cifras). */
export const BAD_DATE = "Esa fecha no está completa. Escribe el día, el mes y el año con cuatro cifras.";

/**
 * Campo de fecha de un formulario: con el año en dos cifras («31/12/27») el navegador entiende el año 27, y el formulario no
 * se podía enviar (o, con el campo en un bloque plegado, no hacía nada). Al salir del campo o con Intro pasa a 2027.
 */
export function DateInput({ onDay, ...props }: { value: string; onDay: (day: string) => void } & Omit<React.InputHTMLAttributes<HTMLInputElement>, "value" | "type" | "onChange">) {
  const fix = (el: HTMLInputElement) => {
    const full = fullYear(el.value);
    if (full !== el.value) onDay(full);
  };
  return (
    <input
      min="1900-01-01"
      max="2999-12-31"
      {...props}
      type="date"
      onChange={(e) => onDay(e.target.value)}
      onBlur={(e) => fix(e.currentTarget)}
      onKeyDown={(e) => {
        if (e.key === "Enter") fix(e.currentTarget);
      }}
    />
  );
}
