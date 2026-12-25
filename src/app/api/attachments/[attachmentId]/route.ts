import { createReadStream } from "node:fs";
import { Readable } from "node:stream";
import { canAccessProject } from "@/lib/access-cache";
import type { Variant } from "@/lib/attachment-cache";
import { attachmentFileStat, getAttachmentMeta, releaseCopiesOf } from "@/lib/attachment-lookup";
import { attachmentDownloadName } from "@/lib/document-kind";
import { ifNoneMatchHas } from "@/lib/etag";
import { contentDisposition } from "@/lib/file-name";
import { rangedDownload } from "@/lib/http-range";
import { logEvent } from "@/lib/log";
import { clientIp } from "@/lib/request";
import { getCurrentUser } from "@/lib/session";
import { getT } from "@/i18n/server";
import { attachmentPath, releaseAttachmentFileSize, releaseAttachmentStream, safeDownloadMime } from "@/lib/uploads";
import { DECLARED_LENGTH_HEADER } from "@/lib/response-length";

export const runtime = "nodejs";

/** Las respuestas de error son raras: solo ellas necesitan traducción (getT lee cookies y preferencias). */
async function fail(status: number, text: (t: Awaited<ReturnType<typeof getT>>) => string): Promise<Response> {
  return new Response(text(await getT()), { status });
}

/**
 * Sirve un adjunto (o su miniatura con ?thumb=1) solo a usuarios con acceso al proyecto.
 * Camino caliente (el 304 de cada miniatura del tablero): sesión + acceso en caché (access-cache.ts, la misma que
 * revoke.ts vacía al quitar el acceso) + metadatos del adjunto en caché de 5 s (attachment-cache.ts). El permiso se
 * comprueba siempre en cada petición; lo que se guarda en memoria es solo «a qué proyecto pertenece este adjunto».
 */
export function GET(req: Request, ctx: { params: Promise<{ attachmentId: string }> }) {
  return serve(req, ctx, false);
}

/**
 * HEAD: las mismas cabeceras que GET (tipo, longitud, ETag, Content-Disposition) sin abrir el fichero ni registrar una
 * descarga. Sin él, Next lo derivaba de GET: abría el flujo del fichero, descartaba el cuerpo y el descriptor no se
 * cerraba nunca.
 */
export function HEAD(req: Request, ctx: { params: Promise<{ attachmentId: string }> }) {
  return serve(req, ctx, true);
}

async function serve(req: Request, ctx: { params: Promise<{ attachmentId: string }> }, head: boolean): Promise<Response> {
  const user = await getCurrentUser();
  if (!user) return fail(401, (t) => t("No autorizado"));
  const { attachmentId } = await ctx.params;
  if (!/^[a-z0-9]{1,40}$/i.test(attachmentId)) return fail(404, (t) => t("No encontrado"));

  const attachment = await getAttachmentMeta(attachmentId);
  if (!attachment) {
    for (const copy of await releaseCopiesOf(attachmentId)) if (await canAccessProject(user, copy.projectId)) return releaseCopy(req, copy, head);
  }
  // Misma respuesta (404) si no existe o si no se tiene acceso: no se revela cuál de las dos.
  if (!attachment || !(await canAccessProject(user, attachment.projectId))) return fail(404, (t) => t("No encontrado"));

  const url = new URL(req.url);
  const thumb = url.searchParams.has("thumb");
  const variant: Variant = !attachment.isImage ? "file" : thumb ? "thumb" : "full";
  // Una petición de imagen (<img> de una descripción: Sec-Fetch-Dest: image) nunca es una descarga ni se registra,
  // aunque la dirección lleve ?download=1 o el adjunto no sea imagen: si no, `![x](/api/attachments/<id>?download=1)`
  // en una descripción dejaba en Logs una «Descarga» a nombre de cada persona que abría la tarea.
  const asImage = req.headers.get("sec-fetch-dest") === "image";
  // Un <img> no puede pintar lo que no es imagen: con esa cabecera (que también se puede escribir a mano), un archivo que
  // no es imagen da 404. Si no, se servía entero como descarga y sin dejar rastro en Logs.
  if (asImage && !attachment.isImage) return fail(404, (t) => t("No encontrado"));
  // Los que no son imagen siempre se descargan (nunca inline: evita XSS almacenado con HTML/SVG/JS).
  const download = !attachment.isImage || (url.searchParams.has("download") && !asImage);
  // Para el 304 basta el tamaño y la fecha en caché; para enviar el cuerpo se lee del disco (si el fichero ya no está, 404).
  let size: number;
  let mtimeMs: number;
  try {
    ({ size, mtimeMs } = await attachmentFileStat(attachment, variant, false));
  } catch {
    return fail(404, (t) => t("Archivo no disponible"));
  }
  let etag = makeEtag(attachment.id, variant, size, mtimeMs);
  // Solo se registran las descargas explícitas (también si el navegador revalida con 304); ver una imagen
  // (en línea, miniatura o visor) no deja rastro.
  const logDownload = (from = 0) => {
    if (!download || asImage || head) return;
    logEvent({
      category: "api", action: "attachments.download", label: { k: "Descarga de «{name}»", p: { name: attachment.originalName } },
      userId: user.id, userName: user.name, projectId: attachment.projectId, path: url.pathname, ip: clientIp(req.headers), details: { attachmentId: attachment.id, taskId: attachment.taskId, size, ...(from ? { from } : {}) },
    });
  };
  const headers: Record<string, string> = {
    ETag: etag,
    // Caché solo del navegador (nunca compartida). Las imágenes en línea se reutilizan 10 s sin preguntar al servidor
    // (después se revalidan con ETag: 304 sin cuerpo; si se quita el acceso, deja de verse en unos segundos); las
    // miniaturas, 2 min: el tablero pinta decenas y cada refresco revalidaba todas (una petición por miniatura), y un
    // adjunto nuevo o cambiado tiene otro id. Las descargas explícitas y los ficheros no imagen se revalidan siempre,
    // para que queden registradas.
    "Cache-Control": download ? "private, no-cache" : variant === "thumb" ? "private, max-age=120" : "private, max-age=10",
    Vary: "Cookie",
    "X-Content-Type-Options": "nosniff",
  };
  if (ifNoneMatchHas(req.headers.get("if-none-match"), etag)) {
    logDownload();
    return new Response(null, { status: 304, headers });
  }
  // Se va a enviar el cuerpo: se confirma con el disco (la caché pudo quedarse atrás unos segundos).
  try {
    ({ size, mtimeMs } = await attachmentFileStat(attachment, variant, true));
  } catch {
    return fail(404, (t) => t("Archivo no disponible"));
  }
  etag = makeEtag(attachment.id, variant, size, mtimeMs);
  headers.ETag = etag;
  // Una descarga cortada sigue donde se quedó (cada petición queda en Logs, con el byte desde el que sigue).
  const part = download && !head ? rangedDownload(req.headers, size, etag) : null;
  if (part?.status === 416) return new Response(null, { status: 416, headers: { ...headers, ...part.headers } });
  logDownload(part?.read?.start);
  const length = String(part?.length ?? size);
  const fullHeaders = {
    ...headers,
    ...(download ? { "Accept-Ranges": "bytes" } : {}),
    ...part?.headers,
    "Content-Type": attachment.isImage ? "image/webp" : safeDownloadMime(attachment.mimeType),
    "Content-Length": length,
    // Next quita el Content-Length al copiar la respuesta: el gancho de response-length.ts lo repone.
    [DECLARED_LENGTH_HEADER]: length,
    "Content-Disposition": contentDisposition(download ? "attachment" : "inline", attachmentDownloadName(attachment)),
  };
  if (head) return new Response(null, { headers: fullHeaders });
  const stream = Readable.toWeb(createReadStream(attachmentPath(attachment.id, variant), part?.read)) as ReadableStream;
  return new Response(stream, { status: part?.status ?? 200, headers: fullHeaders });
}

/** La imagen guardada con una release cuando la de la tarea ya no existe: una sola variante, y la copia no cambia. */
async function releaseCopy(req: Request, copy: { id: string; fileName: string }, head: boolean): Promise<Response> {
  const size = await releaseAttachmentFileSize(copy.id);
  if (size === null) return fail(404, (t) => t("Archivo no disponible"));
  const etag = `"r-${copy.id}"`;
  const download = new URL(req.url).searchParams.has("download") && req.headers.get("sec-fetch-dest") !== "image";
  const headers = { ETag: etag, "Cache-Control": "private, max-age=10", Vary: "Cookie", "X-Content-Type-Options": "nosniff" };
  if (ifNoneMatchHas(req.headers.get("if-none-match"), etag)) return new Response(null, { status: 304, headers });
  const full = {
    ...headers, "Content-Type": "image/webp", "Content-Length": String(size), [DECLARED_LENGTH_HEADER]: String(size),
    "Content-Disposition": contentDisposition(download ? "attachment" : "inline", copy.fileName),
  };
  return new Response(head ? null : (Readable.toWeb(Readable.from(releaseAttachmentStream(copy.id))) as ReadableStream), { headers: full });
}

/** ETag fuerte a partir de la identidad del fichero guardado (id, variante, tamaño y fecha de modificación), sin leerlo. */
function makeEtag(id: string, variant: Variant, size: number, mtimeMs: number): string {
  return `"${id}-${variant}-${size.toString(36)}-${Math.floor(mtimeMs).toString(36)}"`;
}
