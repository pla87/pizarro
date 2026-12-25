"use client";

import { retryKeys } from "@/lib/retry-key";
import { takePrefetchedTaskDetail } from "./taskDetailPrefetch";
import { Archive, ArrowLeft, Check, ChevronDown, Copy, Download, ExternalLink, File as FileIcon, FileArchive, FileAudio, FileCode, FileSpreadsheet, FileText, FileVideo, GripVertical, Loader2, Pencil, Plus, Presentation, Trash2, TriangleAlert, X } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import {
  addSubtask, addSubtasks, archiveTask, deleteAttachment, deleteSubtask, deleteTask, deleteTaskLink, getTaskDetail,
  changeTaskKind, getTaskJson, moveTask, pasteTaskJson, reorderSubtask, restoreTaskSnapshot, updateSubtask, updateTask,
} from "@/actions/tasks";
import { undoChecked, undoEntry } from "@/actions/undo";
import { closestCenter, DndContext, KeyboardSensor, PointerSensor, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { arrayMove, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { useIntlLocale, useLocale, useT } from "@/i18n/client";
import { dueStatus, fullYear } from "@/lib/dates";
import { mentionsToPlain } from "@/lib/mentions";
import { defaultRecurrenceDay, type RecurrenceRule } from "@/lib/recurrence-date";
import { COLOR_NAME, hasEvergreenTasks, kindBadgeStyle, MAX_SUBTASKS, MAX_TITLE, swatchBorder } from "@/lib/constants";
import type { AttachmentInfo, BoardTask, KindOption, SubtaskInfo, TaskDetail, TaskLinkInfo, UserOption } from "@/lib/types";
import { ColorPicker } from "../ui/ColorPicker";
import { LabelToggles } from "./LabelToggles";
import { cn } from "../ui/cn";
import { DescriptionField } from "../ui/DescriptionField";
import { DescriptionTools, descriptionTooLong } from "../ui/DescriptionTools";
import { GoogleFileIcon } from "../ui/googleFiles";
import { isTooLong } from "@/lib/char-count";
import { MAX_DESCRIPTION } from "@/lib/constants";
import { Markdown } from "../ui/Markdown";
import type { MentionCommand } from "../ui/MentionTextarea";
import { Lightbox } from "../ui/Lightbox";
import { Modal } from "../ui/Modal";
import { Popover } from "../ui/Popover";
import { kindChangeNotice, kindDescriptionChange, switchKindDescription, switchKindTitle } from "@/lib/kinds-special";
import { useConfirm } from "../ui/ConfirmDialog";
import { copyText } from "../ui/clipboard";
import { pasteAsOneLine } from "../ui/textarea-edit";
import { attachablePasteFiles, pasteClaimed, pastedFiles, usePasteFiles } from "../ui/pasteFiles";
import { actionTextFits, readOneTask, strictJsonFormat, TASK_JSON_MAX_CHARS } from "@/lib/task-json";
import { acceptsPastedText, copyTextLater, eventIsFor, hasTextSelection, isCopyKey } from "./taskClipboard";
import { TaskJsonButtons } from "./TaskJsonButtons";
import { isSessionExpiredMessage, useToast } from "../ui/Toast";
import { BAD_DATE } from "../ui/typedDate";
import { isOfflineMessage, loadWhenOnline } from "@/lib/connection";
import { actionThrowMessage } from "@/lib/stale-action";
import { textHash, type TextSince } from "@/lib/text-version";
import { showAssignedNotice } from "./assignNotice";
import { boardClients, useBoard } from "./context";
import { focusWhenGone, keepFocusNear } from "@/components/ui/keep-focus";
import { subtaskDragA11y } from "./drag-a11y";
import { isTypingTarget, useShortcut } from "./shortcuts";
import { RecurrencePicker } from "./RecurrencePicker";
import { TaskViewers } from "./TaskViewers";
import { useLiveSubtasks } from "./liveSubtasks";
import { Comments } from "./TaskComments";
import { FollowToggle } from "./FollowToggle";
import { CopyTaskLink } from "./CopyTaskLink";
import { TaskHistory } from "./TaskHistory";
import { TitleField } from "./TitleField";
import { BlockerPicker } from "./BlockerPicker";
import { createAndOpenGoogleFile, shareWarning } from "./google";
import { AttachLimitHint } from "./AttachLimitHint";
import { attachmentRefIds } from "@/lib/attachment-refs";
import { attachmentTotalsOf } from "@/lib/attachment-totals";
import { UploadProgress } from "./UploadProgress";
import { FileButtons } from "./FileButtons";
import { FileDropOverlay } from "./FileDropOverlay";
import { batchErrorMessage, createProgressAggregator, formatBytes, isImageFile, monotonicTotals, skippedMessage, uploadBatch, useFileDrop, type BatchProgress } from "./upload";
import { discardHeldUploads, hasHeldUploads, holdUpload, openUploader, type HeldUpload } from "./heldUploads";
import { planUploads } from "@/lib/upload-queue";
import { appTimeZone, formatDate } from "@/lib/format";
import { normalizeLinkUrl } from "@/lib/link-url";
import { sortByFileName } from "@/lib/attachment-sort";
import { subtaskBatch, subtaskLines } from "@/lib/subtask-lines";
import { fieldsError, fieldsFormOf, fieldsPatch, TaskFieldsGroup, type FieldsForm } from "./TaskFieldsGroup";
import { loneHalfBeforeCost } from "@/lib/task-fields";
import { editDraftKey, readCommentDraft, readCommentEditDraft, readSubtaskDraft, saveCommentEditDraft, saveSubtaskDraft, storedRetryKeys, subtaskDraftKey, useDraftAutosave, type EditTaskDraft } from "./drafts";
import { setUndoTask, UNDONE_EVENT } from "../undo-context";
import { useIsMobile } from "../ui/useIsMobile";
import { UndoButton } from "../UndoButton";
import { subtasksDidNotFit } from "./count-texts";
import { copyTypedAction, toastTypedNotSaved, useTypedText } from "./typedText";
import { anchorFromPoint } from "../ui/editAnchorDom";
import type { EditAnchor } from "@/lib/edit-anchor";
import { undoneText } from "../undo-text";
import { undoAsking } from "../undoAsking";
import { forgetTaskReturn, rememberTaskReturn, taskReturnFor } from "./taskReturn";

export function TaskDialog({ task, onClose: close, side, onAddSecond, onAddSecondBulk, draft, gone }: {
  task: BoardTask;
  onClose: () => void;
  /** La tarea ya no está en el tablero (otra persona la borró o archivó): el aviso. El diálogo lo muestra y se cierra. */
  gone?: string;
  side?: "left" | "right" | "center";
  onAddSecond?: () => void;
  onAddSecondBulk?: () => void;
  /** Borrador recuperado (la página se cerró con la tarea abierta). */
  draft?: EditTaskDraft | null;
}) {
  const t = useT();
  const locale = useIntlLocale();
  const uiLocale = useLocale();
  const board = useBoard();
  const toast = useToast();
  const confirm = useConfirm();
  const mobile = useIsMobile();
  const sc = useShortcut();
  const [detail, setDetail] = useState<TaskDetail | null>(null);
  const [title, setTitle] = useState(draft?.title ?? task.title);
  // Descripción en edición (la comunica el editor): para el botón Guardar y el borrador local.
  // Con un borrador recuperado, desde el principio: si se sale antes de que el editor lo comunique, no se borra.
  const descDraft = useRef<string | null>(draft?.description ?? null);
  // Texto vivo de la descripción abierta (sin el retardo del borrador): lo que Guardar debe enviar.
  const descLive = useRef<string | null>(null);
  // Las subtareas (nueva a medio escribir, renombrado en curso) se guardan con este callback al pulsar Guardar.
  const flushSubtasks = useRef<(() => Promise<boolean>) | null>(null);
  const [draftUsed, setDraftUsed] = useState(false);
  // Borrador local cada 5 s: al volver tras cerrar la página, la tarea se reabre con lo escrito.
  // Solo hay borrador si queda algo sin guardar; si no, se borra (no se reabre una tarea ya cerrada).
  const discardDraft = useDraftAutosave(editDraftKey(board.currentUserId, board.project.id, task.id), draft, (): EditTaskDraft | null | undefined => {
    const desc = descDraft.current;
    const descChanged = desc !== null && desc !== (detail?.description ?? "");
    // Sin el detalle cargado aún no se sabe si hay algo que guardar: no se toca lo que hubiera.
    if (title === task.title && !descChanged) return detail ? null : undefined;
    // Sin el detalle (sin red), un borrador recuperado conserva la versión de la que partió: sin ella, guardarlo después
    // pisaba sin avisar lo que otra persona hubiera escrito entretanto.
    const base = detail ? { base: detail.textVersion } : draft && "base" in draft ? { base: draft.base } : {};
    return { taskId: task.id, ...base, ...(title !== task.title ? { title } : {}), ...(descChanged ? { description: desc } : {}) };
  });
  const onClose = () => {
    discardDraft();
    forgetTaskReturn();
    close();
  };
  // Subtarea nueva a medio escribir (la comunica la lista de subtareas): cerrar con ella pide confirmación.
  const subtaskDraftPending = useRef<(() => boolean) | null>(null);
  // ¿La descripción abierta tiene cambios de la persona? (la comunica el editor; ver DescriptionEditor).
  const descDirtyCheck = useRef<(() => boolean) | null>(null);
  // Cambia el texto de la descripción abierta sin cerrarla ni darlo por guardado (lo da el editor; ver changeKind).
  // Devuelve cómo volver al texto y al aviso de antes si el cambio de tipo no se guarda (solo si nada ha cambiado después).
  const descReplace = useRef<((markdown: string, templated: KindTemplateChange) => () => void) | null>(null);
  // Espera a las imágenes que se suben en la descripción abierta (lo da el editor; ver saveAndClose).
  const descUploadWait = useRef<(() => Promise<string | null> | null) | null>(null);
  // ¿Hay un comentario en edición con cambios? (lo comunica la lista de comentarios).
  const commentEditDirty = useRef<(() => boolean) | null>(null);
  /** Borra los borradores de la subtarea nueva y del comentario en edición (se guardan al escribir). */
  const dropTypedDrafts = () => {
    saveSubtaskDraft(board.currentUserId, task.id, "");
    saveCommentEditDraft(board.currentUserId, task.id, null);
  };
  /** Al descartar lo escrito: el de un comentario que aún no se ha cargado, por el que no se ha preguntado, se queda. */
  const discardTyped = () => {
    if (commentEditDirty.current?.()) dropTypedDrafts();
    else saveSubtaskDraft(board.currentUserId, task.id, "");
  };
  // Cierre en curso: «confirming» mientras se pregunta, «discarding» tras «Descartar cambios». En ambos, salir del campo
  // de renombrar una subtarea no la guarda: al abrirse la pregunta el campo pierde el foco (atrás en el móvil, clic fuera)
  // y antes eso guardaba el renombrado aunque luego se eligiera descartar.
  const closeGuard = useRef<"idle" | "confirming" | "discarding">("idle");
  const blurHeld = useCallback(() => closeGuard.current !== "idle", []);
  // El último guardado del título o del enlace falló (sin conexión, sesión caducada…) y lo escrito sigue en el campo:
  // cerrar pregunta antes de descartarlo (ver requestClose).
  const textSaveFailed = useRef(false);
  // Último guardado en curso del título o del enlace (para esperar su resultado al cerrar).
  const textSaving = useRef<Promise<boolean> | null>(null);
  /** Título o enlace escritos que difieren de lo guardado tras un guardado fallido (lee lo último, también tras esperar). */
  const unsavedAfterFailure = (): boolean => {
    if (!textSaveFailed.current) return false;
    const { title: typed, link: typedLink } = textState.current;
    const saved = board.getTask(task.id) ?? task;
    const value = typed.trim();
    return (!!value && value !== saved.title) || normalizeLinkUrl(typedLink) !== (saved.linkUrl ?? "");
  };
  /**
   * Cerrar con la X, clic fuera, Escape o el botón atrás: si la descripción tiene cambios sin guardar, hay una subtarea a
   * medio escribir o renombrándose, o un comentario en edición con cambios, se pregunta antes de descartarlos; sin cambios
   * se cierra directamente. Lo que se guarda al salir de su campo (título, enlace, campos opcionales) se guarda también al
   * cerrar. `false` si no se cerró. Con `next` (abrir otra tarea desde un enlace del detalle), en vez de cerrar se hace eso,
   * tras las mismas preguntas: antes el enlace sustituía el detalle y lo escrito sin guardar se perdía sin aviso.
   */
  const requestClose = (): Promise<boolean> => closeOr();
  const closeOr = async (next?: () => void): Promise<boolean> => {
    if (!(await confirmLeave())) return false;
    discardTyped();
    if (next) {
      // Si `next` no desmonta el diálogo (otra tarea que no se puede abrir), que se pueda seguir cerrando.
      closeGuard.current = "idle";
      discardDraft();
      next();
      return true;
    }
    onClose();
    return true;
  };
  /** Las preguntas antes de dejar el detalle con algo sin guardar (al cerrar, al ir a otra tarea y al archivar). `false`: seguir editando. */
  const confirmLeave = async (archiving = false): Promise<boolean> => {
    if (closeGuard.current !== "idle") return false;
    const desc = descLive.current;
    const descDirty = desc !== null && desc !== (detail?.description ?? "") && (descDirtyCheck.current?.() ?? true);
    const subDirty = subtaskDraftPending.current?.() ?? false;
    const commentDirty = commentEditDirty.current?.() ?? false;
    if (descDirty || subDirty || commentDirty) {
      closeGuard.current = "confirming";
      const ok = await confirm({
        title: t("Cambios sin guardar"),
        message: archiving ? t("Hay cambios sin guardar en esta tarea. ¿Archivarla y descartarlos?") : [descDirty, subDirty, commentDirty].filter(Boolean).length > 1
          ? descDirty && subDirty && !commentDirty
            ? t("La descripción tiene cambios sin guardar y hay una subtarea a medio escribir. ¿Cerrar la tarea y descartarlos?")
            : t("Hay varios cambios sin guardar (descripción, subtareas o un comentario en edición). ¿Cerrar la tarea y descartarlos?")
          : descDirty
            ? t("La descripción tiene cambios sin guardar. ¿Cerrar la tarea y descartarlos?")
            : subDirty
              ? t("Hay una subtarea a medio escribir. ¿Cerrar la tarea y descartarla?")
              : t("Estás editando un comentario y tiene cambios sin guardar. ¿Cerrar la tarea y descartarlos?"),
        confirmLabel: archiving ? t("Archivar") : t("Descartar cambios"),
        cancelLabel: t("Seguir editando"),
        danger: true,
      }).catch(() => false);
      closeGuard.current = ok ? "discarding" : "idle";
      if (!ok) return false;
    }
    // Título o enlace escritos y sin guardar: al salir del campo se guardan (abajo) y se espera a ver si se guardaron.
    const textPending = textSaveFailed.current || (!!title.trim() && title.trim() !== task.title) || normalizeLinkUrl(link) !== (task.linkUrl ?? "");
    // Salir del campo con el foco guarda lo que se guarda al salir (blur): sin esto, Escape o el clic fuera lo perdían.
    // Tras «Descartar cambios» el renombrado de una subtarea no se guarda (ver closeGuard).
    const active = document.activeElement;
    if (active instanceof HTMLElement && rootRef.current?.closest("[role=dialog]")?.contains(active)) active.blur();
    if (textPending && closeGuard.current === "idle") {
      // Si no se pudo guardar (sin conexión, sesión caducada, otro error), lo escrito sigue en el campo: antes el diálogo se
      // cerraba igual y se perdía, borrador incluido. Ahora se pregunta.
      closeGuard.current = "confirming";
      // El guardado empieza al salir del campo (justo arriba): se espera a su resultado.
      await new Promise((r) => setTimeout(r, 0));
      await textSaving.current;
      const ok = !unsavedAfterFailure() || await confirm({
        title: t("Cambios sin guardar"),
        message: archiving ? t("No se ha podido guardar el título o el enlace. ¿Archivar la tarea y descartarlo?") : t("No se ha podido guardar el título o el enlace. ¿Cerrar la tarea y descartarlo?"),
        confirmLabel: archiving ? t("Archivar") : t("Descartar cambios"),
        cancelLabel: t("Seguir editando"),
        danger: true,
      }).catch(() => false);
      closeGuard.current = "idle";
      if (!ok) return false;
    }
    return true;
  };
  /**
   * Abre otra tarea en lugar de esta (enlaces de «Bloqueada por» y «Bloquea a»). El detalle nuevo ofrece volver a esta
   * («← Volver a «…»», taskReturn.ts); al volver no se ofrece ir otra vez hacia delante.
   */
  const goToTask = (id: string, remember = true) => {
    void closeOr(() => {
      if (remember) rememberTaskReturn(task.id, id);
      else forgetTaskReturn();
      board.openTask(id);
    });
  };
  // Se llegó aquí desde el enlace de otra tarea (que siga en el tablero): «← Volver a «…»» en la cabecera.
  const [backId] = useState(() => taskReturnFor(task.id));
  const backTask = backId ? board.getTask(backId) : undefined;

  // Si el título cambia desde fuera (otra persona, deshacer, recarga tras un conflicto), se muestra el nuevo, pero solo
  // si no se está editando: lo que se esté escribiendo (distinto de lo que se mostraba) no se pisa, como el enlace. Antes
  // se sustituía siempre y, cuando otra persona guardaba su título, lo escrito aquí se perdía sin aviso. Al guardarlo, se
  // envía el título sobre el que se escribió (`titleBase`, que no sigue al de la tarjeta mientras se edita), así que el
  // servidor responde con el conflicto y el aviso ofrece «Copiar tu texto» (ver `save`). Si el guardado falla, la
  // tarjeta vuelve a lo guardado y el campo, que mostraba lo enviado, pasa al título actual.
  const [shownTitle, setShownTitle] = useState(task.title);
  if (shownTitle !== task.title) {
    setShownTitle(task.title);
    if (title === shownTitle) setTitle(task.title);
  }
  // Se incrementa al cambiar la descripción desde fuera del editor para que se remonte con el texto nuevo.
  const [descVersion, setDescVersion] = useState(0);
  // Se incrementa cuando otra persona (u otra pestaña) cambia la descripción: el editor muestra la nueva sin remontarse
  // (ver DescriptionEditor, `remote`).
  const [descRemote, setDescRemote] = useState(0);
  const [link, setLink] = useState(task.linkUrl ?? "");
  // Como el título: si el enlace cambia desde fuera (deshacer, otra persona), se muestra el nuevo. Sin esto el campo
  // seguía con el anterior y «Guardar» lo volvía a escribir, deshaciendo el cambio ajeno.
  const [shownLink, setShownLink] = useState(task.linkUrl ?? "");
  if (shownLink !== (task.linkUrl ?? "")) {
    setShownLink(task.linkUrl ?? "");
    // Lo que se esté escribiendo (distinto de lo que se mostraba) no se pisa.
    if (link === shownLink) setLink(task.linkUrl ?? "");
  }
  // Campos opcionales del proyecto: formulario local que se guarda al salir de cada campo.
  const enabledFields = board.project.taskFields;
  const [fieldsForm, setFieldsForm] = useState<FieldsForm>(() => fieldsFormOf(task));
  const savedFieldsSig = JSON.stringify(fieldsFormOf(task));
  const [shownFields, setShownFields] = useState(savedFieldsSig);
  if (shownFields !== savedFieldsSig) {
    // Cambió lo guardado (al guardar un campo, deshacer, otra persona): se muestra lo nuevo, pero solo en los campos que
    // cambiaron. Antes se reponía el formulario entero y, al guardarse el coste, se borraban las horas que se estaban
    // escribiendo en ese momento.
    const before = JSON.parse(shownFields) as FieldsForm;
    const saved = fieldsFormOf(task);
    setShownFields(savedFieldsSig);
    setFieldsForm((cur) => {
      const next = { ...cur };
      for (const k of Object.keys(saved) as (keyof FieldsForm)[]) if (saved[k] !== before[k]) (next as Record<string, unknown>)[k] = saved[k];
      return next;
    });
  }
  const [uploading, setUploading] = useState(0);
  // Subidas en curso por clase: cada una reserva el hueco de su miniatura (o de su fila) hasta que llega el adjunto. Sin
  // esto el detalle (centrado y con la altura de su contenido) crecía al terminar y saltaba hacia arriba bajo el ratón.
  const [pending, setPending] = useState({ images: 0, files: 0 });
  const [progress, setProgress] = useState<BatchProgress | null>(null);
  // Varias tandas a la vez suman en un solo progreso, que se limpia cuando acaban todas.
  const [progressAgg] = useState(() => createProgressAggregator(setProgress));
  // «Descartar cambios» o cerrar el diálogo aborta las subidas que aún no han empezado (las que van en curso terminan).
  const uploadAbort = useRef(new AbortController());
  useEffect(() => {
    return () => uploadAbort.current.abort();
  }, []);
  // Una subida se rechazó por el máximo de adjuntos de la tarea: se resalta el total hasta que se borre algo.
  const [totalRejected, setTotalRejected] = useState(false);
  const [lightbox, setLightbox] = useState<number | null>(null);

  // Cómo estaba la tarea al abrir el diálogo (para «Descartar cambios»): la tarjeta al montar y el detalle en su primera carga.
  const initialTask = useRef(task);
  const initialDetail = useRef<TaskDetail | null>(null);
  /** Adjuntos subidos desde este diálogo que siguen puestos (ver editedSinceOpen). */
  const uploadedHere = useRef(new Set<string>());
  // Desde cuándo cuenta lo que se hace en el diálogo: la hora del servidor al cargar el detalle (sin depender del reloj
  // del navegador) o, si no llegó a cargarse, la del navegador al abrirlo.
  const [openedAtLocal] = useState(() => new Date().toISOString());
  const [cancelling, setCancelling] = useState(false);
  // Versión del texto contra la que se guarda: la del detalle, adelantada al instante por cada guardado propio (ver `save`).
  // `ownTextVersion`: la del último guardado de texto de este diálogo («Descartar cambios» la usa: lo que cambie después, aunque
  // sea desde otra pestaña, no se pisa).
  const textVersion = useRef<string | null | undefined>(undefined);
  const ownTextVersion = useRef<string | null | undefined>(undefined);
  const textSaves = useRef<Promise<unknown>>(Promise.resolve());
  useLayoutEffect(() => {
    textVersion.current = detail?.textVersion;
  }, [detail?.textVersion]);

  // Borrador recuperado: su texto se escribió sobre una versión anterior (la de `base`), y se guarda contra ella.
  const draftBaseAtOpen = draft && draft.taskId === task.id && (draft.title !== undefined || draft.description !== undefined) && (typeof draft.base === "string" || draft.base === null) ? draft.base : undefined;
  const draftBase = useRef(draftBaseAtOpen);
  // Texto sobre el que se escribe (para que el servidor compruebe el conflicto campo a campo, ver text-version.ts): el
  // título que se mostraba al empezar a escribirlo (sigue al de la tarjeta mientras no se edita) y la descripción cargada
  // o guardada aquí por última vez. Con un borrador recuperado no se sabe (se escribió sobre una versión anterior): hasta
  // el primer guardado se envía solo la versión y cualquier cambio posterior del texto es un conflicto, como antes.
  const titleBase = useRef(task.title);
  const descBase = useRef<string | null>(null);
  const knownBase = useRef(draftBaseAtOpen === undefined);
  // Guardados del título en curso: la tarjeta ya muestra el título enviado (optimista), que no es aún el del servidor.
  const titleSaves = useRef(0);
  useEffect(() => {
    if (title === shownTitle && !titleSaves.current) titleBase.current = shownTitle;
  });
  const textSince = (): string | null | TextSince => {
    const version = textVersion.current !== undefined ? textVersion.current : task.textVersion;
    if (!knownBase.current) return version;
    return { version, title: textHash(titleBase.current), ...(descBase.current !== null ? { description: textHash(descBase.current) } : {}) };
  };
  // Sin red (también la petición adelantada al hacer clic) se repite sola al volver la conexión: antes se quedaba el
  // esqueleto para siempre, también con la red ya de vuelta.
  useEffect(() => {
    let first = true;
    return loadWhenOnline(
      () => {
        const prefetched = first ? takePrefetchedTaskDetail(task.id) : null;
        first = false;
        return prefetched ?? getTaskDetail(task.id);
      },
      (res) => {
        if (!res.ok) return toast(res.error, "error");
        initialDetail.current ??= res.data;
        const base = draftBase.current;
        draftBase.current = undefined;
        // Con un borrador recuperado, lo escrito se apoya en una versión anterior: no se sabe sobre qué título y
        // descripción, así que se comprueba todo el texto (ver `textSince`) hasta el primer guardado.
        knownBase.current = base === undefined;
        descBase.current = res.data.description;
        setDetail(base !== undefined ? { ...res.data, textVersion: base } : res.data);
      },
      (err) => toast(actionThrowMessage(err, t), "error"),
    );
  }, [task.id, toast, t]);

  // Texto cambiado desde fuera (otra persona u otra pestaña, en vivo). El título nuevo ya lo muestra el campo si no se
  // está editando (ver `shownTitle`); la descripción se vuelve a leer y, si cambió y aquí no se está editando, se muestra
  // la nueva (antes se seguía viendo la anterior). Sin nada en edición, la versión del texto avanza con ella; si se está
  // editando un campo, se queda en la versión sobre la que se escribe y, al guardarlo, el servidor avisa si otra persona
  // cambió ese mismo campo (un cambio en el otro campo no es un conflicto, ver `textSince`).
  const seenText = useRef(task.textVersion);
  // Cuántas veces se ha vuelto a leer la descripción del servidor (`reload`, cambio desde fuera). `textState` va un dibujo
  // por detrás: justo después de un `reload` aún tiene el detalle de antes, así que no sirve para saber si se recargó.
  const descReloads = useRef(0);
  const textState = useRef({ detail, title, shownTitle, version: task.textVersion, link });
  useEffect(() => {
    textState.current = { detail, title, shownTitle, version: task.textVersion, link };
  });
  /** ¿La descripción abierta tiene cambios de la persona? */
  const editingDescription = () => {
    const { detail: d } = textState.current;
    const desc = descLive.current;
    return !!d && desc !== null && desc !== d.description && (descDirtyCheck.current?.() ?? true);
  };
  const editingText = () => textState.current.title !== textState.current.shownTitle || editingDescription();
  useEffect(() => {
    if (task.textVersion === seenText.current) return;
    seenText.current = task.textVersion;
    if (!detail || detail.textVersion === task.textVersion) return;
    let alive = true;
    void getTaskDetail(task.id).catch(() => null).then((res) => {
      const { detail: d, version } = textState.current;
      if (!alive || !res?.ok || !d || res.data.textVersion !== version) return;
      const fresh = res.data.description;
      const changedRemotely = fresh !== d.description;
      const reloadDesc = changedRemotely && !editingDescription();
      // Con cambios propios en la descripción abierta (también si el cambio es de la misma persona en otra pestaña) no se
      // pisa lo escrito: se pone la guardada como «inicial» del editor, que avisa en ámbar de que ha cambiado. La base
      // (`descBase`) y la versión del texto no avanzan: al guardar, el servidor sigue detectando el conflicto.
      const warnTyped = changedRemotely && !reloadDesc;
      if (reloadDesc) {
        descBase.current = fresh;
        descReloads.current++;
      }
      const advance = !editingText();
      if (!reloadDesc && !warnTyped && !advance) return;
      setDetail((cur) => (cur ? { ...cur, ...(reloadDesc || warnTyped ? { description: fresh } : {}), ...(advance ? { textVersion: res.data.textVersion } : {}) } : cur));
      if (reloadDesc || warnTyped) setDescRemote((n) => n + 1);
    });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- solo al cambiar la versión del texto de la tarjeta
  }, [task.textVersion]);

  // Indicador «Guardando… / Guardado»: cuenta los guardados en curso de este diálogo.
  const [saving, setSaving] = useState(0);
  const [justSaved, setJustSaved] = useState(false);
  const savedTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(savedTimer.current), []);
  // «Tarea copiada» / «Tarea pegada»: el mismo indicador, con otro texto, durante el mismo rato.
  const [notice, setNotice] = useState<string | null>(null);
  const showNotice = (text: string, ms = 2500) => {
    clearTimeout(savedTimer.current);
    setJustSaved(false);
    setNotice(text);
    savedTimer.current = setTimeout(() => setNotice(null), ms);
  };
  const tracked = async <T extends { ok: boolean }>(p: Promise<T>): Promise<T> => {
    clearTimeout(savedTimer.current);
    setJustSaved(false);
    setNotice(null);
    setSaving((n) => n + 1);
    try {
      const res = await board.track(p);
      if (res.ok) {
        setJustSaved(true);
        savedTimer.current = setTimeout(() => setJustSaved(false), 2500);
      }
      return res;
    } finally {
      setSaving((n) => n - 1);
    }
  };

  /**
   * Vuelve a leer la tarea (p. ej. si otra persona cambió su texto mientras se editaba, o tras deshacer). `discardTyped`:
   * la persona ya ha aceptado descartar lo escrito en la descripción («Pegar tarea», «Cerrar sin guardar»).
   */
  const reload = async (discardTyped = false) => {
    // Sin red la acción lanza: no se recarga (y no queda una promesa rechazada sin atender).
    const res = await getTaskDetail(task.id).catch(() => null);
    if (!res?.ok) return;
    // Con la descripción abierta y cambios sin guardar, lo escrito se queda en el editor (no se vuelve a montar): antes un
    // conflicto al guardar otra cosa (p. ej. el título que pone un cambio de tipo, si otra persona lo había cambiado)
    // recargaba el editor con lo guardado y lo escrito se perdía. Se sigue escribiendo sobre la descripción que se abrió
    // (`descBase` no avanza): si otra persona también la ha cambiado, al guardarla el servidor avisa del conflicto.
    const keepTyped = !discardTyped && editingDescription();
    if (!keepTyped) descBase.current = res.data.description;
    knownBase.current = true;
    descReloads.current++;
    setDetail(res.data);
    if (keepTyped) setDescRemote((n) => n + 1);
    else setDescVersion((n) => n + 1);
    board.refresh();
  };
  const reloadRef = useRef(reload);
  useEffect(() => {
    reloadRef.current = reload;
  });

  // Contexto del deshacer: con la tarea abierta, deshacer actúa sobre ella y luego se recarga.
  useEffect(() => {
    setUndoTask(task.id);
    const onUndone = (e: Event) => {
      if ((e as CustomEvent<{ taskId: string }>).detail?.taskId === task.id) void reloadRef.current();
    };
    window.addEventListener(UNDONE_EVENT, onUndone);
    return () => {
      setUndoTask(null);
      window.removeEventListener(UNDONE_EVENT, onUndone);
    };
  }, [task.id]);

  /** Título y descripción escritos y sin guardar. */
  const typedTexts = (): string[] => {
    const typed = textState.current.title.trim();
    const desc = descLive.current;
    return [
      typed && typed !== task.title ? mentionsToPlain(typed) : "",
      desc !== null && desc !== (textState.current.detail?.description ?? "") && (descDirtyCheck.current?.() ?? true) ? desc : "",
    ];
  };
  useTypedText(typedTexts);

  // La tarea ha desaparecido (otra persona la borró o archivó): antes el detalle se esfumaba sin aviso, con lo escrito, y
  // si luego se deshacía volvía a abrirse solo. Ahora se avisa (quién, si se sabe), se ofrece copiar lo que no estaba
  // guardado (título, descripción, subtarea y comentarios a medio escribir) y se cierra del todo.
  useEffect(() => {
    if (!gone) return;
    const text = [
      ...typedTexts(),
      readSubtaskDraft(board.currentUserId, task.id),
      mentionsToPlain(readCommentEditDraft(board.currentUserId, task.id)?.text ?? ""),
      mentionsToPlain(readCommentDraft(board.currentUserId, task.id)?.text ?? ""),
    ].filter((x) => x.trim()).join("\n\n");
    toast(gone, "error", text ? copyTypedAction(text, toast, t) : undefined);
    onClose();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- solo cuando desaparece
  }, [gone]);

  /**
   * Botón Guardar / Alt+S: guarda TODO lo que se esté editando aunque aún no se haya confirmado (título,
   * descripción abierta, enlace, subtarea nueva o en renombrado) y cierra. Si algo falla, no cierra.
   * Con una imagen aún subiéndose en la descripción, espera a que llegue (como «Guardar descripción», y el editor dice
   * «…; se guardará al terminar»): antes guardaba el texto sin ella y luego avisaba de que no estaba en la descripción.
   * Si mientras tanto se cancela o se cierra el editor, no se guarda nada. `typedDesc`: el texto ya con la imagen.
   */
  const saveAndClose = async (typedDesc?: string) => {
    const waiting = typedDesc === undefined ? descUploadWait.current?.() : null;
    if (waiting) {
      const text = await waiting;
      // Con lo último dibujado (título, enlace y campos pueden haber cambiado mientras se esperaba).
      if (text !== null) void shortcutRef.current.saveAndClose(text);
      return;
    }
    const value = title.trim();
    const patch: { title?: string; description?: string; linkUrl?: string } = {};
    if (value && value !== task.title) patch.title = value;
    const desc = typedDesc ?? descLive.current;
    if (desc !== null && isTooLong(desc, MAX_DESCRIPTION)) return toast(descriptionTooLong(t, locale, MAX_DESCRIPTION), "error");
    if (desc !== null && desc !== (detail?.description ?? "")) patch.description = desc;
    const linkValue = normalizeLinkUrl(link);
    if (linkValue !== link) setLink(linkValue);
    if (linkValue !== (task.linkUrl ?? "")) patch.linkUrl = linkValue;
    if (!(await commitFields(fieldsForm))) return;
    if (patch.title !== undefined || patch.description !== undefined || patch.linkUrl !== undefined) {
      if (patch.description !== undefined) setDetail((d) => (d ? { ...d, description: desc! } : d));
      const ok = await save(patch, {
        ...(patch.title !== undefined ? { title: patch.title } : {}),
        ...(patch.description !== undefined ? { hasDescription: patch.description.trim().length > 0 } : {}),
        ...(patch.linkUrl !== undefined ? { linkUrl: patch.linkUrl || null } : {}),
      });
      if (!ok) return;
    }
    if (flushSubtasks.current && !(await flushSubtasks.current())) return;
    onClose();
  };

  /** Guarda los campos opcionales que difieren de lo guardado. `true` si no había nada que guardar o se guardó. */
  const commitFields = async (next: FieldsForm): Promise<boolean> => {
    const current = board.getTask(task.id) ?? task;
    const patch = fieldsPatch(next, fieldsFormOf(current), enabledFields);
    if (!Object.keys(patch).length) return true;
    const err = fieldsError(next, enabledFields, current.dueDate, t);
    if (err) {
      toast(err, "error");
      return false;
    }
    const ok = await save(patch as Parameters<typeof updateTask>[1], patch as Partial<BoardTask>);
    if (!ok) setFieldsForm(fieldsFormOf(board.getTask(task.id) ?? current));
    return ok;
  };

  /** ¿Algo guardado desde que se abrió el diálogo? (campos, subtareas, adjuntos y enlaces; no los comentarios). */
  const editedSinceOpen = (): boolean => {
    const t0 = initialTask.current;
    const now = board.getTask(task.id) ?? task;
    const keys = ["title", "kindId", "color", "linkUrl", "assigneeId", "dueDate", "deliverableId", "evergreen", "evergreenEvery", "recurrence", "recurrenceDay", "columnId", "cost", "costPaid", "estimatedHours", "actualHours", "priority", "client", "startDate"] as const;
    if (keys.some((k) => t0[k] !== now[k])) return true;
    if ((t0.blockedBy?.id ?? null) !== (now.blockedBy?.id ?? null)) return true;
    if ([...t0.labelIds].sort().join() !== [...now.labelIds].sort().join()) return true;
    // Lo subido mientras se esperaba a que terminase la subida aún no está en el `detail` de este clic.
    if (uploadedHere.current.size) return true;
    const d0 = initialDetail.current;
    if (!d0 || !detail) return false;
    if (d0.description !== detail.description) return true;
    const sig = (d: TaskDetail) => [
      d.subtasks.map((s) => `${s.id}|${s.title}|${s.done}|${s.position}`).join("\n"),
      d.attachments.map((a) => a.id).join(),
      d.links.map((l) => l.id).join(),
    ].join("\n#\n");
    return sig(d0) !== sig(detail);
  };

  /** ¿Hay algo escrito sin guardar? (título, enlace, descripción abierta, subtarea a medio escribir, comentario en edición). */
  const typedUnsaved = (): boolean => {
    const desc = descLive.current;
    if (desc !== null && desc !== (detail?.description ?? "") && (descDirtyCheck.current?.() ?? true)) return true;
    if (subtaskDraftPending.current?.() || commentEditDirty.current?.()) return true;
    const { title: typed, link: typedLink } = textState.current;
    const saved = board.getTask(task.id) ?? task;
    return (!!typed.trim() && typed.trim() !== saved.title) || normalizeLinkUrl(typedLink) !== (saved.linkUrl ?? "");
  };

  /**
   * Botón «Cerrar sin guardar» (antes «Deshacer todo»): deshace lo que has hecho en la tarea desde que abriste el diálogo (una sola acción,
   * deshacible) y cierra; lo que hayan cambiado otras personas entretanto se queda. Lo que se esté escribiendo sin
   * confirmar se descarta al cerrar. Si hay algo tuyo que descartar, pregunta antes (en el móvil no se ve el tooltip que lo
   * explicaba); sin cambios cierra sin preguntar.
   */
  const discardEdits = async () => {
    if (cancelling) return;
    setCancelling(true);
    try {
      await board.settle();
      const edited = editedSinceOpen();
      if (edited || typedUnsaved() || hasHeldUploads(task.id)) {
        closeGuard.current = "confirming";
        const ok = await confirm({
          title: t("¿Cerrar sin guardar?"),
          message: t("Se desharán los cambios que has hecho en esta tarea desde que la abriste, también lo escrito sin guardar, y se cerrará. Los comentarios y lo que hayan cambiado otras personas se quedan como están."),
          confirmLabel: t("Cerrar sin guardar"),
          cancelLabel: t("Seguir editando"),
          danger: true,
        }).catch(() => false);
        closeGuard.current = ok ? "discarding" : "idle";
        if (!ok) return;
      }
      uploadAbort.current.abort();
      uploadAbort.current = new AbortController(); // si falla y el diálogo sigue abierto, se puede volver a subir
      if (!edited) {
        discardHeldUploads(task.id, { t, toast });
        discardTyped();
        return onClose();
      }
      const t0 = initialTask.current;
      const d0 = initialDetail.current;
      const res = await tracked(restoreTaskSnapshot(task.id, {
        title: t0.title, kindId: t0.kindId, color: t0.color as never, linkUrl: t0.linkUrl, assigneeId: t0.assigneeId, labelIds: t0.labelIds,
        dueDate: t0.dueDate, deliverableId: t0.deliverableId, evergreen: t0.evergreen, evergreenEvery: t0.evergreenEvery, recurrence: t0.recurrence, recurrenceDay: t0.recurrenceDay,
        columnId: t0.columnId, position: t0.position, blockedById: t0.blockedBy?.id ?? null, openedAt: d0?.loadedAt ?? openedAtLocal,
        cost: t0.cost, costPaid: t0.costPaid, estimatedHours: t0.estimatedHours, actualHours: t0.actualHours, priority: t0.priority, client: t0.client, startDate: t0.startDate,
        ...(d0 ? {
          description: d0.description,
          subtasks: d0.subtasks.map((s) => ({ id: s.id, title: s.title, done: s.done, position: s.position })),
          attachmentIds: d0.attachments.map((a) => a.id),
          links: d0.links.map((l) => ({ id: l.id, kind: l.kind, title: l.title, url: l.url, shareStatus: l.shareStatus, shareFailed: l.shareFailed })),
        } : {}),
      }, d0 ? (ownTextVersion.current !== undefined ? ownTextVersion.current : d0.textVersion) : undefined));
      if (!res.ok) {
        closeGuard.current = "idle";
        toast(res.error, "error");
        // Otra persona cambió el texto: se recarga con sus cambios y el diálogo sigue abierto (lo escrito ya se descartó).
        await reload(true);
        return;
      }
      board.upsertTask(res.data.task);
      res.data.removed.forEach(board.removeTask);
      discardHeldUploads(task.id, { t, toast });
      discardTyped();
      onClose();
      // Solo había cambios de otras personas («Descartar cambios» no los toca): nada que descartar ni que deshacer.
      if (!res.data.changed) return;
      board.refresh();
      // «Deshacer» devuelve justo lo descartado (su entrada), no lo último que se haga después en la tarea.
      const undoId = res.data.undo?.id;
      toast(t("Cambios descartados"), "undo", undoId ? { label: t("Deshacer"), onClick: () => void undoLastChange(undoId) } : undefined);
    } finally {
      setCancelling(false);
    }
  };

  /** Guardado optimista de campos de la tarjeta. */
  // `kindChange`: el cambio de tipo, que además cambia las subtareas de la plantilla (changeTaskKind); con `description`, lo
  // que le ha pasado a la descripción guardada: la plantilla del tipo nuevo aplicada o la del anterior quitada (el aviso lo dice).
  type KindChange = false | { description: KindTemplateChange };
  const save = (patch: Parameters<typeof updateTask>[1], optimistic: Partial<BoardTask>, kindChange: KindChange = false): Promise<boolean> =>
    saveWithUndo(patch, optimistic, kindChange).then((r) => r !== false);
  /** Como save, pero si se guarda da el id de su entrada de deshacer (para el «Deshacer» de su aviso); `false` si no. */
  const saveWithUndo = (patch: Parameters<typeof updateTask>[1], optimistic: Partial<BoardTask>, kindChange: KindChange = false): Promise<false | { undoId?: string }> => {
    const done = saveNow(patch, optimistic, kindChange);
    if (patch.title !== undefined || patch.linkUrl !== undefined) textSaving.current = done.then((r) => r !== false, () => false);
    return done;
  };
  const saveNow = async (patch: Parameters<typeof updateTask>[1], optimistic: Partial<BoardTask>, kindChange: KindChange = false): Promise<false | { undoId?: string }> => {
    const before = board.getTask(task.id);
    const send = (since: ReturnType<typeof textSince> | undefined): Promise<Awaited<ReturnType<typeof changeTaskKind>>> =>
      kindChange && patch.kindId ? changeTaskKind(task.id, { kindId: patch.kindId, title: patch.title, description: patch.description }, since) : updateTask(task.id, patch, since);
    board.patchTask(task.id, optimistic);
    // Título y descripción: se envía qué versión se estaba editando para no pisar a otra persona ni lo guardado desde otra
    // pestaña o dispositivo. Los de esta pestaña van de uno en uno y cada uno envía la versión que devolvió el anterior:
    // guardar el título y enseguida la descripción no es un conflicto.
    const editsText = patch.title !== undefined || patch.description !== undefined;
    let res: Awaited<ReturnType<typeof changeTaskKind>>;
    if (editsText) {
      if (patch.title !== undefined) titleSaves.current++;
      const call = textSaves.current.then(() => tracked(send(textSince())));
      textSaves.current = call.then((r) => {
        if (patch.title !== undefined) titleSaves.current--;
        if (!r.ok) return;
        textVersion.current = ownTextVersion.current = r.data.textVersion;
        if (patch.title !== undefined) titleBase.current = r.data.title;
        if (patch.description !== undefined) descBase.current = patch.description;
        knownBase.current = true;
      }, () => {
        if (patch.title !== undefined) titleSaves.current--;
      });
      res = await call;
    } else res = await tracked(send(undefined));
    if (!res.ok) {
      if (before) board.upsertTask(before);
      // Sesión caducada o sin conexión: lo escrito se queda en el campo (y en el borrador local) para guardarlo luego; el
      // aviso de sesión lleva «Iniciar sesión» (ver Toast). Sin esto, el título volvía al guardado y se perdía con el borrador.
      const expired = isSessionExpiredMessage(res.error, t);
      const offline = isOfflineMessage(res.error, t);
      if ((expired || offline) && patch.title !== undefined && before) {
        setShownTitle(before.title);
        setTitle(patch.title);
      }
      if (patch.title !== undefined || patch.linkUrl !== undefined) textSaveFailed.current = true;
      // El texto que no se pudo guardar (p. ej. otra persona cambió la tarea a la vez y se recarga con lo suyo) no se
      // pierde: el aviso permite copiarlo para volver a aplicarlo.
      const rejected = [patch.title, patch.description].filter((x): x is string => !!x?.trim()).join("\n\n");
      // Sin conexión ya lo ha avisado board.track, y lo escrito sigue en su campo: no se repite el aviso.
      if (!offline) toast(res.error, "error", rejected && !expired ? copyTypedAction(rejected, toast, t) : undefined);
      if (editsText && !expired && !offline) await reload();
      return false;
    }
    if (patch.title !== undefined || patch.linkUrl !== undefined) textSaveFailed.current = false;
    const { kindSubtasks, kindUndo, titleClipped, undo: savedUndo, ...saved } = res.data;
    board.upsertTask(saved);
    // El servidor recortó el título (p. ej. la plantilla de título del tipo nuevo lo alarga): se dice, como en el tablero.
    if (titleClipped) toast(t("Título recortado a {max} caracteres", { max: titleClipped }));
    if (editsText) setDetail((d) => (d ? { ...d, textVersion: saved.textVersion } : d));
    if (kindSubtasks) setDetail((d) => (d ? { ...d, subtasks: kindSubtasks.subtasks } : d));
    // Lo que ha cambiado además del tipo, contado por separado («Tipo cambiado: 3 subtareas añadidas, 2 quitadas y
    // plantilla de la descripción aplicada», o «quitada»); solo el tipo, sin aviso (basta con «Guardado»).
    const text = kindChange ? kindChangeNotice(t, { added: kindSubtasks?.added ?? 0, removed: kindSubtasks?.removed ?? 0, description: kindChange.description }) : null;
    const undo = kindSubtasks?.undo ?? kindUndo;
    // «Deshacer» devuelve tipo, título, descripción y subtareas (una sola entrada, como el «Deshacer» de la barra).
    if (text) toast(text, "undo", undo?.id ? { label: t("Deshacer"), onClick: () => void undoLastChange(undo.id) } : undefined);
    return { undoId: savedUndo.id };
  };

  const changeColumn = async (columnId: string) => {
    if (columnId === task.columnId) return;
    if (!(await board.confirmLeaveReview([task.id], columnId))) return;
    const before = board.getTask(task.id)!;
    const last = Math.max(0, ...board.getTasks().filter((t) => t.columnId === columnId).map((t) => t.position));
    board.patchTask(task.id, { columnId, position: last + 1024, evergreen: false, evergreenEvery: 1, columnEnteredAt: new Date().toISOString() });
    // Turnos por tarjeta (como Alt+flechas y el arrastre): la respuesta solo se aplica si nadie ha vuelto a mover la tarjeta.
    const turn = board.moveTurns.start([task.id]);
    const res = await tracked(moveTask(task.id, columnId, null, null));
    const latest = board.moveTurns.isLatest(task.id, turn);
    if (!res.ok) {
      if (latest) board.upsertTask(before);
      return toast(res.error, "error");
    }
    if (latest) board.patchTask(task.id, { position: res.data.position });
    res.data.spawned.forEach(board.upsertTask);
    if (res.data.spawnNotice) toast(res.data.spawnNotice, "error");
    // Columna «Asignación a persona»: responsable y fecha que le ha puesto el servidor, con el mismo aviso que al arrastrar
    // («Asignada a X · vence el …», con «Deshacer», que también recarga este detalle).
    for (const a of res.data.assigned) board.patchTask(a.id, { assigneeId: a.assigneeId, dueDate: a.dueDate });
    showAssignedNotice(res.data.assigned, res.data.undo.id, { users: board.users, today: board.today, locale, t, toast, confirm, track: board.track, refresh: () => { board.refresh(); void reloadRef.current(); } });
  };

  /** Cambio de la repetición; al activar semanal o mensual el día sale de la fecha límite (o de hoy). */
  const changeRecurrence = (recurrence: RecurrenceRule) => {
    const recurrenceDay = defaultRecurrenceDay(recurrence, task.dueDate, board.today);
    save({ recurrence, recurrenceDay }, { recurrence, recurrenceDay });
  };

  /** Sube archivos a la tarea; devuelve los adjuntos subidos (la descripción en edición inserta las imágenes). */
  const upload = async (list: File[], { from, insert }: { from?: HeldUpload; insert?: HeldUpload["insert"] } = {}): Promise<AttachmentInfo[]> => {
    const uploaded: AttachmentInfo[] = [];
    if (!list.length) return uploaded;
    // Sin tope de cantidad: solo el tamaño de cada archivo y lo que aún cabe en la tarea. Lo omitido se avisa de una vez.
    const used = (detail?.attachments ?? []).reduce((n, a) => n + a.size, 0);
    const { fileMaxMb, attachMaxMb } = board.project;
    // Un archivo que se reintenta ya pasó este filtro (y puede que su primer envío cuente ya en lo usado).
    const { accepted, skipped } = from ? { accepted: list, skipped: [] } : planUploads(list, { fileMaxBytes: fileMaxMb * 1024 * 1024, remainingBytes: attachMaxMb * 1024 * 1024 - used });
    if (skipped.length) toast(skippedMessage(t, locale, skipped, fileMaxMb), "error");
    if (skipped.some((s) => s.reason === "total")) setTotalRejected(true);
    // La que se reintenta no se aborta al cerrar el diálogo: solo al descartarla.
    const signal = from?.signal ?? uploadAbort.current.signal;
    if (!accepted.length || signal.aborted) return uploaded;
    setUploading((n) => n + accepted.length);
    // Lo que aún reserva hueco de esta tanda (la clase la confirma el servidor al subir: `att.isImage`).
    const left = { images: accepted.filter(isImageFile).length, files: 0 };
    left.files = accepted.length - left.images;
    setPending((p) => ({ images: p.images + left.images, files: p.files + left.files }));
    const batch = progressAgg.start();
    const res = await uploadBatch(task.id, accepted, {
      t,
      track: board.trackRaw,
      signal,
      requestKey: from?.requestKey,
      onOffline: (file, requestKey) => {
        // Con «Cerrar sin guardar» entretanto (cambia el controlador), se descarta.
        if (from ? signal.aborted : uploadAbort.current.signal !== signal) return;
        holdUpload(task.id, from ?? { file, requestKey, insert: isImageFile(file) ? insert : undefined }, { t, toast }, sendHeld);
      },
      onUploaded: (att) => {
        // Libera un hueco de su clase (o del otro, si la imagen no lo era para el servidor o al revés).
        const own = att.isImage ? "images" : "files";
        const kind = left[own] > 0 ? own : own === "images" ? "files" : "images";
        if (left[kind] > 0) {
          left[kind]--;
          setPending((p) => ({ ...p, [kind]: p[kind] - 1 }));
        }
        uploaded.push(att);
        uploadedHere.current.add(att.id);
        setDetail((d) => (d ? { ...d, attachments: [...d.attachments.filter((a) => a.id !== att.id), att] } : d));
        // Con el diálogo ya cerrado nadie recalcula desde la lista: los contadores de la tarjeta se ponen aquí.
        board.patchTask(task.id, monotonicTotals(board.getTask(task.id), att.totals));
      },
      onProgress: batch.update,
    });
    setUploading((n) => n - accepted.length);
    setPending((p) => ({ images: p.images - left.images, files: p.files - left.files }));
    batch.finish();
    if (res.totalRejected) setTotalRejected(true);
    const msg = batchErrorMessage(t, res.errors, res.notSent);
    if (msg) toast(msg, "error");
    return uploaded;
  };
  /** Sube un archivo que esperaba a la red (heldUploads). */
  const sendHeld = async (item: HeldUpload) => {
    const [att] = await upload([item.file], { from: item });
    return att ? { id: att.id, name: att.originalName } : null;
  };
  const sendHeldRef = useRef(sendHeld);
  useEffect(() => {
    sendHeldRef.current = sendHeld;
  });
  useEffect(() => openUploader(task.id, (item) => sendHeldRef.current(item)), [task.id]);

  // Los contadores de la tarjeta (y el aviso «N / M MB en total») salen de la lista de adjuntos que se muestra, no de sumas
  // y restas sueltas: así subidas, borrados, deshacer, rehacer y «Descartar cambios» (todos acaban cambiando la lista) no los desajustan.
  // Solo al cambiar la lista (no en cada refresco), para no pisar lo que traiga el servidor sobre cambios de otras personas.
  const listedAttachments = detail?.attachments;
  useEffect(() => {
    if (listedAttachments) board.patchTask(task.id, attachmentTotalsOf(listedAttachments));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listedAttachments, task.id]);

  // Por nombre (orden natural, sin mayúsculas ni acentos), venga la lista de donde venga: carga, subida, deshacer o
  // recarga por cambios de otras personas. Las imágenes del visor siguen el mismo orden que las miniaturas.
  const sortedAttachments = sortByFileName(detail?.attachments ?? [], (a) => a.originalName, locale);
  const images = sortedAttachments.filter((a) => a.isImage);
  const files = sortedAttachments.filter((a) => !a.isImage);

  // Borrar un adjunto se puede deshacer (el fichero se conserva mientras exista la entrada), así que no se pregunta.
  const removeAttachment = async (id: string) => {
    const res = await board.track(deleteAttachment(id));
    if (!res.ok) return toast(res.error, "error");
    uploadedHere.current.delete(id);
    setDetail((d) => (d ? { ...d, attachments: d.attachments.filter((x) => x.id !== id) } : d));
    setTotalRejected(false);
    // Si se citaba en algún texto (también en la descripción a medio escribir), ahí queda un hueco: se dice.
    const inDescription = descLive.current !== null ? attachmentRefIds(descLive.current).includes(id) : res.data.citedIn === "description";
    const text = inDescription ? t("Adjunto borrado, pero la descripción aún lo cita: ahí se verá un hueco.")
      : res.data.citedIn === "comment" ? t("Adjunto borrado, pero un comentario aún lo cita: ahí se verá un hueco.") : t("Adjunto borrado");
    // `independent`: el servidor deshace un borrado de adjuntos aunque no sea lo último (undoEntry).
    toast(text, "undo", { label: t("Deshacer"), onClick: () => void undoLastChange(res.data.undo.id), independent: true });
  };

  /**
   * Deshace la entrada indicada (el botón «Deshacer» de los avisos) y recarga el detalle; sin id (no debería faltar), lo
   * último hecho en la tarea. Con id, esa entrada y no otra: si después se ha hecho otra cosa, el servidor lo dice («Solo
   * se puede deshacer el último cambio…») en vez de deshacer lo que no era (antes, «Descripción borrada» y «Cambios
   * descartados» deshacían lo último de la tarea: marcar una subtarea entretanto y pulsar «Deshacer» la desmarcaba).
   */
  const undoLastChange = async (entryId?: string) => {
    const res = await undoAsking((confirmed) => board.track(entryId ? undoEntry(entryId, !!confirmed) : undoChecked(board.project.id, task.id, confirmed)), confirm);
    if (!res) return;
    if (!res.ok) return toast(res.error, "error");
    toast(undoneText(t, res.data), "undo");
    await reloadRef.current();
  };

  // Ancla del panel: con dos tareas abiertas, lo soltado va a la que está debajo del puntero (useFileDrop).
  const dropAnchor = useRef<HTMLSpanElement>(null);
  // Fecha límite a medio escribir (ver su campo): se guarda al salir, con Intro o al elegirla en el calendario.
  const [dueDraft, setDueDraft] = useState<string | null>(null);
  const dueKey = useRef(0);
  const commitDue = (el: HTMLInputElement) => {
    // El año en dos cifras («31/12/27») es 2027. A medias (sin día, mes o año) el campo está «vacío» para el navegador: se
    // queda la que había, con un aviso; antes la borraba sin decir nada.
    const v = fullYear(el.value);
    setDueDraft(null);
    if (el.validity.badInput || (v !== "" && v.slice(0, 4) < "1900")) {
      el.value = task.dueDate ?? "";
      return toast(t(BAD_DATE), "error");
    }
    if (v !== (task.dueDate ?? "")) void save({ dueDate: v || null }, { dueDate: v || null });
  };
  const dropping = useFileDrop((files) => void upload(files), dropAnchor);
  // El arrastre va sobre la descripción en edición con alguna imagen (ver el aviso de soltar).
  const [dropInDesc, setDropInDesc] = useState(false);

  const remove = async () => {
    const message = typedUnsaved()
      ? t("¿Borrar esta tarea y sus adjuntos? Puedes deshacerlo justo después, pero lo que has escrito sin guardar se perderá.")
      : t("¿Borrar esta tarea y sus adjuntos? Puedes deshacerlo justo después.");
    if (!(await confirm({ title: t("Borrar tarea"), message, confirmLabel: t("Borrar"), danger: true }))) return;
    // Optimista: el diálogo se cierra y la tarjeta desaparece al momento; si el servidor falla (o no hay red) vuelve a su sitio.
    const before = board.getTask(task.id);
    board.removeTask(task.id);
    forgetTaskReturn();
    close();
    const res = await board.track(deleteTask(task.id));
    if (!res.ok) {
      if (before) board.upsertTask(before);
      // Sin conexión ya lo ha avisado board.track.
      if (!isOfflineMessage(res.error, t)) toast(res.error, "error");
      return;
    }
    discardDraft();
    dropTypedDrafts();
    toast(t("Tarea borrada"));
  };

  const archive = async () => {
    // Con algo sin guardar se pregunta como al cerrar: al archivarse, el borrador se borra.
    if (!(await confirmLeave(true))) return;
    // Optimista (como borrar): se cierra y desaparece al momento; si falla, la tarjeta vuelve y sale el aviso.
    const before = board.getTask(task.id);
    board.removeTask(task.id);
    forgetTaskReturn();
    close();
    const res = await board.track(archiveTask(task.id));
    if (!res.ok) {
      if (before) board.upsertTask(before);
      if (!isOfflineMessage(res.error, t)) toast(res.error, "error");
      return;
    }
    res.data.spawned.forEach(board.upsertTask);
    if (res.data.spawnNotice) toast(res.data.spawnNotice, "error");
    discardDraft();
    dropTypedDrafts();
    toast(t("Tarea archivada"));
  };

  // Alt+S guarda y cierra (también escribiendo); Alt+A archiva (solo sin escribir). Actúan sobre la última versión de las funciones.
  const shortcutRef = useRef({ saveAndClose, archive });
  useEffect(() => {
    shortcutRef.current = { saveAndClose, archive };
  });
  const rootRef = useRef<HTMLDivElement>(null);
  // Pegar archivos (Ctrl/⌘+V) en cualquier parte del detalle, también fuera de las cajas: una vez por pegado.
  usePasteFiles((files) => void upload(files), () => rootRef.current?.closest("[role=dialog]") ?? null);
  // Columna derecha llena: con muchos tipos y etiquetas (cada uno es una «pastilla» y juntos llenan varias líneas) la
  // columna se ensancha en pantallas anchas (de 18 a 21 rem desde lg y a 24 rem desde xl; la descripción y los
  // comentarios se estrechan) para que quepan más por línea y haga falta menos scroll. Criterio, simple y medible: tipos
  // visibles + etiquetas del proyecto >= CROWDED_ASIDE_ITEMS (12: con menos caben en 3-4 líneas a 18 rem). Medido con
  // 11 tipos y 22 etiquetas a 1440×900: la columna pasa de 820 a 744 px de alto.
  const crowdedAside = board.kinds.length + board.labels.length >= CROWDED_ASIDE_ITEMS;
  // Columna derecha (escritorio): si sus campos no caben, primero la paleta de color pasa a un botón con selector; si aun así
  // no caben, el diálogo entero pasa a tener un solo scroll (`flow`): las dos columnas crecen con su contenido y desplaza el
  // cuerpo del diálogo, con los botones de abajo fijos. Así la columna nunca tiene un scroll propio (antes salía una barra
  // inútil cuando sobraban 2-3 px). La medida no depende del modo (cuánto necesita la columna frente al alto útil del
  // cuerpo), así que no oscila. (El diálogo se pinta tras la hidratación: el elemento se guarda en estado para medir cuando existe.)
  const [asideEl, setAsideEl] = useState<HTMLElement | null>(null);
  const colorBox = useRef<HTMLDivElement>(null);
  const [compactColor, setCompactColor] = useState(false);
  const compactRef = useRef(false);
  const paletteH = useRef(0);
  const [flow, setFlow] = useState(false);
  const flowRef = useRef(false);
  useLayoutEffect(() => {
    const aside = asideEl;
    const scroller = aside?.querySelector<HTMLElement>("[data-aside-scroll]");
    const content = scroller?.firstElementChild;
    // Cuerpo del Modal (el que hace scroll en modo `flow`).
    const body = rootRef.current?.parentElement;
    if (!aside || !scroller || !content || !body) return;
    const setCompact = (v: boolean) => {
      if (v === compactRef.current) return;
      compactRef.current = v;
      setCompactColor(v);
    };
    const setFlowMode = (v: boolean) => {
      if (v === flowRef.current) return;
      flowRef.current = v;
      setFlow(v);
    };
    const check = () => {
      const box = colorBox.current;
      if (!box) return;
      // Por debajo de md la columna no tiene scroll propio (hace scroll el diálogo entero): siempre paleta abierta.
      if (!window.matchMedia("(min-width: 768px)").matches) {
        setCompact(false);
        setFlowMode(false);
        return;
      }
      const px = (v: string) => parseFloat(v) || 0;
      const bs = getComputedStyle(body);
      const as = getComputedStyle(aside);
      const ss = getComputedStyle(scroller);
      // Alto útil de la fila de columnas cuando el diálogo está a su alto máximo. El cuerpo toma el alto de su contenido
      // hasta ese tope: medir el actual servía mientras el diálogo estaba al máximo, pero con la paleta ya compacta y un
      // diálogo más bajo (al cerrar el buscador de «Bloqueada por», que lo había estirado) nunca «cabía» y la paleta se
      // quedaba en el desplegable «Sin color». Se cuenta lo que podría crecer el panel hasta su `max-height`.
      const panel = body.parentElement;
      const maxPanel = panel ? parseFloat(getComputedStyle(panel).maxHeight) : NaN;
      const room = panel && Number.isFinite(maxPanel) ? Math.max(0, maxPanel - panel.getBoundingClientRect().height) : 0;
      const available = body.clientHeight + room - px(bs.paddingTop) - px(bs.paddingBottom);
      // Alto que necesita la columna para no desplazarse: su contenido, el relleno del contenedor con scroll y lo que lo
      // rodea en la columna (relleno, márgenes negativos, botones de abajo). Igual en los dos modos (el contenedor llena la columna).
      const around = aside.getBoundingClientRect().height - scroller.getBoundingClientRect().height + px(as.marginTop) + px(as.marginBottom);
      const needed = content.getBoundingClientRect().height + px(ss.paddingTop) + px(ss.paddingBottom) + around;
      const over = needed - available;
      // Con la paleta compacta se suma lo que ocuparía abierta (la última medida): solo se reabre si cabe entera.
      let compact: boolean;
      if (!compactRef.current) {
        paletteH.current = box.offsetHeight;
        compact = over > 0.01;
      } else {
        compact = over + (paletteH.current - box.offsetHeight) > 0.01;
      }
      if (compact !== compactRef.current) {
        // El cambio de la paleta cambia el alto del contenido: se vuelve a medir tras pintarla (ResizeObserver).
        setCompact(compact);
        if (!compact) setFlowMode(false);
        return;
      }
      setFlowMode(over > 0.01);
    };
    check();
    const ro = new ResizeObserver(check);
    ro.observe(body);
    ro.observe(aside);
    ro.observe(content);
    window.addEventListener("resize", check);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", check);
    };
  }, [asideEl]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.repeat || e.defaultPrevented) return;
      if (e.code !== "KeyS" && e.code !== "KeyA") return;
      // Con dos modales a la vez, responde el que contiene el foco (o este, si el foco está fuera de todos).
      const inside = rootRef.current?.closest("[role=dialog]")?.contains(e.target as Node);
      if (!inside && (e.target as HTMLElement | null)?.closest?.("[role=dialog]")) return;
      if (e.code === "KeyA" && isTypingTarget(e.target)) return;
      e.preventDefault();
      if (e.code === "KeyS") void shortcutRef.current.saveAndClose();
      else void shortcutRef.current.archive();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  // --- Copiar y pegar la tarea como JSON (formato en lib/task-json.ts) ---
  const copying = useRef(false);
  /** Copia la tarea al portapapeles como JSON (Ctrl+C sin texto seleccionado, o el menú). */
  const copyTask = async () => {
    if (copying.current) return;
    copying.current = true;
    try {
      let error: string | null = null;
      // El texto se pide al servidor (nombres, email del responsable, fechas): la promesa va ya al portapapeles.
      const text = board.track(getTaskJson(task.id)).then((res) => {
        if (res.ok) return res.data;
        error = res.error;
        throw new Error(res.error);
      });
      text.catch(() => undefined);
      const ok = await copyTextLater(text, copyText).catch(() => false);
      if (ok && error === null) showNotice(t("Tarea copiada"));
      // Sin conexión ya lo ha avisado board.track.
      else if (error === null || !isOfflineMessage(error, t)) toast(error ?? t("No se ha podido copiar al portapapeles."), "error");
    } catch (err) {
      toast(actionThrowMessage(err, t), "error");
    } finally {
      copying.current = false;
    }
  };
  const pasting = useRef(false);
  /**
   * Escribe en esta tarea la tarea en JSON de `text` (lo vuelve a leer, valida y aplica el servidor): Ctrl+V con una tarea
   * exacta en el portapapeles, o «Importar tarea» (portapapeles, fichero o pegada a mano), que acepta también el JSON con
   * texto alrededor. Varias tareas no: eso es «Importar» del tablero. `true` si se pegó.
   */
  const pasteTask = async (text: string): Promise<boolean> => {
    const read = readOneTask(text, { t, timeZone: appTimeZone(), locale: uiLocale });
    if ("error" in read) {
      toast(read.error, "error");
      return false;
    }
    const one = read.task;
    // Pegar va por una acción de servidor (1 MB como mucho): uno más largo se rechaza aquí con el aviso de siempre.
    if (text.length > TASK_JSON_MAX_CHARS || !actionTextFits(text)) {
      toast(t("El JSON de la tarea es demasiado largo."), "error");
      return false;
    }
    if (pasting.current) return false;
    pasting.current = true;
    try {
      // La descripción abierta con cambios sin guardar se perdería al recargar la tarea pegada: se pregunta antes.
      if (editingDescription() && !(await confirm({
        title: t("Cambios sin guardar"),
        message: t("La descripción tiene cambios sin guardar. ¿Pegar la tarea y descartarlos?"),
        confirmLabel: t("Pegar tarea"),
        cancelLabel: t("Seguir editando"),
        danger: true,
      }).catch(() => false))) return false;
      // Los guardados de texto en curso terminan antes: así se envía la versión del texto que dejan.
      await textSaves.current.catch(() => undefined);
      const res = await tracked(pasteTaskJson(task.id, text, one.task.title !== undefined || one.task.description !== undefined ? textSince() : undefined));
      if (!res.ok) {
        if (!isOfflineMessage(res.error, t)) toast(res.error, "error");
        if (!isSessionExpiredMessage(res.error, t) && !isOfflineMessage(res.error, t)) await reload(true);
        return false;
      }
      textVersion.current = ownTextVersion.current = res.data.task.textVersion;
      board.upsertTask(res.data.task);
      res.data.spawned.forEach(board.upsertTask);
      if (res.data.spawnNotice) toast(res.data.spawnNotice, "error");
      // Descripción, subtareas y documentos se vuelven a leer (y las etiquetas nuevas del proyecto, con el tablero). Lo
      // escrito en la descripción ya se aceptó descartarlo (arriba).
      await reload(true);
      showNotice(res.data.changed ? t("Tarea pegada") : t("Sin cambios"));
      const { skipped } = res.data;
      if (skipped.length) {
        const shown = skipped.slice(0, 4).join("; ");
        toast(t("Tarea pegada, salvo: {list}", { list: skipped.length > 4 ? t("{list} y {n} más", { list: shown, n: skipped.length - 4 }) : shown }), "error");
      }
      // Fecha límite y de inicio en órdenes distintos (día/mes y mes/día): se avisa para que se revisen.
      if (read.dateWarning) toast(read.dateWarning, "error");
      return true;
    } catch (err) {
      toast(actionThrowMessage(err, t), "error");
      return false;
    } finally {
      pasting.current = false;
    }
  };
  const clipboardRef = useRef({ copyTask, pasteTask });
  useEffect(() => {
    clipboardRef.current = { copyTask, pasteTask };
  });
  useEffect(() => {
    const dialog = () => rootRef.current?.closest("[role=dialog]");
    // Ctrl+C / ⌘C sin texto seleccionado: la tarea entera. Con texto seleccionado no se toca: se copia ese texto.
    const onKey = (e: KeyboardEvent) => {
      if (!isCopyKey(e) || e.defaultPrevented || !eventIsFor(dialog(), e.target) || hasTextSelection()) return;
      e.preventDefault();
      void clipboardRef.current.copyTask();
    };
    // Ctrl+V / ⌘V fuera de un campo de texto: solo si lo copiado es EXACTAMENTE una tarea en JSON (con su marcador, sin
    // texto alrededor ni varias), se escribe en esta. En un campo de texto, con archivos o con cualquier otro texto, el
    // pegado sigue su curso sin avisos. Lo tolerante es «Importar tarea».
    const onPaste = (e: ClipboardEvent) => {
      if (e.defaultPrevented || pasteClaimed(e) || acceptsPastedText(e.target) || !eventIsFor(dialog(), e.target) || pastedFiles(e).length) return;
      const text = e.clipboardData?.getData("text/plain") ?? "";
      if (strictJsonFormat(text) !== "pizarro.task") return;
      e.preventDefault();
      void clipboardRef.current.pasteTask(text);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("paste", onPaste);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("paste", onPaste);
    };
  }, []);

  /** @docs / @sheets / @slides: crea el archivo, lo abre en otra pestaña y lo enlaza. Debe llamarse dentro de un clic o tecla. */
  const createGoogle = async (kind: MentionCommand): Promise<TaskLinkInfo | null> => {
    if (!board.google.enabled) {
      toast(t("La integración con Google no está configurada en el servidor."), "error");
      return null;
    }
    if (!board.google.connected) {
      toast(t("Conecta tu cuenta de Google en «Mi perfil» para crear documentos."), "error");
      return null;
    }
    const res = await board.track(createAndOpenGoogleFile(task.id, kind, title.trim() || task.title, t));
    if (!res.ok) {
      toast(res.error, "error");
      return null;
    }
    setDetail((d) => (d ? { ...d, links: [...d.links, res.link] } : d));
    board.patchTask(task.id, (t) => ({ linkCount: t.linkCount + 1 }));
    const warning = shareWarning(res.link, t);
    if (warning) toast(warning, "error");
    else toast(kind === "GOOGLE_SHEET" ? t("Hoja de cálculo creada") : kind === "GOOGLE_SLIDES" ? t("Presentación creada") : t("Documento creado"));
    return res.link;
  };

  /**
   * Cambio de tipo; si el tipo tiene plantilla también se guardan título y descripción (kinds-special.ts, `switchKind…`):
   * lo que sigue tal como lo puso el tipo anterior se sustituye por lo del nuevo («Presupuesto: Fontanero» pasa a
   * «Permiso: Fontanero» y el formulario sin rellenar del anterior se cambia por el del nuevo); lo cambiado se conserva.
   * Con la descripción abierta y cambios sin guardar, se parte de lo escrito y no de lo guardado: el editor sigue abierto
   * con el formulario nuevo aplicado a lo escrito, sin guardarlo (antes se volvía a montar con lo guardado y lo escrito se
   * perdía sin preguntar). Se guardan el tipo y el título; la descripción, al pulsar Guardar.
   */
  const changeKind = (kindId: string) => {
    const kind = board.kindById.get(kindId);
    const prev = board.kindById.get(task.kindId);
    // Sin el espacio que deja el prefijo solo para seguir escribiendo en «Nueva tarea»: aquí se guarda al momento.
    const nextTitle = detail && kind ? switchKindTitle(prev, kind, title, board.kinds).trimEnd() : title;
    const typed = descLive.current;
    if (detail && kind && typed !== null && typed !== detail.description && (descDirtyCheck.current?.() ?? true)) {
      // Siempre, aunque el texto no cambie: el editor avisa junto a sus botones de que falta guardar la descripción (y, si
      // la plantilla del tipo nuevo ha cambiado lo escrito, que se ha aplicado o que se ha quitado la del anterior). Si
      // solo cambiarían espacios o saltos de línea, lo escrito se queda tal cual.
      const switched = switchKindDescription(prev, kind, typed);
      const typedChange = kindDescriptionChange(kind, typed, switched);
      const undoReplace = descReplace.current?.(typedChange ? switched : typed, typedChange);
      const nextTitleKept = nextTitle.trim() ? nextTitle : title;
      const prevTitle = title;
      const prevFailed = textSaveFailed.current;
      if (nextTitleKept !== title) setTitle(nextTitleKept);
      const saved = save(nextTitleKept === title ? { kindId } : { kindId, title: nextTitleKept }, nextTitleKept === title ? { kindId } : { kindId, title: nextTitleKept }, { description: null });
      // Sin guardar, el título que puso el tipo vuelve al de antes (como abajo), y el editor, a lo escrito antes del cambio
      // y sin el aviso «Tipo cambiado…» (el selector ya enseña el tipo de antes) si no se ha tocado desde entonces; si se ha
      // escrito algo después, se queda como está.
      void saved.then((ok) => {
        if (ok) return;
        undoReplace?.();
        if (nextTitleKept === prevTitle) return;
        setTitle((cur) => (cur === nextTitleKept ? prevTitle : cur));
        textSaveFailed.current = prevFailed;
      });
      // El aviso dice qué se ha guardado: «Guardado» a secas hacía pensar que la descripción también.
      // Más rato que «Guardado»: el aviso de la cabecera queda lejos del selector de tipo y se pasaba por alto.
      void saved.then((ok) => ok && showNotice(t("Tipo guardado; la descripción, sin guardar"), 6000));
      return saved;
    }
    // Qué le pasa a la descripción guardada: la plantilla del nuevo se aplica, la del anterior se quita o nada (si solo
    // cambiarían espacios o saltos de línea, se queda como está y el aviso no dice nada de ella).
    const switched = detail && kind ? switchKindDescription(prev, kind, detail.description) : "";
    const descChange = detail && kind ? kindDescriptionChange(kind, detail.description, switched) : null;
    const preset = detail && kind ? { title: nextTitle.trim() ? nextTitle : title, description: descChange ? switched : detail.description } : null;
    if (!preset || (preset.title === title && preset.description === detail?.description)) return save({ kindId }, { kindId }, { description: null });
    // Si no se guarda (sin conexión, sesión caducada, otro error), el selector vuelve al tipo de antes (saveNow) y con él
    // el título y la descripción: los puso el tipo, no la persona. Antes se quedaban los de la plantilla nueva: la
    // descripción parecía guardada y el título, pendiente, se podía acabar guardando con el tipo anterior.
    const prevTitle = title;
    const prevDesc = detail?.description ?? "";
    const prevFailed = textSaveFailed.current;
    setTitle(preset.title);
    setDetail((d) => (d ? { ...d, description: preset.description } : d));
    setDescVersion((n) => n + 1);
    const reloadsAt = descReloads.current;
    return save(
      { kindId, title: preset.title, description: preset.description },
      { kindId, title: preset.title, hasDescription: preset.description.trim().length > 0 },
      { description: descChange },
    ).then((ok) => {
      if (ok) return ok;
      // Solo lo que sigue como lo dejó el cambio de tipo: lo que haya cambiado después (lo escrito, lo recargado tras un
      // conflicto) se queda. Lo recargado se sabe por `descReloads` y lo demás, dentro del actualizador: `textState` aún
      // no tiene lo que acaba de traer `reload` (se dibuja después) y devolver lo de antes pisaba el texto de otra persona.
      setTitle((cur) => (cur === preset.title ? prevTitle : cur));
      if (prevDesc !== preset.description && descReloads.current === reloadsAt && !editingDescription()) {
        setDetail((d) => (d && d.description === preset.description ? { ...d, description: prevDesc } : d));
        // Sin remontar el editor: lo muestra si no hay cambios propios en él (como un cambio desde fuera).
        setDescRemote((n) => n + 1);
      }
      textSaveFailed.current = prevFailed;
      return ok;
    });
  };

  // `next`: título recién escrito (el dictado sin campo visible lo cambia sin pasar por un estado ya renderizado).
  const commitTitle = (next?: string) => {
    const value = (next ?? title).trim();
    if (!value) return setTitle(task.title);
    // El campo queda con lo que se envía (sin espacios sobrantes): coincide con la tarjeta y, si el guardado falla, el
    // título guardado lo sustituye (ver `shownTitle`).
    if (value !== title) setTitle(value);
    if (value !== task.title) save({ title: value }, { title: value });
  };

  const commitLink = () => {
    // «example.com/x» o «www.example.com» se completan con https:// (como hará el servidor) y el campo lo muestra.
    const value = normalizeLinkUrl(link);
    if (value !== link) setLink(value);
    if (value === (task.linkUrl ?? "")) return;
    // Sin cambio optimista: si el servidor lo rechaza (p. ej. «javascript:» o algo que no es una dirección), el campo
    // conserva lo escrito para corregirlo.
    save({ linkUrl: value }, {});
  };


  // Archivar, Duplicar y Borrar solo con icono (con tooltip y atajo) para que, con «Cerrar sin guardar» y Guardar, quepan en una línea
  // tanto en la columna lateral (~300 px) como en el pie móvil (360 px). Todos del mismo alto (h-8) y sin saltos de línea:
  // solo si de verdad no cabe «Cerrar sin guardar» se lee «Descartar» (ver DiscardAllButton) y el nombre accesible sigue entero.
  // Los tres iconos, con poco relleno en la columna de campos: así caben «Cerrar sin guardar» y «Guardar y cerrar» (≈16 px de margen
  // a 21rem); en pantallas táctiles, el área de pulsación la da `touch-target`.
  const actionButtons = (
    <div className="@container w-full min-w-0">
      <div className="flex flex-nowrap items-center gap-2 @max-[16rem]:flex-wrap @max-[24rem]:gap-1 md:gap-1 [&>button]:h-8 [&>button]:py-0">
        <button className="btn-secondary touch-target px-2 @max-[24rem]:px-1 md:px-1" onClick={archive} aria-label={t("Archivar")} title={`${t("Archivar")} (${sc("Alt+A")})`}><Archive size={15} /></button>
        <button className="btn-secondary touch-target px-2 @max-[24rem]:px-1 md:px-1" onClick={() => void board.duplicateTask(task.id)} aria-label={t("Duplicar")} title={`${t("Duplicar")} (${sc("Alt+Shift+D")})`}><Copy size={15} /></button>
        <button className="btn-ghost touch-target px-2 @max-[24rem]:px-1 md:px-1 text-red-600" onClick={remove} aria-label={t("Borrar")} title={t("Borrar")}><Trash2 size={15} /></button>
        <DiscardAllButton onClick={discardEdits} disabled={cancelling} />
        {/* La columna de campos del escritorio (≈21rem) cabe justa con «Descartar» corto; por debajo de 20,5rem (móvil estrecho) se lee
            «Guardar» y el nombre accesible sigue siendo «Guardar y cerrar». */}
        <button className="btn-primary shrink-0 px-3 whitespace-nowrap @max-[24rem]:px-2" onClick={() => void saveAndClose()} title={`${t("Guarda los cambios pendientes y cierra la tarea")} (${sc("Alt+S")})`}><Check size={15} className="@max-[18.5rem]:hidden md:hidden" /> <span className="@max-[20.5rem]:sr-only">{t("Guardar y cerrar")}</span><span aria-hidden className="hidden @max-[20.5rem]:inline">{t("Guardar")}</span></button>
      </div>
    </div>
  );

  return (
    <Modal
      open
      onClose={requestClose}
      side={side}
      onAddSecond={onAddSecond}
      onAddSecondBulk={onAddSecondBulk}
      size="wide"
      placement="top"
      // Escritorio: el área central no hace scroll; cada columna lo hace por separado y los botones del pie nunca se mueven.
      // Con `flow` (la columna de campos no cabe) hace scroll el cuerpo entero, uno solo.
      bodyClassName={cn("md:flex md:flex-col", !flow && "md:overflow-hidden")}
      ariaLabel={mentionsToPlain(title).trim() || t("Detalle de la tarea")}
      // Móvil: pie siempre visible con Archivar, Borrar y Guardar.
      footer={
        mobile ? (
          <>
            {actionButtons}
          </>
        ) : undefined
      }
      // Escritorio: la altura se adapta al contenido (tope = viewport); con mucho contenido hace scroll la columna principal
      // (o, si la de campos no cabe, el cuerpo entero: ver `flow`).
      header={
        <div className="relative flex items-start gap-2 border-b border-slate-200 px-5 py-3 dark:border-slate-800">
          {/* Con la letra grande o en una pantalla muy estrecha los botones pasan a otra línea: el título (al menos 8rem) no se
              queda en «T…». La X va aparte: sigue siempre arriba a la derecha, en la fila del título. */}
          <div className="flex min-w-0 flex-1 flex-wrap items-start gap-2 max-[22rem]:gap-1">
            {backTask ? (
              <div className="flex min-w-32 flex-1 flex-col">
                <button type="button" className="mb-1 flex max-w-full items-center gap-1 self-start text-xs text-brand-600 hover:underline dark:text-brand-300" onClick={() => goToTask(backTask.id, false)} data-task-back>
                  <ArrowLeft size={13} className="shrink-0" aria-hidden />
                  <span className="truncate">{t("Volver a «{title}»", { title: mentionsToPlain(backTask.title) })}</span>
                </button>
                <TitleField value={title} onChange={setTitle} onCommit={commitTitle} users={board.users} />
              </div>
            ) : (
              <TitleField value={title} onChange={setTitle} onCommit={commitTitle} users={board.users} />
            )}
            {/* Móvil: el detalle ocupa la pantalla y tapa la cabecera; deshacer y rehacer (de esta tarea) van aquí. */}
            {mobile && <UndoButton projectId={board.project.id} inDialog className="ml-auto shrink-0" />}
            {/* Copiar e importar la tarea como JSON (también para quien no usa el teclado: en el móvil no hay Ctrl+C / Ctrl+V).
                Por debajo de `sm`, juntos en un botón «⋯» para dejar sitio al título. */}
            <TaskJsonButtons onCopy={() => void copyTask()} onImport={pasteTask} shortcuts={{ copy: !mobile, paste: !mobile }} compactOnMobile className="ml-auto flex shrink-0 items-center" />
          </div>
          {/* «Guardando… / Guardado»: aviso flotante sobre la línea inferior de la cabecera, a la derecha. Absoluto: no quita
              ancho al título ni tapa el micrófono, y su mitad inferior cae en el margen superior del cuerpo (sin texto). */}
          <span
            className={cn(
              "pointer-events-none absolute right-5 bottom-0 z-10 flex translate-y-1/2 items-center gap-1 rounded-full border bg-white px-2 py-0.5 text-[11px] leading-4 shadow-sm transition-opacity duration-500 dark:bg-slate-900",
              saving > 0 ? "border-slate-200 text-slate-500 dark:border-slate-700 dark:text-slate-400" : "border-emerald-200 text-emerald-700 dark:border-emerald-800 dark:text-emerald-400",
              saving > 0 || justSaved || notice ? "opacity-100" : "opacity-0",
            )}
            role="status"
            aria-live="polite"
            data-save-status
          >
            {saving > 0 ? (
              <><Loader2 size={12} className="animate-spin" /> {t("Guardando…")}</>
            ) : (
              <><Check size={12} /> {notice ?? t("Guardado")}</>
            )}
          </span>
          {/* Fuera del orden de Tab (Título → descripción directo); Escape también cierra. */}
          {/* Sin quitar el foco al pulsarla: así el campo en edición sigue abierto mientras se pregunta (si hace falta) y se
              decide entonces si guardarlo o descartarlo, igual que con Escape, clic fuera o atrás. */}
          <button type="button" className="btn-icon shrink-0" tabIndex={-1} onMouseDown={(e) => e.preventDefault()} onClick={() => void requestClose()} aria-label={t("Cerrar")}>
            <X size={18} />
          </button>
        </div>
      }
    >
      <div ref={rootRef} className={cn("grid gap-6", crowdedAside ? CROWDED_ASIDE_COLS : ASIDE_COLS, flow ? "md:flex-none" : "md:min-h-0 md:flex-[1_1_auto] md:grid-rows-[minmax(0,1fr)]")}>
        {/* Margen negativo con relleno igual: deja sitio al anillo de foco (3 px + 2 de separación) que el scroll recortaría. */}
        <div
          className={cn("min-w-0 space-y-6 md:-m-2 md:p-2", !flow && "md:overflow-y-auto md:overscroll-contain md:[--sticky-top:-0.5rem]")}
          // ¿Se arrastra una imagen sobre la descripción en edición? Ahí, además de adjuntarse, se inserta en el texto
          // (DescriptionField): el aviso de soltar lo dice.
          onDragOverCapture={(e) => {
            const over = dragOntoDescription(e);
            if (over !== dropInDesc) setDropInDesc(over);
          }}
          onDragLeave={(e) => {
            if (dropInDesc && !e.currentTarget.contains(e.relatedTarget as Node | null)) setDropInDesc(false);
          }}
          onDropCapture={() => dropInDesc && setDropInDesc(false)}
        >
          <TaskViewers taskId={task.id} />
          <DescriptionEditor
            key={detail ? `loaded-${descVersion}` : "loading"}
            users={board.users}
            onGoogle={createGoogle}
            initial={detail?.description ?? null}
            remote={descRemote}
            // El borrador recuperado solo se aplica la primera vez que se carga la tarea.
            draft={detail && !draftUsed && descVersion === 0 ? draft?.description : undefined}
            liveRef={descLive}
            dirtyRef={descDirtyCheck}
            replaceRef={descReplace}
            uploadWaitRef={descUploadWait}
            // Imágenes pegadas o soltadas con el editor abierto: adjuntos de la tarea e insertadas en el texto.
            onFiles={async (files, later) => (await upload(files, { insert: later })).filter((a) => a.isImage).map((a) => ({ id: a.id, name: a.originalName }))}
            onDraftChange={(md) => {
              // El editor de mientras se carga la tarea (sin texto) no dice nada del borrador recuperado.
              if (!detail) return;
              descDraft.current = md;
              if (md !== null && !draftUsed) setDraftUsed(true);
            }}
            onSave={async (description) => {
              const previous = detail?.description ?? "";
              setDetail((d) => (d ? { ...d, description } : d));
              const ok = await save({ description }, { hasDescription: description.trim().length > 0 });
              // Si no se guardó y nadie lo recargó (sin red), el detalle vuelve a lo guardado: no se da por guardado.
              if (!ok) setDetail((d) => (d && d.description === description ? { ...d, description: previous } : d));
              return ok;
            }}
            onClear={async () => {
              setDetail((d) => (d ? { ...d, description: "" } : d));
              // Pasa por el guardado normal: queda en el historial y se deshace como cualquier cambio.
              // «Deshacer» devuelve esta descripción (su entrada), no lo último que se haya hecho después en la tarea.
              const saved = await saveWithUndo({ description: "" }, { hasDescription: false });
              const undoId = saved && saved.undoId;
              if (saved) toast(t("Descripción borrada"), "undo", undoId ? { label: t("Deshacer"), onClick: () => void undoLastChange(undoId) } : undefined);
            }}
          />
          <Subtasks taskId={task.id} detail={detail} setDetail={setDetail} initialDetail={initialDetail} flushRef={flushSubtasks} draftRef={subtaskDraftPending} blurHeld={blurHeld} onUndo={(id) => void undoLastChange(id)} />
          <section>
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-sm font-semibold">
                {detail?.attachments.length ? t("Capturas y adjuntos ({n})", { n: detail.attachments.length }) : t("Capturas y adjuntos")}
              </h3>
              <div className="flex items-center gap-1">
                <FileButtons className="btn-secondary py-1 text-xs" iconSize={15} onFiles={(files) => void upload(files)} />
              </div>
            </div>
            <AttachLimitHint
              className="mb-2 max-sm:hidden" usedBytes={task.attachBytes} limitMb={board.project.attachMaxMb} fileMaxMb={board.project.fileMaxMb} rejected={totalRejected}
            />
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {images.map((a, i) => (
                <div key={a.id} data-row className="group relative overflow-hidden rounded-lg border border-slate-200 bg-slate-50 dark:border-slate-700 dark:bg-slate-800">
                  <button type="button" onClick={() => setLightbox(i)} className="block w-full" aria-label={t("Ver {name}", { name: a.originalName })}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={`/api/attachments/${a.id}?thumb=1`} alt={a.originalName} loading="lazy" decoding="async" className="aspect-video w-full object-cover" />
                  </button>
                  <button
                    type="button"
                    className="absolute top-1 right-1 rounded-md bg-black/60 p-1 text-white opacity-0 group-hover:opacity-100 focus-visible:opacity-100 max-md:opacity-100 pointer-coarse:opacity-100"
                    aria-label={t("Borrar adjunto")}
                    onClick={(e) => { keepFocusNear(e.currentTarget); void removeAttachment(a.id); }}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              ))}
              {/* Una por imagen que sube, del tamaño de su miniatura: al llegar la ocupa sin mover nada. */}
              {Array.from({ length: pending.images }, (_, i) => (
                <div key={`up-${i}`} data-upload-slot className="flex aspect-video items-center justify-center rounded-lg border border-dashed border-slate-300 text-xs text-slate-500 dark:border-slate-700">
                  <Loader2 size={16} className="mr-1.5 animate-spin" /> {t("Subiendo…")}
                </div>
              ))}
            </div>
            {/* El progreso, solo con varias a la vez: con una basta su hueco (y no cambia la altura al empezar y acabar). */}
            {progress && progress.total > 1 && <UploadProgress progress={progress} className="mt-2" />}
            {/* Con uno solo, el lector de pantalla oye «Subiendo…» aquí (los huecos no son región viva: serían varios avisos). */}
            <span className="sr-only" role="status">{uploading > 0 && !(progress && progress.total > 1) ? t("Subiendo…") : ""}</span>
            {(files.length > 0 || pending.files > 0) && (
              <ul className={cn("space-y-1.5", (images.length > 0 || pending.images > 0) && "mt-2")}>
                {files.map((a) => {
                  const Icon = fileIcon(a);
                  return (
                    <li key={a.id} className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-800">
                      <Icon size={18} className="shrink-0 text-slate-500" />
                      <span className="min-w-0 flex-1 truncate" title={a.originalName}>{a.originalName}</span>
                      <span className="shrink-0 text-xs text-slate-500">{formatBytes(a.size, locale)}</span>
                      <a href={`/api/attachments/${a.id}?download=1`} download={a.originalName} className="btn-icon h-7 w-7 shrink-0" aria-label={t("Descargar {name}", { name: a.originalName })} title={t("Descargar")}>
                        <Download size={15} />
                      </a>
                      <button type="button" className="btn-icon h-7 w-7 shrink-0 text-red-600" aria-label={t("Borrar adjunto")} onClick={(e) => { keepFocusNear(e.currentTarget); void removeAttachment(a.id); }}>
                        <Trash2 size={15} />
                      </button>
                    </li>
                  );
                })}
                {Array.from({ length: pending.files }, (_, i) => (
                  <li key={`up-${i}`} data-upload-slot className="flex items-center gap-2 rounded-lg border border-dashed border-slate-300 px-2.5 py-1.5 text-sm text-slate-500 dark:border-slate-700">
                    <Loader2 size={18} className="shrink-0 animate-spin" />
                    {/* Alto de una fila con botones (h-7): no cambia al llegar el adjunto. */}
                    <span className="flex h-7 min-w-0 flex-1 items-center truncate text-xs">{t("Subiendo…")}</span>
                  </li>
                ))}
              </ul>
            )}
            {detail && detail.attachments.length === 0 && uploading === 0 && (
              <p className="text-xs text-slate-500">{t("Sin adjuntos.")}</p>
            )}
          </section>
          {/* Sin Google configurado no se pueden crear documentos: la sección solo sale si la tarea ya tiene alguno enlazado. */}
          {(board.google.enabled || (detail?.links.length ?? 0) > 0) && (
            <GoogleLinks taskId={task.id} detail={detail} setDetail={setDetail} onCreate={createGoogle} canCreate={board.google.enabled} />
          )}
          <Comments taskId={task.id} detail={detail} setDetail={setDetail} users={board.users} onGoogle={createGoogle} editDirtyRef={commentEditDirty} />
          <TaskHistory taskId={task.id} />
        </div>

        {/* El margen negativo con relleno igual deja sitio al anillo de foco (3 px + 2 de separación) que el scroll recortaría. */}
        <aside ref={setAsideEl} className="flex flex-col text-sm md:-m-2 md:min-h-0 md:p-2">
          {/* Relleno de 6 px abajo: el anillo de foco del último botón (3 px + 2 de separación) no se recorta ni crea scroll. */}
          <div data-aside-scroll className={cn("md:-mx-2 md:-mt-2 md:min-h-0 md:flex-1 md:px-2 md:pt-2 md:pb-1.5", !flow && "md:overflow-y-auto md:overscroll-contain")}>
          {/* Rejilla de dos columnas: los campos cortos (selectores y fechas) van de dos en dos; los anchos (tipo, bloqueo,
              color, etiquetas, enlace) ocupan la fila entera. Los campos opcionales del proyecto entran en la misma rejilla. */}
          <div className="grid grid-cols-2 gap-x-2 gap-y-3 md:gap-y-2">
          <Field label={t("Columna")}>
            {(id) => (
              <select id={id} className="input min-w-0 truncate md:py-1" title={board.columns.find((c) => c.id === task.columnId)?.name} value={task.columnId} onChange={(e) => changeColumn(e.target.value)}>
                {board.columns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            )}
          </Field>
          <Field label={t("Responsable")}>
            {(id) => (
              <select
                id={id}
                className="input min-w-0 truncate md:py-1"
                title={board.users.find((u) => u.id === task.assigneeId)?.name}
                value={task.assigneeId ?? ""}
                onChange={(e) => save({ assigneeId: e.target.value || null }, { assigneeId: e.target.value || null })}
              >
                <option value="">{t("Sin responsable")}</option>
                {board.users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
              </select>
            )}
          </Field>
          {hasEvergreenTasks(board.columns.find((c) => c.id === task.columnId)?.role) && (
            <label
              className="col-span-2 flex items-center gap-2"
              title={board.columns.find((c) => c.id === task.columnId)?.role === "AI_PLAN" ? t("Se queda en la columna al guardar el plan y se incluye siempre en el texto") : t("Se queda en la columna de la release al desplegar y se incluye siempre en el texto")}
            >
              <input
                type="checkbox"
                className="h-4 w-4 accent-brand-600"
                checked={task.evergreen}
                onChange={(e) => save({ evergreen: e.target.checked }, e.target.checked ? { evergreen: true } : { evergreen: false, evergreenEvery: 1 })}
              />
              {board.columns.find((c) => c.id === task.columnId)?.role === "AI_PLAN" ? t("Siempre en el plan (fija)") : t("Fija en la release")}
            </label>
          )}
          <Field label={t("Tipo")} wide>
            <TypeSelector kinds={board.kinds} value={task.kindId} onChange={changeKind} />
          </Field>
          <Field
            label={t("Fecha límite")}
            // Sola antes del Coste (que ocupa la fila entera), a lo ancho: si no, quedaba una celda vacía a su derecha.
            wide={loneHalfBeforeCost(enabledFields, { before: ["due"], startFirst: true }) === "due"}
            // Quitar la fecha, junto al rótulo: así el campo cabe entero en media columna.
            aside={task.dueDate && (
              <button type="button" className="btn-icon -my-1 h-5 w-5 shrink-0" onClick={() => save({ dueDate: null }, { dueDate: null })} aria-label={t("Quitar fecha límite")} title={t("Quitar fecha límite")}>
                <X size={13} />
              </button>
            )}
          >
            {(id) => (
              <input
                id={id}
                type="date"
                min="1900-01-01"
                max="2999-12-31"
                className={cn(
                  "input md:px-2 md:py-1",
                  dueStatus(task.dueDate, board.columns.find((c) => c.id === task.columnId)?.isDone ?? false, board.today) === "overdue" &&
                    "border-red-400 text-red-700 dark:text-red-300",
                )}
                value={dueDraft ?? task.dueDate ?? ""}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    commitDue(e.currentTarget);
                  } else {
                    dueKey.current = Date.now();
                  }
                }}
                onChange={(e) => {
                  // Escrita con el teclado, se guarda al salir del campo o con Intro: con una fecha ya puesta, Chrome da una
                  // fecha completa a cada tecla y cada una se guardaba (con su entrada en el historial y en deshacer).
                  // Elegida en el calendario del navegador (o borrada con su botón), al momento.
                  const v = e.target.value;
                  setDueDraft(v);
                  if (Date.now() - dueKey.current > 300 && (v === "" || v.slice(0, 4) >= "1900")) commitDue(e.target);
                }}
                onBlur={(e) => commitDue(e.currentTarget)}
              />
            )}
          </Field>
          <TaskFieldsGroup
            inline
            enabled={enabledFields}
            value={fieldsForm}
            onChange={(p) => setFieldsForm((f) => ({ ...f, ...p }))}
            onCommit={(next) => void commitFields(next)}
            dueDate={task.dueDate}
            clients={boardClients(board.getTasks())}
          />
          <Field label={t("Repetir")}>
            {(id) => (
              <RecurrencePicker
                id={id}
                rule={task.recurrence}
                day={task.recurrenceDay}
                onRule={changeRecurrence}
                onDay={(d) => save({ recurrenceDay: d }, { recurrenceDay: d })}
                // Media columna: el día (semanal o mensual) va debajo de la regla.
                className="flex flex-col gap-1"
                selectClassName="md:py-1"
              />
            )}
          </Field>
          <Field label={t("Entregable")}>
            {(id) => (
              <select
                id={id}
                className="input min-w-0 truncate md:py-1"
                title={board.deliverables.find((d) => d.id === task.deliverableId)?.name}
                value={task.deliverableId ?? ""}
                onChange={(e) => save({ deliverableId: e.target.value || null }, { deliverableId: e.target.value || null })}
              >
                <option value="">{t("Sin entregable")}</option>
                {board.deliverables.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
            )}
          </Field>
          {task.recurrence !== "NONE" && (
            <p className="col-span-2 -mt-1 text-xs text-slate-500">{t("Al terminarla o archivarla se crea la siguiente, sin las subtareas marcadas.")}</p>
          )}
          <Field label={t("Bloqueada por")} wide>
            <BlockerPicker task={task} onChange={(blocker) => save({ blockedById: blocker?.id ?? null }, { blockedBy: blocker })} onOpen={goToTask} />
          </Field>
          <Field label={t("Color")} wide>
            <div ref={colorBox}>
              {compactColor ? (
                <ColorPopover value={task.color} onChange={(color) => save({ color: color as never }, { color })} />
              ) : (
                // Escritorio: dos filas equilibradas (8 + 7) de swatches algo más pequeños para ocupar menos alto.
                <div className="md:[&_button]:h-6 md:[&_button]:w-6">
                  <ColorPicker value={task.color} onChange={(color) => save({ color: color as never }, { color })} balancedRowsMd />
                </div>
              )}
            </div>
          </Field>
          <Field label={t("Etiquetas")} wide>
            <LabelToggles
              labels={board.labels}
              selected={task.labelIds}
              onToggle={(id, on) => {
                const labelIds = on ? [...task.labelIds, id] : task.labelIds.filter((x) => x !== id);
                // El cambio, no la lista entera: dos personas que marcan etiquetas a la vez no se pisan.
                save(on ? { addLabelIds: [id] } : { removeLabelIds: [id] }, { labelIds });
              }}
              className="md:gap-1"
            >
              <Link href={`/p/${board.project.id}/settings?tab=tablero#labels`} className="px-1 py-0.5 text-xs text-brand-600 dark:text-brand-300 hover:underline">
                {t("Gestionar")}
              </Link>
            </LabelToggles>
          </Field>
          <Field label={t("Enlace externo")} wide>
            {(id) => (
              <div className="flex gap-1">
                <input
                  id={id}
                  className="input md:py-1"
                  type="url"
                  inputMode="url"
                  placeholder="https://…"
                  value={link}
                  onChange={(e) => setLink(e.target.value)}
                  onBlur={commitLink}
                  onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
                />
                {task.linkUrl && (
                  <a href={task.linkUrl} target="_blank" rel="noopener noreferrer nofollow" className="btn-icon h-9 w-9 shrink-0 md:h-7.5 md:w-7.5" aria-label={t("Abrir enlace")}>
                    <ExternalLink size={16} />
                  </a>
                )}
              </div>
            )}
          </Field>
          {detail && (
            <p className="col-span-2 text-xs text-slate-500">
              {detail.createdByName
                ? t("Creada por {name} el {date} a las {time}", { name: detail.createdByName, date: formatDate(detail.createdAt, "date", locale), time: formatDate(detail.createdAt, "timeHm", locale) })
                : t("Creada el {date} a las {time}", { date: formatDate(detail.createdAt, "date", locale), time: formatDate(detail.createdAt, "timeHm", locale) })}
            </p>
          )}
          {/* En escritorio, «Seguir» y «Copiar enlace» comparten fila; en móvil, uno debajo del otro (más fáciles de tocar). */}
          <div className="col-span-2 flex flex-col gap-1.5 md:flex-row md:*:min-w-0 md:*:flex-1">
            <FollowToggle taskId={task.id} following={detail?.following} />
            <div><CopyTaskLink projectId={board.project.id} taskId={task.id} /></div>
          </div>
          </div>
          </div>
          {/* En móvil estos botones van en el pie fijo, junto a Guardar; en escritorio, fijos bajo la columna (no se desplazan). */}
          <div
            className={cn(
              "mt-auto flex flex-nowrap items-center gap-2 border-t border-slate-200 pt-4 max-md:hidden md:mt-0 md:shrink-0 md:gap-1 md:pt-2.5 dark:border-slate-800",
              // Un solo scroll: los botones se quedan a la vista, pegados abajo. `-bottom-4` compensa el relleno inferior del
              // cuerpo (el pegado cuenta desde su borde interior) y la sombra sólida tapa esa franja sin cambiar el alto del bloque.
              flow && "md:sticky md:-bottom-4 md:z-10 md:bg-white md:shadow-[0_1rem_0_0_var(--color-white)] dark:md:bg-slate-900 dark:md:shadow-[0_1rem_0_0_var(--color-slate-900)]",
            )}
          >
            {actionButtons}
          </div>
        </aside>
      </div>

      <span ref={dropAnchor} hidden />
      <FileDropOverlay state={dropping}>{dropInDesc ? t("Suelta para insertar en la descripción") : t("Suelta para adjuntar")}</FileDropOverlay>
      {lightbox !== null && images.length > 0 && (
        <Lightbox
          images={images.map((a) => ({
            src: `/api/attachments/${a.id}`,
            alt: a.originalName,
            downloadHref: `/api/attachments/${a.id}?download=1`,
          }))}
          index={Math.min(lightbox, images.length - 1)}
          onIndexChange={setLightbox}
          onClose={() => setLightbox(null)}
        />
      )}
    </Modal>
  );
}

/** Selector de color compacto: un botón con el color actual que abre la paleta en un panel flotante (elegir uno lo cierra). */
export function ColorPopover({ value, onChange }: { value: string | null; onChange: (c: string | null) => void }) {
  const t = useT();
  const name = value === null ? t("Sin color") : COLOR_NAME[value.toLowerCase()] ? t(COLOR_NAME[value.toLowerCase()]!) : value;
  return (
    <Popover
      label={t("Color")}
      panelClassName="w-[19rem] max-w-[calc(100vw-1rem)] rounded-lg border border-slate-200 bg-white p-2 text-sm shadow-xl dark:border-slate-700 dark:bg-slate-900"
      trigger={({ open, props }) => (
        <button type="button" {...props} aria-label={`${t("Color")}: ${name}`} className={cn("input flex items-center gap-2 text-left md:py-1", open && "border-focus")}>
          <span
            className={cn("h-4 w-4 shrink-0 rounded-full", value === null ? "border-2 border-dashed border-slate-300 dark:border-slate-600" : swatchBorder(value))}
            style={value ? { backgroundColor: value } : undefined}
            aria-hidden
          />
          <span className="min-w-0 flex-1 truncate">{name}</span>
          <ChevronDown size={14} className="shrink-0 text-slate-400" aria-hidden />
        </button>
      )}
    >
      {({ close }) => (
        <ColorPicker
          value={value}
          onChange={(c) => {
            onChange(c);
            close();
          }}
          balancedRowsMd
        />
      )}
    </Popover>
  );
}

/**
 * «Cerrar sin guardar» del pie del detalle. Se lee «Descartar» solo cuando «Cerrar sin guardar» no cabe en lo que deja libre la fila
 * (se mide: el texto entero, en una copia invisible, frente al ancho de la fila menos el de los demás botones). Antes lo
 * decidía una consulta de contenedor con un ancho fijo (24 rem) y en la columna de campos del escritorio, que es más
 * estrecha, se leía siempre «Deshacer», también en una ventana muy ancha. La medida no depende del texto que se muestra,
 * así que no oscila.
 */
function DiscardAllButton({ onClick, disabled }: { onClick: () => void; disabled: boolean }) {
  const t = useT();
  const ref = useRef<HTMLButtonElement>(null);
  const fullRef = useRef<HTMLSpanElement>(null);
  const [short, setShort] = useState(false);
  useLayoutEffect(() => {
    const button = ref.current;
    const full = fullRef.current;
    const row = button?.parentElement;
    if (!button || !full || !row) return;
    const px = (v: string) => parseFloat(v) || 0;
    const check = () => {
      // Oculto (el pie del móvil en escritorio o la columna de campos en el móvil): no hay nada que medir.
      if (!button.offsetParent) return;
      const bs = getComputedStyle(button);
      const rs = getComputedStyle(row);
      const others = [...row.children].filter((el) => el !== button && (el as HTMLElement).offsetParent !== null);
      const used = others.reduce((n, el) => n + el.getBoundingClientRect().width, 0) + px(rs.columnGap) * others.length;
      const room = row.clientWidth - px(rs.paddingLeft) - px(rs.paddingRight) - used;
      const need = full.getBoundingClientRect().width + px(bs.paddingLeft) + px(bs.paddingRight) + px(bs.borderLeftWidth) + px(bs.borderRightWidth);
      setShort(need > room + 0.5);
    };
    check();
    const ro = new ResizeObserver(check);
    ro.observe(row);
    ro.observe(full);
    return () => ro.disconnect();
  }, []);
  return (
    <button
      ref={ref}
      className="btn-secondary relative ml-auto min-w-0 overflow-hidden px-2 whitespace-nowrap"
      onClick={onClick}
      disabled={disabled}
      aria-label={t("Cerrar sin guardar")}
      title={t("Deshace los cambios hechos desde que abriste la tarea y la cierra")}
      data-discard-all
    >
      <span>{short ? t("No guardar") : t("Cerrar sin guardar")}</span>
      <span ref={fullRef} aria-hidden className="pointer-events-none invisible absolute top-0 left-0 whitespace-nowrap">{t("Cerrar sin guardar")}</span>
    </button>
  );
}

/**
 * ¿Este arrastre va sobre el texto de la descripción en edición y lleva alguna imagen? Entonces, al soltar, se inserta en
 * el texto además de adjuntarse (DescriptionField). Durante el arrastre se sabe el tipo de cada archivo, no su contenido.
 */
function dragOntoDescription(e: React.DragEvent): boolean {
  const el = e.target instanceof Element ? e.target : null;
  if (!el?.closest("[data-desc-editing] textarea, [data-desc-editing] [contenteditable=true]")) return false;
  return Array.from(e.dataTransfer?.items ?? []).some((i) => i.kind === "file" && i.type.startsWith("image/"));
}

/** Lo que le ha hecho un cambio de tipo a la descripción: plantilla aplicada, la del anterior quitada o nada. */
type KindTemplateChange = ReturnType<typeof kindDescriptionChange>;

/** Ver `crowdedAside` en el detalle. */
const CROWDED_ASIDE_ITEMS = 12;
const CROWDED_ASIDE_COLS = "md:grid-cols-[minmax(0,1fr)_18rem] lg:grid-cols-[minmax(0,1fr)_21rem] xl:grid-cols-[minmax(0,1fr)_24rem]";
/** Columna de campos normal: 18 rem y, en una ventana muy ancha, 24 rem (cabe «Cerrar sin guardar» en el pie; ver DiscardAllButton). */
const ASIDE_COLS = "md:grid-cols-[minmax(0,1fr)_18rem] xl:grid-cols-[minmax(0,1fr)_24rem]";

/**
 * Campo lateral del detalle con su etiqueta. Con una función como contenido, la etiqueta es un <label> del control que
 * recibe el id (un lector de pantalla lo anuncia con su nombre: antes los desplegables no tenían ninguno y «Columna» se
 * anunciaba con el de la columna elegida); si no, el bloque es un grupo con la etiqueta como nombre. Ocupa una celda de
 * la rejilla de dos columnas de la columna derecha; `wide`, la fila entera. `aside` va a la derecha del rótulo (el
 * botón de quitar la fecha límite).
 */
function Field({ label, children, wide = false, aside }: { label: string; children: React.ReactNode | ((id: string) => React.ReactNode); wide?: boolean; aside?: React.ReactNode }) {
  const id = useId();
  const cell = cn("min-w-0", wide && "col-span-2");
  // Con `aside`, el margen inferior lo pone la fila (el botón es algo más alto que el rótulo).
  const labelClass = aside ? "label mb-0! truncate" : "label truncate md:mb-0.5";
  const head = (labelEl: React.ReactNode) => (aside ? <div className="mb-0.5 flex items-center justify-between gap-1">{labelEl}{aside}</div> : labelEl);
  if (typeof children === "function") {
    return (
      <div className={cell}>
        {head(<label className={labelClass} htmlFor={id}>{label}</label>)}
        {children(id)}
      </div>
    );
  }
  return (
    <div className={cell} role="group" aria-labelledby={`${id}-label`}>
      {head(<div className={labelClass} id={`${id}-label`}>{label}</div>)}
      {children}
    </div>
  );
}

/**
 * Selector de tipo como grupo de radio: un solo punto de Tab (en el tipo elegido); las flechas mueven
 * el foco entre tipos (de la última a la primera y al revés) y Espacio/Intro elige el tipo enfocado.
 */
export function TypeSelector({ kinds, value, onChange }: { kinds: KindOption[]; value: string; onChange: (kindId: string) => void }) {
  const t = useT();
  const [focused, setFocused] = useState<string | null>(null);
  // Punto de Tab: el tipo con el foco, si no el elegido, si no el primero.
  const tabStop = kinds.some((k) => k.id === focused) ? focused : kinds.some((k) => k.id === value) ? value : kinds[0]?.id;
  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const step = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    if (!step || e.altKey || e.ctrlKey || e.metaKey || e.nativeEvent.isComposing) return;
    const buttons = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>("[role=radio]"));
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (index < 0 || !buttons.length) return;
    e.preventDefault();
    const next = buttons[(index + step + buttons.length) % buttons.length]!;
    setFocused(next.dataset.kind ?? null);
    next.focus();
  };
  return (
    <div role="radiogroup" aria-label={t("Tipo")} className="flex flex-wrap gap-1" onKeyDown={onKeyDown}>
      {kinds.map((k) => (
        <button
          key={k.id}
          type="button"
          role="radio"
          data-kind={k.id}
          tabIndex={k.id === tabStop ? 0 : -1}
          onClick={() => onChange(k.id)}
          onFocus={() => setFocused(k.id)}
          className={cn("badge touch-target cursor-pointer px-2 py-1 text-xs", value === k.id ? "kind-badge" : "bg-transparent text-slate-500 ring-slate-300 dark:ring-slate-700")}
          style={value === k.id ? kindBadgeStyle(k.color) : undefined}
          aria-checked={value === k.id}
        >
          {k.name}
        </button>
      ))}
    </div>
  );
}

/**
 * ¿El foco llega con el teclado desde otro elemento (Tab)? Al volver a la pestaña o a la ventana (Alt+Tab), el navegador
 * vuelve a dar el foco al elemento que lo tenía, con `:focus-visible` si lo tenía, pero sin elemento de origen
 * (`relatedTarget` nulo): tras guardar la descripción con Ctrl+Intro, eso abría el editor sin pedirlo.
 */
function focusFromElsewhere(e: React.FocusEvent<HTMLElement>): boolean {
  return e.relatedTarget !== null && e.currentTarget.matches(":focus-visible");
}

function DescriptionEditor({ initial, remote, draft, onSave, onClear, users, onGoogle, onDraftChange, liveRef, dirtyRef, replaceRef, uploadWaitRef, onFiles }: {
  initial: string | null;
  /** Cambia cuando `initial` es una descripción nueva guardada desde fuera (otra persona u otra pestaña). */
  remote?: number;
  /** Texto recuperado de un borrador: el editor empieza editándolo. */
  draft?: string;
  /** Guarda; con `false` (no se guardó) el editor vuelve a abrirse con el texto escrito. */
  onSave: (v: string) => Promise<boolean>;
  /** Borra la descripción guardada (se guarda como cualquier cambio, así que se puede deshacer). */
  onClear: () => void;
  users: UserOption[];
  onGoogle: (kind: MentionCommand) => Promise<TaskLinkInfo | null>;
  /** Borrador actual en Markdown mientras se edita (con retardo); null al no estar editando. */
  onDraftChange?: (markdown: string | null) => void;
  /** Texto en edición al instante (null si no se edita): lo lee el botón Guardar. */
  liveRef?: React.MutableRefObject<string | null>;
  /** ¿Hay cambios de la persona sin guardar? (para preguntar antes de cerrar el detalle). */
  dirtyRef?: React.MutableRefObject<(() => boolean) | null>;
  /** Cambia el texto en edición desde fuera (cambio de tipo), sin cerrar el editor: sigue contando como cambio sin guardar. */
  replaceRef?: React.MutableRefObject<((markdown: string, templated: KindTemplateChange) => () => void) | null>;
  /**
   * Para el «Guardar» del pie (y Alt+S): con imágenes aún subiéndose en el editor, devuelve una promesa que se resuelve con
   * el texto ya con ellas al acabar (o null si antes se cierra o se cancela el editor); sin subidas, null.
   */
  uploadWaitRef?: React.MutableRefObject<(() => Promise<string | null> | null) | null>;
  /** Sube las imágenes pegadas o soltadas en el editor y devuelve las que se insertan en el texto (ver DescriptionField). */
  onFiles?: (files: File[], later: (images: { id: string; name: string }[]) => void) => Promise<{ id: string; name: string }[]>;
}) {
  const t = useT();
  const locale = useIntlLocale();
  const toast = useToast();
  const confirm = useConfirm();
  const { editorMode } = useBoard();
  const [value, setValue] = useState(draft ?? initial ?? "");
  const [editing, setEditingState] = useState(draft !== undefined);
  // Punto del doble clic en la vista de lectura: el editor se abre con el cursor ahí y sin mover el texto (editAnchorDom).
  const [startAt, setStartAt] = useState<EditAnchor | null>(null);
  // Cambios sin guardar = lo escrito difiere de `baseline`. Al abrir, el editor con barra puede reescribir el Markdown
  // (p. ej. «* a» → «- a») sin que nadie toque nada: lo que emite antes de la primera tecla, pegado, arrastre o clic en
  // él pasa a ser la referencia, para no preguntar al cerrar si no se ha cambiado nada. Un borrador recuperado ya cuenta como cambio.
  const touched = useRef(draft !== undefined && draft !== initial);
  const baseline = useRef(initial ?? "");
  const setEditing = (on: boolean, at: EditAnchor | null = null) => {
    if (on && !editing) {
      touched.current = false;
      baseline.current = initial ?? "";
      setStartAt(at);
    }
    setEditingState(on);
  };
  const onEditorChange = (v: string) => {
    if (!touched.current) baseline.current = v;
    typed.current = v;
    setValue(v);
  };
  const dirtyLatest = useRef<() => boolean>(() => false);
  useEffect(() => {
    dirtyLatest.current = () => editing && value !== baseline.current;
  });
  useEffect(() => {
    if (!dirtyRef) return;
    dirtyRef.current = () => dirtyLatest.current();
    return () => {
      dirtyRef.current = null;
    };
  }, [dirtyRef]);
  const touch = () => {
    touched.current = true;
  };
  // Tras cambiar de tipo con la descripción abierta: aviso junto a «Guardar descripción» de que aún no se ha guardado
  // («template»: la plantilla del tipo nuevo ha cambiado lo escrito, que se conserva; «removed»: se ha quitado la del
  // anterior y el nuevo no tiene; ver switchKindDescription).
  const [kindChanged, setKindChanged] = useState<false | "kind" | "template" | "removed">(false);
  // Imágenes pegadas o soltadas que aún se suben (ver DescriptionField): «Subiendo imagen…» junto a los botones, y
  // «Guardar descripción» o Ctrl+Intro esperan a que lleguen para guardarlas en el texto (antes se guardaba sin ellas y,
  // al llegar, el editor ya estaba cerrado: solo quedaban como adjunto).
  const [uploads, setUploads] = useState(0);
  // Las subidas en curso al instante (sin esperar al dibujo) y el guardado pedido mientras tanto: «desc» con «Guardar
  // descripción» o Ctrl+Intro; una función con el «Guardar» del pie (ver `uploadWaitRef`), que recibe el texto o null.
  // En ref: la subida avisa con el `uploadsChanged` del último dibujo y ha de ver lo pedido después.
  const uploadsNow = useRef(0);
  const afterUploads = useRef<null | "desc" | ((text: string | null) => void)>(null);
  // Para el texto «…; se guardará al terminar».
  const [saveAfterUploads, setSaveAfterUploads] = useState(false);
  const setAfterUploads = (next: null | "desc" | ((text: string | null) => void)) => {
    const before = afterUploads.current;
    afterUploads.current = next;
    if (typeof before === "function" && before !== next) before(null);
    setSaveAfterUploads(next !== null);
  };
  // Al cerrar o cancelar el editor (o desmontarse) no queda nada pendiente: un editor nuevo no hereda subidas del
  // anterior ni su guardado pedido (las subidas de un campo ya cerrado no avisan, ver DescriptionField).
  const forgetUploads = () => {
    uploadsNow.current = 0;
    setUploads(0);
    setAfterUploads(null);
  };
  useEffect(() => () => {
    const pending = afterUploads.current;
    afterUploads.current = null;
    if (typeof pending === "function") pending(null);
  }, []);
  useEffect(() => {
    if (!uploadWaitRef) return;
    uploadWaitRef.current = () => (uploadsNow.current > 0 ? new Promise<string | null>((resolve) => setAfterUploads(resolve)) : null);
    return () => {
      uploadWaitRef.current = null;
    };
  }, [uploadWaitRef]);
  // Lo escrito al instante: la imagen se inserta (onEditorChange) justo antes de avisar de que ha acabado la subida, sin
  // que se haya vuelto a dibujar.
  const typed = useRef(value);
  useEffect(() => {
    typed.current = value;
  });
  // Lo último que se ha dibujado, para `replaceRef` (que se llama desde fuera, sin el estado del dibujo).
  const shown = useRef({ value, kindChanged, editing });
  useEffect(() => {
    shown.current = { value, kindChanged, editing };
  });
  const replaces = useRef(0);
  useEffect(() => {
    if (!replaceRef) return;
    replaceRef.current = (markdown, templated) => {
      const before = shown.current;
      const turn = ++replaces.current;
      touched.current = true;
      setValue(markdown);
      // Una vez aplicada (o quitada), el aviso lo sigue diciendo aunque luego se vuelva a cambiar de tipo sin tocar el texto.
      setKindChanged((k) => (templated === "applied" ? "template" : templated === "removed" ? "removed" : k === "template" || k === "removed" ? k : "kind"));
      // El cambio de tipo no se ha guardado: vuelven el texto y el aviso de antes, salvo que después se haya escrito algo,
      // cambiado otra vez de tipo o cerrado el editor (guardada o descartada la descripción): entonces no se toca nada.
      return () => {
        const now = shown.current;
        if (turn !== replaces.current || !now.editing || now.value !== markdown) return;
        setValue(before.value);
        setKindChanged(before.kindChanged);
      };
    };
    return () => {
      replaceRef.current = null;
    };
  }, [replaceRef]);
  // Descripción nueva guardada desde fuera: se muestra, también en el editor abierto si no hay cambios propios (que no se
  // pisan: al guardarlos, el servidor avisa del conflicto). Sin remontar, para no cerrar el editor ni perder el foco.
  // Si hay cambios propios, se avisa junto a los botones de que la guardada ha cambiado (lo escrito sigue ahí).
  const appliedRemote = useRef(remote);
  const [remoteChanged, setRemoteChanged] = useState(false);
  // La descripción guardada que se conoce mientras se edita (al cerrar el editor sigue a `initial`).
  const knownInitial = useRef(initial);
  useEffect(() => {
    if (!editing) knownInitial.current = initial;
  });
  useEffect(() => {
    if (remote === appliedRemote.current) return;
    appliedRemote.current = remote;
    const changed = initial !== knownInitial.current;
    knownInitial.current = initial;
    if (initial === null) return;
    if (editing && value !== baseline.current) {
      if (changed) setRemoteChanged(true);
      return;
    }
    baseline.current = initial;
    setValue(initial);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- solo cuando llega un cambio de fuera
  }, [remote]);
  useEffect(() => {
    if (liveRef) liveRef.current = editing ? value : null;
  }, [liveRef, editing, value]);
  useEffect(() => () => {
    if (liveRef) liveRef.current = null;
  }, [liveRef]);
  const ref = useRef<HTMLTextAreaElement>(null);
  const draftCb = useRef(onDraftChange);
  useEffect(() => {
    draftCb.current = onDraftChange;
  });
  useEffect(() => {
    if (!editing) {
      draftCb.current?.(null);
      return;
    }
    const timer = setTimeout(() => draftCb.current?.(value), 300);
    return () => clearTimeout(timer);
  }, [editing, value]);
  useEffect(() => () => draftCb.current?.(null), []);
  // Al cerrar el editor (Escape, Cancelar, Guardar) su campo desaparece y el foco se iba a <body>: con el teclado había
  // que volver a buscar el sitio y lo que se tecleaba justo después no iba a ninguna parte. Pasa a la descripción ya
  // guardada (Intro la vuelve a editar) o, si está vacía, al botón «Editar» (no a «Añade una descripción…», que al recibir
  // el foco con el teclado vuelve a abrir el editor). Sin desplazar: el foco llevaba la columna hasta el principio de la
  // descripción (con una larga, la pantalla saltaba), y la sección se queda donde estaba.
  const section = useRef<HTMLElement>(null);
  const editButton = useRef<HTMLButtonElement>(null);
  const readView = useRef<HTMLDivElement>(null);
  const refocus = useRef(false);
  // Dónde estaba la sección al cerrar el editor (su borde superior en pantalla), para dejarla en el mismo sitio.
  const closedAt = useRef<number | null>(null);
  // El foco lo pone el propio editor al cerrarse: la vista de lectura no debe abrir la edición por recibirlo.
  const placingFocus = useRef(false);
  const focusReadView = useCallback((): null => {
    placingFocus.current = true;
    try {
      (readView.current ?? editButton.current)?.focus({ preventScroll: true });
    } finally {
      placingFocus.current = false;
    }
    return null;
  }, []);
  useLayoutEffect(() => {
    if (editing || !refocus.current) return;
    refocus.current = false;
    const el = section.current;
    const before = closedAt.current;
    closedAt.current = null;
    if (el && before !== null) {
      const shift = el.getBoundingClientRect().top - before;
      if (Math.abs(shift) >= 1) scrollParentOf(el)?.scrollBy({ top: shift });
    }
    const active = document.activeElement;
    // Si la persona ya ha puesto el foco en otro sitio (clic en otro campo), se queda allí.
    if (active && active !== document.body && !el?.contains(active)) return;
    focusReadView();
  }, [editing, focusReadView]);
  const closeEditor = () => {
    refocus.current = true;
    closedAt.current = section.current?.getBoundingClientRect().top ?? null;
    setKindChanged(false);
    setRemoteChanged(false);
    forgetUploads();
    setEditing(false);
  };

  if (initial === null) {
    return <div className="h-24 animate-pulse rounded-lg bg-slate-100 dark:bg-slate-800" />;
  }

  const saveText = (text: string) => {
    // Pasarse del límite no se guarda: se queda editando con el aviso del recuento.
    if (isTooLong(text, MAX_DESCRIPTION)) return toast(descriptionTooLong(t, locale, MAX_DESCRIPTION), "error");
    closeEditor();
    // Si falla y el editor sigue montado (no se recargó la tarea), se reabre con lo escrito para no perderlo.
    if (text !== initial) void onSave(text).then((ok) => !ok && setEditing(true));
  };
  const finish = () => {
    // Con una imagen aún subiéndose, se guarda al llegar (ya en el texto); el editor sigue abierto y lo dice.
    if (uploadsNow.current > 0) return setAfterUploads("desc");
    saveText(value);
  };
  // Acaba una subida: si se había pedido guardar, se guarda ahora, con la imagen ya en el texto (`typed`: aún sin dibujar).
  const uploadsChanged = (n: number) => {
    uploadsNow.current = n;
    setUploads(n);
    const pending = afterUploads.current;
    if (n > 0 || !pending) return;
    afterUploads.current = null;
    setSaveAfterUploads(false);
    if (pending === "desc") saveText(typed.current);
    else pending(typed.current);
  };
  const cancel = () => {
    setValue(initial);
    closeEditor();
  };
  // Escape en el editor descarta la edición: con cambios, se pregunta antes (el botón «Cancelar» no pregunta).
  const escapeCancel = async () => {
    if (value === initial || value === baseline.current) return cancel();
    const ok = await confirm({
      title: t("Cambios sin guardar"),
      message: t("¿Descartar los cambios de la descripción?"),
      confirmLabel: t("Descartar cambios"),
      cancelLabel: t("Seguir editando"),
      danger: true,
    });
    if (!ok) return;
    // La pregunta aún está en pantalla y lo de debajo no puede recibir el foco: pasa a la descripción cuando se quite.
    focusWhenGone(document.activeElement, focusReadView);
    cancel();
  };

  const clear = () => {
    setKindChanged(false);
    setRemoteChanged(false);
    forgetUploads();
    setEditing(false);
    setValue("");
    if (initial.trim()) onClear();
  };

  return (
    <section ref={section}>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">{t("Descripción")}</h3>
        <DescriptionTools value={value} onClear={clear} className="ml-auto" max={MAX_DESCRIPTION} />
        {!editing && (
          // Fuera del orden de Tab (Título → descripción directo): al tabular, la propia zona de la descripción entra en edición.
          <button ref={editButton} className="btn-ghost py-1 text-xs" tabIndex={-1} onClick={() => { setEditing(true); requestAnimationFrame(() => ref.current?.focus()); }}>
            {t("Editar")}
          </button>
        )}
      </div>
      {editing ? (
        <div className="space-y-2" data-desc-editing="">
          {/* Lo que hace la persona en el editor (teclas, pegar, soltar, clics en la barra) marca el texto como tocado. */}
          <div onKeyDownCapture={touch} onPasteCapture={touch} onDropCapture={touch} onMouseDownCapture={touch} onTouchStartCapture={touch} onBeforeInputCapture={touch}>
          <DescriptionField
            mode={editorMode}
            textareaRef={ref}
            value={value}
            onValueChange={onEditorChange}
            users={users}
            autoFocus
            startAt={startAt}
            onCommand={async (kind) => {
              touch();
              const link = await onGoogle(kind);
              if (link) setValue((v) => `${v.trimEnd()}\n\n${kind === "GOOGLE_SHEET" ? t("Hoja") : kind === "GOOGLE_SLIDES" ? t("Presentación") : t("Documento")}: [${link.title.replace(/[\[\]]/g, "")}](${link.url})\n`);
            }}
            placeholder={t("Markdown · @persona · @docs / @sheets / @slides")}
            onCancel={() => void escapeCancel()}
            onSubmit={finish}
            onFiles={onFiles}
            onUploadsChange={uploadsChanged}
          />
          </div>
          {/* Con `flex-wrap`: en el móvil (390 px), un aviso largo pasa a su propia línea en vez de quedar en una columna estrecha. */}
          <div className="flex flex-wrap items-center gap-2">
            {/* «Guardar descripción»: el pie del detalle tiene otro «Guardar» (guarda todo y cierra). */}
            <button className="btn-primary py-1.5" onClick={finish}>{t("Guardar descripción")}</button>
            <button className="btn-ghost py-1.5" onClick={cancel}>{t("Cancelar")}</button>
            {uploads > 0 ? (
              <span className="ml-auto self-center text-xs text-slate-500 max-sm:basis-full dark:text-slate-400" role="status" data-desc-uploading>
                {saveAfterUploads
                  ? uploads === 1 ? t("Subiendo imagen…; se guardará al terminar") : t("Subiendo {n} imágenes…; se guardará al terminar", { n: uploads })
                  : uploads === 1 ? t("Subiendo imagen…") : t("Subiendo {n} imágenes…", { n: uploads })}
              </span>
            ) : remoteChanged ? (
              // Texto neutro: la guardada también cambia con un deshacer propio (↶ de la cabecera) mientras se escribe.
              <span className="ml-auto self-center text-xs text-amber-700 max-sm:basis-full dark:text-amber-400" role="status" data-desc-remote>
                {t("La descripción guardada ha cambiado mientras escribías; lo tuyo sigue aquí, sin guardar")}
              </span>
            ) : kindChanged ? (
              <span className="ml-auto self-center text-xs text-amber-700 max-sm:basis-full dark:text-amber-400" role="status">
                {kindChanged === "template"
                  ? t("Tipo cambiado y plantilla aplicada; falta guardar la descripción")
                  : kindChanged === "removed"
                    ? t("Tipo cambiado y plantilla quitada; falta guardar la descripción")
                    : t("Tipo cambiado; falta guardar la descripción")}
              </span>
            ) : (
              <span className="ml-auto self-center text-xs text-slate-500 max-sm:hidden">{t("Ctrl+Enter para guardar")}</span>
            )}
          </div>
        </div>
      ) : value.trim() ? (
        <div
          ref={readView}
          className="cursor-text rounded-lg p-1 hover:bg-slate-50 dark:hover:bg-slate-800/50"
          onDoubleClick={(e) => setEditing(true, anchorFromPoint(e.currentTarget, e.clientX, e.clientY))}
          tabIndex={0}
          role="group"
          aria-label={t("Descripción")}
          // Solo con el teclado (Tab): el clic con el ratón no debe abrir la edición, y un enlace del texto conserva su foco.
          // Tampoco el foco que pone el editor al cerrarse (ver `placingFocus`), ni el que el navegador le devuelve al volver
          // a la pestaña o a la ventana (ver `focusFromElsewhere`).
          onFocus={(e) => {
            if (!placingFocus.current && e.target === e.currentTarget && focusFromElsewhere(e)) setEditing(true);
          }}
          onKeyDown={(e) => {
            // Con Ctrl/⌘ no: un segundo Ctrl+Intro seguido (acaba de guardar) la volvía a abrir.
            if (e.target !== e.currentTarget || e.key !== "Enter" || e.ctrlKey || e.metaKey) return;
            // El editor se lleva el foco en el acto: sin esto, el mismo Intro metería en él una línea en blanco.
            e.preventDefault();
            setEditing(true);
          }}
        >
          <Markdown>{value}</Markdown>
        </div>
      ) : (
        <button
          className="w-full rounded-lg border border-dashed border-slate-300 p-4 text-left text-sm text-slate-500 hover:border-brand-500 dark:border-slate-700"
          onClick={() => setEditing(true)}
          onFocus={(e) => {
            if (focusFromElsewhere(e)) setEditing(true);
          }}
        >
          {t("Añade una descripción…")}
        </button>
      )}
    </section>
  );
}

/** El contenedor con desplazamiento vertical más cercano (la columna del detalle o, en móvil, el cuerpo del diálogo). */
function scrollParentOf(el: HTMLElement): HTMLElement | null {
  for (let p = el.parentElement; p; p = p.parentElement) {
    const y = getComputedStyle(p).overflowY;
    if ((y === "auto" || y === "scroll") && p.scrollHeight > p.clientHeight) return p;
  }
  return null;
}

function Subtasks({ taskId, detail, setDetail, initialDetail, flushRef, draftRef, blurHeld, onUndo }: {
  taskId: string;
  detail: TaskDetail | null;
  setDetail: React.Dispatch<React.SetStateAction<TaskDetail | null>>;
  initialDetail: React.RefObject<TaskDetail | null>;
  flushRef?: React.MutableRefObject<(() => Promise<boolean>) | null>;
  /** ¿Hay una subtarea a medio escribir o un renombrado sin confirmar? (para avisar antes de cerrar). */
  draftRef?: React.MutableRefObject<(() => boolean) | null>;
  /** `true` mientras se pregunta al cerrar el detalle (o tras descartar): salir del campo no guarda el renombrado. */
  blurHeld?: () => boolean;
  /** Deshace la entrada indicada (el «Deshacer» del aviso tras pegar varias subtareas o borrar una) y recarga. */
  onUndo?: (entryId?: string) => void;
}) {
  const t = useT();
  const toast = useToast();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const board = useLiveSubtasks({ taskId, detail, setDetail, initialDetail, editingId, dragging });
  // Con borrador local, al momento, como el comentario nuevo: lo escrito y sin añadir vuelve al abrir otra vez la tarea.
  const [newTitle, setNewTitle] = useState(() => readSubtaskDraft(board.currentUserId, taskId));
  useEffect(() => saveSubtaskDraft(board.currentUserId, taskId, newTitle), [board.currentUserId, taskId, newTitle]);
  const subtasks = detail?.subtasks;
  const list = subtasks ?? [];
  const done = list.filter((s) => s.done).length;
  const { patchTask } = board;

  // El contador de la tarjeta se deriva siempre de la lista actual.
  useEffect(() => {
    if (subtasks) patchTask(taskId, { subtaskTotal: subtasks.length, subtaskDone: subtasks.filter((s) => s.done).length });
  }, [subtasks, taskId, patchTask]);

  // Actualizaciones funcionales: varias acciones seguidas no se pisan entre sí.
  const update = (fn: (list: SubtaskInfo[]) => SubtaskInfo[]) =>
    setDetail((d) => (d ? { ...d, subtasks: fn(d.subtasks) } : d));

  const [retry] = useState(() => storedRetryKeys(subtaskDraftKey(board.currentUserId, taskId)));
  const addNow = async (): Promise<boolean> => {
    const title = newTitle.trim();
    if (!title) return true;
    setNewTitle("");
    const res = await board.track(addSubtask(taskId, title, retry.keyFor([taskId, title])));
    if (!res.ok) {
      setNewTitle((cur) => cur || title);
      toast(res.error, "error");
      return false;
    }
    retry.done();
    // Puede estar ya: se creó con la respuesta perdida y la lista se refrescó antes de reintentar.
    update((l) => (l.some((s) => s.id === res.data.id) ? l : [...l, res.data]));
    return true;
  };
  const add = (e: React.FormEvent) => {
    e.preventDefault();
    void addNow();
  };

  // Pegar varias líneas crea una subtarea por línea no vacía (sin viñetas ni casillas), todas en una acción que se
  // deshace de una vez. Una sola línea se pega normal en el campo.
  const pasteMany = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const text = e.clipboardData.getData("text/plain");
    const lines = /[\r\n]/.test(text) && !attachablePasteFiles(e.nativeEvent).length ? subtaskLines(text, MAX_TITLE) : [];
    if (lines.length < 2) return pasteAsOneLine(e, setNewTitle);
    e.preventDefault();
    const whole = subtaskLines(text, Number.MAX_SAFE_INTEGER);
    void addMany(lines, lines.slice(0, MAX_SUBTASKS).filter((l, i) => l !== whole[i]).length);
  };
  const [manyRetry] = useState(retryKeys);
  const addMany = async (titles: string[], cut: number) => {
    const room = MAX_SUBTASKS - list.length;
    if (room <= 0) return toast(t("Una tarea no puede tener más de 100 subtareas."), "error");
    // Se envían como mucho MAX_SUBTASKS; las que se quedan fuera cuentan en el aviso de las que no caben.
    const { send, dropped } = subtaskBatch(titles, MAX_SUBTASKS);
    const res = await board.track(addSubtasks(taskId, send, manyRetry.keyFor([taskId, send])));
    if (!res.ok) return toast(res.error, "error");
    manyRetry.done();
    const { created, undo } = res.data;
    const skipped = res.data.skipped + dropped;
    update((l) => [...l, ...created.filter((c) => !l.some((x) => x.id === c.id))]);
    if (skipped) toast(subtasksDidNotFit(t, created.length, skipped, MAX_SUBTASKS), "error");
    else toast(created.length === 1 ? t("1 subtarea añadida") : t("{n} subtareas añadidas", { n: created.length }), "undo", onUndo ? { label: t("Deshacer"), onClick: () => onUndo(undo.id) } : undefined);
    if (cut) toast(cut === 1 ? t("Título recortado a {max} caracteres", { max: MAX_TITLE }) : t("{n} títulos recortados a {max} caracteres", { n: cut, max: MAX_TITLE }));
  };

  const setDone = (id: string, value: boolean) => update((l) => l.map((x) => (x.id === id ? { ...x, done: value } : x)));

  const toggle = async (s: SubtaskInfo) => {
    setDone(s.id, !s.done);
    const res = await board.track(updateSubtask(s.id, { done: !s.done }));
    if (!res.ok) {
      setDone(s.id, s.done);
      toast(res.error, "error");
    }
  };

  // Renombrado en curso (id + texto escrito): Guardar lo confirma aunque no se haya pulsado Enter.
  const renameDraft = useRef<{ id: string; title: string } | null>(null);
  const rename = async (s: SubtaskInfo, title: string): Promise<boolean> => {
    setEditingId(null);
    renameDraft.current = null;
    if (!title || title === s.title) return true;
    update((l) => l.map((x) => (x.id === s.id ? { ...x, title } : x)));
    const res = await board.track(updateSubtask(s.id, { title }));
    if (!res.ok) {
      update((l) => l.map((x) => (x.id === s.id ? { ...x, title: s.title } : x)));
      toastTypedNotSaved(title, res.error, toast, t);
      return false;
    }
    return true;
  };
  const flushLatest = useRef<() => Promise<boolean>>(async () => true);
  useEffect(() => {
    flushLatest.current = async () => {
      const pending = renameDraft.current;
      const target = pending ? list.find((x) => x.id === pending.id) : undefined;
      if (pending && target && !(await rename(target, pending.title.trim()))) return false;
      return addNow();
    };
  });
  useEffect(() => {
    if (!flushRef) return;
    flushRef.current = () => flushLatest.current();
    return () => {
      flushRef.current = null;
    };
  }, [flushRef]);
  /** El título que se está escribiendo en una subtarea, si ha cambiado. */
  const renaming = (): string => {
    const typed = renameDraft.current?.title.trim() ?? "";
    const target = list.find((x) => x.id === renameDraft.current?.id);
    return target && typed !== target.title ? typed : "";
  };
  useTypedText(() => [renaming(), newTitle]);
  const pendingLatest = useRef<() => boolean>(() => false);
  useEffect(() => {
    pendingLatest.current = () => !!newTitle.trim() || !!renaming();
  });
  useEffect(() => {
    if (!draftRef) return;
    draftRef.current = () => pendingLatest.current();
    return () => {
      draftRef.current = null;
    };
  }, [draftRef]);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  // Avisos del lector de pantalla al arrastrar: título y posición de la subtarea (no su id).
  const dragAccessibility = subtaskDragA11y(
    t,
    (id) => list.find((x) => x.id === id)?.title ?? t("Subtareas"),
    (id) => {
      const n = list.findIndex((x) => x.id === id);
      return n < 0 ? null : { n: n + 1, total: list.length };
    },
  );

  // Escape suelta la subtarea cogida donde estaba (lo hace dnd-kit) sin cerrar además el detalle: se marca antes de que lo vea.
  useEffect(() => {
    if (!dragging) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && e.preventDefault();
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [dragging]);

  const onDragEnd = async ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    const from = list.findIndex((x) => x.id === active.id);
    const to = list.findIndex((x) => x.id === over.id);
    if (from < 0 || to < 0) return;
    const before = list;
    const moved = arrayMove(list, from, to);
    const id = String(active.id);
    const prevId = moved[to - 1]?.id ?? null;
    const nextId = moved[to + 1]?.id ?? null;
    update(() => moved);
    const res = await board.track(reorderSubtask(id, prevId, nextId));
    if (!res.ok) {
      update(() => before);
      return toast(res.error, "error");
    }
    update((l) => l.map((x) => (x.id === id ? { ...x, position: res.data.position } : x)));
  };

  const remove = async (s: SubtaskInfo) => {
    update((l) => l.filter((x) => x.id !== s.id));
    const res = await board.track(deleteSubtask(s.id));
    if (!res.ok) {
      update((l) => [...l, s].sort((a, b) => a.position - b.position));
      return toast(res.error, "error");
    }
    const { undo } = res.data;
    toast(t("Subtarea borrada"), "undo", onUndo ? { label: t("Deshacer"), onClick: () => onUndo(undo.id) } : undefined);
  };

  return (
    <section>
      {/* Barra de progreso hasta el borde derecho: se llena según la proporción de subtareas hechas (no su orden). Sin
          subtareas no sale (una barra vacía no dice nada). */}
      <div className="mb-2 flex items-center gap-3">
        <h3 className="text-sm font-semibold">{t("Subtareas")}</h3>
        {list.length > 0 && <div
          className="h-2 flex-1 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800"
          role="progressbar"
          aria-label={t("Progreso de las subtareas")}
          aria-valuemin={0}
          aria-valuemax={list.length}
          aria-valuenow={done}
        >
          <div
            className="h-full rounded-full bg-progress shadow-[0_0_6px] shadow-progress/60 transition-[width] duration-300"
            style={{ width: `${(done / list.length) * 100}%` }}
          />
        </div>}
      </div>
      <DndContext sensors={sensors} collisionDetection={closestCenter} accessibility={dragAccessibility} onDragStart={() => setDragging(true)} onDragCancel={() => setDragging(false)} onDragEnd={(e) => { setDragging(false); void onDragEnd(e); }}>
        <SortableContext items={list.map((s) => s.id)} strategy={verticalListSortingStrategy}>
          <ul className="space-y-0.5">
            {list.map((s) => (
              <SubtaskRow key={s.id} s={s} editing={editingId === s.id} blurHeld={blurHeld} onEdit={() => setEditingId(s.id)} onRename={(v) => void rename(s, v)} onDraft={(v) => (renameDraft.current = { id: s.id, title: v })} onToggle={() => toggle(s)} onRemove={() => remove(s)} />
            ))}
          </ul>
        </SortableContext>
      </DndContext>
      <form onSubmit={add} className="mt-1 flex gap-2">
        <input className="input py-1.5" placeholder={t("Añadir subtarea…")} value={newTitle} onChange={(e) => {
          if (!e.target.value.trim()) retry.done();
          setNewTitle(e.target.value);
        }} onPaste={pasteMany} maxLength={MAX_TITLE} disabled={!detail} />
        <button className="btn-secondary touch-target py-1.5" disabled={!newTitle.trim()} aria-label={t("Añadir subtarea")}><Plus size={15} /></button>
      </form>
    </section>
  );
}

/** Fila ordenable: agarre de seis puntos, título editable (doble clic, Enter/F2 o lápiz) y borrado. */
function SubtaskRow({ s, editing, blurHeld, onEdit, onRename, onDraft, onToggle, onRemove }: {
  s: SubtaskInfo; editing: boolean; blurHeld?: () => boolean; onEdit: () => void; onRename: (title: string) => void; onDraft: (title: string) => void; onToggle: () => void; onRemove: () => void;
}) {
  const t = useT();
  // Rol que lee el lector de pantalla en el asa (dnd-kit dice «sortable»).
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: s.id, attributes: { roleDescription: t("ordenable") } });
  const boxId = useId();
  const [draft, setDraft] = useState(s.title);
  // Evita guardar dos veces (Enter y el blur posterior) o guardar tras Escape.
  const settled = useRef(false);
  const finish = (save: boolean) => {
    if (settled.current) return;
    settled.current = true;
    if (save) onRename(draft.trim());
    else onRename("");
  };
  // Al cerrar el campo con el teclado, el foco vuelve al título de la subtarea (se quedaba en <body>).
  const row = useRef<HTMLLIElement | null>(null);
  const backToTitle = () => focusWhenGone(document.activeElement, () => row.current?.querySelector<HTMLElement>("span[tabindex]"));
  // El texto se selecciona solo al empezar a editar; al volver al campo (p. ej. con «Seguir editando») queda como estaba.
  const selected = useRef(false);
  const startEdit = () => {
    settled.current = false;
    selected.current = false;
    setDraft(s.title);
    onDraft(s.title);
    onEdit();
  };
  return (
    <li
      ref={(el) => {
        row.current = el;
        setNodeRef(el);
      }}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      // En pantallas táctiles, filas de 40 px con el asa y la casilla de arriba abajo: sus zonas se tocan, pero no se pisan.
      className={cn("group flex items-center gap-2 rounded-md px-1 py-1 hover:bg-slate-50 pointer-coarse:min-h-10 pointer-coarse:py-0 dark:hover:bg-slate-800/50", isDragging && "relative z-10 bg-white shadow-md dark:bg-slate-800")}
    >
      <button
        type="button"
        ref={setActivatorNodeRef}
        {...attributes}
        {...listeners}
        style={{ touchAction: "none" }}
        className="-ml-0.5 shrink-0 cursor-grab text-slate-400 hover:text-slate-600 active:cursor-grabbing pointer-coarse:-ml-3 pointer-coarse:self-stretch pointer-coarse:pl-2.5 dark:hover:text-slate-300"
        aria-label={t("Arrastrar para reordenar")}
      >
        <GripVertical size={16} />
      </button>
      <span className="relative flex shrink-0 items-center pointer-coarse:-mx-2 pointer-coarse:self-stretch pointer-coarse:px-2">
        <input id={boxId} type="checkbox" checked={s.done} onChange={onToggle} className="h-4 w-4 accent-progress" aria-label={s.title} />
        {/* Encima de la casilla y no alrededor: con el <label> por fuera, Chrome daba al vecino los toques cerca del borde. */}
        <label htmlFor={boxId} className="absolute inset-0 hidden pointer-coarse:block" />
      </span>
      {editing ? (
        <input
          className="input min-w-0 flex-1 py-0.5 text-sm"
          aria-label={t("Editar subtarea")}
          value={draft}
          maxLength={MAX_TITLE}
          autoFocus
          onFocus={(e) => {
            if (selected.current) return;
            selected.current = true;
            e.currentTarget.select();
          }}
          onChange={(e) => {
            setDraft(e.target.value);
            onDraft(e.target.value);
          }}
          onPaste={(e) => pasteAsOneLine(e, (v) => {
            setDraft(v);
            onDraft(v);
          })}
          // Con la pregunta de cierre abierta (o tras «Descartar cambios») perder el foco no guarda: el campo sigue con su
          // texto para «Seguir editando», y descartar no lo guarda.
          onBlur={() => !blurHeld?.() && finish(true)}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === "Enter") {
              e.preventDefault();
              backToTitle();
              finish(true);
            } else if (e.key === "Escape") {
              // Cancela la edición sin cerrar el modal.
              e.preventDefault();
              e.stopPropagation();
              backToTitle();
              finish(false);
            }
          }}
        />
      ) : (
        <span
          className={cn("min-w-0 flex-1 rounded-sm text-sm [overflow-wrap:anywhere] focus-visible:ring-3 focus-visible:ring-focus/50 focus-visible:outline-none", s.done && "text-slate-500 line-through")}
          tabIndex={0}
          aria-label={t("{title} (Enter o F2 para editar)", { title: s.title })}
          onDoubleClick={startEdit}
          onKeyDown={(e) => {
            if ((e.key === "Enter" || e.key === "F2") && !e.nativeEvent.isComposing) {
              e.preventDefault();
              startEdit();
            }
          }}
        >
          {s.title}
        </span>
      )}
      {!editing && (
        <button type="button" className="btn-icon h-6 w-6 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 max-md:opacity-100 pointer-coarse:opacity-100" onClick={startEdit} aria-label={t("Editar subtarea")}>
          <Pencil size={13} />
        </button>
      )}
      <button type="button" className="btn-icon h-6 w-6 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 max-md:opacity-100 pointer-coarse:opacity-100" onClick={(e) => { keepFocusNear(e.currentTarget); onRemove(); }} aria-label={t("Borrar subtarea")}>
        <X size={14} />
      </button>
    </li>
  );
}

function GoogleLinks({ detail, setDetail, onCreate, taskId, canCreate }: {
  taskId: string;
  /** Google configurado en el servidor: se pueden crear documentos nuevos. */
  canCreate: boolean;
  detail: TaskDetail | null;
  setDetail: React.Dispatch<React.SetStateAction<TaskDetail | null>>;
  onCreate: (kind: MentionCommand) => Promise<TaskLinkInfo | null>;
}) {
  const t = useT();
  const board = useBoard();
  const toast = useToast();
  const confirm = useConfirm();
  const links = detail?.links ?? [];
  return (
    <section>
      {/* Con tres botones: en el móvil (por debajo de `sm`) el título va solo en su línea y los tres botones debajo, en una
          fila repartida de borde a borde (los iconos alineados con el título y con el borde derecho; antes «Nuevo Doc» se
          quedaba a la derecha del título y los otros dos debajo). Si no caben, se encogen con «…». */}
      <div className="mb-2 flex flex-wrap items-center gap-1">
        <h3 className="mr-auto min-w-0 text-sm font-semibold max-sm:w-full">{t("Documentos de Google")}</h3>
        {canCreate && (
          <div className="flex items-center gap-1 max-sm:-mx-2 max-sm:w-[calc(100%+1rem)] max-sm:justify-between sm:shrink-0" data-google-create>
            <button className="btn-ghost touch-target min-w-0 whitespace-nowrap px-2 py-1 text-xs" onClick={() => onCreate("GOOGLE_DOC")} disabled={!detail}>
              <FileText size={15} className="shrink-0 text-sky-600" /> <span className="truncate">{t("Nuevo Doc")}</span>
            </button>
            <button className="btn-ghost touch-target min-w-0 whitespace-nowrap px-2 py-1 text-xs" onClick={() => onCreate("GOOGLE_SHEET")} disabled={!detail}>
              <FileSpreadsheet size={15} className="shrink-0 text-emerald-600" /> <span className="truncate">{t("Nuevo Sheet")}</span>
            </button>
            <button className="btn-ghost touch-target min-w-0 whitespace-nowrap px-2 py-1 text-xs" onClick={() => onCreate("GOOGLE_SLIDES")} disabled={!detail}>
              <GoogleFileIcon kind="GOOGLE_SLIDES" size={15} className="shrink-0" /> <span className="truncate">{t("Nuevo Slides")}</span>
            </button>
          </div>
        )}
      </div>
      {links.length === 0 ? (
        <p className="truncate text-xs text-slate-500">
          {t("Sin documentos · escribe")} <code>@docs</code>, <code>@sheets</code> {t("o")} <code>@slides</code>
        </p>
      ) : (
        <ul className="space-y-1">
          {links.map((l) => (
            <li key={l.id} className="group flex items-center gap-2 rounded-md px-1 py-1 hover:bg-slate-50 dark:hover:bg-slate-800/50">
              <GoogleFileIcon kind={l.kind} size={17} className="shrink-0" />
              <a href={l.url} target="_blank" rel="noopener noreferrer" className="min-w-0 flex-1 truncate text-sm font-medium hover:text-brand-600">
                {l.title}
              </a>
              {shareWarning(l, t) && (
                <span className="shrink-0 text-amber-600" title={shareWarning(l, t) ?? undefined} aria-label={shareWarning(l, t) ?? undefined} role="img">
                  <TriangleAlert size={15} />
                </span>
              )}
              <button
                className="btn-icon h-6 w-6 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 max-md:opacity-100 pointer-coarse:opacity-100"
                aria-label={t("Quitar enlace")}
                title={t("Quitar el enlace (el archivo sigue en Google Drive)")}
                onClick={async () => {
                  if (!(await confirm({ title: t("Quitar enlace"), message: t("¿Quitar el enlace de la tarea? El archivo seguirá en Google Drive."), confirmLabel: t("Quitar"), danger: true }))) return;
                  const res = await board.track(deleteTaskLink(l.id));
                  if (!res.ok) return toast(res.error, "error");
                  setDetail((d) => (d ? { ...d, links: d.links.filter((x) => x.id !== l.id) } : d));
                  board.patchTask(taskId, (t) => ({ linkCount: Math.max(0, t.linkCount - 1) }));
                }}
              >
                <X size={14} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Icono según el tipo del archivo adjunto (MIME y, si hace falta, extensión). */
function fileIcon(a: { mimeType: string; originalName: string }) {
  const mime = a.mimeType;
  const ext = a.originalName.split(".").pop()?.toLowerCase() ?? "";
  if (mime.startsWith("audio/")) return FileAudio;
  if (mime.startsWith("video/")) return FileVideo;
  if (/zip|tar|gzip|rar|7z/.test(mime) || ["zip", "rar", "7z", "gz", "tar"].includes(ext)) return FileArchive;
  if (/spreadsheet|excel|csv/.test(mime) || ["xls", "xlsx", "ods", "csv"].includes(ext)) return FileSpreadsheet;
  if (/presentation|powerpoint/.test(mime) || ["ppt", "pptx", "odp", "key"].includes(ext)) return Presentation;
  if (mime === "text/html" || ["html", "htm"].includes(ext)) return FileCode;
  if (mime === "application/pdf" || mime.startsWith("text/") || /word|document|rtf/.test(mime) || ["pdf", "doc", "docx", "txt", "odt", "rtf", "md"].includes(ext)) return FileText;
  return FileIcon;
}
