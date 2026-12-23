// Archivos (capturas, PDF…) que no se han podido subir a una tarea por falta de conexión: se guardan en memoria mientras la página siga abierta. El aviso
// (fijo) las reintenta con su botón y, al volver la red, se reintentan solas una vez. La misma `requestKey` en cada envío:
// si el primero sí llegó, el servidor devuelve aquel adjunto.
import type { T } from "@/i18n/shared";
import { refreshWhenOnline, reportOffline } from "@/lib/connection";
import { holdPage } from "@/lib/leave-guard";

type Image = { id: string; name: string };

export interface HeldUpload {
  file: File;
  requestKey: string;
  /** Inserta la imagen en el texto donde se pegó (si ese editor sigue abierto). */
  insert?: (images: Image[]) => void;
  autoTried?: boolean;
  /** La pone holdUpload; se aborta al descartarla. */
  signal?: AbortSignal;
}

/** Sube un archivo guardado; null si no se ha podido (quien la sube avisa o la vuelve a guardar). */
type Send = (item: HeldUpload) => Promise<Image | null>;

interface Ui {
  t: T;
  toast: (message: string, kind?: "success" | "error" | "info", action?: { label: string; onClick: () => void }, options?: { replace?: string; sticky?: boolean }) => void;
}

const tasks = new Map<string, { items: HeldUpload[]; abort: AbortController; release?: () => void }>();
/** El detalle abierto de cada tarea: sube por él para que la captura aparezca en su lista. */
const openDialogs = new Map<string, Send>();

const group = (taskId: string) => `held:${taskId}`;

export function openUploader(taskId: string, send: Send): () => void {
  openDialogs.set(taskId, send);
  return () => {
    if (openDialogs.get(taskId) === send) openDialogs.delete(taskId);
  };
}

export const hasHeldUploads = (taskId: string): boolean => !!tasks.get(taskId)?.items.length;

/** `closedSend`: cómo subirla si para entonces el detalle ya no está abierto. */
export function holdUpload(taskId: string, item: HeldUpload, ui: Ui, closedSend: Send): void {
  const task = tasks.get(taskId) ?? { items: [], abort: new AbortController() };
  tasks.set(taskId, task);
  item.signal = task.abort.signal;
  task.items.push(item);
  // Mientras espera, recargar o cerrar la pestaña avisa antes: solo está en memoria.
  task.release ??= holdPage();
  const retry = () => void retryHeld(taskId, ui, closedSend);
  reportOffline();
  ui.toast(waitingMessage(ui.t, task.items), "error", { label: ui.t("Reintentar"), onClick: retry }, { replace: group(taskId), sticky: true });
  if (task.items.every((x) => x.autoTried)) return;
  refreshWhenOnline(() => {
    const items = tasks.get(taskId)?.items.filter((x) => !x.autoTried) ?? [];
    if (!items.length) return;
    for (const x of items) x.autoTried = true;
    retry();
  }, group(taskId));
}

/** Qué archivos faltan por subir, por su nombre: con varios no se sabía cuáles. */
function waitingMessage(t: T, items: readonly HeldUpload[]): string {
  const shown = items.slice(0, 3).map((x) => t("«{title}»", { title: x.file.name || t("archivo") })).join(", ");
  if (items.length === 1) return t("Sin conexión: no se ha subido {file}", { file: shown });
  return t("Sin conexión: no se han subido {files}", { files: items.length > 3 ? `${shown}… +${items.length - 3}` : shown });
}

async function retryHeld(taskId: string, ui: Ui, closedSend: Send): Promise<void> {
  const task = tasks.get(taskId);
  if (!task?.items.length) return;
  const items = task.items.splice(0);
  task.release?.();
  task.release = undefined;
  ui.toast(ui.t("Reintentando la subida…"), "info", undefined, { replace: group(taskId) });
  let done = 0;
  for (const item of items) {
    if (item.signal?.aborted) break;
    const image = await (openDialogs.get(taskId) ?? closedSend)(item);
    if (!image) continue;
    done++;
    item.insert?.([image]);
  }
  if (done && !task.items.length) {
    ui.toast(done === 1 ? ui.t("Archivo adjuntado") : ui.t("{n} archivos adjuntados", { n: done }), "success", undefined, { replace: group(taskId) });
  }
}

/** «Cerrar sin guardar»: los archivos sin subir de la tarea se olvidan. */
export function discardHeldUploads(taskId: string, ui: Ui): void {
  const task = tasks.get(taskId);
  if (!task) return;
  task.abort.abort();
  tasks.delete(taskId);
  task.release?.();
  if (task.items.length) ui.toast(ui.t("Lo que faltaba por subir se ha descartado"), "info", undefined, { replace: group(taskId) });
}
