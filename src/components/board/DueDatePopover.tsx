"use client";

import { useRef, useState } from "react";
import { addDaysIso, fullYear, nextWeekdayIso } from "@/lib/dates";
import { useT } from "@/i18n/client";
import { PopoverPanel } from "../ui/Popover";

/**
 * Selector de fecha límite junto a una tarjeta (Alt+D): campo de fecha y atajos Hoy / Mañana / Próximo lunes / Sin fecha.
 * Panel flotante común (ui/Popover): se dibuja en el cuerpo de la página (la tarjeta recorta lo que se sale). Escape lo
 * cierra sin cambiar nada; una fecha escrita y completa se guarda también al salir del campo fuera del panel (con Tab
 * o con un clic fuera, como en el detalle de la tarea).
 */
export function DueDatePopover({ anchor, value, today, onPick, onClose }: {
  anchor: HTMLElement;
  value: string | null;
  today: string;
  onPick: (day: string | null) => void;
  onClose: () => void;
}) {
  const t = useT();
  // Lo escrito con el teclado se guarda con Intro: con una fecha ya puesta, Chrome da una fecha completa a cada tecla
  // (al escribir «15» en el día guardaba «01» y cerraba). Lo elegido en el calendario del navegador, al momento.
  const [draft, setDraft] = useState(value ?? "");
  const lastKey = useRef(0);
  // Al teclear el año, Chrome emite 0002, 0020… : solo vale una fecha completa y válida.
  const valid = (v: string) => !!v && v.slice(0, 4) >= "1900";
  // Lo escrito, al guardarlo: «31/12/27» es 2027.
  const typed = fullYear(draft);
  /**
   * Guarda `day` si es distinta de la que tenía; si es la misma, solo cierra (sin llamar al servidor: elegir «Mañana» en
   * una tarea que ya vencía mañana no es un cambio, ni en Logs ni en deshacer).
   */
  const pick = (day: string | null) => {
    if (day === (value ?? null)) onClose();
    else onPick(day);
  };
  /** Al salir: guarda la fecha escrita si es válida y distinta; si no, solo cierra. */
  const commitOrClose = () => {
    if (valid(typed)) pick(typed);
    else onClose();
  };
  const quick: { label: string; day: string | null }[] = [
    { label: t("Hoy"), day: today },
    { label: t("Mañana"), day: addDaysIso(today, 1) },
    { label: t("Próximo lunes"), day: nextWeekdayIso(today, 1) },
    { label: t("Sin fecha"), day: null },
  ];

  return (
    <PopoverPanel
      anchor={anchor}
      role="group"
      aria-label={t("Fecha límite")}
      gap={6}
      modal={false}
      // Lo que se pulse aquí no debe llegar a la tarjeta (sus atajos, abrirla ni arrastrarla).
      isolate
      initialFocus={(panel) => panel.querySelector("input")}
      onClose={onClose}
      // Un clic fuera cierra el panel antes del onBlur del campo: guarda aquí lo escrito.
      onPointerOutside={commitOrClose}
      className="w-[248px] space-y-2 rounded-lg border border-slate-200 bg-white p-2.5 text-sm shadow-lg dark:border-slate-700 dark:bg-slate-900"
    >
      <input
        type="date"
        min="1900-01-01"
        max="2999-12-31"
        className="input py-1"
        value={draft}
        aria-label={t("Fecha límite")}
        title={t("Escribe la fecha y pulsa Intro, o elígela en el calendario")}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            if (valid(typed)) pick(typed);
          } else {
            lastKey.current = Date.now();
          }
        }}
        onBlur={(e) => {
          // A un atajo del propio panel (Hoy, Mañana…): ese ya guarda lo suyo.
          if (e.relatedTarget instanceof Node && e.currentTarget.parentElement?.contains(e.relatedTarget)) return;
          if (valid(typed) && typed !== (value ?? "")) onPick(typed);
        }}
        onChange={(e) => {
          const v = e.target.value;
          setDraft(v);
          if (valid(v) && Date.now() - lastKey.current > 300) pick(v);
        }}
      />
      <div className="grid grid-cols-2 gap-1.5">
        {quick.map((q) => (
          <button key={q.label} type="button" className="btn-secondary justify-center py-1 text-xs" onClick={() => pick(q.day)}>
            {q.label}
          </button>
        ))}
      </div>
    </PopoverPanel>
  );
}
