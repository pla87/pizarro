import type { T } from "@/i18n/core";
import { captureName, CLIPBOARD_IMAGE_NAME } from "@/lib/clipboard-files";
import { unreadableFileMessage, uploadCap, uploadGate, withRetry } from "@/lib/upload-queue";
import { shrinkImage } from "@/lib/image-shrink";
import { isNetworkError, OFFLINE_MESSAGE } from "@/lib/connection";
import { holdPage } from "@/lib/leave-guard";

/** Nombre con el que se sube un archivo: las capturas pegadas llegan como «image.png» y se les da uno con fecha. */
export function documentUploadName(file: File, t: T): string {
  return file.name && file.name !== CLIPBOARD_IMAGE_NAME ? file.name : captureName(t);
}

/** Lo que devuelve el servidor del documento subido (lo que usa el editor de notas para enlazar una imagen pegada). */
interface UploadedDocument {
  id: string;
  name: string;
  kind: string;
}

/** Respuesta de error del servidor, con lo que necesita withRetry para decidir si reintentar (429/503 y Retry-After). */
class DocumentUploadError extends Error {
  constructor(message: string, public readonly status: number, public readonly retryAfterSec: number | null) {
    super(message);
  }
}

/**
 * Sube un archivo a la documentación del proyecto (el servidor aplica sus límites: tamaño, número, cuota, tipo).
 * Con `fileMaxMb` se rechaza antes de enviarlo si ya se sabe que no cabe. Como los adjuntos, reintenta con calma si el
 * servidor está ocupado o se ha llegado al tope de subidas por minuto (429/503, esperando lo que diga Retry-After).
 * `requestKey`: la misma al reintentar; si el primer envío sí llegó, el servidor devuelve aquel documento sin repetirlo.
 * Mientras dura, recargar o cerrar la pestaña avisa antes (leave-guard).
 */
export async function uploadDocument(projectId: string, file: File, t: T, opts: { fileMaxMb?: number; requestKey?: string } = {}): Promise<DocumentUploadResult> {
  const release = holdPage();
  return send(projectId, file, t, opts).finally(release);
}

type DocumentUploadResult =
  | { ok: true; document: UploadedDocument | null }
  /** `offline`: no llegó al servidor. `retry`: el mismo archivo puede subir si se vuelve a intentar. */
  | { ok: false; error: string; offline?: boolean; retry?: boolean };

/** Fallos del momento (el servidor tardó, estaba lleno o se reiniciaba): volver a enviarlo tiene sentido. */
const RETRY_STATUSES = new Set([408, 429, 500, 502, 503, 504]);

async function send(projectId: string, file: File, t: T, { fileMaxMb, requestKey }: { fileMaxMb?: number; requestKey?: string }): Promise<DocumentUploadResult> {
  // Las fotos grandes se reducen antes, como los adjuntos: el servidor guarda la imagen a 1280 px de ancho como mucho y
  // no admite más de 30 megapíxeles (una de 48 MP quedaba como descarga, sin vista previa). El tope se mira con lo que se envía.
  const blob = await shrinkImage(file, { checkPixels: true });
  if (fileMaxMb && blob.size > fileMaxMb * 1024 * 1024) {
    return { ok: false, error: t("El archivo supera el tamaño máximo del proyecto ({mb} MB por archivo).", { mb: fileMaxMb }) };
  }
  try {
    // Por la misma puerta que los adjuntos: con otra persona activa, una subida a la vez en total desde esta pestaña.
    const document = await withRetry(() => uploadGate.run(async () => {
      const body = new FormData();
      body.append("file", blob, documentUploadName(file, t));
      const res = await fetch(`/api/projects/${projectId}/documents`, { method: "POST", body, headers: requestKey ? { "X-Pizarro-Request-Key": requestKey } : undefined });
      uploadCap.note(res.headers);
      if (res.ok) return ((await res.json().catch(() => null)) as UploadedDocument | null);
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      const retryAfter = Number(res.headers.get("Retry-After"));
      throw new DocumentUploadError(json.error ?? t("No se pudo subir el archivo."), res.status, Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : null);
    }));
    return { ok: true, document };
  } catch (err) {
    if (err instanceof DocumentUploadError) return { ok: false, error: err.message, retry: RETRY_STATUSES.has(err.status) };
    const unreadable = await unreadableFileMessage(err, blob, documentUploadName(file, t), t);
    if (unreadable) return { ok: false, error: unreadable };
    return isNetworkError(err) ? { ok: false, error: t(OFFLINE_MESSAGE), offline: true, retry: true } : { ok: false, error: t("No se pudo subir el archivo."), retry: true };
  }
}

/** Cuántos nombres se citan por motivo; del resto se dice cuántos más («… +3»). */
const MAX_NAMES = 5;

function nameList(t: T, names: readonly string[]): string {
  const shown = names.slice(0, MAX_NAMES).map((name) => t("«{title}»", { title: name })).join(", ");
  return names.length > MAX_NAMES ? `${shown} … +${names.length - MAX_NAMES}` : shown;
}

/**
 * Aviso único de los archivos de una tanda que no se han subido a Documentación: cuáles y por qué, agrupados por motivo
 * (««a.pdf», «b.pdf»: Cuota de almacenamiento del proyecto superada…»). Antes, con la cuota superada, dos archivos daban
 * un solo «2 sin subir» con el primer error, sin decir cuáles. Con un solo archivo en la tanda, solo su error. null si
 * no falló ninguno.
 */
export function documentFailuresMessage(t: T, failed: readonly { name: string; error: string }[], total: number): string | null {
  if (!failed.length) return null;
  if (total === 1) return failed[0]!.error;
  const byError = new Map<string, string[]>();
  for (const f of failed) byError.set(f.error, [...(byError.get(f.error) ?? []), f.name]);
  const groups = [...byError].map(([error, names]) => {
    return `${nameList(t, names)}: ${error}`;
  });
  const list = groups.join(" · ");
  return failed.length === 1 ? t("1 archivo no se ha subido a Documentación: {list}", { list }) : t("{n} archivos no se han subido a Documentación: {list}", { n: failed.length, list });
}

/**
 * Aviso de los archivos soltados o pegados en el texto de una nota que se han subido a Documentación pero no se han
 * insertado (solo se insertan imágenes). null si no hay ninguno.
 */
export function notInTextMessage(t: T, names: readonly string[]): string | null {
  if (!names.length) return null;
  if (names.length === 1) return t("«{name}» se ha subido a Documentación, pero no está en el texto de la nota", { name: names[0]! });
  return t("{n} archivos se han subido a Documentación, pero no están en el texto de la nota: {list}", { n: names.length, list: nameList(t, names) });
}
