"use client";

import { useDraggable, useDroppable } from "@dnd-kit/core";
import { ChevronUp, GripVertical, Loader2, Plus } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useT } from "@/i18n/client";
import { cn } from "../ui/cn";
import { TypeBadge } from "../ui/TypeBadge";
import { useBoard, useTask } from "./context";
import { useCardFileDrop } from "./useCardFileDrop";
import { useFileZone } from "./useFileZone";
import { hasFiles } from "./upload";
import { MentionText } from "../ui/MentionText";
import { mentionsToPlain } from "@/lib/mentions";
import { nextEvergreenEvery } from "@/lib/release";
import { draggingCard } from "./nearCards";
import { focusIsLost } from "@/components/ui/keep-focus";
import { isPendingCopy } from "./groupDrag";

/** Prefijo del id del droppable del panel (el resto es el id de su columna: la de la release o una de plan para IA). */
export const EVERGREEN_DROPPABLE_PREFIX = "evergreen:";
/** Tiempo con una tarjeta encima de la barra plegada antes de que se abra sola. */
const SPRING_OPEN_MS = 300;
/** Tiempo con un archivo del escritorio encima de la barra plegada antes de que se abra sola (para soltarlo en una tarea). */
const FILE_SPRING_OPEN_MS = 1000;

/**
 * Clave de localStorage del estado plegado/desplegado: por proyecto la de la release (solo hay una) y por columna las de
 * los planes para IA (puede haber varias).
 */
const storageKey = (projectId: string, columnId?: string) => `pizarro:evergreen-open:${projectId}${columnId ? `:${columnId}` : ""}`;

const listeners = new Set<() => void>();
/** Respaldo en memoria si localStorage no está disponible. */
const memory = new Map<string, boolean>();
/** Suscripción al estado guardado: la misma función siempre (una nueva en cada dibujo hacía que React se volviera a suscribir). */
function subscribeStored(cb: () => void): () => void {
  listeners.add(cb);
  window.addEventListener("storage", cb);
  return () => {
    listeners.delete(cb);
    window.removeEventListener("storage", cb);
  };
}
const cardDragActive = () => draggingCard.get() !== null;
const notDragging = () => false;

/**
 * Fijas que en el arrastre en curso han pasado a una lista de tarjetas (las anota el tablero en onDragOver y las vacía al
 * empezar otro arrastre). Solo esas filas hay que volver a montar al terminar (ver `remounts` en EvergreenPanel).
 */
export const evergreenLeftPanel = new Set<string>();

/**
 * Panel al pie de la columna de la release con las tareas «siempre en la release» (evergreen), o de una columna de plan
 * de trabajo para IA con las «siempre en el plan» (`kind="plan"`). Plegado es una barra con el contador; desplegado crece
 * hacia arriba mostrando tarjetas compactas.
 */
export function EvergreenPanel({ columnId, taskIds, kind = "release" }: { columnId: string; taskIds: string[]; kind?: "release" | "plan" }) {
  const { project, openNewTask } = useBoard();
  const t = useT();
  const key = storageKey(project.id, kind === "plan" ? columnId : undefined);
  // Estado en localStorage leído como store externo (en servidor, plegado).
  const stored = useSyncExternalStore(
    subscribeStored,
    () => {
      try {
        return localStorage.getItem(key) === "1";
      } catch {
        return memory.get(key) ?? false;
      }
    },
    () => false,
  );

  // Arrastrar una tarjeta sobre el panel: se suelta aquí para hacerla fija y, tras una pausa, se abre solo
  // (como una carpeta con resorte). La apertura es temporal: se pliega al terminar el arrastre.
  const { setNodeRef, isOver } = useDroppable({ id: EVERGREEN_DROPPABLE_PREFIX + columnId });
  // ¿Hay un arrastre de tarjeta en curso? Del almacén que pone el tablero al empezar y al terminar (nearCards.ts), y no de
  // useDndContext: ese contexto cambia en cada movimiento del puntero y redibujaba el panel en cada uno.
  const dragging = useSyncExternalStore(draggingCard.subscribe, cardDragActive, notDragging);
  const [sprung, setSprung] = useState(false);
  // Archivo del escritorio sobre la barra plegada más de un segundo: se abre para poder soltarlo en una tarea concreta.
  const [fileSprung, setFileSprung] = useState(false);
  const fileTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clearFileTimer = () => {
    if (fileTimer.current) clearTimeout(fileTimer.current);
    fileTimer.current = null;
  };
  useEffect(() => clearFileTimer, []);
  // Tras soltar el archivo (en el panel o en una tarjeta de dentro, que corta la propagación) o cancelar el arrastre, la
  // apertura temporal se deshace y el panel vuelve a su estado guardado. En captura, para verlo aunque alguien pare el evento.
  useEffect(() => {
    if (!fileSprung) return;
    const reset = () => {
      clearFileTimer();
      setFileSprung(false);
    };
    document.addEventListener("drop", reset, true);
    document.addEventListener("dragend", reset, true);
    return () => {
      document.removeEventListener("drop", reset, true);
      document.removeEventListener("dragend", reset, true);
    };
  }, [fileSprung]);
  const open = stored || (sprung && dragging) || fileSprung;
  const hovering = isOver && dragging;
  // Filas que se vuelven a montar al terminar un arrastre (su contador va en la key). Una fija que se arrastra sobre una lista
  // aparece allí como tarjeta ordenable con su mismo id, y al volver al panel (o soltarla) esa tarjeta se desmonta y borra
  // de dnd-kit el registro del id, que era también el de la fila: la fila ya no se podía volver a arrastrar hasta recargar.
  // Solo esas (evergreenLeftPanel): antes se montaban de nuevo todas tras cada arrastre, y con el teclado (Espacio para
  // coger, Escape o Espacio para soltar en su panel) el foco que dnd-kit devuelve a la fila caía en un nodo ya quitado
  // (<body>). Si la fila que se vuelve a montar tenía el foco, se le devuelve.
  const [remounts, setRemounts] = useState<Record<string, number>>({});
  const idsRef = useRef(taskIds);
  const refocus = useRef<string | null>(null);
  useEffect(() => {
    idsRef.current = taskIds;
  });
  useEffect(() => {
    if (!dragging) return;
    return () => {
      setSprung(false); // al terminar el arrastre vuelve a plegarse
      const left = idsRef.current.filter((id) => evergreenLeftPanel.has(id));
      if (!left.length) return;
      for (const id of left) evergreenLeftPanel.delete(id);
      const focused = document.activeElement instanceof HTMLElement ? document.activeElement.closest("[data-file-target]")?.getAttribute("data-file-target") : null;
      if (focused && left.includes(focused)) refocus.current = focused;
      setRemounts((prev) => {
        const next = { ...prev };
        for (const id of left) next[id] = (next[id] ?? 0) + 1;
        return next;
      });
    };
  }, [dragging]);
  useEffect(() => {
    const id = refocus.current;
    if (!id) return;
    refocus.current = null;
    const row = document.getElementById(`evergreen-${columnId}`)?.querySelector<HTMLElement>(`[data-file-target="${CSS.escape(id)}"]`);
    if (row && (focusIsLost() || !document.activeElement?.isConnected)) row.focus();
  }, [remounts, columnId]);
  useEffect(() => {
    if (!hovering || open) return;
    const timer = setTimeout(() => setSprung(true), SPRING_OPEN_MS);
    return () => clearTimeout(timer);
  }, [hovering, open]);

  // Archivos soltados sobre el panel: nueva tarea fija en esta columna.
  const fileZone = useFileZone((files) => openNewTask(columnId, true, files));
  const zoneHandlers = fileZone.handlers;
  const handlers = {
    ...zoneHandlers,
    onDragOver: (e: React.DragEvent) => {
      zoneHandlers.onDragOver(e);
      if (hasFiles(e) && !open && !fileTimer.current) fileTimer.current = setTimeout(() => {
        fileTimer.current = null;
        setFileSprung(true);
      }, FILE_SPRING_OPEN_MS);
    },
    onDragLeave: (e: React.DragEvent) => {
      zoneHandlers.onDragLeave(e);
      if (!hasFiles(e) || (e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget))) return;
      // Sale sin soltar: si se abrió sola, vuelve a plegarse.
      clearFileTimer();
      setFileSprung(false);
    },
    onDrop: (e: React.DragEvent) => {
      zoneHandlers.onDrop(e);
      clearFileTimer();
    },
  };

  const toggle = () => {
    const next = !stored;
    memory.set(key, next);
    try {
      localStorage.setItem(key, next ? "1" : "0");
    } catch {
      /* sin almacenamiento: solo dura la sesión */
    }
    listeners.forEach((cb) => cb());
  };

  return (
    <div
      ref={setNodeRef}
      className={cn(
        "shrink-0 rounded-b-xl border-t border-slate-200 transition-colors dark:border-slate-800",
        hovering && "bg-brand-50 ring-2 ring-brand-500 ring-inset dark:bg-brand-500/10",
      )}
      {...handlers}
    >
      {open && (
        <div id={`evergreen-${columnId}`} className="-mb-1.5 max-h-56 space-y-1.5 overflow-y-auto px-2 pt-2 pb-1.5 max-lg:pr-16">
          {taskIds.map((id) => <EvergreenCard key={`${id}:${remounts[id] ?? 0}`} id={id} plan={kind === "plan"} />)}
          {/* Único hueco que acepta archivos (tarea fija nueva): el de debajo de las filas; entre filas no hace nada. */}
          <div
            data-file-zone
            className={cn("space-y-1.5 rounded-md transition-colors", fileZone.over && "bg-brand-50 ring-2 ring-brand-500 ring-inset dark:bg-brand-500/10")}
          >
            {taskIds.length === 0 && <p className="py-2 text-center text-xs text-slate-500">{t("Sin tareas fijas")}</p>}
            <button
              type="button"
              onClick={() => openNewTask(columnId, true)}
              className="btn-ghost w-full justify-center py-1 text-xs"
            >
              <Plus size={13} /> {t("Añadir")}
            </button>
          </div>
        </div>
      )}
      <button
        type="button"
        onClick={toggle}
        aria-expanded={open}
        aria-controls={`evergreen-${columnId}`}
        // Plegado, la cabecera es el único destino de archivos del panel.
        {...(open ? {} : { "data-file-zone": true })}
        // Móvil: la barra va al fondo de la columna, a la altura del «+» flotante, y deja libres los 4 rem de la derecha para
        // que ese botón no la tape (las filas del panel abierto, con max-lg:pr-16, también). Tableta: el texto deja sitio (pr-20).
        className={cn("flex items-center gap-1.5 rounded-b-xl px-3 py-2 max-md:w-[calc(100%-4rem)] max-md:rounded-br-md md:w-full md:max-lg:pr-20 text-xs font-medium text-slate-600 hover:bg-slate-200/60 dark:text-slate-300 dark:hover:bg-slate-800/60", !open && fileZone.over && "bg-brand-50 ring-2 ring-brand-500 ring-inset dark:bg-brand-500/10")}
      >
        <span>{kind === "plan" ? t("Siempre en el plan") : t("Siempre en la release")}</span>
        <span className="rounded-full bg-slate-200 px-1.5 font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-400">{taskIds.length}</span>
        <ChevronUp size={14} className={cn("lg:ml-auto transition-transform", open && "rotate-180")} />
      </button>
    </div>
  );
}

/** Tarjeta compacta del panel: se puede arrastrar a cualquier columna (deja de ser fija al soltarla). */
function EvergreenCard({ id, plan }: { id: string; plan: boolean }) {
  const { kindById, openTask, dragHandle, setEvergreenEvery } = useBoard();
  const t = useT();
  // Rol que lee el lector de pantalla (dnd-kit dice «draggable»).
  // Copia provisional de un arrastre con Ctrl (aún sin respuesta del servidor): se ve, pero no se arrastra, ni cambia de
  // cadencia, ni admite teclado ni archivos hasta que la sustituya la de verdad.
  const pending = isPendingCopy(id);
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, isDragging } = useDraggable({ id, disabled: pending, attributes: { roleDescription: t("arrastrable") } });
  // Archivos soltados sobre la tarea: se adjuntan a ella (y no abren la tarea nueva del panel).
  const fileDrop = useCardFileDrop(id, !pending);
  const task = useTask(id);
  if (!task) return null;
  // En táctil solo arrastra el asa (igual que las tarjetas normales).
  const every = task.evergreenEvery;
  const everyLabel = every === 2 ? t("Cada dos") : every === 3 ? t("Cada tres") : plan ? t("En todos") : t("En todas");
  const everyHint = plan
    ? (every === 2 ? t("Incluir cada dos planes") : every === 3 ? t("Incluir cada tres planes") : t("Incluir en todos los planes"))
    : (every === 2 ? t("Incluir cada dos releases") : every === 3 ? t("Incluir cada tres releases") : t("Incluir en todas las releases"));
  // La fila (lo que se arrastra y recibe archivos) tiene dentro dos controles hermanos: la parte que abre la tarea (rol de
  // botón, con el título; con ratón y teclado también se coge por ahí) y el interruptor de cadencia. Antes el interruptor
  // iba dentro de la parte con rol de botón (controles anidados: el lector de pantalla no lo veía).
  // Foco con teclado en la parte que abre la tarea: el anillo rodea la fila entera, chips incluidos (`has-[…]`), y no
  // solo el título; el Tab siguiente sigue yendo al interruptor de cadencia, que pinta su propio anillo.
  return (
    <div
      ref={setNodeRef}
      data-evergreen-row
      {...fileDrop.handlers}
      className={cn(
        fileDrop.over && "border-focus ring-2 ring-focus/50",
        "relative flex w-full touch-manipulation items-center gap-2 rounded-md border border-slate-200 bg-white px-2 py-1.5 text-left text-xs shadow-sm hover:shadow-md dark:border-slate-700/80 dark:bg-slate-900",
        "has-[[data-evergreen-open]:focus-visible]:outline-3 has-[[data-evergreen-open]:focus-visible]:outline-offset-2 has-[[data-evergreen-open]:focus-visible]:outline-focus",
        isDragging && "opacity-40",
      )}
    >
      {(fileDrop.over || fileDrop.uploading > 0) && (
        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center gap-1.5 rounded-md bg-white/95 text-xs font-semibold text-brand-700 dark:bg-slate-900/95 dark:text-brand-300" role="status">
          {fileDrop.over ? t("Suelta para adjuntar") : (<><Loader2 size={13} className="animate-spin" /> {t("Subiendo…")}</>)}
        </div>
      )}
      <div
        role="button"
        tabIndex={0}
        {...(dragHandle ? {} : { ...attributes, ...listeners })}
        data-file-target={id}
        data-evergreen-open
        onClick={() => openTask(id)}
        aria-disabled={pending || undefined}
        aria-busy={pending || undefined}
        onKeyDown={(e) => {
          if (pending) return;
          // Enter abre la tarea; evita que el KeyboardSensor empiece además un arrastre.
          if (e.key === "Enter" && e.target === e.currentTarget) {
            e.stopPropagation();
            openTask(id);
            return;
          }
          // Las demás teclas, al sensor de teclado (Espacio coge la fila, como anuncia su descripción): antes este manejador
          // sustituía al de dnd-kit y con el teclado no se podía arrastrar.
          if (!dragHandle) listeners?.onKeyDown?.(e);
        }}
        className="-my-1.5 -ml-2 flex min-w-0 flex-1 cursor-pointer items-center gap-2 self-stretch rounded-md py-1.5 pl-2 focus-visible:outline-none"
      >
        <span dir="auto" className="min-w-0 flex-1 truncate font-medium" title={mentionsToPlain(task.title)}><MentionText text={task.title} /></span>
      </div>
      {/* Cadencia: en todas / cada dos / cada tres releases. Mismo color que la barra de progreso de subtareas. Su nombre
          empieza por el texto que se ve («Cada dos: incluir cada dos releases»). */}
      <button
        type="button"
        aria-label={`${everyLabel}: ${everyHint.charAt(0).toLowerCase()}${everyHint.slice(1)}`}
        title={everyHint}
        data-testid="evergreen-every"
        disabled={pending}
        onPointerDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation();
          void setEvergreenEvery(id, nextEvergreenEvery(every));
        }}
        className={cn(
          "inline-flex h-4 shrink-0 items-center gap-1 rounded-full border border-progress px-1.5 text-[10px] leading-none text-slate-600 focus-visible:outline focus-visible:outline-2 focus-visible:outline-progress dark:text-slate-300",
          every > 1 ? "bg-progress/20 font-semibold" : "bg-transparent opacity-70 hover:opacity-100",
        )}
      >
        <span className="h-1.5 w-1.5 rounded-full bg-progress" aria-hidden />
        {everyLabel}
      </button>
      <TypeBadge kind={kindById.get(task.kindId)} />
      {dragHandle && (
        <span
          ref={setActivatorNodeRef}
          {...attributes}
          {...listeners}
          onClick={(e) => e.stopPropagation()}
          className="-my-1 -mr-1 flex h-7 w-6 shrink-0 cursor-grab touch-none items-center justify-center rounded text-slate-400 active:text-brand-600"
          aria-label={t("Arrastrar para reordenar")}
        >
          <GripVertical size={14} />
        </span>
      )}
    </div>
  );
}
