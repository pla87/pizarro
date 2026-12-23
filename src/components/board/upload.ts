import { useEffect, useRef, useState, type RefObject } from "react";
import { esT, type T } from "@/i18n/shared";
import type { UploadedAttachment } from "@/lib/types";
import { captureName, CLIPBOARD_IMAGE_NAME } from "@/lib/clipboard-files";
import { QueueStopped, runQueue, summarizeSkipped, uploadCap, uploadGate, unreadableFileMessage, withRetry, type SkippedFile } from "@/lib/upload-queue";
import { shrinkImage } from "@/lib/image-shrink";
import { isUntypedImage } from "@/lib/document-kind";
import { pasteClaimed } from "../ui/pasteFiles";
import { isNetworkError, OFFLINE_MESSAGE } from "@/lib/connection";
import { newRetryKey } from "@/lib/retry-key";
import { holdPage } from "@/lib/leave-guard";

/** Archivos (de cualquier tipo) de un FileList o de los items de un arrastre. Para pegar, ver ui/pasteFiles. */
export function filesFrom(list: FileList | DataTransferItemList | null | undefined): File[] {
  if (!list) return [];
  const files: File[] = [];
  for (const item of Array.from(list as ArrayLike<File | DataTransferItem>)) {
    const file = item instanceof File ? item : item.kind === "file" ? item.getAsFile() : null;
    if (file) files.push(file);
  }
  return files;
}

/** ¿Imagen? Por su tipo o, si llega sin tipo (una .avif en algunos Windows), por la extensión (ver isUntypedImage). */
export function isImageFile(file: File): boolean {
  return file.type.startsWith("image/") || isUntypedImage(file.name, file.type);
}

/** Tamaño legible: «840 KB», «2,3 MB». */
export function formatBytes(bytes: number, locale = "es-ES"): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  const mb = (bytes / 1024 / 1024).toFixed(1);
  return `${locale.startsWith("es") ? mb.replace(".", ",") : mb} MB`;
}

/** Megas legibles con un decimal como mucho: «45», «12,5». */
export function mbText(bytes: number, locale = "es-ES"): string {
  const mb = (Math.round((bytes / 1024 / 1024) * 10) / 10).toString();
  return locale.startsWith("es") ? mb.replace(".", ",") : mb;
}

/** Fallo de subida; `code` = «task_total» cuando se supera el máximo de adjuntos de la tarea. */
class UploadError extends Error {
  constructor(message: string, public readonly code?: string, public readonly status?: number, public readonly retryAfterSec?: number | null) {
    super(message);
  }
}

/** `onCreate`: adjunto de una tarea recién creada (deshacer la creación se lo lleva, no cuenta aparte). Reintenta con calma ante 429/503. */
async function uploadFile(taskId: string, file: File, onCreate = false, t: T = esT, signal?: AbortSignal, requestKey?: string): Promise<UploadedAttachment> {
  const isImage = isImageFile(file);
  const fallback = isImage ? captureName(t) : t("archivo");
  const name = file.name && !(isImage && file.name === CLIPBOARD_IMAGE_NAME) ? file.name : fallback;
  const blob = isImage ? await shrinkImage(file, { checkPixels: true }) : file;
  // Cada envío (también los reintentos) pasa por la puerta con el tope por persona que indica el servidor.
  return withRetry(() => uploadGate.run(async () => {
    const body = new FormData();
    body.append("file", blob, name);
    const res = await fetch(`/api/tasks/${taskId}/attachments${onCreate ? "?alCrear=1" : ""}`, { method: "POST", body, headers: requestKey ? { "X-Pizarro-Request-Key": requestKey } : undefined }).catch(async (err) => {
      const unreadable = await unreadableFileMessage(err, blob, name, t);
      throw unreadable ? new UploadError(unreadable) : err;
    });
    uploadCap.note(res.headers);
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      const retryAfter = Number(res.headers.get("Retry-After"));
      throw new UploadError(json.error ?? t("No se pudo subir el archivo."), json.code, res.status, Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : null);
    }
    return json as UploadedAttachment;
  }, signal), { signal });
}

type Totals = { imageCount: number; fileCount: number; attachBytes: number };

/**
 * Contadores de la tarjeta tras una subida: con varias en paralelo las respuestas pueden llegar desordenadas, así que
 * cada contador solo sube (el máximo entre lo que hay y lo que trae la respuesta). Borrados y demás los corrige el detalle.
 */
export function monotonicTotals(current: Partial<Totals> | undefined, next: Totals): Totals {
  return {
    imageCount: Math.max(current?.imageCount ?? 0, next.imageCount),
    fileCount: Math.max(current?.fileCount ?? 0, next.fileCount),
    attachBytes: Math.max(current?.attachBytes ?? 0, next.attachBytes),
  };
}

/**
 * Une el progreso de varias tandas simultáneas en uno solo (totales y terminadas sumados). Mientras quede alguna en
 * marcha las ya terminadas siguen contando; solo cuando acaban todas se limpia (set(null)).
 */
export function createProgressAggregator(set: (p: BatchProgress | null) => void) {
  const batches = new Map<number, { p: BatchProgress; finished: boolean }>();
  let seq = 0;
  const publish = () => {
    if (!batches.size) return set(null);
    let total = 0, done = 0;
    const active: string[] = [];
    for (const { p } of batches.values()) {
      total += p.total;
      done += p.done;
      active.push(...p.active);
    }
    set({ total, done, active });
  };
  return {
    start() {
      const id = ++seq;
      return {
        update(p: BatchProgress) {
          batches.set(id, { p, finished: false });
          publish();
        },
        finish() {
          const b = batches.get(id);
          if (b) b.finished = true;
          if ([...batches.values()].every((x) => x.finished)) batches.clear();
          publish();
        },
      };
    },
  };
}

/** Progreso de una tanda de subidas: total, terminadas (bien o mal) y nombres de las que van ahora. */
export interface BatchProgress {
  total: number;
  done: number;
  active: string[];
}

interface BatchResult {
  uploaded: UploadedAttachment[];
  /** Mensajes de error de las subidas fallidas (sin las que no llegaron a empezar). */
  errors: string[];
  /** Una subida superó el máximo de la tarea: las demás se dejaron sin enviar. */
  totalRejected: boolean;
  /** Nº de archivos que no se enviaron por haberse detenido la cola. */
  notSent: number;
}

/**
 * Sube una lista de archivos a una tarea por una cola de 3 a la vez (las que admite el servidor), sin tope de cantidad.
 * Con otra persona activa el servidor admite una sola por persona: antes de una tanda de varias se pregunta el tope (o se
 * usa el de una respuesta reciente) y la cola se ajusta a lo que diga cada respuesta (cabecera UPLOAD_PER_USER_HEADER).
 * `onUploaded` se llama según termina cada una (para ir pintando el adjunto); `onProgress` con el avance de la tanda.
 */
export async function uploadBatch(
  taskId: string,
  files: File[],
  opts: {
    onCreate?: boolean; t?: T; track?: <R>(p: Promise<R>) => Promise<R>; onUploaded?: (a: UploadedAttachment) => void; onProgress?: (p: BatchProgress) => void; signal?: AbortSignal;
    /** La clave de una subida que se reintenta; si no, una nueva por archivo. */
    requestKey?: string;
    /** Se queda con los archivos que no han salido por falta de red (no cuentan como error). */
    onOffline?: (file: File, requestKey: string) => void;
  } = {},
): Promise<BatchResult> {
  const t = opts.t ?? esT;
  const active = new Map<number, string>();
  let done = 0;
  const report = () => opts.onProgress?.({ total: files.length, done, active: [...active.values()] });
  report();
  // Recargar o cerrar la pestaña con la cola en marcha avisa antes (leave-guard).
  const release = holdPage();
  if (files.length > 1) await uploadCap.refresh();
  const keys = files.map(() => opts.requestKey ?? newRetryKey());
  const results = await runQueue(
    files,
    async (file, i) => {
      const send = uploadFile(taskId, file, opts.onCreate ?? false, t, opts.signal, keys[i]);
      const att = await (opts.track ? opts.track(send) : send);
      opts.onUploaded?.(att);
      return att;
    },
    {
      limit: uploadCap.current,
      onStart: (i) => {
        active.set(i, files[i]!.name);
        report();
      },
      onSettle: (i) => {
        active.delete(i);
        done++;
        report();
      },
      // Sin sitio (tope de la tarea, cuota o disco del servidor lleno): los demás archivos tampoco cabrían.
      stopWhen: (reason) => reason instanceof UploadError && (reason.code === "task_total" || reason.code === "quota_total" || reason.code === "quota_project" || reason.code === "disk_full"),
      signal: opts.signal,
    },
  ).finally(release);
  const uploaded: UploadedAttachment[] = [];
  const errors: string[] = [];
  let notSent = 0;
  let totalRejected = false;
  for (const [i, r] of results.entries()) {
    if (r.status === "fulfilled") uploaded.push(r.value);
    // Detenida o cancelada (cerrar el detalle, «Cerrar sin guardar»): no es un error que avisar.
    else if (r.reason instanceof QueueStopped || (r.reason as Error | null)?.name === "AbortError") notSent++;
    else if (opts.onOffline && !(r.reason instanceof UploadError) && isNetworkError(r.reason)) opts.onOffline(files[i]!, keys[i]!);
    else {
      if (r.reason instanceof UploadError && r.reason.code === "task_total") totalRejected = true;
      // Sin red, el navegador da su propio texto («Failed to fetch», «Load failed»): el aviso de siempre, en su idioma.
      errors.push(r.reason instanceof UploadError ? r.reason.message : isNetworkError(r.reason) ? t(OFFLINE_MESSAGE) : t("No se pudo subir el archivo."));
    }
  }
  return { uploaded, errors, totalRejected, notSent };
}

/** Aviso único de los archivos omitidos antes de subir (con el motivo de cada uno). */
export function skippedMessage(t: T, locale: string, skipped: SkippedFile[], fileMaxMb: number): string {
  const why = (s: SkippedFile) =>
    s.reason === "empty" ? t("vacío") : s.reason === "too_big" ? t("pesa {size}, máx. {mb} MB", { size: formatBytes(s.size, locale), mb: fileMaxMb }) : t("no cabe en el máximo de la tarea");
  // Captura o imagen pegada que el navegador entregó vacía (y que tampoco se pudo volver a leer): qué hacer.
  if (skipped.length === 1 && skipped[0]!.reason === "empty" && skipped[0]!.name === CLIPBOARD_IMAGE_NAME) {
    return t("La imagen pegada ha llegado vacía desde el portapapeles. Vuelve a copiarla y pégala otra vez, o guárdala como archivo y adjúntala.");
  }
  const list = summarizeSkipped(skipped, (s) => `${t("«{title}»", { title: s.name || t("archivo") })} (${why(s)})`);
  return skipped.length === 1 ? t("1 archivo no se ha adjuntado: {list}", { list }) : t("{n} archivos no se han adjuntado: {list}", { n: skipped.length, list });
}

/** Una sola frase para los fallos de una tanda: el primer motivo y cuántos más. */
export function batchErrorMessage(t: T, errors: string[], notSent: number): string | null {
  const count = errors.length + notSent;
  if (!count) return null;
  const first = errors[0] ?? t("No se pudo subir el archivo.");
  return count > 1 ? `${first} (${t("{n} archivos no se han adjuntado", { n: count })})` : first;
}

/**
 * Diálogos con zona de soltado abiertos: el último (el de más arriba) recibe los archivos. Los que se anclan a un panel
 * (`anchor`: el detalle y la tarea nueva, que pueden abrirse dos a la vez, lado a lado) se reparten: con dos o más a la
 * vista, cada uno recibe solo lo que se suelta encima de su panel, y lo soltado fuera de los dos no va a ninguno.
 */
type DropEntry = { anchor?: RefObject<HTMLElement | null> };
const dropStack: DropEntry[] = [];

const panelOf = (entry: DropEntry): HTMLElement | null => entry.anchor?.current?.closest<HTMLElement>('[role="dialog"]') ?? null;

/** Quién recibe lo soltado sobre `target`, y si los paneles están repartidos (dos o más a la vista). */
function dropOwner(target: EventTarget | null): { owner: DropEntry | null; split: boolean } {
  const top = dropStack[dropStack.length - 1];
  if (!top?.anchor) return { owner: top ?? null, split: false };
  const panels: [DropEntry, HTMLElement][] = [];
  for (let i = dropStack.length - 1; i >= 0 && dropStack[i]!.anchor; i--) {
    const panel = panelOf(dropStack[i]!);
    if (panel) panels.push([dropStack[i]!, panel]);
  }
  if (panels.length < 2) return { owner: top, split: false };
  // Lado a lado solo en pantalla ancha: por debajo, el de arriba tapa al otro y recibe lo que se suelte en cualquier sitio.
  const rects = panels.map(([, p]) => p.getBoundingClientRect());
  const overlap = rects.some((a, i) => rects.some((b, j) => j > i && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom));
  if (overlap) return { owner: top, split: false };
  const node = target instanceof Node ? target : null;
  return { owner: (node && panels.find(([, p]) => p.contains(node))?.[0]) || null, split: true };
}

/** Sin ningún diálogo con zona de soltado abierto: las tarjetas del tablero pueden recibir archivos. */
export function cardsAcceptFiles(): boolean {
  return dropStack.length === 0;
}

/** Un arrastre trae archivos (y no, p. ej., texto o una tarjeta). */
export function hasFiles(e: { dataTransfer: DataTransfer | null }): boolean {
  return Array.from(e.dataTransfer?.types ?? []).includes("Files");
}

/**
 * Arrastrar y soltar archivos en cualquier punto de la ventana mientras el diálogo está abierto.
 * Devuelve, mientras se arrastran archivos por encima, true (el aviso ocupa la pantalla) o, con dos paneles abiertos
 * (`anchor`, ver dropStack), el panel de este diálogo si el puntero está encima (el aviso, solo sobre él). Ignora
 * arrastres de texto.
 */
export function useFileDrop(onFiles: (files: File[]) => void, anchor?: RefObject<HTMLElement | null>): boolean | HTMLElement {
  const [over, setOver] = useState<boolean | HTMLElement>(false);
  const cb = useRef(onFiles);
  useEffect(() => {
    cb.current = onFiles;
  });
  useEffect(() => {
    let depth = 0;
    const entry: DropEntry = { anchor };
    dropStack.push(entry);
    const isTop = () => dropStack[dropStack.length - 1] === entry;
    const reset = () => {
      depth = 0;
      setOver(false);
    };
    /** Si este diálogo recibe lo soltado ahí; si no lo recibe nadie (fuera de los dos paneles), el de arriba lo frena. */
    const route = (e: DragEvent): "mine" | "nobody" | "other" => {
      const { owner, split } = dropOwner(e.target);
      if (owner === entry) {
        const panel = split ? panelOf(entry) : null;
        setOver((prev) => (panel ? (prev === panel ? prev : panel) : true));
        return "mine";
      }
      setOver(false);
      return owner === null && isTop() ? "nobody" : "other";
    };
    const enter = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth++;
      if (route(e) !== "other") e.preventDefault();
    };
    const overFn = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      const r = route(e);
      if (r === "other") return;
      e.preventDefault(); // necesario para que el navegador admita el drop (o, fuera de los paneles, para que no abra el archivo)
      if (e.dataTransfer) e.dataTransfer.dropEffect = r === "mine" ? "copy" : "none";
    };
    const leave = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth = Math.max(0, depth - 1);
      if (depth === 0) setOver(false);
    };
    const drop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      const { owner } = dropOwner(e.target);
      reset();
      if (owner !== entry) {
        if (owner === null && isTop()) e.preventDefault();
        return;
      }
      e.preventDefault();
      // Soltado sobre «Documentación» del menú: lo gestiona el menú (sube a la documentación del proyecto). Sobre la
      // descripción en edición, el editor (los sube y los inserta en el texto, ver claimDrop).
      if (pasteClaimed(e) || (e.target instanceof Element && e.target.closest("[data-docs-drop]"))) return;
      const files = filesFrom(e.dataTransfer?.files);
      if (files.length) cb.current(files);
    };
    document.addEventListener("dragenter", enter);
    document.addEventListener("dragover", overFn);
    document.addEventListener("dragleave", leave);
    document.addEventListener("drop", drop);
    document.addEventListener("dragend", reset);
    return () => {
      dropStack.splice(dropStack.indexOf(entry), 1);
      document.removeEventListener("dragenter", enter);
      document.removeEventListener("dragover", overFn);
      document.removeEventListener("dragleave", leave);
      document.removeEventListener("drop", drop);
      document.removeEventListener("dragend", reset);
    };
    // `anchor` es un ref: no cambia.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return over;
}

/**
 * El tablero ignora los archivos soltados fuera de una tarjeta o de un diálogo: sin esto el navegador
 * abriría el archivo y saldría de la aplicación. Las tarjetas (y los diálogos) los gestionan antes.
 */
export function useBlockStrayFileDrops(): void {
  useEffect(() => {
    const block = (e: DragEvent) => {
      if (e.defaultPrevented || !cardsAcceptFiles() || !Array.from(e.dataTransfer?.types ?? []).includes("Files")) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = "none";
    };
    document.addEventListener("dragover", block);
    document.addEventListener("drop", block);
    return () => {
      document.removeEventListener("dragover", block);
      document.removeEventListener("drop", block);
    };
  }, []);
}
