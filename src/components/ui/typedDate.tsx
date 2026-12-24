"use client";

import { fullYear } from "@/lib/dates";

/** Mensaje cuando lo tecleado no es una fecha (falta el día, el mes o el año, o el año no es de cuatro cifras). */
export const BAD_DATE = "Esa fecha no está completa. Escribe el día, el mes y el año con cuatro cifras.";

/**
 * Para un campo de fecha de un formulario: con el año en dos cifras («31/12/27») el navegador entiende el año 27, y el
 * formulario no se podía enviar (o, con el campo en un bloque plegado, no hacía nada). Al salir del campo o con Intro pasa
 * a 2027.
 */
export function typedDateProps(set: (day: string) => void) {
  const fix = (el: HTMLInputElement) => {
    const full = fullYear(el.value);
    if (full !== el.value) set(full);
  };
  return {
    onBlur: (e: React.FocusEvent<HTMLInputElement>) => fix(e.currentTarget),
    onKeyDown: (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (e.key === "Enter") fix(e.currentTarget);
    },
  };
}
