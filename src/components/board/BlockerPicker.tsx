"use client";

import { Lock, X } from "lucide-react";
import { useId, useRef, useState } from "react";
import { useT } from "@/i18n/client";
import { blockerCandidates, blockerIsDone } from "@/lib/blocked";
import { mentionsToPlain } from "@/lib/mentions";
import type { BoardTask } from "@/lib/types";
import { normalizeSearch } from "@/lib/search-accents";
import { MentionText } from "../ui/MentionText";
import { focusWhenGone } from "../ui/keep-focus";
import { isPendingCopy } from "./groupDrag";
import { useBoard, useTasks } from "./context";

const MAX_RESULTS = 8;

/** Tareas que se enseñan por su nombre en «Bloquea a»; las demás, como «y N más». */
const MAX_BLOCKING = 5;

/**
 * «Bloqueada por»: muestra la tarea que bloquea (con enlace que la abre) y un buscador de las tareas del proyecto para
 * elegirla. Las candidatas salen del tablero ya cargado (mismo proyecto, sin pedir nada más); se excluyen la propia tarea
 * y las que crearían un ciclo. El servidor lo vuelve a comprobar. Debajo, solo lectura, «Bloquea a»: las tareas del
 * tablero que esperan a esta (también con enlace). `onOpen` abre una de ellas (el detalle pregunta si hay algo sin guardar).
 */
export function BlockerPicker({ task, onChange, onOpen }: { task: BoardTask; onChange: (blocker: { id: string; title: string } | null) => void; onOpen?: (id: string) => void }) {
  const t = useT();
  const { openTask, columns } = useBoard();
  const open = onOpen ?? openTask;
  const tasks = useTasks();
  const [searching, setSearching] = useState(false);
  const [query, setQuery] = useState("");
  const listId = useId();
  const blocked = task.blockedBy ?? null;
  const live = blocked ? tasks.find((x) => x.id === blocked.id) : undefined;
  const done = blocked ? blockerIsDone(live, columns) : false;
  const title = mentionsToPlain(live?.title ?? blocked?.title ?? "");

  // Las que esperan a esta (las archivadas no están en el tablero y no salen).
  // Sin copias provisionales (Ctrl al soltar): aún no existen en el servidor y abrirlas no hace nada.
  const blocking = tasks.filter((x) => x.blockedBy?.id === task.id && x.id !== task.id && !isPendingCopy(x.id));
  const words = normalizeSearch(query).split(/\s+/).filter(Boolean);
  // Una copia provisional tampoco sirve de bloqueadora: el servidor no la conoce.
  const matches = (x: BoardTask) => {
    if (x.id === task.id || x.id === blocked?.id || isPendingCopy(x.id)) return false;
    const title = words.length ? normalizeSearch(mentionsToPlain(x.title)) : "";
    return words.every((w) => title.includes(w));
  };
  const { shown: candidates, more } = searching ? blockerCandidates(task.id, tasks, columns, matches, MAX_RESULTS) : { shown: [], more: 0 };

  // Al cerrar el buscador o quitar el bloqueo, el foco queda en «Elegir tarea…» o «Cambiar…».
  const change = useRef<HTMLButtonElement>(null);
  const backToChange = () => focusWhenGone(document.activeElement, () => change.current);
  const stopSearching = () => {
    backToChange();
    setSearching(false);
    setQuery("");
  };
  const pick = (x: BoardTask) => {
    stopSearching();
    onChange({ id: x.id, title: x.title });
  };

  return (
    <div data-blocker-picker>
      {blocked && (
        <div className="flex items-start gap-1.5 text-sm">
          <Lock size={14} className={done ? "mt-1 shrink-0 text-slate-400" : "mt-1 shrink-0 text-amber-600 dark:text-amber-400"} aria-hidden />
          <p className="min-w-0 flex-1 break-words">
            {t("Bloqueada por")}{" "}
            {live ? (
              <button type="button" className="text-left font-medium text-brand-600 hover:underline dark:text-brand-300" onClick={() => open(live.id)} title={t("Abrir la tarea que bloquea")}>
                <MentionText text={live.title} />
              </button>
            ) : (
              // Archivada: ya no está en el tablero, así que no se puede abrir desde aquí.
              <span className="font-medium"><MentionText text={blocked.title} /></span>
            )}
            {done && <span className="ml-1 text-xs text-slate-500">{t("(terminada)")}</span>}
          </p>
          <button type="button" className="btn-icon h-7 w-7 shrink-0" onClick={() => { backToChange(); onChange(null); }} aria-label={t("Quitar el bloqueo")} title={t("Quitar el bloqueo")}>
            <X size={15} />
          </button>
        </div>
      )}
      {!searching ? (
        <button ref={change} type="button" className={`btn-secondary w-full justify-center py-1 text-xs${blocked ? " mt-1" : ""}`} onClick={() => setSearching(true)} title={blocked ? t("Cambiar la tarea que bloquea") : t("Marcar como bloqueada por otra tarea")}>
          {blocked ? t("Cambiar…") : t("Elegir tarea…")}
        </button>
      ) : (
        <div className="mt-1">
          <input
            autoFocus
            className="input md:py-1"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === "Escape") {
                e.preventDefault();
                stopSearching();
              } else if (e.key === "Enter" && !e.nativeEvent.isComposing && candidates[0]) {
                e.preventDefault();
                pick(candidates[0]);
              }
            }}
            placeholder={t("Buscar tarea del proyecto…")}
            aria-label={t("Buscar tarea del proyecto…")}
            aria-controls={listId}
            maxLength={100}
          />
          {/* Lo que ve quien mira la lista: cuántas hay y cuál elige Intro. */}
          <p className="sr-only" role="status">
            {candidates[0] && t("Intro elige «{title}». Coinciden: {n}", { title: mentionsToPlain(candidates[0].title), n: candidates.length + more })}
          </p>
          <ul id={listId} className="mt-1 max-h-48 overflow-y-auto rounded-lg border border-slate-200 bg-white text-sm dark:border-slate-700 dark:bg-slate-900">
            {candidates.length === 0 && <li className="px-2.5 py-1.5 text-xs text-slate-500">{t("Ninguna tarea coincide.")}</li>}
            {candidates.map((x) => (
              <li key={x.id}>
                <button type="button" className="block w-full truncate px-2.5 py-1.5 text-left hover:bg-slate-100 dark:hover:bg-slate-800" onClick={() => pick(x)} title={mentionsToPlain(x.title)}>
                  <MentionText text={x.title} />
                </button>
              </li>
            ))}
            {more > 0 && <li className="px-2.5 py-1.5 text-xs text-slate-500" data-blocker-more>{t("y {n} más: sigue escribiendo", { n: more })}</li>}
          </ul>
          <button type="button" className="mt-1 text-xs text-slate-500 hover:underline" onClick={stopSearching}>{t("Cancelar")}</button>
        </div>
      )}
      {blocking.length > 0 && (
        <p className="mt-1.5 text-sm break-words" data-blocking>
          {t("Bloquea a")}{" "}
          {blocking.slice(0, MAX_BLOCKING).map((x, i) => (
            <span key={x.id}>
              {i > 0 && ", "}
              <button type="button" className="text-left font-medium text-brand-600 hover:underline dark:text-brand-300" onClick={() => open(x.id)} title={t("Abrir la tarea bloqueada")}>
                <MentionText text={x.title} />
              </button>
            </span>
          ))}
          {blocking.length > MAX_BLOCKING && <span className="text-slate-500"> {t("y {n} más", { n: blocking.length - MAX_BLOCKING })}</span>}
        </p>
      )}
    </div>
  );
}
