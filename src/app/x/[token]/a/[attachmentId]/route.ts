import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { Readable } from "node:stream";
import { attachmentDownloadName } from "@/lib/document-kind";
import { contentDisposition } from "@/lib/file-name";
import { logError, logEvent } from "@/lib/log";
import { clientIp } from "@/lib/request";
import { DECLARED_LENGTH_HEADER } from "@/lib/response-length";
import { isRowId } from "@/lib/row-id";
import { SHARE_FILE_CSP, shareResponseHeaders } from "@/lib/share-out-core";
import { releaseShareDownload, reserveShareBytes, resolveShareToken, shareAttachment, shareAuthorName, shareDownloadAllowed, shareIpAllowed } from "@/lib/share-out";
import { attachmentPath, safeDownloadMime } from "@/lib/uploads";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Adjuntos de la página de «Compartir fuera»: solo de una tarea publicada y viva de ESE enlace (si no, 404, igual que
// un adjunto que no existe). Se descargan siempre (`attachment`); las imágenes (`?inline=1`, las de la descripción; `?inline=thumb`,
// la miniatura de un adjunto, que se guarda una hora en el navegador; `?inline=open`, el original al pulsar la miniatura,
// que cuenta como una descarga) se pueden ver en línea (con nosniff y una CSP con sandbox). Topes por IP y por enlace
// (descargas y vistas por hora, y bytes servidos por hora de todas las variantes); las descargas quedan en Logs sin
// el token. HEAD propio (ver abajo).

const fail = (status: number, text: string) => new Response(text, { status, headers: { ...shareResponseHeaders(), "Content-Type": "text/plain; charset=utf-8" } });

type Ctx = { params: Promise<{ token: string; attachmentId: string }> };

export function GET(req: Request, ctx: Ctx) {
  return serve(req, ctx, false);
}

/**
 * HEAD: las mismas comprobaciones y cabeceras que GET, solo con `stat`: sin abrir el fichero (derivado de GET, Next abría
 * el flujo, descartaba el cuerpo y el descriptor no se cerraba nunca), sin gastar el cupo de descargas y sin registrar.
 */
export function HEAD(req: Request, ctx: Ctx) {
  return serve(req, ctx, true);
}

async function serve(req: Request, ctx: Ctx, head: boolean): Promise<Response> {
  try {
    return await serveFile(req, ctx, head);
  } catch (err) {
    // La base caída, casi siempre: 503 para que se pueda volver a intentar (antes, un 500 en blanco).
    logEvent({ level: "error", category: "api", action: "shareOut.openFailed", label: { k: "Fallo al abrir la web de «Compartir fuera»: {error}", p: { error: logError(err) } }, path: "/x/…", ip: clientIp(req.headers) });
    return fail(503, "Service unavailable");
  }
}

async function serveFile(req: Request, ctx: Ctx, head: boolean): Promise<Response> {
  const ip = clientIp(req.headers);
  if (!shareIpAllowed(ip)) return fail(429, "Too many requests");
  const { token, attachmentId } = await ctx.params;
  const resolved = await resolveShareToken(token);
  if (resolved?.kind !== "active" || !isRowId(attachmentId)) return fail(404, "Not found");
  const { share } = resolved;
  const meta = await shareAttachment(share, attachmentId);
  if (!meta) return fail(404, "Not found");
  const inlineParam = new URL(req.url).searchParams.get("inline");
  const inline = meta.isImage && inlineParam !== null;
  const thumbWanted = inline && inlineParam === "thumb";
  // «Abrir» el original desde la miniatura es una vista del fichero entero: cuenta como una descarga (tope y Logs).
  const open = inline && inlineParam === "open";
  // Las descargas y vistas cuentan para el tope del enlace; las imágenes de la descripción y las miniaturas no (ya cuentan por IP).
  const counted = (!inline || open) && !head;
  if (counted && !shareDownloadAllowed(share)) return fail(429, "Too many requests");
  // Lo que al final no se sirve no gasta el cupo de descargas.
  const notServed = (status: number, text: string) => {
    if (counted) releaseShareDownload(share);
    return fail(status, text);
  };
  let variant: "full" | "thumb" | "file" = meta.isImage ? "full" : "file";
  let size: number | undefined;
  // La miniatura, si existe; si no (imágenes antiguas o sin miniatura), la normal.
  if (thumbWanted) {
    try {
      size = (await stat(attachmentPath(meta.id, "thumb"))).size;
      variant = "thumb";
    } catch {
      size = undefined;
    }
  }
  if (size === undefined) {
    try {
      size = (await stat(attachmentPath(meta.id, variant))).size;
    } catch {
      return notServed(404, "Not found");
    }
  }
  // Los bytes cuentan en todas las variantes (HEAD no sirve nada).
  const unsent = head ? null : reserveShareBytes(share, size);
  if (!head && !unsent) return notServed(429, "Too many requests");
  // El nombre con el que se sirve (una imagen se guarda como WebP): el mismo que enseña la lista y el que anota Logs.
  const name = attachmentDownloadName(meta);
  if (counted) {
    logEvent({ category: "api", action: open ? "shareOut.view" : "shareOut.download", label: open ? { k: "Vista de «{name}» desde la web de «Compartir fuera»", p: { name } } : { k: "Descarga de «{name}» desde la web de «Compartir fuera»", p: { name } }, userName: await shareAuthorName(share), projectId: share.projectId, path: "/x/…", ip, details: { attachmentId: meta.id, taskId: meta.taskId, shareId: share.id, size } });
  }
  const headers = {
    ...shareResponseHeaders(),
    // Solo la miniatura se guarda en el navegador (una hora, sin compartirla): el resto, nunca.
    ...(variant === "thumb" ? { "Cache-Control": "private, max-age=3600" } : {}),
    "Content-Type": meta.isImage ? "image/webp" : safeDownloadMime(meta.mimeType),
    "Content-Length": String(size),
    [DECLARED_LENGTH_HEADER]: String(size),
    "Content-Disposition": contentDisposition(inline ? "inline" : "attachment", name),
    "Content-Security-Policy": SHARE_FILE_CSP,
  };
  if (head) return new Response(null, { headers });
  const source = createReadStream(attachmentPath(meta.id, variant));
  // Una descarga cortada solo gasta lo leído del fichero (lo enviado y, como mucho, unos cientos de KB más que esperaban).
  const reserved = size;
  source.once("close", () => unsent?.(reserved - source.bytesRead));
  return new Response(Readable.toWeb(source) as ReadableStream, { headers });
}
