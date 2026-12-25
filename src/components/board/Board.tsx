"use client";

import { useMidnightRefresh } from "@/components/useMidnightRefresh";
import { prefetchTaskDetail } from "./taskDetailPrefetch";
import { advanceCursor, announceMissedChanges, announceOnArrival, announceRemoteChange, DEFAULT_LIVE_REFRESH_JITTER_MS, foreignRefreshDelay, missedByPing, missedWhileClosed, removalOf, settleIncoming, uncoveredChanges, type IncomingChange, type LiveCursor, type Removal } from "./remoteChange";
import { actionThrowMessage } from "@/lib/stale-action";
import { lazyDialog } from "../lazyDialog";
import { doubtServer, isNetworkError, refreshWhenOnline, reportOffline, reportReachable, reportServerHeard, safeRefresh, saveDataOn } from "@/lib/connection";
import { afterModalHistory } from "../ui/useBackToClose";
import {
  closestCorners, DndContext, type CollisionDetection, DragOverlay, pointerWithin, KeyboardSensor, MeasuringStrategy, PointerSensor,
  useSensor, useSensors, type DragEndEvent, type DragOverEvent, type DragStartEvent,
} from "@dnd-kit/core";
import { sortableKeyboardCoordinates } from "@dnd-kit/sortable";
import { Archive, Plus, Search, Upload, X } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useContext, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { createPortal, flushSync } from "react-dom";
import { archiveTasks, deleteTasks, duplicateTask, makeEvergreen, moveTask, moveTasks } from "@/actions/tasks";
import { placeColumn } from "@/actions/columns";
import { showAssignedNotice } from "./assignNotice";
import { COLUMN_DRAG_PREFIX, COLUMN_DROPPABLE_PREFIX, columnDragCollision, createBoardCollisionDetection } from "@/lib/collision";
import { compareTaskOrder, insertBefore, lastOnTitle, moveOnto, neighboursOf, positionBetween, spreadPositions } from "@/lib/positions";
import type { BoardColumn, BoardData, BoardPageData, BoardTask, LabelOption } from "@/lib/types";
import { MAX_SELECTION_ACTION } from "@/lib/constants";
import { unpackBoardTask, type BoardTaskWire } from "@/lib/board-task-wire";
import { TASK_PRIORITIES } from "@/lib/task-fields";
import { FilterMenu } from "./FilterMenu";
import { PrivateIcon, ProjectsContext } from "../ProjectMenu";
import { UndoButton } from "../UndoButton";
import { setBoardModalOpen, setBoardRefresh } from "../undo-context";
import { PlusStack } from "../ui/PlusStack";
import { useFloatingRect } from "../ui/useFloatingRect";
import { useMediaQuery } from "../ui/useMediaQuery";
import { usePageVisible } from "../ui/usePageVisible";
import { useIntlLocale, useT } from "@/i18n/client";
import { useConfirm } from "../ui/ConfirmDialog";
import { useToast } from "../ui/Toast";
import { useLostAccess } from "./useLostAccess";
import { cn } from "../ui/cn";
import { focusWhenGone } from "../ui/keep-focus";
import { BoardContext, boardClients, useSelectionSize, type BoardApi } from "./context";
import { createBoardStores, createStore, mergeTasks, tasksById, useStableValue } from "./stores";
import { ColumnView } from "./ColumnView";
import { wipExceeded } from "@/lib/wip";
import { columnAtSessionLimit, PROGRAM_MAX_SESSIONS } from "@/lib/program-limit";
import { boardDragA11y } from "./drag-a11y";
import { EVERGREEN_DROPPABLE_PREFIX, evergreenLeftPanel } from "./EvergreenPanel";
import { NewColumnButton } from "./NewColumnButton";
import { PEOPLE_TEMPLATE } from "@/lib/column-assign-core";
import { setReleaseNav } from "./releaseNav";
import { duplicatedMessage, useCardActions } from "./cardActions";
import { draggingCard } from "./nearCards";
import { applyTaskPatch, LIVE_PATCH_MAX, liveTasksUrl, liveUpdatePlan, PATCH_JITTER_MAX_MS, patchRequestIds, withPatchedTasks } from "./livePatch";
import { PENDING_COPY_PREFIX, isPendingCopy, placeBlock, realPlacement, sameOrder, selectionGroup, withoutPendingCopies, type BlockPlacement } from "./groupDrag";
import { focusCard, restoreCardFocus } from "./shortcuts";
import { extendRange, rangeTo, type SelectionRange } from "./rangeSelect";
import { createMoveTurns } from "./moveTurns";
import { useReviewGuard } from "./reviewGuard";
import { activeFilterCount, EMPTY_FILTERS, filtersKey, parseStoredFilters, readBoardSearch, sanitizeFilters, saveBoardSearch, searchTerms, taskMatchesFilters, taskSearchText, type BoardFilters, type SearchNames } from "./filters";
import { Presence, setLivePresence, setLiveProject } from "./Presence";
import { setLiveStream } from "./taskPresence";
import { ListView } from "./ListView";
import { ProjectIntroNotice, useProjectIntro } from "./ProjectIntroNotice";
import { replaceUrlKeepingState } from "@/lib/replace-url";
import { taskIdFromHash } from "@/lib/task-link";
import { announceUnreadCount } from "@/lib/unread-core";
import { parseStoredView, parseViewParam, viewStorageKey, type BoardView } from "./listSort";
import { ViewToggle } from "./ViewToggle";
import { SelectionBar } from "./SelectionBar";
import { TransferButton } from "./TaskTransfer";
import { strictJsonFormat } from "@/lib/task-json-core";
import { ShortcutsHelp } from "./ShortcutsHelp";
import { useShortcut } from "./shortcuts";
import { useBoardShortcuts } from "./useBoardShortcuts";
import { HEADER_LABEL, HEADER_SHORT_LABEL, HEADER_TOOLS_GAP, useHeaderFit } from "./useHeaderFit";
import { TaskCard } from "./TaskCard";
import { filesFrom, hasFiles, isImageFile } from "./upload";
import { claimPaste, isTextTarget, pastedFiles, pasteClaimed, recoverEmptyImages } from "../ui/pasteFiles";
import { latestEditDraft, newDraftKey, readBulkDraft, readDraft, readEditDraft, readPlanDraft, readReleaseDraft, type BulkTaskDraft, type EditTaskDraft, type NewTaskDraft, type ReleaseDraft } from "./drafts";
import { mentionsToPlain } from "@/lib/mentions";
import { BACKUP_CHECK_MS, backupRefreshDue, channelHealthy, channelStalled, cursorChecked, shouldRefreshOnFocus } from "@/lib/focus-refresh";
import { cardCount } from "./count-texts";

// Los diálogos (con el editor de texto y el Markdown) no van en el código inicial del tablero:
// se cargan al abrirlos y se precargan cuando el navegador está libre (salvo con «Ahorro de datos»). Si al abrirlos no
// hay red, esperan a que vuelva (lazyDialog) en vez de fallar: el fallo llegaba a la pantalla de error, que recargaba la página sin red. Cada uno con su
// Suspense (lazyDialog): al abrir uno en un tablero recién abierto el tablero no se cambia por el esqueleto de columnas.
const loadTaskDialog = () => import("./TaskDialog");
const loadNewTaskDialog = () => import("./NewTaskDialog");
const loadReleaseDialog = () => import("./ReleaseDialog");
const loadBulkTaskDialog = () => import("./BulkTaskDialog");
const loadArchivedDialog = () => import("./ArchivedDialog");
const loadImportTasksDialog = () => import("./ImportTasksDialog");
const TaskDialog = lazyDialog(loadTaskDialog, (m) => m.TaskDialog);
const NewTaskDialog = lazyDialog(loadNewTaskDialog, (m) => m.NewTaskDialog);
const ReleaseDialog = lazyDialog(loadReleaseDialog, (m) => m.ReleaseDialog);
const AiPlanDialog = lazyDialog(() => import("./AiPlanDialog"), (m) => m.AiPlanDialog);
const BulkTaskDialog = lazyDialog(loadBulkTaskDialog, (m) => m.BulkTaskDialog);
const ArchivedDialog = lazyDialog(loadArchivedDialog, (m) => m.ArchivedDialog);
const ImportTasksDialog = lazyDialog(loadImportTasksDialog, (m) => m.ImportTasksDialog);

/** Contenedor virtual del arrastre de una tarea fija (evergreen): origen fuera de las listas ordenables. */
const EVERGREEN_ORIGIN = "__evergreen__";
/** Reloj de los manejadores del arrastre (nunca se llama al dibujar). */
const clock = () => performance.now();
/** Tiempo tras cambiar de lista durante el que la tarjeta arrastrada no vuelve a la lista de la que salió (ver onDragOver). */
const PINGPONG_MS = 60;
/** Entradas del historial que se guardan al cambiar de columna en móvil (atrás vuelve a ellas). */
const MAX_COLUMN_HISTORY = 5;

const baseCollisionDetection = createBoardCollisionDetection({ closestCorners, pointerWithin });
/** Si el puntero está dentro del panel de tareas fijas, manda él; si no, la detección normal del tablero. */
const boardCollisionDetection: CollisionDetection = (args) => {
  // Arrastre de una columna por su cabecera: solo cuentan las columnas.
  if (String(args.active.id).startsWith(COLUMN_DRAG_PREFIX)) return columnDragCollision(args);
  if (args.pointerCoordinates) {
    const visible = args.droppableContainers.filter(
      (c) => String(c.id).startsWith(EVERGREEN_DROPPABLE_PREFIX) && (args.droppableRects.get(c.id)?.width ?? 0) > 0,
    );
    const hit = pointerWithin({ ...args, droppableContainers: visible });
    if (hit.length) return hit;
  }
  return baseCollisionDetection(args);
};

/**
 * Marca `data-more-left` / `data-more-right` en el envoltorio de una fila con scroll lateral (su primer `[data-mobile-tabs]`)
 * mientras quedan elementos por ese lado: el CSS pinta un degradado en el borde. Sin estado de React (atributos), con el
 * scroll de la fila y un ResizeObserver sobre la fila y su contenido (pestañas que se añaden o cambian de ancho).
 */
function scrollEdges(wrapper: HTMLElement | null): (() => void) | undefined {
  const row = wrapper?.querySelector<HTMLElement>("[data-mobile-tabs]");
  if (!wrapper || !row) return;
  let frame = 0;
  const measure = () => {
    frame = 0;
    const max = row.scrollWidth - row.clientWidth;
    wrapper.toggleAttribute("data-more-left", row.scrollLeft > 1);
    wrapper.toggleAttribute("data-more-right", max - row.scrollLeft > 1);
  };
  const schedule = () => {
    if (!frame) frame = requestAnimationFrame(measure);
  };
  measure();
  row.addEventListener("scroll", schedule, { passive: true });
  const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(schedule);
  ro?.observe(row);
  const mo = new MutationObserver(() => {
    schedule();
    for (const child of row.children) ro?.observe(child);
  });
  mo.observe(row, { childList: true });
  for (const child of row.children) ro?.observe(child);
  return () => {
    if (frame) cancelAnimationFrame(frame);
    row.removeEventListener("scroll", schedule);
    ro?.disconnect();
    mo.disconnect();
  };
}

/**
 * Quita `?task=` y `#task=` de la dirección sin pedir la página otra vez (ni recargar el tablero). El `?task=` es el de un
 * enlace recién abierto; el `#task=` el que ponemos nosotros con la tarea abierta (`setTaskHash`).
 */
function dropTaskParam(): void {
  const url = new URL(window.location.href);
  const hadHash = taskIdFromHash(url.hash) !== null;
  if (!url.searchParams.has("task") && !hadHash) return;
  url.searchParams.delete("task");
  if (hadHash) url.hash = "";
  replaceUrlKeepingState(url);
}

/**
 * Pone `#task=<id>` en la dirección (la tarea abierta, para recargar o compartir). Es el fragmento y no `?task=` porque la
 * búsqueda es parte de la clave del segmento de la página: cambiarla hace que el siguiente `router.refresh()` vuelva a
 * montar el tablero entero (ronda 77). Por eso la búsqueda no se toca al abrir (un `?task=` de un enlace se queda hasta cerrar
 * la tarea, con el fragmento detrás). Se reescribe sin tocar el estado que Next guarda: el `replaceState` parcheado de
 * Next adopta el fragmento como dirección actual, así que su `HistoryUpdater` lo conserva tras cada refresco.
 */
function setTaskHash(id: string): void {
  const url = new URL(window.location.href);
  if (url.hash === `#task=${id}`) return;
  url.hash = `task=${id}`;
  replaceUrlKeepingState(url);
}

/** Pantalla táctil: las tarjetas se arrastran con su asa para que el resto de la tarjeta deje hacer scroll. */
const COARSE_QUERY = "(pointer: coarse)";

function MobileTab({ active, onClick, over = false, title, children }: { active: boolean; onClick: () => void; /** La columna pasa de su límite de tarjetas (solo aviso). */ over?: boolean; title?: string; children: React.ReactNode }) {
  const t = useT();
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      data-active={active || undefined}
      data-wip-over={over || undefined}
      title={title}
      className={cn(
        "shrink-0 rounded-full px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors focus-visible:outline-offset-[-3px]",
        active ? "bg-brand-600 text-on-brand" : over ? "bg-red-100 text-red-800 dark:bg-red-500/20 dark:text-red-200" : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300",
        // Con la pestaña activa (fondo de marca) el aviso va en el anillo y en el texto «n / límite».
        over && "ring-2 ring-red-500 ring-inset",
      )}
    >
      {children}
      {over && <span className="sr-only">{t("Límite superado")}</span>}
    </button>
  );
}

type Items = Record<string, string[]>;
/** Lista vacía compartida: un `[]` nuevo en cada dibujo haría repintar columnas memorizadas que no han cambiado. */
const NO_IDS: string[] = [];

function groupItems(columns: BoardColumn[], tasks: BoardTask[]): Items {
  const items: Items = Object.fromEntries(columns.map((c) => [c.id, [] as string[]]));
  // Mismo orden que el servidor (posición y, si coincidieran, id): no depende del orden en que lleguen las tareas.
  for (const t of [...tasks].sort(compareTaskOrder)) if (!t.evergreen) items[t.columnId]?.push(t.id);
  return items;
}

// Constante: un objeto nuevo en cada dibujo invalidaría el contexto de dnd-kit y redibujaría todas las tarjetas.
const MEASURING = { droppable: { strategy: MeasuringStrategy.Always } };
// Opciones de los sensores, también constantes: si cambian, cambian los `listeners` de todas las tarjetas.
const POINTER_OPTIONS = { activationConstraint: { distance: 6 } };
const KEYBOARD_OPTIONS = { coordinateGetter: sortableKeyboardCoordinates };
const DROP_ANIMATION = { duration: 150, easing: "ease-out" };
/** Cartas de detrás del montón al arrastrar una selección (el mismo aspecto que una tarjeta vacía, en claro y en oscuro). */
const STACK_CARD = "pointer-events-none absolute inset-0 rounded-lg border border-slate-300 bg-white shadow-md dark:border-slate-600 dark:bg-slate-800";

/**
 * Conserva el mismo array de ids en las columnas cuyo contenido no cambió: dnd-kit rehace su contexto (y redibuja
 * todas las tarjetas de la columna) cuando le llega un array nuevo, aunque tenga los mismos ids.
 */
function useStableItems(items: Items): Items {
  const [stable, setStable] = useState(items);
  if (stable === items) return stable;
  const cols = Object.keys(items);
  let changed = cols.length !== Object.keys(stable).length;
  const next: Items = {};
  for (const col of cols) {
    const before = stable[col];
    const now = items[col]!;
    if (before && before.length === now.length && before.every((id, i) => id === now[i])) next[col] = before;
    else {
      next[col] = now;
      changed = true;
    }
  }
  if (!changed) return stable;
  setStable(next);
  return next;
}

function findContainer(items: Items, id: string): string | undefined {
  if (id.startsWith(COLUMN_DROPPABLE_PREFIX)) return id.slice(COLUMN_DROPPABLE_PREFIX.length);
  return Object.keys(items).find((col) => items[col]!.includes(id));
}

export function Board({ data: page, initialTaskId: serverTaskId = null }: { data: BoardPageData; initialTaskId?: string | null }) {
  // El `?task=` solo vale si la dirección aún lo lleva: tras cerrar la tarea se quita y Next puede volver a montar el tablero
  // con la respuesta de antes (que lo trae), que reabriría la tarea cerrada.
  // Con la búsqueda del enrutador, no con `window.location`: en una navegación sin recarga (Avisos, Mis tareas, Calendario)
  // la barra aún tiene la dirección de la página anterior mientras se pinta el tablero nuevo.
  const searchParams = useSearchParams();
  const [initialTaskId] = useState(() => (searchParams.get("task") === serverTaskId ? serverTaskId : null));
  // Las tarjetas llegan sin sus campos por defecto (board-task-wire.ts): se completan una vez por dato recibido.
  const data: BoardData = useMemo(() => ({ ...page, tasks: page.tasks.map(unpackBoardTask) }), [page]);
  const router = useRouter();
  const toast = useToast();
  const confirm = useConfirm();
  const t = useT();
  const locale = useIntlLocale();
  const pathname = usePathname();
  // Descripción del proyecto recién creado desde una plantilla (ProjectIntroNotice), una sola vez.
  const introText = useProjectIntro(page.project.id);
  const [archivedOpen, setArchivedOpen] = useState(false);
  const [columns, setColumns] = useState(data.columns);
  // Tareas y selección viven en almacenes externos: cada tarjeta se suscribe solo a lo suyo (ver context.ts)
  // y el tablero no se redibuja al seleccionar.
  const [stores] = useState(() => createBoardStores(data.tasks));
  const tasks = useSyncExternalStore(stores.tasks.subscribe, stores.tasks.get, stores.tasks.get);
  const setTasks = stores.tasks.set;
  const setSelected = stores.selection.set;
  const [labels, setLabels] = useState<LabelOption[]>(data.labels);
  // Enlace ?task= a una tarea que no está en el tablero (no existe, archivada o sin acceso): no se abre nada y se avisa.
  const [badTaskLink] = useState(() => (initialTaskId && !data.tasks.some((x) => x.id === initialTaskId) ? initialTaskId : null));
  const [openTaskId, setOpenTaskId] = useState<string | null>(badTaskLink ? null : initialTaskId);
  const openTaskRef = useRef(openTaskId);
  useEffect(() => {
    openTaskRef.current = openTaskId;
  });
  // La tarea abierta ha desaparecido del tablero (otra persona la borró o archivó): su última versión y el aviso. El detalle
  // sigue montado lo justo para avisar y ofrecer lo que había sin guardar, y se cierra (ver TaskDialog `gone`). En un
  // almacén como el de las tareas: los dos cambios se pintan juntos (con la tarea ya quitada y sin el aviso aún, el
  // detalle se desmontaría y se perdería lo escrito).
  const [goneStore] = useState(() => createStore<{ task: BoardTask; message: string } | null>(null));
  const goneTask = useSyncExternalStore(goneStore.subscribe, goneStore.get, goneStore.get);
  const setGoneTask = goneStore.set;
  useEffect(() => {
    if (!badTaskLink) return;
    toast(t("La tarea no existe, está archivada o no tienes acceso"), "error");
    // Solo al abrir el tablero.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // Sin tarea abierta, la dirección no lleva `?task=` ni `#task=` (los de un enlace ya cerrado, o de uno a una tarea que no
  // está): al recargar no se reabre. Se cambia tras retirar el diálogo su entrada del historial (useBackToClose).
  // Con una tarea abierta la dirección suma `#task=<id>`, nunca `?task=` (ronda 77: cambiar la búsqueda hace que Next tome el
  // tablero por otra página y, en el siguiente refresco, lo vuelva a montar entero; se cerraba la tarea y se perdía lo escrito).
  const urlTaskMounted = useRef(false);
  /** Cuándo se cerró la última tarea: el «atrás» propio que retira su entrada no es un «Adelante» que reabra nada. */
  const taskClosedAt = useRef(0);
  useEffect(() => {
    if (!openTaskId) {
      // Al montar con `#task=<id>` en la dirección, el efecto de abajo abre esa tarea: no se quita aún.
      const first = !urlTaskMounted.current;
      urlTaskMounted.current = true;
      if (!first) taskClosedAt.current = Date.now();
      if (!(first && taskIdFromHash(window.location.hash))) afterModalHistory(dropTaskParam);
      return;
    }
    urlTaskMounted.current = true;
    // Con la tarea abierta, la dirección lleva `#task=<id>` (ver `setTaskHash`), puesto en la entrada que añade el diálogo (se
    // espera a verla, 2 s como mucho: el diálogo se carga aparte): así la de debajo queda limpia y «Atrás» vuelve al tablero
    // sin fragmento. Al cambiar de tarea (p. ej. «Bloqueada por») deja el de la nueva, tras los retrocesos silenciosos.
    let alive = true;
    let timer: ReturnType<typeof setTimeout>;
    const apply = (tries: number) => afterModalHistory(() => {
      if (!alive) return;
      if (((window.history.state as { pzModals?: string[] } | null)?.pzModals?.length ?? 0) > 0 || tries >= 40) setTaskHash(openTaskId);
      else timer = setTimeout(() => apply(tries + 1), 50);
    });
    timer = setTimeout(() => apply(0), 0);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [openTaskId]);
  // Recargar o pegar el enlace con `#task=<id>` abre esa tarea (como `?task=`; si no está en el tablero, el mismo aviso), y
  // también «Adelante» a una entrada que la lleva. Los retrocesos silenciosos del historial no llegan aquí.
  useEffect(() => {
    const fromHash = (first: boolean, typed: string | null = null) => {
      const id = typed ?? taskIdFromHash(window.location.hash);
      if (!id) return;
      if (typed) {
        if (id === openTaskRef.current) return;
      } else {
        if (!first && openTaskRef.current) return;
        // «Adelante» a la entrada que dejó el diálogo (lleva su marca); «Atrás» a la de debajo, aunque lleve el fragmento, no.
        if (!first && Date.now() - taskClosedAt.current < 400) return;
        if (!first && !((window.history.state as { pzModals?: string[] } | null)?.pzModals?.length)) return;
        // Al montar, el fragmento (lo último que se abrió) manda sobre un `?task=` con el que se llegó.
        if (first && id === openTaskRef.current) return;
      }
      if (!stores.tasks.get().some((x) => x.id === id)) {
        toast(t("La tarea no existe, está archivada o no tienes acceso"), "error");
        dropTaskParam();
        return;
      }
      prefetchTaskDetail(id);
      setOpenTaskId(id);
    };
    fromHash(true);
    // (Ronda 80) `#task=<id>` cambiado a mano en la barra de direcciones: el navegador crea una entrada nueva sin estado y
    // lanza `popstate` (con `state` null: las entradas de Next y las de los diálogos siempre lo llevan, así que Atrás y
    // Adelante no cuentan) y después `hashchange`. Abre esa tarea, también si había otra abierta: el diálogo toma la entrada
    // nueva por un «Atrás», se cierra y quita el fragmento (y para entonces la entrada ya tiene estado), así que la tarea se
    // lee del propio `hashchange` y se abre cuando ese cierre ha terminado.
    let typedAt = 0;
    const onPop = (e: PopStateEvent) => {
      if (e.state === null) typedAt = Date.now();
      fromHash(false);
    };
    const onHash = (e: HashChangeEvent) => {
      const id = taskIdFromHash(new URL(e.newURL).hash);
      if (!id || Date.now() - typedAt > 1000) return;
      afterModalHistory(() => setTimeout(() => fromHash(false, id), 0));
    };
    window.addEventListener("popstate", onPop);
    window.addEventListener("hashchange", onHash);
    return () => {
      window.removeEventListener("popstate", onPop);
      window.removeEventListener("hashchange", onHash);
    };
    // Solo al montar: lee lo último por las refs y el almacén.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [newTask, setNewTask] = useState<{ columnId?: string; files?: File[]; evergreen?: boolean; draft?: NewTaskDraft | null } | null>(null);
  const [editDraft, setEditDraft] = useState<EditTaskDraft | null>(null);
  const [secondNew, setSecondNew] = useState<{ columnId?: string } | null>(null);
  const [bulk, setBulk] = useState<{ columnId?: string; draft?: BulkTaskDraft } | null>(null);
  /** «Varias tareas», con la lista que se quedó a medias si la hay. */
  const openBulk = (columnId?: string) => setBulk({ columnId, draft: readBulkDraft(data.currentUserId, data.project.id) ?? undefined });
  // «Importar tareas» (JSON): con el texto ya puesto si se abrió con Ctrl+V en el tablero.
  const [importing, setImporting] = useState<{ text: string } | null>(null);
  // «Varias tareas» en el hueco del segundo diálogo (a la derecha, con selector de proyecto).
  const [secondBulk, setSecondBulk] = useState(false);
  const [release, setRelease] = useState<{ taskIds: string[]; preselected: string[]; draft?: ReleaseDraft } | null>(null);
  /** «Generar release» con el texto que se quedó a medias (`false` si no hay). */
  const resumeRelease = useCallback((): boolean => {
    const draft = readReleaseDraft(data.currentUserId, data.project.id);
    if (draft) setRelease({ taskIds: draft.taskIds, preselected: draft.tasks.map((x) => x.taskId), draft });
    return !!draft;
  }, [data.currentUserId, data.project.id]);
  /** Columna del plan de trabajo que se quedó a medias (se abre sola al volver; pulsando su botón la abre ColumnView). */
  const [planColumnId, setPlanColumnId] = useState<string | null>(null);
  const planColumn = planColumnId && columns.find((c) => c.id === planColumnId);
  const [mobileColumn, setMobileColumn] = useState<string | null>(null);
  // Arrastrar archivos del escritorio sobre «Nueva tarea» abre el diálogo con ellos adjuntos.
  const [dropNew, setDropNew] = useState(false);
  const dropNewDepth = useRef(0);
  const [helpOpen, setHelpOpen] = useState(false);
  const [query, setQueryState] = useState("");
  const setQuery = (next: string) => {
    setQueryState(next);
    saveBoardSearch(data.currentUserId, data.project.id, next);
  };
  useEffect(() => {
    // Lo que ya se haya escrito mientras cargaba la página se queda.
    const frame = requestAnimationFrame(() => setQueryState((now) => now || readBoardSearch(data.currentUserId, data.project.id)));
    return () => cancelAnimationFrame(frame);
  }, [data.currentUserId, data.project.id]);
  const searchRef = useRef<HTMLInputElement>(null);
  const mobileSearchRef = useRef<HTMLInputElement>(null);
  const tabsEdgeRef = useCallback((el: HTMLDivElement | null) => scrollEdges(el), []);
  // Móvil: el buscador y los filtros se despliegan desde un icono (ver más abajo).
  const [mobileSearch, setMobileSearch] = useState(false);
  // Filtros rápidos: se recuerdan por persona y proyecto (localStorage; si no está disponible, solo dura la sesión).
  const [filters, setFilters] = useState<BoardFilters>(EMPTY_FILTERS);
  const filtersStorageKey = filtersKey(data.currentUserId, data.project.id);
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      try {
        setFilters(parseStoredFilters(window.localStorage.getItem(filtersStorageKey)));
      } catch {
        // Sin almacenamiento: se empieza sin filtros.
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [filtersStorageKey]);
  const changeFilters = (next: BoardFilters) => {
    setFilters(next);
    try {
      if (activeFilterCount(next) === 0) window.localStorage.removeItem(filtersStorageKey);
      else window.localStorage.setItem(filtersStorageKey, JSON.stringify(next));
    } catch {
      // Sin almacenamiento: el filtro vale igualmente en esta sesión.
    }
  };
  // Vista Tablero / Lista: la URL (?vista=lista) manda; si no hay, la última elegida en este proyecto (localStorage).
  const [view, setViewState] = useState<BoardView>(() => parseViewParam(searchParams.get("vista")) ?? "board");
  useEffect(() => {
    if (parseViewParam(searchParams.get("vista"))) return;
    const frame = requestAnimationFrame(() => {
      try {
        setViewState(parseStoredView(window.localStorage.getItem(viewStorageKey(data.project.id))));
      } catch {
        // Sin almacenamiento: tablero.
      }
    });
    return () => cancelAnimationFrame(frame);
    // Solo al abrir el proyecto.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data.project.id]);
  const changeView = (next: BoardView) => {
    setViewState(next);
    // La lista no enseña qué tarjetas están seleccionadas: se limpia la selección (y con ella la barra).
    if (next === "list" && stores.selection.get().size) stores.selection.set(new Set());
    try {
      window.localStorage.setItem(viewStorageKey(data.project.id), next);
    } catch {
      // Sin almacenamiento: vale en esta sesión.
    }
    // La dirección refleja la vista (se puede compartir); sin recargar la página.
    const url = new URL(window.location.href);
    if (next === "list") url.searchParams.set("vista", "lista");
    else url.searchParams.delete("vista");
    replaceUrlKeepingState(url);
  };
  const sc = useShortcut();
  const dragHandle = useMediaQuery(COARSE_QUERY);

  // Precarga de los diálogos cuando el navegador queda libre: abrirlos es instantáneo, también si luego se va la red. Si
  // la precarga falla (sin red), no pasa nada: se vuelven a pedir al abrirlos. Con «Ahorro de datos» no se precargan:
  // cada uno llega al abrirlo. El editor con barra (TipTap, unos 170 KB gz) solo para quien lo usa: con el editor
  // Markdown no se abre nunca.
  const richEditor = data.editorMode === "WYSIWYG";
  // El diálogo de la release solo se abre con una columna «Siguiente salto» («Generar release») o con releases hechas
  // («Release con selección», ver usesReleases): si no, no se precarga (llega al abrirlo si se crea la columna).
  const releasable = columns.some((c) => c.role === "NEXT_RELEASE") || Boolean(page.project.hasReleases);
  useEffect(() => {
    if (saveDataOn()) return;
    const idle = window.requestIdleCallback ?? ((cb: () => void) => window.setTimeout(cb, 1500));
    const cancel = window.cancelIdleCallback ?? window.clearTimeout;
    const id = idle(() => {
      const loads: (() => Promise<unknown>)[] = [loadTaskDialog, loadNewTaskDialog, loadArchivedDialog, loadBulkTaskDialog, loadImportTasksDialog];
      if (releasable) loads.push(loadReleaseDialog);
      if (richEditor) loads.push(() => import("@/components/ui/RichTextEditor"));
      for (const load of loads) load().catch(() => {});
    });
    return () => cancel(id);
  }, [richEditor, releasable]);

  // Borradores locales: si la página se cerró con una tarea abierta o a medio crear, se reabre.
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      // El de la tarea de la dirección o, sin ella, el último guardado de una tarea que siga en el tablero. Los demás se
      // recuperan al abrir su tarea.
      const edit = latestEditDraft(data.currentUserId, data.project.id, (id) => (!initialTaskId || initialTaskId === id) && data.tasks.some((t) => t.id === id));
      if (edit) {
        setEditDraft(edit);
        setOpenTaskId(edit.taskId);
      }
      const created = readDraft<NewTaskDraft>(newDraftKey(data.currentUserId, data.project.id));
      if (created) setNewTask({ draft: created });
      // Con una tarea que reabrir, la release, el plan y la lista esperan a la próxima vez que se abra «Generar release», «Generar
      // plan de trabajo» o «Varias tareas».
      else if (!edit && !initialTaskId && !resumeRelease()) {
        const plan = data.columns.find((c) => c.role === "AI_PLAN" && readPlanDraft(data.currentUserId, c.id));
        if (plan) setPlanColumnId(plan.id);
        else if (readBulkDraft(data.currentUserId, data.project.id)) openBulk();
      }
    });
    return () => cancelAnimationFrame(frame);
    // Solo al abrir el tablero.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Estado temporal durante el arrastre.
  const [dragItems, setDragItemsState] = useState<Items | null>(null);
  // Lo último puesto en `dragItems`, sin esperar al dibujo: con un movimiento rápido dnd-kit avisa de dos cambios de lista
  // seguidos antes de que el tablero se vuelva a dibujar, y con el estado del dibujo anterior el segundo se perdía (la
  // tarjeta se quedaba en la columna intermedia y, al soltar, iba allí). onDragOver y onDragEnd leen esto.
  const dragItemsNow = useRef<Items | null>(null);
  // La última lista del arrastre, también tras soltar: el aviso del lector de pantalla («Has soltado 3 tarjetas en …»)
  // se calcula después de onDragEnd, que ya ha vaciado dragItemsNow (sin esto decía la columna de origen).
  const lastDragItems = useRef<Items | null>(null);
  const setDragItems = useCallback((next: Items | null) => {
    dragItemsNow.current = next;
    if (next) lastDragItems.current = next;
    setDragItemsState(next);
  }, []);
  // Arrastre de una columna por su cabecera: cuál y sobre cuál está (para la marca del hueco).
  const [columnDrag, setColumnDrag] = useState<{ id: string; over: string | null } | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const dragOrigin = useRef<{ columnId: string; index: number } | null>(null);
  // Último cambio de lista de la tarjeta arrastrada (ver onDragOver: evita el vaivén entre dos listas).
  const lastContainerMove = useRef<{ from: string; to: string; at: number } | null>(null);
  // Contador de las copias provisionales (dropCopy).
  const pendingCopySeq = useRef(0);
  // Arrastre de una selección (groupDrag.ts): ids que se mueven juntos (null = solo la cogida) y cuántos son, para el
  // montón del overlay. `dragCount` es lo que dicen los avisos del lector de pantalla (llegan después de los manejadores,
  // también el de soltar, cuando el arrastre ya se ha limpiado): solo cambia al empezar y, con Ctrl, al soltar una copia.
  const dragGroup = useRef<string[] | null>(null);
  const [groupSize, setGroupSize] = useState(0);
  const dragCount = useRef(1);
  // Si el tablero se desmonta a medio arrastre, las tarjetas no deben quedar esperando a que termine (nearCards.ts).
  useEffect(() => () => draggingCard.set(null), []);
  // Al soltar una tarjeta en otra columna no se anima el overlay (se decide en onDragEnd, en el mismo render que lo retira).
  const [skipDropAnimation, setSkipDropAnimation] = useState(false);
  // Arrastre con ratón y Ctrl (o Alt/⌥) pulsada al soltar: se suelta una copia y la original se queda.
  // `mouseDrag`: solo con ratón (ni teclado ni táctil). Se sigue la tecla en vivo para el aviso «+ Duplicar».
  const mouseDrag = useRef(false);
  const duplicateRef = useRef(false);
  const [duplicating, setDuplicating] = useState(false);
  useEffect(() => {
    if (!activeId || !mouseDrag.current) return;
    const sync = (e: KeyboardEvent | PointerEvent) => {
      const on = e.ctrlKey || e.altKey;
      duplicateRef.current = on;
      setDuplicating(on);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Control" && e.key !== "Alt") return;
      // Alt suelta enfocaría la barra de menús en algunos navegadores.
      e.preventDefault();
      sync(e);
    };
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("keyup", onKey, true);
    // Captura: llega antes que el pointerup con el que dnd-kit termina el arrastre.
    window.addEventListener("pointermove", sync, true);
    window.addEventListener("pointerup", sync, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("keyup", onKey, true);
      window.removeEventListener("pointermove", sync, true);
      window.removeEventListener("pointerup", sync, true);
      setDuplicating(false);
    };
  }, [activeId]);

  // Columnas de lo último pintado, para quien las lee fuera de un dibujo (atajos de teclado, refresco de tarjetas sueltas).
  const columnsNow = useRef(columns);
  useLayoutEffect(() => {
    columnsNow.current = columns;
  });
  // Mutaciones en vuelo: mientras haya alguna no se sobrescribe el estado con datos del servidor.
  // Si llegan datos en ese momento, se marcan como pendientes y se vuelven a pedir al terminar.
  const pending = useRef(0);
  const staleRefresh = useRef(false);
  // Un refresco pedido antes de un cambio puede llegar después con el orden viejo (las tarjetas
  // «se reordenan solas» un momento): se anota cuándo se pidió el último y cuándo empezó el último cambio.
  const refreshAt = useRef(0);
  const mutationAt = useRef(0);
  // Para espaciar el refresco al enfocar la ventana (lib/focus-refresh.ts): cuándo se sincronizó el tablero por última vez y
  // estado del canal en vivo (abierto ahora; cortado desde la última sincronización, con avisos que pudieron perderse).
  const lastSyncAt = useRef(0); // se rellena al montar (efecto de datos)
  // `paused`: cerrado por tener la pestaña oculta (al volver a verse se reabre y su saludo decide si refrescar).
  // `heardAt`: último mensaje del servidor por el canal (el `ping` llega cada 25 s): sin él hace un minuto, el canal no está sano.
  // `checkedAt`: último `ping` (o saludo) cuya posición coincidía con la de la pestaña (0: ninguno o se perdió algo); con
  // él reciente, la recarga de respaldo y la de volver a la ventana pasan a ser de seguridad, cada hora (focus-refresh.ts).
  const channel = useRef({ open: false, gap: false, paused: false, heardAt: 0, checkedAt: 0 });
  // Refresco escalonado pendiente por un cambio de otra persona (ver foreignRefreshDelay): cualquier refresco lo cubre.
  const foreignTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Tarjetas sueltas que han cambiado otras personas (livePatch.ts): se piden solo esas en vez del tablero entero. Ids a la
  // espera, su espera al azar, si hay una petición en vuelo y las aplicadas desde la última recarga completa pedida, con
  // su versión (null: quitada): esa recarga puede llegar después con esas tarjetas en su estado anterior, y al llegar
  // conservan la del parche (withPatchedTasks). `run` se fija más abajo (lee lo último del tablero).
  const patchIds = useRef(new Set<string>());
  const patchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const patching = useRef(false);
  const patchedSince = useRef(new Map<string, BoardTask | null>());
  const livePatch = useRef({ run: () => {} });
  const doRefresh = useCallback(() => {
    if (foreignTimer.current) {
      clearTimeout(foreignTimer.current);
      foreignTimer.current = null;
    }
    // La recarga completa trae también las tarjetas sueltas que se iban a pedir.
    if (patchTimer.current) {
      clearTimeout(patchTimer.current);
      patchTimer.current = null;
    }
    patchIds.current.clear();
    // Lo aplicado hasta ahora ya viene en esta recarga.
    patchedSince.current.clear();
    refreshAt.current = performance.now();
    lastSyncAt.current = refreshAt.current;
    // Un refresco pedido con el canal abierto ya recoge todo lo anterior: el corte queda cubierto.
    if (channel.current.open) channel.current.gap = false;
    router.refresh();
  }, [router]);
  // Sin conexión no se pide la página: Next, si no la consigue, la sustituye por la de error del navegador y se pierde lo
  // escrito. Se comprueba antes que el servidor responde; si no, el refresco queda pendiente hasta que vuelva (lib/connection.ts).
  const refresh = useCallback(() => void safeRefresh(doRefresh, router), [doRefresh, router]);
  // Deshacer (en la cabecera, fuera del tablero) recarga por aquí (undo-context.ts).
  useEffect(() => setBoardRefresh(data.project.id, refresh), [data.project.id, refresh]);
  // «Hoy» (data.today: plazos, «vence hoy», filtros por fecha) cambia a medianoche aunque el tablero siga abierto; sin
  // estado, así que no vuelve a dibujar DndContext hasta que llegan los datos nuevos (useMidnightRefresh).
  useMidnightRefresh(data.today, refresh);
  const flushStale = useCallback(() => {
    if (staleRefresh.current && pending.current === 0) {
      staleRefresh.current = false;
      refresh();
      return;
    }
    // Tarjetas sueltas que esperaban a que terminase una acción propia o un arrastre.
    if (patchIds.current.size && pending.current === 0) livePatch.current.run();
  }, [refresh]);
  // Avisos del servidor (SSE) pendientes de decidir y ids de cambios propios (los que devolvieron mis acciones):
  // el aviso de un cambio propio no refresca (el tablero ya aplicó el resultado) ni se reenvía a la página (los
  // comentarios abiertos ya muestran el suyo); cualquier otro, sí. Los de otras personas se reenvían al llegar
  // (announceOnArrival) y aquí solo esperan para refrescar el tablero.
  const incoming = useRef<IncomingChange[]>([]);
  // Proyecto cuyos avisos quedaron en `incoming` sin decidir al cerrarse el canal (pestaña oculta en los 200 ms de espera):
  // el saludo al reabrir los decide si sigue siendo el mismo proyecto; si no, se descartan.
  const undrainedFor = useRef<string | null>(null);
  const ownChanges = useRef(new Set<string>());
  const jitterMs = data.liveRefreshJitterMs ?? DEFAULT_LIVE_REFRESH_JITTER_MS;
  const drainIncoming = useCallback(() => {
    if (pending.current > 0 || !incoming.current.length) return;
    const open = uncoveredChanges(incoming.current, refreshAt.current);
    const delay = foreignRefreshDelay(open, ownChanges.current, jitterMs);
    const patchDelay = foreignRefreshDelay(open, ownChanges.current, Math.min(jitterMs, PATCH_JITTER_MAX_MS));
    const { announce, refresh: stale, changes } = settleIncoming(incoming.current, ownChanges.current, refreshAt.current);
    incoming.current = [];
    for (const change of announce) announceRemoteChange(change);
    if (!stale) return;
    // Cambios de unas pocas tarjetas (crear, editar, mover, archivar, borrar…): se piden solo esas. Si ya hay una recarga
    // completa en espera, ella las trae.
    const plan = liveUpdatePlan(changes);
    if (!plan.full && !foreignTimer.current) {
      for (const id of plan.ids) patchIds.current.add(id);
      if (patchIds.current.size <= LIVE_PATCH_MAX) {
        if (patchDelay <= 0) livePatch.current.run();
        else if (!patchTimer.current) {
          patchTimer.current = setTimeout(() => {
            patchTimer.current = null;
            livePatch.current.run();
          }, patchDelay);
        }
        return;
      }
    }
    if (!plan.full && foreignTimer.current) return;
    // Recarga completa (ahora o tras la espera): trae también las tarjetas sueltas que se iban a pedir.
    patchIds.current.clear();
    if (patchTimer.current) {
      clearTimeout(patchTimer.current);
      patchTimer.current = null;
    }
    if (delay <= 0) return refresh();
    // Cambio de otra persona: todas las pestañas del proyecto lo reciben a la vez; cada una refresca tras una espera al
    // azar para no pedir todas el tablero en el mismo instante. Los avisos que lleguen mientras tanto van en ese refresco.
    if (foreignTimer.current) return;
    foreignTimer.current = setTimeout(() => {
      foreignTimer.current = null;
      // Con acciones propias en vuelo, se refresca cuando terminen (flushStale), como cualquier dato que pueda ser anterior.
      if (pending.current > 0) staleRefresh.current = true;
      else refresh();
    }, delay);
  }, [refresh, jitterMs]);
  useEffect(() => () => {
    if (foreignTimer.current) clearTimeout(foreignTimer.current);
    if (patchTimer.current) clearTimeout(patchTimer.current);
  }, []);
  // Contador de operaciones en curso (evita refrescos intermedios). Sin capturar errores: lo usan las subidas, que informan por excepción.
  const trackRaw = useCallback(async <T,>(p: Promise<T>): Promise<T> => {
    mutationAt.current = performance.now();
    pending.current++;
    try {
      const res = await p;
      // Ha respondido el servidor: si se daba la conexión por perdida, ha vuelto.
      reportReachable();
      // Acción con cambio publicado: se anota su id para no refrescar con su propio aviso.
      const cid = res && typeof res === "object" && "cid" in res ? (res as { cid?: unknown }).cid : null;
      if (typeof cid === "string") {
        ownChanges.current.add(cid);
        // Acotado: los ids que nunca llegan por el canal (sin conexión) no se acumulan.
        if (ownChanges.current.size > 200) ownChanges.current.delete(ownChanges.current.values().next().value as string);
      }
      return res;
    } finally {
      pending.current--;
      flushStale();
      drainIncoming();
    }
  }, [flushStale, drainIncoming]);
  // Para server actions: si lanzan (sin red, acción inexistente tras un despliegue) se avisa, se refresca
  // desde el servidor para deshacer lo optimista y se devuelve un fallo como el de cualquier acción.
  // Si no llegó al servidor (sin red o caído), no se refresca: «Sin conexión: no se ha guardado», quien llamó deshace lo
  // optimista (como con cualquier fallo) y lo escrito se queda donde estaba; al volver la conexión se refresca.
  const track = useCallback(async <T,>(p: Promise<T>): Promise<T> => {
    try {
      return await trackRaw(p);
    } catch (e) {
      const error = actionThrowMessage(e, t);
      toast(error, "error");
      // Un refresco ya pedido antes del cambio podría traer datos viejos: se fuerza uno nuevo.
      mutationAt.current = 0;
      if (isNetworkError(e)) {
        reportOffline();
        refreshWhenOnline(doRefresh, router);
      } else refresh();
      return { ok: false, error } as T;
    }
  }, [trackRaw, toast, t, refresh, doRefresh, router]);

  const settle = useCallback(async () => {
    // Un guardado empezado al perder el foco (clic en un botón) puede no haber arrancado aún: un turno de espera.
    await new Promise((r) => setTimeout(r, 0));
    for (let i = 0; i < 200 && pending.current > 0; i++) await new Promise((r) => setTimeout(r, 50));
  }, []);

  const patchTask = useCallback((id: string, patch: Partial<BoardTask> | ((t: BoardTask) => Partial<BoardTask>)) => {
    setTasks((prev) => {
      let changed = false;
      const next = prev.map((t) => {
        if (t.id !== id) return t;
        const values = typeof patch === "function" ? patch(t) : patch;
        if (Object.entries(values).every(([k, v]) => t[k as keyof BoardTask] === v)) return t;
        changed = true;
        return { ...t, ...values };
      });
      return changed ? next : prev;
    });
  }, [setTasks]);

  const upsertTask = useCallback(
    (task: BoardTask) => setTasks((prev) => (prev.some((t) => t.id === task.id) ? prev.map((t) => (t.id === task.id ? task : t)) : [...prev, task])),
    [setTasks],
  );

  // Último aviso visto del canal (lo numera el servidor): al reabrirlo se sabe si se perdió alguno mientras estuvo cerrado.
  const liveCursor = useRef<LiveCursor | null>(data.live ?? null);
  // Últimos borrados y archivados que han llegado por el canal: quién borró o archivó la tarea abierta (ver TaskDialog).
  const removals = useRef(new Map<string, Removal & { at: number }>());
  /** Aviso de que la tarea abierta ya no está: quién la borró o archivó, si llegó por el canal; si no, uno genérico. */
  const goneMessage = (taskId: string): string => {
    const bulk = removals.current.get("*");
    const r = removals.current.get(taskId) ?? (bulk && performance.now() - bulk.at < 60_000 ? bulk : undefined);
    if (!r) return t("Esta tarea ya no está en el tablero: la han borrado o archivado");
    const deleted = r.kind === "deleted";
    if (r.userId === data.currentUserId) return deleted ? t("Has borrado esta tarea desde otra pestaña") : t("Has archivado esta tarea desde otra pestaña");
    const name = data.users.find((u) => u.id === r.userId)?.name;
    if (name) return deleted ? t("{name} ha borrado esta tarea", { name }) : t("{name} ha archivado esta tarea", { name });
    return deleted ? t("Han borrado esta tarea") : t("Han archivado esta tarea");
  };
  // Sincroniza con el servidor cuando llegan datos nuevos (router.refresh).
  useEffect(() => {
    lastSyncAt.current = performance.now();
    // Las tarjetas sueltas aplicadas después de pedir estos datos conservan la versión del parche; si no casan con ellos
    // (columna quitada o renumerada), null y se piden otra vez.
    const serverTasks = withPatchedTasks(data.tasks, patchedSince.current, new Set(data.columns.map((c) => c.id)));
    // A medio arrastre (de una tarjeta o de la cabecera de una columna) se espera a soltar (cancelDrag llama a flushStale):
    // antes, con una cabecera, las columnas saltaban bajo el puntero y, si la arrastrada desaparecía, soltar no hacía nada.
    const dragging = !!activeId || !!columnDrag;
    if (pending.current > 0 || dragging || mutationAt.current > refreshAt.current || !serverTasks) {
      // Datos que pueden ser anteriores a un cambio propio: se piden otra vez cuando no quede ninguno en vuelo.
      staleRefresh.current = true;
      if (!dragging) flushStale();
      return;
    }
    const openId = openTaskRef.current;
    const before = openId ? stores.tasks.get().find((x) => x.id === openId) : undefined;
    if (before && !serverTasks.some((x) => x.id === openId)) setGoneTask({ task: before, message: goneMessage(openId!) });
    setColumns(data.columns);
    setTasks((prev) => mergeTasks(prev, serverTasks));
    setLabels(data.labels);
    liveCursor.current = advanceCursor(liveCursor.current, data.live);
    // Quita de la selección múltiple lo que ya no existe (borrado o archivado desde otra pestaña).
    const present = new Set(serverTasks.map((t) => t.id));
    const sel = stores.selection.get();
    if (sel.size && [...sel].some((id) => !present.has(id))) stores.selection.set(new Set([...sel].filter((id) => present.has(id))));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  // Pide las tarjetas sueltas a la espera (patchIds) y las aplica al tablero sin recargarlo (applyTaskPatch). Con acciones
  // propias en vuelo o a medio arrastre se espera: lo reanudan flushStale (al terminar la acción) y cancelDrag. Si algo no
  // cuadra (columna desconocida, posiciones repetidas, servidor reiniciado, error), recarga el tablero entero.
  useLayoutEffect(() => {
    livePatch.current.run = () => {
      if (patching.current || patchTimer.current || !patchIds.current.size) return;
      if (pending.current > 0 || draggingCard.get() !== null) return;
      const ids = patchRequestIds(stores.tasks.get(), patchIds.current);
      patchIds.current.clear();
      if (!ids.length) return;
      if (ids.length > LIVE_PATCH_MAX) return refresh();
      patching.current = true;
      const startedAt = performance.now();
      const cursor = liveCursor.current;
      // Con tiempo máximo: una petición colgada dejaría «patching» a true y la pestaña sin ver los cambios de los demás (el
      // catch recarga el tablero entero).
      fetch(liveTasksUrl(data.project.id, ids), { cache: "no-store", signal: AbortSignal.timeout(15_000) })
        .then(async (res) => {
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          return (await res.json()) as { boot?: unknown; tasks?: unknown };
        })
        .then((body) => {
          reportReachable();
          // Una recarga completa pedida después ya trae estas tarjetas.
          if (refreshAt.current > startedAt) return;
          // Un cambio propio empezado entretanto (o un arrastre): lo leído puede ser anterior; se vuelven a pedir después.
          if (pending.current > 0 || mutationAt.current > startedAt || draggingCard.get() !== null) {
            for (const id of ids) patchIds.current.add(id);
            return;
          }
          if (!Array.isArray(body.tasks) || (cursor && body.boot !== cursor.boot)) return refresh();
          const before = stores.tasks.get();
          const received = (body.tasks as BoardTaskWire[]).map(unpackBoardTask);
          const result = applyTaskPatch(before, ids, received, new Set(columnsNow.current.map((c) => c.id)));
          if (!result) return refresh();
          // Para la recarga completa que pueda estar en camino (efecto de datos): estas tarjetas, tal como han llegado.
          const got = new Map(received.map((x) => [x.id, x]));
          for (const id of ids) patchedSince.current.set(id, got.get(id) ?? null);
          if (result.tasks === before) return;
          // Como con la recarga completa: la tarea abierta que desaparece avisa (antes de quitarla) y sale de la selección.
          const openId = openTaskRef.current;
          const open = openId && result.removed.includes(openId) ? before.find((x) => x.id === openId) : undefined;
          if (open) setGoneTask({ task: open, message: goneMessage(open.id) });
          setTasks(result.tasks);
          const sel = stores.selection.get();
          if (sel.size && result.removed.some((id) => sel.has(id))) {
            const gone = new Set(result.removed);
            stores.selection.set(new Set([...sel].filter((id) => !gone.has(id))));
          }
        })
        .catch((err) => {
          // Sin red: hay que decirlo antes de refrescar. El aviso en vivo que lo ha pedido acaba de llegar y daba el servidor
          // por bueno: la recarga acababa en la página de error del navegador (connection.ts).
          if (isNetworkError(err)) reportOffline();
          // Ha contestado con un fallo (la base de datos, por ejemplo): se pregunta si está bien antes de pedir la página entera.
          else doubtServer();
          refresh();
        })
        .finally(() => {
          patching.current = false;
          // Lo que llegó mientras tanto (o lo devuelto a la cola): otra vuelta en cuanto se pueda.
          if (patchIds.current.size) setTimeout(() => livePatch.current.run(), 0);
        });
    };
  });

  // Vuelve a abrir el canal en vivo cuando el navegador lo da por cerrado (ver el manejador de «error»).
  const [sseEpoch, setSseEpoch] = useState(0);
  const visible = usePageVisible();
  /** Ya se ha dicho que hay demasiados tableros abiertos (hasta que el canal vuelva a abrirse). */
  const busyToldRef = useRef(false);
  const checkAccess = useLostAccess(data.project.id, refresh);
  // Raíz del tablero: lleva data-live="open" mientras el canal en vivo está abierto (las pruebas en navegador lo esperan
  // en vez de una pausa fija). Se pone a mano, sin estado, para no volver a pintar el tablero en cada reconexión.
  const rootRef = useRef<HTMLDivElement>(null);
  // Cambios de otras pestañas y personas casi al momento: el servidor avisa (Server-Sent Events) y
  // se refresca (lo de otras personas, tras una espera al azar: drainIncoming). Se agrupan los avisos seguidos; si la
  // conexión cae, EventSource reconecta solo. Con la pestaña oculta el canal se cierra (usePageVisible) y, al volver, se
  // abre otra vez: el primer mensaje del servidor dice si hubo cambios mientras tanto y, si los hubo, se refresca.
  useEffect(() => {
    if (typeof EventSource === "undefined") return;
    const live = channel.current;
    if (!visible) {
      live.paused = true;
      return;
    }
    let timer: ReturnType<typeof setTimeout> | null = null;
    const root = rootRef.current;
    const source = new EventSource(`/api/projects/${data.project.id}/events`);
    // Cada mensaje del canal dice además que el servidor responde (reportServerHeard): el refresco que provoca un aviso no
    // vuelve a preguntárselo a /api/health.
    const heard = () => {
      live.heardAt = performance.now();
      reportServerHeard();
    };
    source.addEventListener("open", () => {
      live.open = true;
      heard();
      root?.setAttribute("data-live", "open");
    });
    // Evento periódico del servidor: el canal está sano (la recarga de respaldo se espacia: ver más abajo). Trae además la
    // posición del proyecto (`{ at, boot, seq }`): si es posterior a la de la pestaña, se perdió algún aviso y se recarga
    // (como al reabrir); si coincide, la pestaña está al día. Un servidor anterior solo manda la hora: no se sabe (null) y
    // mandan los plazos de antes.
    source.addEventListener("ping", (e) => {
      heard();
      const missed = missedByPing(liveCursor, (e as MessageEvent<string>).data);
      if (missed === null) return;
      live.checkedAt = missed ? 0 : performance.now();
      if (missed) {
        refresh();
        announceMissedChanges();
      }
    });
    // Quién está en el tablero y quién tiene abierta cada tarea: estado completo al conectar y después cada cambio.
    source.addEventListener("presence", (e) => {
      heard();
      try {
        const p = JSON.parse((e as MessageEvent<string>).data) as { users?: { id: string; name: string }[]; viewers?: Record<string, { id: string; name: string }[]> };
        const viewers: Record<string, { id: string; name: string }[]> = {};
        for (const [taskId, list] of Object.entries(p.viewers ?? {})) {
          const others = list.filter((u) => u.id !== data.currentUserId);
          if (others.length) viewers[taskId] = others;
        }
        setLiveProject(data.project.id);
        setLivePresence(data.project.id, p.users ?? [], viewers);
      } catch {
        // Ilegible: se mantiene lo último conocido.
      }
    });
    // EventSource reconecta solo, pero lo ocurrido mientras estuvo cortado no llega por el canal. Si el servidor respondió
    // con un error (p. ej. 503 mientras se apaga en un despliegue), el navegador da el canal por cerrado y no reintenta:
    // se vuelve a abrir al cabo de unos segundos.
    let retry: ReturnType<typeof setTimeout> | null = null;
    const lost = () => {
      live.open = false;
      live.checkedAt = 0;
      root?.removeAttribute("data-live");
      live.gap = true;
      // Sin canal, la presencia vuelve a preguntarse cada pocos segundos (Presence.tsx, TaskViewers.tsx).
      setLiveStream(null);
      setLiveProject(null);
      // Sin canal, el respaldo (al volver a la ventana, cada 2 minutos) vuelve a decidir los refrescos.
      live.paused = false;
    };
    const reopenIn = (ms: number) => {
      retry ??= setTimeout(() => setSseEpoch((n) => n + 1), ms);
    };
    source.addEventListener("error", () => {
      const wasOpen = live.open;
      const rejected = source.readyState === EventSource.CLOSED;
      lost();
      if (rejected) reopenIn(5000);
      // El servidor corta el canal al momento a quien pierde el acceso, y luego lo rechaza (404): puede ser eso.
      if (wasOpen || rejected) checkAccess();
    });
    // La persona ya tiene el máximo de tableros en vivo (10, contando todos sus dispositivos): se dice una vez y se vuelve
    // a probar cada minuto, por si cierra alguno.
    source.addEventListener("busy", () => {
      heard();
      source.close();
      lost();
      reopenIn(60_000);
      if (busyToldRef.current) return;
      busyToldRef.current = true;
      toast(t("Tienes demasiados tableros abiertos a la vez: en esta ventana los cambios de otras personas tardarán hasta 2 minutos en verse. Cierra alguno y volverá a ir al momento."));
    });
    // Saludo del servidor al conectar (también al reconectar solo): si se perdió algún aviso, se refresca.
    source.addEventListener("hello", (e) => {
      heard();
      busyToldRef.current = false;
      const raw = (e as MessageEvent<string>).data;
      try {
        const stream = (JSON.parse(raw) as { stream?: unknown }).stream;
        setLiveStream(typeof stream === "string" ? stream : null);
      } catch {
        setLiveStream(null);
      }
      const missed = missedWhileClosed(liveCursor, raw);
      live.paused = false;
      const undrained = undrainedFor.current;
      undrainedFor.current = null;
      if (missed) {
        refresh();
        announceMissedChanges();
      } else live.gap = false;
      live.checkedAt = !missed && liveCursor.current ? performance.now() : 0;
      if (undrained !== null && undrained !== data.project.id) incoming.current = [];
      else if (undrained !== null && !missed) drainIncoming();
    });
    // Un aviso que ha llegado (o se ha retirado) sin que cambie el tablero: solo el contador de «Avisos».
    source.addEventListener("unread", (e) => {
      try {
        announceUnreadCount((JSON.parse((e as MessageEvent<string>).data) as { count: number }).count);
      } catch {
        // Ilegible: el contador se pone al día con la siguiente recarga.
      }
    });
    source.addEventListener("change", (e) => {
      heard();
      let cid: string | null = null;
      let change: unknown = null;
      try {
        const parsed = JSON.parse((e as MessageEvent<string>).data) as { cid?: unknown; seq?: unknown };
        if (typeof parsed.cid === "string") cid = parsed.cid;
        change = parsed;
        const cursor = liveCursor.current;
        if (typeof parsed.seq === "number" && cursor && parsed.seq > cursor.seq) liveCursor.current = { boot: cursor.boot, seq: parsed.seq };
      } catch {
        // Aviso ilegible: se trata como ajeno y se refresca.
      }
      const removal = removalOf(change);
      if (removal) {
        removals.current.set(removal.taskId ?? "*", { ...removal, at: performance.now() });
        if (removals.current.size > 100) removals.current.delete(removals.current.keys().next().value as string);
      }
      // Lo de otra persona se reenvía a la página ya, aunque haya acciones propias en vuelo (una subida larga); lo propio,
      // al decidir (drainIncoming), cuando ya se sabe si es de una acción de esta pestaña.
      const announced = announceOnArrival(change, data.currentUserId);
      if (announced) announceRemoteChange(change);
      incoming.current.push({ cid, change, announced, at: performance.now() });
      if (timer) clearTimeout(timer);
      // Con acciones en vuelo se decide al terminar la última (trackRaw), cuando ya se conocen sus ids.
      timer = setTimeout(() => {
        timer = null;
        drainIncoming();
      }, 200);
    });
    return () => {
      if (timer) {
        clearTimeout(timer);
        undrainedFor.current = data.project.id;
      }
      if (retry) clearTimeout(retry);
      source.close();
      live.open = false;
      live.checkedAt = 0;
      setLiveStream(null);
      setLiveProject(null);
      root?.removeAttribute("data-live");
      // Lo que llegue mientras está cerrado no se ve: al reabrir decide el saludo del servidor (o, sin él, el respaldo).
      live.gap = true;
    };
  }, [data.project.id, data.currentUserId, drainIncoming, refresh, checkAccess, sseEpoch, visible, toast, t]);

  // Refresco ligero de respaldo (por si el canal de avisos no llega) y al volver a la ventana. Con el canal sano (su `ping`
  // llegó hace menos de un minuto) la recarga periódica es cada 15 minutos; sin él, cada 2; sano y al día (la posición del
  // último `ping` coincidía), solo una de seguridad cada hora. Al volver no se recarga cada vez: se espacia según el estado
  // del canal en vivo. Reglas en lib/focus-refresh.ts.
  useEffect(() => {
    const idle = () => document.visibilityState === "visible" && pending.current === 0 && !document.querySelector("[role=dialog]");
    const healthy = () => channelHealthy({ open: channel.current.open, sinceMessageMs: performance.now() - channel.current.heardAt });
    const upToDate = () => channel.current.checkedAt > 0 && cursorChecked({ sinceCheckMs: performance.now() - channel.current.checkedAt });
    const tick = () => {
      // Canal abierto pero mudo (un proxy que no deja pasar nada): no da error, así que la presencia se quedaba congelada.
      // Se da por caído: vuelven los sondeos de la presencia y se abre otro canal.
      if (channelStalled({ open: channel.current.open, sinceMessageMs: performance.now() - channel.current.heardAt })) {
        channel.current.open = false;
        channel.current.gap = true;
        setLiveStream(null);
        setLiveProject(null);
        setSseEpoch((n) => n + 1);
      }
      if (idle() && backupRefreshDue({ sinceSyncMs: performance.now() - lastSyncAt.current, healthy: healthy(), upToDate: upToDate() })) refresh();
    };
    const onFocus = () => {
      if (!idle()) return;
      const { gap, paused } = channel.current;
      // Canal cerrado por tener la pestaña oculta y reabriéndose: decide su saludo (no se refresca dos veces).
      if (paused && typeof EventSource !== "undefined") return;
      if (shouldRefreshOnFocus({ sinceSyncMs: performance.now() - lastSyncAt.current, channelOpen: healthy(), channelGap: gap, upToDate: upToDate() })) refresh();
    };
    const timer = setInterval(tick, BACKUP_CHECK_MS);
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onFocus);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onFocus);
    };
  }, [refresh]);

  const baseItems = useStableItems(useMemo(() => groupItems(columns, tasks), [columns, tasks]));
  // Las mismas listas, de lo último guardado (el store), como getTask: los atajos de teclado leen las dos a la vez, y una
  // lista del último dibujo (que les llega en un efecto) podía no tener aún el movimiento anterior si se pulsan dos
  // seguidos antes de que el tablero se vuelva a dibujar (columnsNow, más arriba).
  const itemsNow = useCallback(() => groupItems(columnsNow.current, stores.tasks.get()), [stores]);
  // Turnos de los movimientos (moveTurns.ts): la respuesta de uno no pisa lo que ya ha pintado otro posterior.
  const [moveTurns] = useState(createMoveTurns);
  // Filtro del buscador: por título, tipo, responsable y etiquetas (todas las palabras deben aparecer).
  // Diferido: el campo responde al momento y el tablero se vuelve a filtrar sin bloquear (al limpiar el filtro con Escape
  // reaparecen cientos de tarjetas de golpe).
  const filterQuery = useDeferredValue(query);
  const terms = useMemo(() => searchTerms(filterQuery), [filterQuery]);
  // Campos opcionales: prioridad y cliente filtran (y se buscan) solo si el proyecto los tiene activados.
  const priorityEnabled = data.project.taskFields.includes("priority");
  const clientEnabled = data.project.taskFields.includes("client");
  // Los datos del servidor llegan como objetos nuevos en cada refresco aunque no cambien: estables, para no invalidar el
  // contexto (más abajo) ni el texto de búsqueda ya calculado de cada tarea.
  const users = useStableValue(data.users);
  const kinds = useStableValue(data.kinds);
  // Nombres con los que se busca (tipo, responsable, etiquetas): el texto normalizado de cada tarea se calcula una vez por
  // versión de la tarea y juego de nombres (taskSearchText), no en cada pulsación.
  const searchNames = useMemo<SearchNames>(
    () => ({ kindName: new Map(kinds.map((k) => [k.id, k.name])), userName: new Map(users.map((u) => [u.id, u.name])), labelName: new Map(labels.map((l) => [l.id, l.name])), clientEnabled }),
    [kinds, users, labels, clientEnabled],
  );
  const clientOptions = useMemo(
    () => (clientEnabled ? boardClients(tasks) : []),
    [clientEnabled, tasks],
  );
  // Filtros rápidos sin lo que ya no existe (etiqueta borrada, persona que dejó el proyecto…).
  const activeFilters = useMemo(
    () => sanitizeFilters(filters, {
      labels: new Set(labels.map((l) => l.id)), kinds: new Set(kinds.map((k) => k.id)), users: new Set(users.map((u) => u.id)),
      priorities: new Set(priorityEnabled ? TASK_PRIORITIES : []), clients: new Set(clientOptions),
    }),
    [filters, labels, kinds, users, priorityEnabled, clientOptions],
  );
  const filterCount = activeFilterCount(activeFilters);
  const filtering = terms.length > 0 || filterCount > 0;
  /** ¿Pasa la tarea el buscador y los filtros? La misma regla para lo que se ve y para «oculta por el filtro». */
  const matches = useMemo(() => {
    const ctx = { currentUserId: data.currentUserId, today: data.today, doneColumnIds: new Set(columns.filter((c) => c.isDone).map((c) => c.id)) };
    return (task: BoardTask) => {
      if (terms.length) {
        const text = taskSearchText(task, searchNames);
        if (!terms.every((w) => text.includes(w))) return false;
      }
      return taskMatchesFilters(task, activeFilters, ctx);
    };
  }, [terms, searchNames, data.currentUserId, data.today, columns, activeFilters]);
  const matchingIds = useMemo(() => (filtering ? new Set(tasks.filter(matches).map((x) => x.id)) : null), [filtering, tasks, matches]);
  // `dragItems` lleva siempre las listas COMPLETAS (también con filtro): al soltar, los vecinos que se
  // envían al servidor son los reales, de modo que las tarjetas ocultas conservan su orden relativo.
  const items = useStableItems(useMemo(() => {
    const all = dragItems ?? baseItems;
    if (!matchingIds) return all;
    return Object.fromEntries(Object.entries(all).map(([col, ids]) => [col, ids.filter((id) => matchingIds.has(id))])) as Items;
  }, [dragItems, baseItems, matchingIds]));
  const shownCount = matchingIds ? matchingIds.size : tasks.length;
  // Al filtrar se deseleccionan las tarjetas que quedan ocultas (las acciones masivas no deben tocar lo que no se ve).
  useEffect(() => {
    if (!matchingIds) return;
    const sel = stores.selection.get();
    if (sel.size && [...sel].some((id) => !matchingIds.has(id))) stores.selection.set(new Set([...sel].filter((id) => matchingIds.has(id))));
  }, [matchingIds, stores]);
  // Tareas evergreen por columna: fuera de la lista ordenable, se muestran en el pie de su columna (la de la release o una de plan para IA).
  const evergreenByColumn = useMemo(() => {
    const map: Record<string, string[]> = {};
    for (const t of [...tasks].sort(compareTaskOrder)) if (t.evergreen) (map[t.columnId] ??= []).push(t.id);
    return map;
  }, [tasks]);
  // Estables (mismas listas si no cambian): el tablero memorizado (dndBoard) no se vuelve a dibujar en cada pulsación.
  const shownEvergreen = useStableItems(useMemo(
    () => (matchingIds ? Object.fromEntries(Object.entries(evergreenByColumn).map(([c, ids]) => [c, ids.filter((id) => matchingIds.has(id))])) : evergreenByColumn),
    [evergreenByColumn, matchingIds],
  ));
  const taskById = tasksById(tasks);
  const sortedColumns = useMemo(() => [...columns].sort((a, b) => a.position - b.position), [columns]);
  /** Tarjetas no archivadas de la columna (sin filtrar, con las fijas): la cifra que se compara con su límite. */
  const columnCardCount = (columnId: string) => (baseItems[columnId]?.length ?? 0) + (evergreenByColumn[columnId]?.length ?? 0);
  const nextReleaseColumn = sortedColumns.find((c) => c.role === "NEXT_RELEASE");
  // Sin columna «Siguiente salto» ni releases hechas, «Release con selección» y «Releases» del menú no pintan nada.
  const usesReleases = Boolean(nextReleaseColumn) || Boolean(page.project.hasReleases);
  useEffect(() => {
    setReleaseNav(page.project.id, usesReleases);
  }, [page.project.id, usesReleases]);
  // Sin columna elegida (al abrir el tablero), la primera con tarjetas: la misma en el servidor y en el navegador. La última
  // vista en este proyecto se recupera al montar (ver «Columna visible en móvil»).
  const activeMobileColumn = sortedColumns.find((c) => c.id === mobileColumn)?.id
    ?? sortedColumns.find((c) => (baseItems[c.id]?.length ?? 0) + (evergreenByColumn[c.id]?.length ?? 0) > 0)?.id
    ?? sortedColumns[0]?.id;

  // Pegar una imagen en el tablero (sin diálogo abierto) crea una tarea con ella. Pegar EXACTAMENTE una tarea o varias en
  // JSON (con su marcador «pizarro.task» / «pizarro.tasks», sin nada alrededor) abre «Importar tareas» con el texto.
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      if (pasteClaimed(e) || document.querySelector("[role=dialog]") || isTextTarget(e.target)) return;
      // Una sola lectura (síncrona) de los archivos del pegado; una imagen que llega vacía se pide otra vez al portapapeles.
      const files = pastedFiles(e).filter(isImageFile);
      if (files.length) {
        claimPaste(e);
        void recoverEmptyImages(files).then((list) => setNewTask({ files: list }));
        return;
      }
      const text = e.clipboardData?.getData("text/plain") ?? "";
      if (text && strictJsonFormat(text)) {
        claimPaste(e);
        e.preventDefault();
        setImporting({ text });
      }
    };
    document.addEventListener("paste", onPaste);
    return () => document.removeEventListener("paste", onPaste);
  }, []);

  const getTask = useCallback((id: string) => tasksById(stores.tasks.get()).get(id), [stores]);
  // Móvil: tras crear una tarea se salta a su columna (puede no ser la visible) y la tarjeta se centra con un destello.
  const showColumnRef = useRef<(columnId: string) => void>(() => {});
  // ¿Oculta el buscador o el filtro activo a esta tarea? Lee lo último dibujado (se usa en manejadores, no al dibujar).
  const hiddenByFilterRef = useRef<(task: BoardTask) => boolean>(() => false);
  useLayoutEffect(() => {
    hiddenByFilterRef.current = (task) => filtering && !matches(task);
  });
  const hiddenByFilter = useCallback((task: BoardTask) => hiddenByFilterRef.current(task), []);
  // Escritorio: sin cambiar de columna; solo se acerca la tarjeta con el menor desplazamiento («nearest»: si ya se ve, no
  // se mueve nada) y lleva el mismo destello.
  const revealTask = useCallback((id: string) => {
    const mobile = window.matchMedia("(max-width: 767px)").matches;
    const task = getTask(id);
    if (!task) return;
    // Una tarea que el filtro oculta no tiene tarjeta a la que llevar la vista.
    if (hiddenByFilterRef.current(task)) return;
    const start = performance.now();
    // Primero se espera a que el diálogo se cierre y retire su entrada del historial (useBackToClose): si la
    // pestaña se cambiara antes, ese «atrás» se llevaría la entrada de la columna y volvería a la anterior.
    const whenClosed = () => {
      const modalEntry = ((window.history.state ?? {}) as { pzModals?: string[] }).pzModals?.length;
      if ((modalEntry || document.querySelector("[role=dialog]")) && performance.now() - start < 1500) {
        requestAnimationFrame(whenClosed);
        return;
      }
      if (mobile) showColumnRef.current(task.columnId);
      requestAnimationFrame(reveal);
    };
    let frames = 0;
    const reveal = () => {
      const card = document.querySelector<HTMLElement>(`[data-task-card="${CSS.escape(id)}"]`);
      // Hasta que la columna se pinte la tarjeta no está o está oculta.
      if (!card || card.offsetParent === null) {
        if (++frames < 60) requestAnimationFrame(reveal);
        return;
      }
      const smooth = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      card.scrollIntoView({ block: mobile ? "center" : "nearest", inline: "nearest", behavior: smooth ? "smooth" : "auto" });
      delete card.dataset.flash;
      void card.offsetWidth; // reinicia la animación si ya estaba
      card.dataset.flash = "";
      // Al terminar la animación (o, si se interrumpe, al rato) se quita la marca.
      const clear = () => delete card.dataset.flash;
      card.addEventListener("animationend", clear, { once: true });
      window.setTimeout(clear, 3000);
    };
    requestAnimationFrame(whenClosed);
  }, [getTask]);
  const confirmLeaveReview = useReviewGuard(data.project.id, sortedColumns, getTask);

  // Deshace un cambio masivo fallido tocando solo esas tareas (por id): no pisa lo que haya llegado mientras tanto
  // (refrescos por SSE, ediciones desde un diálogo). Las que ya no estén se vuelven a añadir.
  const restoreTasks = (before: Map<string, BoardTask>) =>
    setTasks((prev) => {
      const seen = new Set<string>();
      const next = prev.map((t) => {
        const old = before.get(t.id);
        if (!old) return t;
        seen.add(t.id);
        return old;
      });
      for (const [id, old] of before) if (!seen.has(id)) next.push(old);
      return next;
    });

  /**
   * Tras entrar tarjetas en una columna «Asignación a persona»: «Asignada a X · vence el …» con «Deshacer» (assignNotice.ts).
   * `moved`: cuántas se movieron, si eran varias (el aviso lo dice cuando no todas cambian de responsable o de fecha).
   */
  const assignedNotice = (assigned: readonly { id: string; assigneeId: string; dueDate: string | null }[], undoId: string | undefined, moved?: number) =>
    showAssignedNotice(assigned, undoId, { users: data.users, today: data.today, locale, t, toast, confirm, track, refresh }, moved);

  /**
   * Mueve una selección en bloque (soltarla arrastrada, o Alt+flechas sobre una de ellas; ver groupDrag.ts): todas seguidas
   * en `placement`, en el orden del tablero, con una sola acción (moveTasks con vecinas) y un solo paso de deshacer. La
   * selección se mantiene: se ve dónde han quedado y se pueden volver a mover (Alt+flechas seguidas, otro arrastre).
   */
  const moveBlock = async (asked: string[], columnId: string, askedPlacement: BlockPlacement, focusId?: string) => {
    // Las vecinas que van al servidor son tareas de verdad: una copia provisional (dropCopy) junto al hueco se salta.
    const { placement, group } = realPlacement(askedPlacement, asked);
    if (!group.length || sameOrder(withoutPendingCopies(itemsNow()[columnId] ?? NO_IDS), placement.list)) return;
    if (tooManySelected(group.length)) return;
    if (!(await confirmLeaveReview(group, columnId))) {
      if (focusId) focusCard(focusId);
      return;
    }
    const byId = tasksById(stores.tasks.get());
    const before = new Map(group.flatMap((id) => (byId.get(id) ? [[id, byId.get(id)!] as const] : [])));
    const turn = moveTurns.start(group);
    // Al responder, solo se tocan las que nadie ha vuelto a mover entretanto.
    const mine = <V,>(entries: Iterable<[string, V]>) => new Map([...entries].filter(([id]) => moveTurns.isLatest(id, turn)));
    const pos = (id: string | null) => (id ? byId.get(id)?.position : null);
    const positions = spreadPositions(pos(placement.prevId), pos(placement.nextId), group.length);
    const slot = new Map(group.map((id, i) => [id, positions[i]!]));
    const now = new Date().toISOString();
    setTasks((prev) => prev.map((x) => {
      const position = slot.get(x.id);
      if (position === undefined) return x;
      return { ...x, columnId, position, evergreen: false, evergreenEvery: 1, columnEnteredAt: x.columnId === columnId ? x.columnEnteredAt : now };
    }));
    if (focusId) focusCard(focusId);
    const res = await track(moveTasks(group, columnId, { prevId: placement.prevId, nextId: placement.nextId }));
    if (!res.ok) {
      restoreTasks(mine(before));
      if (focusId) focusCard(focusId);
      return toast(res.error, "error");
    }
    const moved = new Set(res.data.moved.map((m) => m.id));
    const server = mine(res.data.moved.map((m) => [m.id, m.position] as [string, number]));
    setTasks((prev) => prev.map((x) => (server.has(x.id) ? { ...x, columnId, position: server.get(x.id)! } : x)));
    // Las que el servidor no ha movido (archivadas o borradas mientras tanto) vuelven a como estaban; el refresco las quita.
    const skipped = mine([...before].filter(([id]) => !moved.has(id)));
    if (skipped.size) restoreTasks(skipped);
    res.data.spawned.forEach(upsertTask);
    if (res.data.spawnNotice) toast(res.data.spawnNotice, "error");
    // Columna «Asignación a persona»: responsable y fecha que les ha puesto el servidor.
    for (const a of res.data.assigned) patchTask(a.id, { assigneeId: a.assigneeId, dueDate: a.dueDate });
    if (assignedNotice(res.data.assigned, res.data.undo.id, res.data.moved.length)) return;
    const name = sortedColumns.find((c) => c.id === columnId)?.name ?? "";
    const n = res.data.moved.length;
    toast(t("{moved} a «{name}»", { moved: n === 1 ? t("1 tarea movida") : t("{n} tareas movidas", { n }), name }));
  };

  const cardActions = useCardActions({ currentUserId: data.currentUserId, getTask, sortedColumns, getItems: itemsNow, visibleIds: matchingIds, moveTurns, patchTask, upsertTask, track, toast, t, confirmLeaveReview, getSelected: stores.selection.get, moveBlock, assignedNotice: (a, undoId) => assignedNotice(a, undoId) });

  // El contexto solo cambia si cambia su contenido: los datos del servidor llegan como objetos nuevos en cada
  // refresco aunque sean iguales, y sin esto todas las tarjetas se redibujarían cada vez.
  const project = useStableValue(data.project);
  const deliverables = useStableValue(data.deliverables);
  const google = useStableValue(data.google);
  const stableColumns = useStableValue(sortedColumns);
  const stableLabels = useStableValue(labels);
  // Lo que necesitan las funciones del contexto sin ser dependencia suya (se leen al llamarlas).
  // `items`: lo que se ve en cada columna (con el filtro), para Mayús+flechas.
  const latest = useRef({ baseItems, evergreenByColumn, items });
  useEffect(() => {
    latest.current = { baseItems, evergreenByColumn, items };
  });
  // Rango de Mayús+↓/↑ en curso (rangeSelect.ts): ancla, extremo con el foco y lo que ha marcado.
  const selectionRange = useRef<SelectionRange | null>(null);

  const api: BoardApi = useMemo(
    () => ({
      project,
      users,
      currentUserId: data.currentUserId,
      columns: stableColumns,
      labels: stableLabels,
      deliverables,
      kinds,
      kindById: new Map(kinds.map((k) => [k.id, k])),
      cardStyle: data.cardStyle,
      editorMode: data.editorMode,
      dragHandle,
      google,
      today: data.today,
      canManageMembers: data.canManageMembers === true,
      setLabels,
      stores,
      getTask,
      getTasks: stores.tasks.get,
      upsertTask,
      patchTask,
      ...cardActions,
      confirmLeaveReview,
      moveTurns,
      removeTask: (id) => {
        setTasks((prev) => prev.filter((t) => t.id !== id));
        stores.selection.set((prev) => {
          if (!prev.has(id)) return prev;
          const next = new Set(prev);
          next.delete(id);
          return next;
        });
      },
      setColumns,
      openTask: (id) => {
        // La copia provisional de un arrastre con Ctrl aún no existe en el servidor: se abre la de verdad cuando llegue.
        if (isPendingCopy(id)) return;
        prefetchTaskDetail(id);
        // Un borrador guardado de ESTA tarea (archivar o borrar desde el detalle lo cierra al momento; si falla, sin red,
        // lo escrito y sin guardar queda en el borrador): se recupera al volver a abrirla, como al recargar la página.
        setEditDraft(readEditDraft(data.currentUserId, project.id, id));
        setOpenTaskId(id);
      },
      openNewTask: (columnId, evergreen, files) => setNewTask({ columnId, evergreen, files }),
      revealTask,
      hiddenByFilter,
      openRelease: (columnId) => {
        if (resumeRelease()) return;
        // Las evergreen van siempre incluidas y preseleccionadas (se pueden desmarcar en el diálogo).
        const { baseItems: base, evergreenByColumn: evergreen } = latest.current;
        // Sin las copias provisionales (aún no existen en el servidor).
        const fixed = withoutPendingCopies(evergreen[columnId] ?? []);
        const ids = [...withoutPendingCopies(base[columnId] ?? []), ...fixed];
        const selected = stores.selection.get();
        const pre = ids.filter((id) => selected.has(id));
        setRelease({ taskIds: ids, preselected: pre.length ? [...new Set([...pre, ...fixed])] : ids });
      },
      getSelected: stores.selection.get,
      clearSelection: () => stores.selection.set(new Set()),
      setSelectedMany: (ids, on) =>
        stores.selection.set((prev) => {
          const next = new Set(prev);
          // Una copia provisional no se selecciona (las acciones en bloque la enviarían al servidor).
          for (const id of withoutPendingCopies(ids)) {
            if (on) next.add(id);
            else next.delete(id);
          }
          return next;
        }),
      extendSelection: (id, dir) => {
        const task = getTask(id);
        if (!task || isPendingCopy(id)) return;
        const list = withoutPendingCopies(latest.current.items[task.columnId] ?? []);
        const step = extendRange(list, selectionRange.current, id, dir, stores.selection.get());
        if (!step) return;
        // El foco pasa a la siguiente al momento (ya está montada): con la tecla mantenida, la pulsación siguiente llega a
        // ella y no a la que se deja. Si no se puede (aún no está), focusCard lo hace después y, mientras tanto, las
        // pulsaciones que lleguen desde la de partida siguen el rango (`leaving`).
        const target = step.focus === id ? null : document.querySelector<HTMLElement>(`[data-task-card="${CSS.escape(step.focus)}"]`);
        target?.focus({ preventScroll: false });
        const inTransit = step.focus !== id && document.activeElement !== target;
        selectionRange.current = inTransit ? { ...step.range, leaving: id } : step.range;
        if (inTransit) {
          focusCard(step.focus);
          const range = selectionRange.current;
          requestAnimationFrame(() =>
            requestAnimationFrame(() => {
              if (selectionRange.current === range) selectionRange.current = step.range;
            }),
          );
        }
        if (step.select.length || step.deselect.length)
          stores.selection.set((prev) => {
            const next = new Set(prev);
            for (const x of step.select) next.add(x);
            for (const x of step.deselect) next.delete(x);
            return next;
          });
      },
      selectRangeTo: (id) => {
        const task = getTask(id);
        if (!task || isPendingCopy(id)) return;
        const step = rangeTo(withoutPendingCopies(latest.current.items[task.columnId] ?? []), selectionRange.current, id, stores.selection.get());
        if (!step) return;
        selectionRange.current = step.range;
        stores.selection.set((prev) => {
          const next = new Set(prev);
          for (const x of step.select) next.add(x);
          for (const x of step.deselect) next.delete(x);
          return next;
        });
      },
      toggleSelected: (id) => {
        if (isPendingCopy(id)) return;
        const on = !stores.selection.get().has(id);
        // La última que se marca es el ancla de Mayús+clic y de Mayús+flechas.
        selectionRange.current = on ? { anchor: id, focus: id, added: new Set([id]) } : null;
        stores.selection.set((prev) => {
          const next = new Set(prev);
          if (on) next.add(id);
          else next.delete(id);
          return next;
        });
      },
      track,
      trackRaw,
      settle,
      refresh,
    }),
    [setTasks, revealTask, hiddenByFilter, resumeRelease, project, users, data.currentUserId, deliverables, kinds, data.cardStyle, data.editorMode, dragHandle, google, data.today, data.canManageMembers, stableColumns, stableLabels, stores, getTask, track, trackRaw, settle, refresh, patchTask, upsertTask, cardActions, confirmLeaveReview, moveTurns],
  );

  // --- Movimiento masivo ------------------------------------------------------
  // Más de las que admite una acción en bloque: se avisa antes de tocar nada (si no, desaparecían y volvían con un error).
  const tooManySelected = (n: number) => {
    if (n <= MAX_SELECTION_ACTION) return false;
    toast(t("Como mucho 500 tarjetas a la vez: selecciona menos."), "error");
    return true;
  };
  /**
   * La barra de selección desaparece con lo que hace: con teclado, el foco vuelve al tablero (a la última de esas tarjetas o,
   * si ya no está, a la de al lado). Sin esto caía en <body> y había que recorrer la página desde el principio.
   */
  const barFocus = () => {
    if (!document.activeElement?.matches(":focus-visible")) return () => {};
    return (ids: Iterable<string>) => {
      const mine = new Set(ids);
      const last = [...document.querySelectorAll<HTMLElement>("[data-task-card]")].map((el) => el.dataset.taskCard!).filter((id) => mine.has(id)).at(-1);
      if (last) restoreCardFocus(last);
    };
  };
  const moveSelected = async (columnId: string) => {
    const backToCards = barFocus();
    const selected = stores.selection.get();
    const ids = [...selected];
    if (!ids.length || tooManySelected(ids.length)) return;
    // Ya están todas en esa columna: no hay nada que mover (ni aviso ni petición) y la selección sigue para elegir otra.
    if (ids.every((id) => getTask(id)?.columnId === columnId)) return;
    if (!(await confirmLeaveReview(ids, columnId))) return;
    const before = new Map(tasks.filter((t) => ids.includes(t.id)).map((t) => [t.id, t]));
    // Optimista: al final de la columna destino, conservando el orden actual.
    let pos = Math.max(0, ...tasks.filter((t) => t.columnId === columnId).map((t) => t.position));
    const ordered = sortedColumns.flatMap((c) => (baseItems[c.id] ?? []).filter((id) => selected.has(id) && c.id !== columnId));
    const optimistic = new Map(ordered.map((id) => [id, (pos += 1024)]));
    setTasks((prev) => prev.map((t) => (optimistic.has(t.id) ? { ...t, columnId, position: optimistic.get(t.id)!, evergreen: false, evergreenEvery: 1, columnEnteredAt: new Date().toISOString() } : t)));
    backToCards(ids);
    setSelected(new Set());
    // Como en moveBlock: al responder, solo se tocan las que nadie ha vuelto a mover entretanto.
    const turn = moveTurns.start(ids.filter((id) => before.get(id)?.columnId !== columnId));
    const mine = <V,>(entries: Iterable<[string, V]>) => new Map([...entries].filter(([id]) => moveTurns.isLatest(id, turn)));
    const res = await track(moveTasks(ids, columnId));
    if (!res.ok) {
      restoreTasks(mine(before));
      return toast(res.error, "error");
    }
    const moved = new Set(res.data.moved.map((m) => m.id));
    const server = mine(res.data.moved.map((m) => [m.id, m.position] as [string, number]));
    setTasks((prev) => prev.map((t) => (server.has(t.id) ? { ...t, columnId, position: server.get(t.id)!, evergreen: false, evergreenEvery: 1, columnEnteredAt: new Date().toISOString() } : t)));
    // Las que el servidor no ha movido (archivadas o borradas mientras tanto) vuelven a como estaban; el refresco las quita.
    const skipped = mine([...before].filter(([id]) => !moved.has(id)));
    if (skipped.size) restoreTasks(skipped);
    res.data.spawned.forEach(upsertTask);
    if (res.data.spawnNotice) toast(res.data.spawnNotice, "error");
    for (const a of res.data.assigned) patchTask(a.id, { assigneeId: a.assigneeId, dueDate: a.dueDate });
    if (assignedNotice(res.data.assigned, res.data.undo.id, res.data.moved.length)) return;
    const name = sortedColumns.find((c) => c.id === columnId)?.name;
    toast(t("{moved} a «{name}»", { moved: res.data.moved.length === 1 ? t("1 tarea movida") : t("{n} tareas movidas", { n: res.data.moved.length }), name: name ?? "" }));
  };

  const archiveSelected = async () => {
    const backToCards = barFocus();
    const ids = [...stores.selection.get()];
    if (!ids.length || tooManySelected(ids.length)) return;
    const before = new Map(tasks.filter((t) => ids.includes(t.id)).map((t) => [t.id, t]));
    const gone = new Set(ids);
    backToCards(ids);
    setTasks((prev) => prev.filter((t) => !gone.has(t.id)));
    setSelected(new Set());
    const res = await track(archiveTasks(ids));
    if (!res.ok) {
      restoreTasks(before);
      return toast(res.error, "error");
    }
    res.data.spawned.forEach(upsertTask);
    if (res.data.spawnNotice) toast(res.data.spawnNotice, "error");
    toast(res.data.archived === 1 ? t("1 tarea archivada") : t("{n} tareas archivadas", { n: res.data.archived }));
  };

  // «?archivadas=1» (enlace del menú lateral en móvil) abre el listado de archivadas.
  const wantsArchived = searchParams.has("archivadas");
  const closeArchived = () => {
    setArchivedOpen(false);
    if (searchParams.has("archivadas")) {
      const rest = new URLSearchParams(searchParams);
      rest.delete("archivadas");
      const qs = rest.toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    }
  };

  const deleteSelected = async () => {
    const backToCards = barFocus();
    const ids = [...stores.selection.get()];
    if (!ids.length || tooManySelected(ids.length)) return;
    const ok = await confirm({
      title: ids.length === 1 ? t("Borrar tarea") : t("Borrar tareas"),
      message: ids.length === 1 ? t("¿Borrar la tarea seleccionada y sus adjuntos? Puedes deshacerlo justo después.") : t("¿Borrar las {n} tareas seleccionadas y sus adjuntos? Puedes deshacerlo justo después.", { n: ids.length }),
      confirmLabel: t("Borrar"),
      danger: true,
    });
    if (!ok) return;
    const before = new Map(tasks.filter((t) => ids.includes(t.id)).map((t) => [t.id, t]));
    const gone = new Set(ids);
    backToCards(ids);
    setTasks((prev) => prev.filter((t) => !gone.has(t.id)));
    setSelected(new Set());
    const res = await track(deleteTasks(ids));
    if (!res.ok) {
      restoreTasks(before);
      return toast(res.error, "error");
    }
    toast(res.data.deleted === 1 ? t("1 tarea borrada") : t("{n} tareas borradas", { n: res.data.deleted }));
  };

  // --- Columna visible en móvil e historial -----------------------------------
  // Cada cambio de columna añade una entrada al historial (hasta MAX_COLUMN_HISTORY seguidas):
  // el botón atrás devuelve a la columna anterior antes de salir del tablero.
  // El salto automático al filtrar no deja entrada: si «atrás» solo cierra algo abierto encima (el panel de filtros, una
  // tarea), se sigue en la columna del salto y no en la que decía el historial, que se quedó sin resultados.
  const filterJump = useRef<{ from: string | null; to: string } | null>(null);
  useEffect(() => {
    const onPop = (e: PopStateEvent) => {
      const col = (e.state as { pzColumn?: string } | null)?.pzColumn ?? null;
      const jump = filterJump.current;
      if (jump && jump.from !== col) filterJump.current = null;
      setMobileColumn(filterJump.current?.to ?? col);
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  // La última columna vista en el móvil se recuerda por persona y proyecto (localStorage; sin él, solo dura la visita).
  const mobileColumnKey = `pz:board-mobile-column:${data.currentUserId}:${data.project.id}`;
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      // Si se vuelve con «atrás» a una columna del historial, manda esa.
      let saved = (window.history.state as { pzColumn?: string } | null)?.pzColumn ?? null;
      try {
        saved ??= window.localStorage.getItem(mobileColumnKey);
      } catch {
        // Sin almacenamiento: la primera con tarjetas.
      }
      if (saved && columnsNow.current.some((c) => c.id === saved)) {
        setMobileColumn(saved);
        // Y se apunta en esta entrada del historial: al cerrar una tarea (atrás), onPop vuelve a ella y no a la primera.
        window.history.replaceState({ ...(window.history.state ?? {}), pzColumn: saved }, "");
      }
    });
    return () => cancelAnimationFrame(frame);
    // Solo al abrir el tablero (o al cambiar de proyecto).
  }, [mobileColumnKey]);
  const rememberMobileColumn = (columnId: string) => {
    try {
      window.localStorage.setItem(mobileColumnKey, columnId);
    } catch {
      // Sin almacenamiento: vale en esta visita.
    }
  };
  const showMobileColumn = (columnId: string) => {
    if (columnId === activeMobileColumn) return;
    const state = (window.history.state ?? {}) as { pzColumn?: string; pzDepth?: number };
    const depth = state.pzDepth ?? 0;
    const next = { ...state, pzColumn: columnId, pzDepth: Math.min(depth + 1, MAX_COLUMN_HISTORY) };
    if (depth < MAX_COLUMN_HISTORY) window.history.pushState(next, "");
    else window.history.replaceState(next, "");
    filterJump.current = null;
    setMobileColumn(columnId);
    rememberMobileColumn(columnId);
  };
  // Al filtrar o buscar en el móvil, si la columna a la vista se queda sin resultados se salta a la primera que tenga
  // alguno (sin añadir una entrada al historial ni recordarla: es un salto automático). Solo cuando cambia la búsqueda o
  // los filtros, no al elegir a mano una pestaña sin resultados (que dice «Ninguna tarjeta coincide») ni cuando llega un
  // cambio de otra persona o una recarga (matchingIds es un Set nuevo con cada cambio de las tareas).
  const searchKey = useMemo(() => JSON.stringify([terms, activeFilters]), [terms, activeFilters]);
  useEffect(() => {
    if (!matchingIds || matchingIds.size === 0 || !window.matchMedia("(max-width: 767px)").matches) return;
    const has = (id: string | undefined) => !!id && ((items[id]?.length ?? 0) > 0 || (shownEvergreen[id]?.length ?? 0) > 0);
    if (has(activeMobileColumn)) return;
    const target = sortedColumns.find((c) => has(c.id));
    if (!target) return;
    const frame = requestAnimationFrame(() => {
      filterJump.current = { from: (window.history.state as { pzColumn?: string } | null)?.pzColumn ?? null, to: target.id };
      setMobileColumn(target.id);
    });
    return () => cancelAnimationFrame(frame);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchKey]);
  useEffect(() => {
    showColumnRef.current = showMobileColumn;
  });

  // Deslizar el dedo a los lados cambia de columna en móvil (no al arrastrar una tarjeta ni al hacer scroll vertical).
  const swipe = useRef<{ x: number; y: number; t: number } | null>(null);
  const onSwipeStart = (e: React.TouchEvent) => {
    const target = e.target as HTMLElement;
    if (e.touches.length !== 1 || activeId || target.closest(`[data-drag-handle], input, textarea, select`)) {
      swipe.current = null;
      return;
    }
    swipe.current = { x: e.touches[0]!.clientX, y: e.touches[0]!.clientY, t: Date.now() };
  };
  // La pestaña de la columna visible siempre a la vista (al deslizar puede quedar fuera).
  useEffect(() => {
    document.querySelector<HTMLElement>("[data-mobile-tabs] [data-active]")?.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "smooth" });
  }, [activeMobileColumn]);
  const onSwipeEnd = (e: React.TouchEvent) => {
    const start = swipe.current;
    swipe.current = null;
    if (!start || activeId || !window.matchMedia("(max-width: 767px)").matches) return;
    const touch = e.changedTouches[0];
    if (!touch) return;
    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;
    if (Date.now() - start.t > 700 || Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    const index = sortedColumns.findIndex((c) => c.id === activeMobileColumn);
    const next = sortedColumns[index + (dx < 0 ? 1 : -1)];
    if (next) showMobileColumn(next.id);
  };

  // --- Drag & drop --------------------------------------------------------------
  const sensors = useSensors(
    // Con ratón, toda la tarjeta; en táctil, solo el asa (touch-action: none), así que basta con poca distancia.
    useSensor(PointerSensor, POINTER_OPTIONS),
    useSensor(KeyboardSensor, KEYBOARD_OPTIONS),
  );
  // Avisos del lector de pantalla al arrastrar: título de la tarjeta y nombre de la columna (no el id).
  const dragTitleOf = (id: string) => {
    if (id.startsWith(COLUMN_DRAG_PREFIX)) return columns.find((c) => c.id === id.slice(COLUMN_DRAG_PREFIX.length))?.name ?? t("Columna");
    const task = taskById.get(id);
    return task ? mentionsToPlain(task.title) : t("Tarea");
  };
  const dragPlaceOf = (id: string): { column: string } | { evergreen: string } | null => {
    const name = (columnId: string | undefined) => columns.find((c) => c.id === columnId)?.name;
    if (id.startsWith(EVERGREEN_DROPPABLE_PREFIX)) {
      const column = name(id.slice(EVERGREEN_DROPPABLE_PREFIX.length));
      return column ? { evergreen: column } : null;
    }
    const container = findContainer(dragItemsNow.current ?? lastDragItems.current ?? baseItems, id);
    // Tarea fija aún sin soltar: sigue en el panel de su columna.
    if (container === EVERGREEN_ORIGIN) {
      const column = name(taskById.get(id)?.columnId);
      return column ? { evergreen: column } : null;
    }
    const column = name(container);
    return column ? { column } : null;
  };

  const onDragStart = ({ active, activatorEvent }: DragStartEvent) => {
    const id = String(active.id);
    lastDragItems.current = null;
    if (id.startsWith(COLUMN_DRAG_PREFIX)) {
      setColumnDrag({ id: id.slice(COLUMN_DRAG_PREFIX.length), over: null });
      return;
    }
    const pointer = typeof PointerEvent !== "undefined" && activatorEvent instanceof PointerEvent ? activatorEvent : null;
    mouseDrag.current = pointer?.pointerType === "mouse";
    duplicateRef.current = mouseDrag.current && !!(pointer?.ctrlKey || pointer?.altKey);
    setDuplicating(duplicateRef.current);
    setSkipDropAnimation(false);
    // La tarjeta arrastrada sigue apuntada a dnd-kit aunque cambie de columna; las demás no se desapuntan hasta soltar.
    draggingCard.set(id);
    evergreenLeftPanel.clear();
    const col = findContainer(baseItems, id);
    // Una tarjeta seleccionada con otras se lleva toda la selección; una sin seleccionar (o una fija), solo ella.
    const group = col ? selectionGroup(stores.selection.get(), id, sortedColumns.map((c) => c.id), baseItems) : null;
    dragGroup.current = group;
    dragCount.current = group?.length ?? 1;
    setGroupSize(group?.length ?? 0);
    if (!col) {
      // Tarea fija: no está en ninguna lista; se arrastra desde un contenedor virtual.
      if (!taskById.get(id)?.evergreen) return;
      dragOrigin.current = { columnId: EVERGREEN_ORIGIN, index: 0 };
      setDragItems({ ...baseItems, [EVERGREEN_ORIGIN]: [id] });
      setActiveId(id);
      return;
    }
    dragOrigin.current = { columnId: col, index: baseItems[col]!.indexOf(id) };
    setDragItems(baseItems);
    setActiveId(id);
  };

  /** Mueve la tarjeta arrastrada a otra columna en el estado temporal del arrastre. */
  const onDragOver = ({ active, over }: DragOverEvent) => {
    if (String(active.id).startsWith(COLUMN_DRAG_PREFIX)) {
      const target = over && String(over.id).startsWith(COLUMN_DROPPABLE_PREFIX) ? String(over.id).slice(COLUMN_DROPPABLE_PREFIX.length) : null;
      setColumnDrag((c) => (c && c.over !== target ? { ...c, over: target } : c));
      return;
    }
    const dragItems = dragItemsNow.current;
    if (!over || !dragItems) return;
    const id = String(active.id);
    const overId = String(over.id);
    // Contenedor al que iría (o null si se queda donde está), calculado sobre lo último pintado: el cambio se decide aquí
    // y no dentro del actualizador, para poder anotar el salto (abajo) sin efectos dentro de setState.
    const from = findContainer(dragItems, id);
    if (!from) return;
    let to: string | null = null;
    if (overId.startsWith(EVERGREEN_DROPPABLE_PREFIX)) {
      // Tarea fija que vuelve sobre su panel: regresa al origen virtual. Las demás no cambian de lista sobre un panel.
      if (dragOrigin.current?.columnId === EVERGREEN_ORIGIN && from !== EVERGREEN_ORIGIN) to = EVERGREEN_ORIGIN;
    } else {
      const target = findContainer(dragItems, overId);
      if (target && target !== from) to = target;
    }
    if (!to) {
      const moved = lastOnTitle(dragItems, id, overId, dragOrigin.current?.columnId);
      if (moved) setDragItems(moved);
      return;
    }
    // Vaivén: si justo al cambiar de lista lo que queda bajo el puntero es la lista de la que venía (la tarjeta empuja a las
    // demás, el panel de fijas cambia de alto…), volver allí haría cambiar de nuevo lo que hay debajo, y así sin fin: cada
    // vuelta es un dibujo de dnd-kit seguido de otro del tablero, y React lo corta con «Maximum update depth exceeded»
    // (error #185, la pantalla «Algo ha fallado»). Volver a la lista de la que acaba de salir no se hace hasta pasado un
    // momento; mientras, la tarjeta se queda donde está (y al soltar va a la lista que hay bajo el puntero: onDragEnd).
    const last = lastContainerMove.current;
    if (last && last.to === from && last.from === to && clock() - last.at < PINGPONG_MS) return;
    lastContainerMove.current = { from, to, at: clock() };
    // Una fija que sale de su panel a una lista: su fila se vuelve a montar al terminar (ver EvergreenPanel, `remounts`).
    if (from === EVERGREEN_ORIGIN && to !== EVERGREEN_ORIGIN) evergreenLeftPanel.add(id);
    setDragItems(to === EVERGREEN_ORIGIN
      ? { ...dragItems, [from]: dragItems[from]!.filter((x) => x !== id), [EVERGREEN_ORIGIN]: [id] }
      : { ...dragItems, [from]: dragItems[from]!.filter((x) => x !== id), [to]: insertBefore(dragItems[to]!, id, overId) });
  };

  const cancelDrag = () => {
    setColumnDrag(null);
    lastContainerMove.current = null;
    draggingCard.set(null);
    dragGroup.current = null;
    setGroupSize(0);
    setDragItems(null);
    setActiveId(null);
    dragOrigin.current = null;
    flushStale();
  };

  /** Soltar una tarjeta en el panel de fijas: pasa a esa columna (la de la release o una de plan para IA) como evergreen. */
  const dropOnEvergreen = async (id: string, columnId: string) => {
    const previous = taskById.get(id);
    if (!previous) return;
    if (!(await confirmLeaveReview([id], columnId))) return;
    const position = Math.max(0, ...tasks.filter((t) => t.columnId === columnId).map((t) => t.position)) + 1024;
    setTasks((prev) => prev.map((t) => (t.id === id ? { ...t, columnId, position, evergreen: true } : t)));
    const turn = moveTurns.start([id]);
    const res = await track(makeEvergreen(id, columnId));
    const latest = moveTurns.isLatest(id, turn);
    if (!res.ok) {
      if (latest) setTasks((prev) => prev.map((t) => (t.id === id ? previous : t)));
      return toast(res.error, "error");
    }
    if (latest) setTasks((prev) => prev.map((t) => (t.id === id ? { ...t, columnId: res.data.columnId, position: res.data.position, evergreen: true } : t)));
  };

  /**
   * Ctrl/Alt al soltar: una copia de la tarea (duplicateTask) en esa columna, entre esas vecinas; la original no se mueve.
   * `evergreen`: soltada en el panel de fijas de la columna (la de la release o una de plan para IA): la copia nace fija, al
   * final del panel (una sola acción y un solo paso de deshacer). Optimista: una copia provisional aparece en el acto donde
   * se soltó y la sustituye la del servidor al responder (o se quita si falla).
   */
  const dropCopy = async (id: string, columnId: string, prevId: string | null, nextId: string | null, evergreen = false) => {
    const source = taskById.get(id);
    const tempId = `${PENDING_COPY_PREFIX}${++pendingCopySeq.current}`;
    if (source) {
      const position = evergreen
        ? Math.max(0, ...tasks.filter((x) => x.columnId === columnId).map((x) => x.position)) + 1024
        : positionBetween(prevId ? taskById.get(prevId)?.position : null, nextId ? taskById.get(nextId)?.position : null);
      upsertTask({
        ...source,
        id: tempId,
        title: `${source.title} ${t("(copia)")}`,
        columnId,
        position,
        evergreen,
        evergreenEvery: evergreen && source.evergreen ? source.evergreenEvery : 1,
        subtaskDone: 0,
        commentCount: 0,
        recurrence: "NONE",
        recurrenceDay: null,
        textVersion: null,
        columnEnteredAt: new Date().toISOString(),
      });
    }
    const res = await track(duplicateTask(id, { columnId, prevId: evergreen ? null : prevId, nextId: evergreen ? null : nextId, ...(evergreen ? { evergreen: true } : {}) }));
    if (!res.ok) {
      setTasks((prev) => prev.filter((x) => x.id !== tempId));
      return toast(res.error, "error");
    }
    const { copyNotice, repeatDropped, ...copy } = res.data;
    // La provisional y la de verdad se cambian a la vez (un solo dibujo).
    setTasks((prev) => {
      const rest = prev.filter((x) => x.id !== tempId && x.id !== copy.id);
      return [...rest, copy];
    });
    toast(duplicatedMessage({ repeatDropped }, t), "undo");
    if (copyNotice) toast(copyNotice, "error");
  };

  /** Soltar la cabecera de una columna sobre otra: pasa a ocupar su sitio (placeColumn, un paso de deshacer). */
  const dropColumn = async (id: string, overId: string | null) => {
    const sorted = [...columnsNow.current].sort((a, b) => a.position - b.position);
    const from = sorted.findIndex((c) => c.id === id);
    const to = overId ? sorted.findIndex((c) => c.id === overId) : -1;
    if (from < 0 || to < 0 || from === to) return;
    const before = columnsNow.current;
    const order = sorted.filter((c) => c.id !== id);
    order.splice(to, 0, sorted[from]!);
    setColumns(order.map((c, k) => ({ ...c, position: (k + 1) * 1024 })));
    const res = await track(placeColumn(id, overId!));
    if (!res.ok) {
      setColumns(before);
      toast(res.error, "error");
      refresh();
    }
  };

  const onDragEnd = async ({ active, over }: DragEndEvent) => {
    if (String(active.id).startsWith(COLUMN_DRAG_PREFIX)) {
      const target = (over && String(over.id).startsWith(COLUMN_DROPPABLE_PREFIX) ? String(over.id).slice(COLUMN_DROPPABLE_PREFIX.length) : null) ?? columnDrag?.over ?? null;
      cancelDrag();
      if (over) void dropColumn(String(active.id).slice(COLUMN_DRAG_PREFIX.length), target);
      return;
    }
    const origin = dragOrigin.current;
    let current = dragItemsNow.current;
    // Manda dónde se suelta: si la última lista anotada no es la que hay bajo el puntero (un aviso de cambio de lista que
    // no llegó a aplicarse), la tarjeta pasa ahora a esa. Antes podía quedarse en una columna intermedia.
    if (over && current && !String(over.id).startsWith(EVERGREEN_DROPPABLE_PREFIX)) {
      const id = String(active.id);
      const overId = String(over.id);
      const now = findContainer(current, id);
      const target = findContainer(current, overId);
      if (now && target && target !== now && target !== EVERGREEN_ORIGIN) {
        current = { ...current, [now]: current[now]!.filter((x) => x !== id), [target]: insertBefore(current[target]!, id, overId) };
      }
      current = lastOnTitle(current, id, overId, origin?.columnId) ?? current;
    }
    const copy = mouseDrag.current && duplicateRef.current;
    // Ctrl al soltar una selección: se copia solo la tarjeta cogida (duplicar es siempre de una en una).
    const group = copy ? null : dragGroup.current;
    if (copy) dragCount.current = 1;
    // La animación de soltado lleva el overlay al nodo original de la tarjeta; al cambiar de columna ese nodo se
    // desmonta y dnd-kit mide su hueco de ORIGEN: la tarjeta parecería volver atrás antes de aparecer en destino. Con una
    // selección tampoco: las demás aparecen en destino de golpe y el montón no tiene adónde volver.
    if (group || (origin && current && findContainer(current, String(active.id)) !== origin.columnId)) setSkipDropAnimation(true);
    cancelDrag();
    if (!over || !current || !origin) return;
    const id = String(active.id);
    // Una copia provisional (dropCopy) aún no existe en el servidor: no se puede mover ni copiar hasta que llegue.
    if (isPendingCopy(id)) return;
    const overId = String(over.id);
    if (overId.startsWith(EVERGREEN_DROPPABLE_PREFIX)) {
      const evergreenColumn = overId.slice(EVERGREEN_DROPPABLE_PREFIX.length);
      // Copia sobre el panel de fijas: la copia nace fija en ese panel, donde se suelta (también la de una tarea fija
      // soltada en su propio panel). Antes quedaba al final de la columna como tarea normal.
      if (copy) return dropCopy(id, evergreenColumn, null, null, true);
      // Soltar una tarea fija en su propio panel no hace nada; en el de otra columna (otro plan para IA, o la release)
      // pasa allí como fija (abajo, dropOnEvergreen). Antes se ignoraba aunque el lector de pantalla anunciaba el cambio.
      if (origin.columnId === EVERGREEN_ORIGIN && taskById.get(id)?.columnId === evergreenColumn) return;
      // Una selección, igual: al final de esa columna como tareas normales (las fijas se hacen de una en una).
      if (group) {
        const rest = (current[evergreenColumn] ?? []).filter((x) => !group.includes(x));
        return moveBlock(group, evergreenColumn, { list: [...rest, ...group], prevId: rest.at(-1) ?? null, nextId: null });
      }
      return dropOnEvergreen(id, evergreenColumn);
    }
    const col = findContainer(current, id);
    if (!col || col === EVERGREEN_ORIGIN) return;
    let list = current[col]!;
    if (findContainer(current, overId) === col && overId !== id && !overId.startsWith(COLUMN_DROPPABLE_PREFIX)) {
      list = moveOnto(list, id, overId);
    }
    const index = list.indexOf(id);
    // Vecinas para el servidor: sin las copias provisionales (si se suelta junto a una, la siguiente de verdad o ninguna).
    const real = withoutPendingCopies(list, id);
    // La copia se suelta donde quedaría la tarjeta (también en su mismo sitio: justo detrás de la original).
    if (copy) {
      const at = neighboursOf(real, id);
      return dropCopy(id, col, at.prevId, at.nextId);
    }
    // Una selección: todas seguidas en el hueco de la cogida (si ya estaban así, moveBlock no hace nada).
    if (group) return moveBlock(group, col, placeBlock(list, id, group));
    if (col === origin.columnId && index === origin.index) return;

    const { prevId, nextId } = neighboursOf(real, id);
    const position = positionBetween(prevId ? taskById.get(prevId)?.position : null, nextId ? taskById.get(nextId)?.position : null);
    const previous = taskById.get(id)!;
    if (col !== origin.columnId && !(await confirmLeaveReview([id], col))) return;
    // Reordenar dentro de la misma columna no empieza otra estancia («Esperando N d» no vuelve a 0; el servidor tampoco la cambia).
    setTasks((prev) => prev.map((t) => (t.id === id ? { ...t, columnId: col, position, evergreen: false, evergreenEvery: 1, columnEnteredAt: t.columnId === col ? t.columnEnteredAt : new Date().toISOString() } : t)));

    const turn = moveTurns.start([id]);
    const res = await track(moveTask(id, col, prevId, nextId));
    const latest = moveTurns.isLatest(id, turn);
    if (!res.ok) {
      if (latest) setTasks((prev) => prev.map((t) => (t.id === id ? previous : t)));
      toast(res.error, "error");
    } else if (latest && res.data.position !== position) {
      setTasks((prev) => prev.map((t) => (t.id === id ? { ...t, position: res.data.position } : t)));
    }
    if (res.ok) {
      res.data.spawned.forEach(upsertTask);
      if (res.data.spawnNotice) toast(res.data.spawnNotice, "error");
      for (const a of res.data.assigned) patchTask(a.id, { assigneeId: a.assigneeId, dueDate: a.dueDate });
      assignedNotice(res.data.assigned, res.data.undo.id);
    }
  };

  // Dos modales a la vez (escritorio): el «+» del abierto crea un segundo de nueva tarea (columna «Backlog» si existe, si no la primera; no hay rol BACKLOG).
  const openTask = openTaskId ? (taskById.get(openTaskId) ?? (goneTask?.task.id === openTaskId ? goneTask.task : undefined)) : undefined;
  const openGone = !!openTask && !taskById.has(openTask.id) ? goneTask?.message : undefined;
  // Tarea abierta que ya no está (y sin aviso pendiente): se olvida. Si no, al reaparecer (deshacer) se volvía a abrir sola.
  if (openTaskId && !openTask) setOpenTaskId(null);
  const primaryOpen = !!newTask || !!openTask;
  // Mientras hay un diálogo de tarea, los botones de la cabecera (deshacer, «Nueva tarea») quedan por encima del fondo.
  useEffect(() => {
    setBoardModalOpen(primaryOpen);
    return () => setBoardModalOpen(false);
  }, [primaryOpen]);
  const newTaskBtnRef = useRef<HTMLButtonElement>(null);
  const newTaskRect = useFloatingRect(newTaskBtnRef, primaryOpen);
  // Igual con «Varias tareas»: su copia abre «Varias tareas» al lado (como Alt+Shift+N con un diálogo abierto).
  const bulkBtnRef = useRef<HTMLButtonElement>(null);
  const bulkRect = useFloatingRect(bulkBtnRef, primaryOpen);
  const secondOpen = !!secondNew || secondBulk;
  const addSecondBulk = () => setSecondBulk(true);
  const addSecond = () => setSecondNew({ columnId: (sortedColumns.find((c) => c.name.trim().toLowerCase() === "backlog") ?? sortedColumns[0])?.id });

  // Atajos de teclado (escritorio). Alt+N con un modal abierto lo comporta como el «+» de al lado.
  useBoardShortcuts({
    newTask: () => {
      if (document.querySelector("[role=dialog]")) {
        if (primaryOpen && !secondOpen && window.matchMedia("(min-width: 1024px)").matches) addSecond();
        return;
      }
      setNewTask({});
    },
    bulk: () => {
      // Con un diálogo abierto, «Varias tareas» ocupa el hueco de la derecha (lo mismo que su botón junto al diálogo).
      if (document.querySelector("[role=dialog]")) {
        if (primaryOpen && !secondOpen && window.matchMedia("(min-width: 1024px)").matches) addSecondBulk();
        return;
      }
      openBulk();
    },
    search: () => {
      // El buscador de escritorio, o el de móvil/tableta si es el visible.
      const input = [searchRef.current, mobileSearchRef.current].find((el) => el && el.offsetParent !== null);
      if (!input) return setMobileSearch(true);
      input.focus();
      input.select();
    },
    help: () => setHelpOpen(true),
    release: () => {
      if (!nextReleaseColumn) return;
      // Sin tarjetas, lo mismo que dice el botón apagado: si no, el atajo parecía roto.
      if (!baseItems[nextReleaseColumn.id]?.length && !evergreenByColumn[nextReleaseColumn.id]?.length) return toast(t("Añade tarjetas a esta columna para generar la release"), "info");
      api.openRelease(nextReleaseColumn.id);
    },
  });

  const activeTask = activeId ? taskById.get(activeId) : null;
  // Con Ctrl (copia) se suelta una sola tarjeta: el montón y el atenuado de las demás se retiran mientras se mantiene.
  const stack = groupSize > 1 && !duplicating;
  // Mientras se arrastra una selección, la raíz lo dice (y cuántas son) y el CSS (globals.css) atenúa las demás
  // seleccionadas en su sitio y convierte el hueco de destino en «N tarjetas irán aquí». Sin tocar las tarjetas: con
  // cientos, volver a dibujarlas todas al empezar y al terminar el arrastre se notaría.
  useLayoutEffect(() => {
    if (!stack) return;
    const root = document.documentElement;
    root.setAttribute("data-group-drag", String(groupSize));
    root.style.setProperty("--group-drop-label", JSON.stringify(t("{n} tarjetas irán aquí", { n: groupSize })));
    return () => {
      root.removeAttribute("data-group-drag");
      root.style.removeProperty("--group-drop-label");
    };
  }, [stack, groupSize, t]);

  // --- Tablero con arrastre, memorizado -----------------------------------------
  // DndContext da en cada dibujo un valor de contexto nuevo (la posición del arrastre) y React recorre entonces todas las
  // tarjetas buscando quién lo lee: con miles de tarjetas, cada pulsación en el buscador (o abrir un diálogo) pagaba ese
  // recorrido. Así solo se vuelve a dibujar cuando cambia lo que muestra (columnas, listas, arrastre). Los manejadores
  // leen la última versión de lo que necesitan (latestDnd) para no cambiar en cada dibujo.
  const latestDnd = useRef({ onDragStart, onDragOver, onDragEnd, cancelDrag, onSwipeStart, onSwipeEnd, dragTitleOf, dragPlaceOf });
  useLayoutEffect(() => {
    latestDnd.current = { onDragStart, onDragOver, onDragEnd, cancelDrag, onSwipeStart, onSwipeEnd, dragTitleOf, dragPlaceOf };
  });
  const dndHandlers = useMemo(
    () => ({
      onDragStart: (e: DragStartEvent) => latestDnd.current.onDragStart(e),
      onDragOver: (e: DragOverEvent) => latestDnd.current.onDragOver(e),
      onDragEnd: (e: DragEndEvent) => latestDnd.current.onDragEnd(e),
      onDragCancel: () => latestDnd.current.cancelDrag(),
      onTouchStart: (e: React.TouchEvent) => latestDnd.current.onSwipeStart(e),
      onTouchEnd: (e: React.TouchEvent) => latestDnd.current.onSwipeEnd(e),
      titleOf: (id: string) => latestDnd.current.dragTitleOf(id),
      placeOf: (id: string) => latestDnd.current.dragPlaceOf(id),
      countOf: () => dragCount.current,
    }),
    [],
  );
  // Avisos del lector de pantalla al arrastrar: título de la tarjeta y nombre de la columna (no el id).
  const dragAccessibility = useMemo(
    // boardDragA11y solo guarda las funciones: leen latestDnd al anunciar (en los eventos del arrastre), nunca al dibujar.
    // eslint-disable-next-line react-hooks/refs
    () => boardDragA11y(t, dndHandlers.titleOf, dndHandlers.placeOf, dndHandlers.countOf),
    [t, dndHandlers],
  );
  const cardCounts = useStableValue(useMemo(
    () => Object.fromEntries(sortedColumns.map((c) => [c.id, columnCardCount(c.id)])) as Record<string, number>,
    // columnCardCount solo lee baseItems y evergreenByColumn.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sortedColumns, baseItems, evergreenByColumn],
  ));
  // «+» flotante: crea en la columna que se ve en el móvil; si es un «Programa del curso» con el tope de sesiones, no abre
  // «Nueva tarea» (como el «+» de su cabecera, desactivado) y dice por qué.
  const mobileTarget = sortedColumns.find((c) => c.id === activeMobileColumn);
  const mobileColumnFull = mobileTarget && columnAtSessionLimit(mobileTarget.role, cardCounts[mobileTarget.id] ?? 0)
    ? t("La columna «{name}» admite como mucho {max} sesiones.", { name: mobileTarget.name, max: PROGRAM_MAX_SESSIONS })
    : null;
  // Con las columnas estables (stableColumns): cada refresco trae un array nuevo de columnas aunque sean iguales, y con
  // sortedColumns se volvían a dibujar DndContext y todas las columnas.
  const dndBoard = useMemo(
    () => (
      <DndContext
        sensors={sensors}
        collisionDetection={boardCollisionDetection}
        measuring={MEASURING}
        accessibility={dragAccessibility}
        onDragStart={dndHandlers.onDragStart}
        onDragOver={dndHandlers.onDragOver}
        onDragEnd={dndHandlers.onDragEnd}
        onDragCancel={dndHandlers.onDragCancel}
      >
        <div
          className="flex min-h-0 flex-1 gap-3 overflow-x-auto px-3 max-md:no-scrollbar pt-2 pb-2 md:px-4 md:pb-4"
          onTouchStart={dndHandlers.onTouchStart}
          onTouchEnd={dndHandlers.onTouchEnd}
        >
          {stableColumns.map((column, i) => (
            <ColumnView
              key={column.id}
              column={column}
              taskIds={items[column.id] ?? NO_IDS}
              evergreenIds={shownEvergreen[column.id] ?? NO_IDS}
              cardCount={cardCounts[column.id] ?? 0}
              index={i}
              total={stableColumns.length}
              droppableId={COLUMN_DROPPABLE_PREFIX + column.id}
              mobileHidden={column.id !== activeMobileColumn}
              columnDragging={columnDrag?.id === column.id}
              columnDrop={columnDrag && columnDrag.over === column.id && columnDrag.id !== column.id
                ? (stableColumns.findIndex((c) => c.id === columnDrag.id) < i ? "after" : "before")
                : null}
            />
          ))}
          <NewColumnButton variant="desktop" />
        </div>
        {/* Sin animación de soltado con Ctrl/Alt (la copia aparece donde se suelta) ni al cambiar de columna (la tarjeta ya está en destino). */}
        <DragOverlay dropAnimation={duplicating || skipDropAnimation || columnDrag ? null : DROP_ANIMATION}>
          {columnDrag ? (
            // La cabecera de la columna que se arrastra (el hueco al que irá lo marca la columna de destino).
            <div data-column-drag-ghost className="flex h-full items-center truncate rounded-xl bg-white px-3 text-sm font-semibold shadow-lg ring-2 ring-brand-500 dark:bg-slate-800">
              {stableColumns.find((c) => c.id === columnDrag.id)?.name}
            </div>
          ) : activeTask ? (
            <div className={cn("relative", duplicating && "cursor-copy")} data-drag-stack={stack || undefined}>
              {/* Una selección se arrastra como un montón: cartas detrás (dos como mucho) y una insignia con cuántas son. */}
              {stack && groupSize > 2 && <span aria-hidden className={cn(STACK_CARD, "translate-x-3 translate-y-3 rotate-[7deg]")} />}
              {stack && <span aria-hidden className={cn(STACK_CARD, "translate-x-1.5 translate-y-1.5 rotate-[4.5deg]")} />}
              <TaskCard task={activeTask} overlay />
              {stack && (
                <span data-drag-count aria-hidden className="pointer-events-none absolute -top-2.5 -right-2.5 z-10 flex h-6 min-w-6 items-center justify-center rounded-full bg-brand-600 px-1.5 text-xs font-bold text-on-brand shadow-md ring-2 ring-white dark:ring-slate-900">
                  {groupSize}
                </span>
              )}
              {duplicating && (
                <span data-duplicate-hint className="pointer-events-none absolute -top-2.5 -right-2 rounded-full bg-brand-600 px-2 py-0.5 text-xs font-semibold text-on-brand shadow-md">
                  + {t("Duplicar")}
                </span>
              )}
            </div>
          ) : null}
        </DragOverlay>
      </DndContext>
    ),
    [sensors, dragAccessibility, dndHandlers, stableColumns, items, shownEvergreen, cardCounts, activeMobileColumn, duplicating, skipDropAnimation, activeTask, stack, groupSize, columnDrag, t],
  );
  const headerRowRef = useRef<HTMLDivElement>(null);
  const headerNameRef = useRef<HTMLHeadingElement>(null);
  const headerFit = useHeaderFit(headerRowRef, headerNameRef);
  const isPrivateProject = useContext(ProjectsContext).projects.some((p) => p.id === data.project.id && p.isPrivate);

  return (
    <BoardContext.Provider value={api}>
      <div ref={rootRef} className="flex h-full flex-col" data-filtering={filtering || undefined}>
        {/* Recuento para lectores de pantalla, uno solo: la cabecera de escritorio y la fila del móvil y la tableta lo pintan
            cada una a su manera (una de las dos oculta por CSS), y con el aviso en las dos se anunciaba dos veces. */}
        <span className="sr-only" aria-live="polite">{filtering ? t("{shown} de {total}", { shown: shownCount, total: tasks.length }) : cardCount(t, tasks.length)}</span>
        {/* Título de la página para lectores de pantalla en el móvil y la tableta: la cabecera, con el suyo, solo sale en escritorio. */}
        <h1 className="sr-only lg:hidden">{data.project.name}</h1>
        {/* Contenedor de consulta: la cabecera se adapta al ancho que le deja la barra lateral, no al de la ventana. */}
        <div className="@container max-lg:hidden">
        {/* Nunca se sale de la pantalla: el nombre se trunca (entero en el tooltip) y, si así le queda poco sitio, los botones
            pasan a solo icono (useHeaderFit mide el espacio real; data-labels elige los textos). */}
        <div ref={headerRowRef} data-labels={headerFit ?? undefined} className="flex items-center gap-2 px-4 pt-4 pb-2 @min-[1000px]:gap-3 [&>*]:whitespace-nowrap [&_.btn-primary]:shrink-0 [&_.btn-secondary]:shrink-0">
          {/* Título sin desplegable: en escritorio el proyecto se cambia en la barra lateral (Alt+P abre ese selector). */}
          <h1 ref={headerNameRef} className="flex min-w-0 shrink-[8] items-center px-1.5 py-1" title={data.project.name}>
            <span data-project-name className="truncate text-lg font-semibold">{data.project.name}</span>
            {isPrivateProject && <PrivateIcon />}
          </h1>
          <UndoButton projectId={data.project.id} shortcut className="-ml-2" />
          <span
            className="shrink-0 text-sm text-slate-500"
            title={filtering ? undefined : cardCount(t, tasks.length)}
          >
            {filtering ? (
              t("{shown} de {total}", { shown: shownCount, total: tasks.length })
            ) : (
              <>
                {/* Con poco ancho, solo el número (el texto completo queda en el tooltip y para lectores de pantalla). */}
                <span className="@min-[1000px]:hidden" aria-hidden>{tasks.length}</span>
                <span className="@max-[999px]:sr-only">{cardCount(t, tasks.length)}</span>
              </>
            )}
          </span>
          <Presence projectId={data.project.id} />
          {/* «Limpiar filtros» a la izquierda del buscador y con el hueco libre de la cabecera delante (ml-auto): al aparecer
              no mueve el buscador, el botón de filtros ni su panel abierto (antes iba a la derecha y lo desplazaba ~75 px, y
              el segundo clic caía fuera del panel y lo cerraba). */}
          {filterCount > 0 && (
            <button type="button" className="ml-auto text-xs text-slate-500 underline-offset-2 hover:text-slate-700 hover:underline dark:hover:text-slate-300" onClick={(e) => { focusWhenGone(e.currentTarget, () => searchRef.current); changeFilters(EMPTY_FILTERS); }}>
              {t("Limpiar filtros")}
            </button>
          )}
          <div data-fit-basis="144" className={cn("relative w-36 min-w-16 shrink transition-[width] @min-[1000px]:focus-within:w-56", filterCount === 0 && "ml-auto")}>
            <Search size={14} className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-slate-400" aria-hidden />
            <input
              ref={searchRef}
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  e.preventDefault();
                  setQuery("");
                  e.currentTarget.blur();
                }
              }}
              placeholder={t("Filtrar ({keys})", { keys: "/" })}
              aria-label={t("Filtrar tarjetas")}
              title={t("Filtrar tarjetas por título, tipo, responsable o etiqueta ({keys})", { keys: "/" })}
              className="input h-8 [&::-webkit-search-cancel-button]:hidden pr-7 pl-8 text-sm"
            />
            {query && (
              <button type="button" className="touch-target absolute top-1/2 right-1.5 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:text-slate-600" onClick={() => { setQuery(""); searchRef.current?.focus(); }} aria-label={t("Quitar el filtro")}>
                <X size={14} />
              </button>
            )}
          </div>
          <FilterMenu filters={activeFilters} onChange={changeFilters} labels={labels} kinds={data.kinds} users={data.users} currentUserId={data.currentUserId} priorityEnabled={priorityEnabled} clients={clientOptions} className="-ml-1.5 shrink-0" />
          {/* Justo a la derecha del filtro: no se mueve al cambiar de vista. */}
          <ViewToggle view={view} onChange={changeView} className="-ml-1" />
          {/* Botones secundarios juntos: con solo iconos, 4 px entre ellos (con texto, el hueco normal). */}
          <div data-header-tools className={cn("flex items-center", HEADER_TOOLS_GAP)}>
            <button className="btn-secondary" onClick={() => setArchivedOpen(true)} aria-label={t("Archivadas")} title={t("Archivadas")}>
              <Archive size={16} /> <span className={HEADER_LABEL}>{t("Archivadas")}</span>
            </button>
            <TransferButton onImport={() => setImporting({ text: "" })} />
            <button ref={bulkBtnRef} className="btn-secondary" onClick={() => openBulk()} aria-label={t("Varias tareas")} title={`${t("Crear varias tareas pegando una lista")} (${sc("Alt+Shift+N")})`}>
              <PlusStack size={16} /> <span className={HEADER_LABEL}>{t("Varias tareas")}</span>
            </button>
          </div>
          <button
            ref={newTaskBtnRef}
            className={cn("btn-primary", dropNew && "bg-brand-700 ring-2 ring-brand-300 ring-offset-2")}
            // El segundo clic de un doble clic abría otra al lado.
            onClick={(e) => e.detail < 2 && (primaryOpen ? (!secondOpen && addSecond()) : setNewTask({}))}
            aria-label={t("Nueva tarea")}
            title={dropNew ? t("Suelta para crear tarea") : `${t("Nueva tarea")} (${sc("Alt+N")})`}
            onDragEnter={(e) => {
              if (primaryOpen || !hasFiles(e)) return;
              e.preventDefault();
              dropNewDepth.current++;
              setDropNew(true);
            }}
            onDragOver={(e) => {
              if (primaryOpen || !hasFiles(e)) return;
              e.preventDefault();
              e.dataTransfer.dropEffect = "copy";
            }}
            onDragLeave={(e) => {
              if (primaryOpen || !hasFiles(e)) return;
              dropNewDepth.current = Math.max(0, dropNewDepth.current - 1);
              if (dropNewDepth.current === 0) setDropNew(false);
            }}
            onDrop={(e) => {
              if (primaryOpen || !hasFiles(e)) return;
              e.preventDefault();
              dropNewDepth.current = 0;
              setDropNew(false);
              const files = filesFrom(e.dataTransfer.files);
              if (files.length) setNewTask({ files });
            }}
          >
            {/* Al arrastrar archivos solo cambian el icono y el estilo: el texto no varía para que el botón no cambie de tamaño. */}
            {dropNew ? <Upload size={16} /> : <Plus size={16} />} <span className={HEADER_SHORT_LABEL}>{t("Nueva")}</span><span className={HEADER_LABEL}>{t("Nueva tarea")}</span>
          </button>
          {/* Con un diálogo abierto, una copia encima del fondo difuminado: abre una segunda tarea al lado (como el «+» del modal). */}
          {primaryOpen && newTaskRect &&
            createPortal(
              <button
                type="button"
                tabIndex={-1}
                // Fuera del `inert` del modal (Modal.tsx): es el acceso a la segunda tarea por encima del fondo.
                data-pz-layer
                // Con la pareja abierta no hace nada, pero se ve entera (atenuada parecía tapada por el fondo).
                className={cn("btn-primary fixed z-[70] whitespace-nowrap shadow-lg", secondOpen && "cursor-default")}
                style={{ left: newTaskRect.left, top: newTaskRect.top, width: newTaskRect.width, height: newTaskRect.height }}
                onClick={() => !secondOpen && addSecond()}
                aria-disabled={secondOpen}
                // Nombre accesible propio: con el texto visible («Nueva tarea») se confundiría con el botón de la cabecera.
                // Con las dos abiertas, el `title` (también su descripción accesible) dice por qué no hace nada: no se abre una tercera.
                aria-label={t("Abrir otra tarea nueva al lado")}
                title={secondOpen ? t("Ya hay dos tareas abiertas") : t("Abrir otra tarea nueva al lado")}
              >
                {/* Mismo texto que el botón original, según el modo de la cabecera (useHeaderFit): «Nueva tarea», «Nueva» o
                    solo el icono. Antes se deducía del ancho, y «Nueva tarea» (unos 120 px) salía como «Nueva». */}
                <Plus size={16} /> {headerFit === "tight" ? null : headerFit === "icons" ? t("Nueva") : t("Nueva tarea")}
              </button>,
              document.body,
            )}
          {/* Lo mismo con «Varias tareas»: en su sitio, encima del fondo, y abre «Varias tareas» al lado. */}
          {primaryOpen && bulkRect &&
            createPortal(
              <button
                type="button"
                tabIndex={-1}
                data-pz-layer
                className={cn("btn-secondary fixed z-[70] whitespace-nowrap shadow-lg", secondOpen && "cursor-default")}
                style={{ left: bulkRect.left, top: bulkRect.top, width: bulkRect.width, height: bulkRect.height }}
                onClick={() => !secondOpen && addSecondBulk()}
                aria-disabled={secondOpen}
                aria-label={t("Abrir «Varias tareas» al lado")}
                title={secondOpen ? t("Ya hay dos tareas abiertas") : t("Abrir «Varias tareas» al lado")}
              >
                {/* Texto solo con la cabecera en `full` (como HEADER_LABEL; antes de medir, igual que la copia de «Nueva tarea»). */}
                <PlusStack size={16} /> {headerFit === "tight" || headerFit === "icons" ? null : t("Varias tareas")}
              </button>,
              document.body,
            )}
        </div>
        </div>

        {/* Móvil: buscador y filtros siempre a mano (fijos a la izquierda) y pestañas de columnas (con scroll lateral). */}
        <div className="flex items-center gap-1 border-b border-slate-200 bg-white py-2 pl-3 md:hidden dark:border-slate-800 dark:bg-slate-900">
          <button
            type="button"
            className={cn("btn-icon relative h-8 w-8 shrink-0", query.trim() && "text-brand-600")}
            onClick={() => {
              const opening = !mobileSearch;
              // El campo está oculto (display: none) hasta que se pinta abierto: se pinta en el acto y se le da el foco dentro
              // del mismo toque (en el móvil, el teclado solo se abre así). Antes había que tocarlo otra vez.
              flushSync(() => setMobileSearch(opening));
              if (opening) mobileSearchRef.current?.focus();
            }}
            aria-label={t("Buscar")}
            aria-expanded={mobileSearch || filtering}
          >
            <Search size={16} />
            {query.trim() && <span className="absolute top-1 right-1 h-2 w-2 rounded-full bg-brand-600" aria-hidden />}
          </button>
          <FilterMenu filters={activeFilters} onChange={changeFilters} labels={labels} kinds={data.kinds} users={data.users} currentUserId={data.currentUserId} priorityEnabled={priorityEnabled} clients={clientOptions} className="shrink-0" />
          <ViewToggle view={view} onChange={changeView} className="ml-0.5" />
          {view === "board" && (
          // Degradado en el borde por el que quedan más pestañas (data-more-left / data-more-right, useScrollEdges).
          <div ref={tabsEdgeRef} className="group/tabs relative ml-0.5 flex min-w-0 flex-1">
          <span aria-hidden className="pointer-events-none absolute inset-y-0 left-0 z-10 w-6 bg-linear-to-r from-white opacity-0 transition-opacity group-data-[more-left]/tabs:opacity-100 dark:from-slate-900" />
          <span aria-hidden className="pointer-events-none absolute inset-y-0 right-0 z-10 w-8 bg-linear-to-l from-white opacity-0 transition-opacity group-data-[more-right]/tabs:opacity-100 dark:from-slate-900" />
          <div data-mobile-tabs className="no-scrollbar flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto pr-3">
            {sortedColumns.map((c) => (
              <MobileTab
                key={c.id}
                active={c.id === activeMobileColumn}
                onClick={() => showMobileColumn(c.id)}
                over={wipExceeded(columnCardCount(c.id), c.wipLimit)}
                title={c.wipLimit != null ? (wipExceeded(columnCardCount(c.id), c.wipLimit) ? t("Límite superado: {n} tarjetas de {limit}", { n: columnCardCount(c.id), limit: c.wipLimit }) : t("Límite de tarjetas: {limit}", { limit: c.wipLimit })) : undefined}
              >
                {c.name} <span className={c.wipLimit == null ? "font-normal" : "font-semibold"}>{c.wipLimit != null ? `${columnCardCount(c.id)} / ${c.wipLimit}` : (items[c.id]?.length ?? 0)}</span>
              </MobileTab>
            ))}
            <NewColumnButton variant="mobile" onCreated={showMobileColumn} />
          </div>
          </div>
          )}
        </div>
        {/* Móvil y tableta: buscador y filtros (en móvil, solo al pulsar el icono de la lupa o con un filtro activo). */}
        <div className={cn("flex items-center gap-2 border-b border-slate-200 bg-white px-3 py-1.5 lg:hidden dark:border-slate-800 dark:bg-slate-900", !(mobileSearch || filtering) && "max-md:hidden")}>
          <div className="relative min-w-0 flex-1">
            <Search size={14} className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-slate-400" aria-hidden />
            <input
              ref={mobileSearchRef}
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  e.preventDefault();
                  setQuery("");
                  e.currentTarget.blur();
                }
              }}
              placeholder={t("Filtrar tarjetas")}
              aria-label={t("Filtrar tarjetas")}
              className="input h-8 w-full [&::-webkit-search-cancel-button]:hidden pr-3 pl-8 text-sm"
            />
          </div>
          {/* En móvil los filtros ya están en la barra de pestañas. */}
          <FilterMenu filters={activeFilters} onChange={changeFilters} labels={labels} kinds={data.kinds} users={data.users} currentUserId={data.currentUserId} priorityEnabled={priorityEnabled} clients={clientOptions} className="max-md:hidden" />
          <ViewToggle view={view} onChange={changeView} className="max-md:hidden" />
          <span className="shrink-0 text-xs text-slate-500">{filtering ? t("{shown} de {total}", { shown: shownCount, total: tasks.length }) : cardCount(t, tasks.length)}</span>
          {(mobileSearch || filtering) && (
            <button
              type="button"
              className="btn-icon h-8 w-8 shrink-0 md:hidden"
              onClick={() => {
                setQuery("");
                changeFilters(EMPTY_FILTERS);
                setMobileSearch(false);
              }}
              aria-label={t("Quitar el filtro")}
            >
              <X size={16} />
            </button>
          )}
        </div>
        {/* Ningún resultado en todo el tablero: aviso con la salida a mano (las columnas dicen «Ninguna tarjeta coincide»). */}
        {view === "board" && filtering && shownCount === 0 && (
          <div role="status" data-no-matches className="mx-3 mt-2 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 rounded-lg bg-slate-100 px-3 py-2 text-sm text-slate-600 md:mx-4 dark:bg-slate-800 dark:text-slate-300">
            {t("Ninguna tarjeta coincide con el filtro.")}
            <button
              type="button"
              className="font-medium text-brand-700 underline-offset-2 hover:underline dark:text-brand-300"
              onClick={(e) => {
                focusWhenGone(e.currentTarget, () => (searchRef.current?.getClientRects().length ? searchRef.current : document.querySelector<HTMLElement>("[data-task-card]")));
                setQuery("");
                changeFilters(EMPTY_FILTERS);
              }}
            >
              {t("Limpiar filtros")}
            </button>
          </div>
        )}
        {introText && <ProjectIntroNotice description={introText} byPeople={view !== "list" && page.project.templateKey === PEOPLE_TEMPLATE} />}
        {view === "list" ? <ListView tasks={tasks} matchingIds={matchingIds} filtering={filtering} /> : dndBoard}

        <FloatingCreateButtons
          // Con un diálogo de tarea abierto no se pintan: el diálogo ya tiene sus propios accesos y los flotantes no deben
          // quedar nunca encima de su pie («Crear tarea», «Guardar»).
          hidden={primaryOpen}
          onBulk={() => openBulk(activeMobileColumn)}
          onNew={() => setNewTask({ columnId: activeMobileColumn })}
          fullReason={mobileColumnFull}
          onFull={(reason) => toast(reason, "error")}
        />

        <SelectionBarHost
          columns={sortedColumns}
          nextReleaseColumn={nextReleaseColumn}
          onMove={moveSelected}
          onArchive={archiveSelected}
          onDelete={deleteSelected}
          onRelease={!usesReleases ? undefined : () => {
            const selected = stores.selection.get();
            const ids = sortedColumns.flatMap((c) => (baseItems[c.id] ?? []).filter((id) => selected.has(id)));
            // Con selección solo van las elegidas (las fijas entran únicamente desde «Generar release»).
            setRelease({ taskIds: ids, preselected: ids });
          }}
          onClear={() => {
            barFocus()(stores.selection.get());
            setSelected(new Set());
          }}
        />


        {openTask && (
          <TaskDialog
            // Con un enlace a la tarea, el detalle ya está abierto cuando se lee su borrador: se monta de nuevo con él.
            key={editDraft?.taskId === openTask.id ? `${openTask.id}:borrador` : openTask.id}
            task={openTask}
            gone={openGone}
            draft={editDraft?.taskId === openTask.id ? editDraft : null}
            onClose={() => {
              const closedId = openTask.id;
              setOpenTaskId(null);
              setEditDraft(null);
              setGoneTask(null);
              restoreCardFocus(closedId, () => !!openTaskRef.current);
            }}
            side={secondOpen ? "left" : "center"}
            onAddSecond={secondOpen ? undefined : addSecond}
            onAddSecondBulk={secondOpen ? undefined : addSecondBulk}
          />
        )}
        {newTask && (
          <NewTaskDialog
            side={secondOpen ? "left" : "center"}
            onAddSecond={secondOpen ? undefined : addSecond}
            onAddSecondBulk={secondOpen ? undefined : addSecondBulk}
            initialColumnId={newTask.columnId}
            initialEvergreen={newTask.evergreen}
            initialFiles={newTask.files}
            draft={newTask.draft}
            autosave
            onClose={() => setNewTask(null)}
          />
        )}
        {secondNew && (
          <NewTaskDialog
            initialColumnId={secondNew.columnId}
            side={primaryOpen ? "right" : "center"}
            pickProject
            onClose={() => setSecondNew(null)}
          />
        )}
        {secondBulk && <BulkTaskDialog side={primaryOpen ? "right" : "center"} pickProject onClose={() => setSecondBulk(false)} />}
        {helpOpen && <ShortcutsHelp onClose={() => setHelpOpen(false)} />}
        {(archivedOpen || wantsArchived) && <ArchivedDialog onClose={closeArchived} />}
        {bulk && (
          <BulkTaskDialog
            initialColumnId={bulk.columnId}
            draft={bulk.draft}
            autosave
            onClose={() => setBulk(null)}
            onImport={(text) => {
              setBulk(null);
              setImporting({ text });
            }}
          />
        )}
        {importing && <ImportTasksDialog initialText={importing.text} onClose={() => setImporting(null)} />}
        {planColumn && <AiPlanDialog column={planColumn} onClose={() => setPlanColumnId(null)} />}
        {release && (
          <ReleaseDialog
            tasks={release.taskIds.map((id) => taskById.get(id)).filter((t): t is BoardTask => !!t)}
            preselected={release.preselected}
            saved={release.draft}
            hiddenByFilter={matchingIds ? release.taskIds.filter((id) => !matchingIds.has(id)).length : 0}
            templates={data.templates}
            projectTemplates={data.projectTemplates}
            onClose={() => setRelease(null)}
            onDeployed={(result) => {
              setRelease(null);
              setSelected(new Set());
              const moved = new Map(result.moved.map((m) => [m.id, m]));
              const archived = new Set(result.archived);
              setTasks((prev) =>
                prev
                  .filter((t) => !archived.has(t.id))
                  .map((t) => (moved.has(t.id) ? { ...t, columnId: moved.get(t.id)!.columnId, position: moved.get(t.id)!.position } : t)),
              );
              result.spawned?.forEach(upsertTask);
            }}
          />
        )}
      </div>
    </BoardContext.Provider>
  );
}

/**
 * Botones flotantes de crear (móvil y tableta). Con cualquier diálogo abierto no se ven (`data-board-fab`, globals.css).
 * Mientras hay selección se retiran: la barra de selección ocupa el pie
 * de la pantalla con sus acciones y así ni la tapan ni quedan tapados (vuelven al limpiar la selección).
 * `fullReason`: la columna en la que crearía el «+» (la que se ve en el móvil) no admite más tareas («Programa del curso»
 * con el tope de sesiones). El «+» se ve desactivado, como el de la cabecera de la columna, pero sigue respondiendo al
 * toque: en vez de abrir «Nueva tarea» (que el servidor rechazaría al crear) dice por qué (`onFull`). «Crear varias
 * tareas» sigue disponible: su diálogo deja elegir otra columna.
 */
function FloatingCreateButtons({ onBulk, onNew, fullReason, onFull, hidden }: { onBulk: () => void; onNew: () => void; fullReason: string | null; onFull: (reason: string) => void; hidden: boolean }) {
  const t = useT();
  const selecting = useSelectionSize() > 0;
  // Con un diálogo abierto se ocultan sin quitarlos (transparentes, no `invisible`, que les quitaría el foco antes de que el
  // diálogo lo anote): al cerrarlo, el foco vuelve al botón que lo abrió. Un segundo toque
  // seguido sobre «Crear tarea» o «Guardar» caía en el «+» recién reaparecido debajo y abría otra tarea.
  const shownAt = useRef(0);
  useLayoutEffect(() => {
    if (!hidden) shownAt.current = performance.now();
  }, [hidden]);
  const tooSoon = (e: React.MouseEvent) => e.detail > 0 && performance.now() - shownAt.current < 400;
  if (selecting) return null;
  return (
    <>
      <button
        onClick={(e) => { if (!tooSoon(e)) onBulk(); }}
        data-board-fab
        data-dialog-open={hidden || undefined}
        className="data-dialog-open:pointer-events-none data-dialog-open:opacity-0 fixed right-[calc(env(safe-area-inset-right)+1.625rem)] bottom-[calc(env(safe-area-inset-bottom)+5.5rem)] z-30 flex h-11 w-11 items-center justify-center rounded-full border border-slate-200 bg-white text-brand-600 shadow-lg hover:bg-slate-50 active:scale-95 lg:hidden dark:border-slate-700 dark:bg-slate-800 dark:text-brand-300"
        aria-label={t("Crear varias tareas")}
      >
        <PlusStack size={22} />
      </button>
      <button
        onClick={(e) => { if (tooSoon(e)) return; if (fullReason) onFull(fullReason); else onNew(); }}
        data-board-fab
        data-dialog-open={hidden || undefined}
        className={cn(
          "fixed right-[calc(env(safe-area-inset-right)+1.25rem)] bottom-[calc(env(safe-area-inset-bottom)+1.25rem)] z-30 flex h-14 w-14 items-center justify-center rounded-full shadow-lg data-dialog-open:pointer-events-none data-dialog-open:opacity-0 lg:hidden",
          // Desactivado: gris y opaco (con transparencia se verían las tarjetas a través).
          fullReason
            ? "cursor-not-allowed bg-slate-300 text-slate-500 dark:bg-slate-700 dark:text-slate-400"
            : "bg-brand-600 text-on-brand shadow-brand-600/30 hover:bg-brand-700 active:scale-95",
        )}
        aria-label={t("Nueva tarea o captura")}
        aria-disabled={fullReason ? true : undefined}
        title={fullReason ?? undefined}
        data-column-full={fullReason ? true : undefined}
      >
        <Plus size={26} />
      </button>
    </>
  );
}

/** La barra de selección se suscribe al contador por su cuenta: seleccionar no redibuja el tablero entero. */
function SelectionBarHost(props: Omit<React.ComponentProps<typeof SelectionBar>, "count">) {
  const count = useSelectionSize();
  if (count === 0) return null;
  return <SelectionBar count={count} {...props} />;
}
