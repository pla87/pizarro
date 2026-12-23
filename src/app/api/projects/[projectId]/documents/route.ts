import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { assertProjectAccess, assertStillAllowed } from "@/lib/access";
import { AppError, notFound } from "@/lib/errors";
import * as v from "@/lib/validation";
import { actionContext } from "@/lib/action-context";
import { logError, logEvent } from "@/lib/log";
import { isRetryKeyConflict } from "@/lib/retry-key-conflict";
import { publishChange } from "@/lib/realtime";
import { rateLimit, rateLimitRetryAfterSec } from "@/lib/rate-limit";
import { clientIp, isSameOrigin } from "@/lib/request";
import { getCurrentUser, requireUser } from "@/lib/session";
import { intlLocale } from "@/i18n/core";
import { getLocale, getT } from "@/i18n/server";
import { quotaError } from "@/lib/quota-message";
import { roundMb } from "@/lib/attachment-limit";
import { confirmDocumentKind, detectDocumentKind, documentMime, sanitizeDocumentName, type DocumentKindName } from "@/lib/document-kind";
import { createDocumentWithinLimit, documentByRequestKey, documentLimitProblem, type DocumentLimitProblem } from "@/lib/documents";
import { assertDiskRoom, uploadWriteError } from "@/lib/disk-space";
import { uploadDir } from "@/lib/upload-dir";
import { IMAGE_QUEUE_FULL_MESSAGE, imageQueueFull, newFileId, processImage, removeDocumentFiles, sanitizeMime, saveDocumentFile } from "@/lib/uploads";
import { acquireUploadSlot, clientGone, BodyTooLargeError, withUploadCapHeader, declaredLength, readBodyLimited, UPLOAD_TOO_SLOW_MESSAGE, UploadTooSlowError } from "@/lib/upload-slots";
import { effectiveFileMaxMb, MULTIPART_OVERHEAD_BYTES } from "@/lib/upload-size";
import { logSize } from "@/lib/format-size";

export const runtime = "nodejs";

/** Lo que se lee del principio del fichero para confirmar su tipo: algo más que la muestra de looksLikeText (64 KB). */
const KIND_SAMPLE_BYTES = 64 * 1024 + 16;

/** Máximo de documentos o cuota superados: el mismo error en la comprobación previa y en la definitiva. */
async function limitError(problem: DocumentLimitProblem, projectId: string, isAdmin: boolean): Promise<AppError> {
  const t = await getT();
  if (problem.reason === "count") return new AppError(t("La documentación del proyecto ya tiene el máximo de {n} archivos.", { n: problem.limit }), 413);
  return quotaError(t, problem.quota, { projectId, isAdmin, locale: intlLocale(await getLocale()) });
}

/** Sube un documento a la documentación del proyecto (campo "file" de un multipart/form-data). */
async function handlePost(req: Request, ctx: { params: Promise<{ projectId: string }> }) {
  const start = performance.now();
  const ip = clientIp(req.headers);
  const projectIdForLog = (await ctx.params).projectId;
  let release: (() => void) | null = null;
  let rateLimited = 0;
  let fileInfo: { name: string; type: string; size: number } | null = null;
  try {
    if (!isSameOrigin(req)) throw new AppError("Origen no permitido.", 403);
    const user = await requireUser();
    // Un id con caracteres que PostgreSQL no admite (el nulo) es «no encontrado», no un 500 (22021) en los logs.
    const parsedId = v.id.safeParse((await ctx.params).projectId);
    if (!parsedId.success) throw notFound();
    const projectId = parsedId.data;
    await assertProjectAccess(user, projectId);
    // Tope de subidas por persona (el mismo cubo y el mismo tope que los adjuntos de tareas): evita llenar disco o memoria con un bucle.
    if (!rateLimit(`upload:${user.id}`, 300, 60_000)) {
      rateLimited = rateLimitRetryAfterSec(`upload:${user.id}`);
      throw new AppError("Demasiadas peticiones", 429, "rate_limited");
    }
    // Sin Content-Length (algún proxy la quita) el tamaño se comprueba al leer el archivo.
    const length = declaredLength(req.headers);
    const project = await db.project.findUniqueOrThrow({ where: { id: projectId }, select: { fileMaxMb: true } });
    const fileMaxMb = effectiveFileMaxMb(project.fileMaxMb);
    const maxBytes = fileMaxMb * 1024 * 1024;
    const tooBig = async () => {
      const t = await getT();
      return new AppError(t("El archivo supera el tamaño máximo del proyecto ({mb} MB por archivo).", { mb: fileMaxMb }), 413);
    };
    // Antes de leer el cuerpo: si la petición ya declara más que el archivo máximo (más el envoltorio multipart), se rechaza.
    if (length !== null && length > maxBytes + MULTIPART_OVERHEAD_BYTES) throw await tooBig();
    if (imageQueueFull()) throw new AppError(IMAGE_QUEUE_FULL_MESSAGE, 503);
    // Antes de leer el cuerpo, como importar o duplicar: si el archivo no cabe en el disco (con el margen), un 507 con el
    // mismo aviso en vez de recibirlo entero y fallar al escribirlo. Sin Content-Length, con el máximo del proyecto.
    await assertDiskRoom(uploadDir(), length ?? maxBytes);
    // Como mucho unas pocas subidas a la vez en todo el servidor (cada una se lee entera en memoria).
    release = await acquireUploadSlot(user.id, undefined, { signal: req.signal });
    if (!release) {
      // El navegador se fue mientras esperaba turno («Descartar cambios», pestaña cerrada): nadie lee la respuesta y no es
      // un servidor saturado, así que no se anota como fallo.
      if (req.signal.aborted) return new Response(null, { status: 499 });
      throw new AppError("Hay demasiadas subidas en curso. Inténtalo de nuevo en unos segundos.", 429, "upload_busy");
    }
    // Con tope real al leer: sin Content-Length (o si miente un proxy intermedio) se corta al superar el máximo.
    const form = await readBodyLimited(req, maxBytes + MULTIPART_OVERHEAD_BYTES, "formData").catch(async (err) => {
      if (err instanceof UploadTooSlowError) throw new AppError(UPLOAD_TOO_SLOW_MESSAGE, 408);
      throw err instanceof BodyTooLargeError ? await tooBig() : err;
    });
    await assertStillAllowed(user, projectId);
    const file = form.get("file");
    if (!(file instanceof File)) throw new AppError("No se ha recibido ningún archivo.");
    fileInfo = { name: file.name, type: file.type, size: file.size };
    if (file.size > maxBytes) throw await tooBig();
    if (file.size === 0) throw new AppError("El archivo está vacío.");
    // Reintento de una subida que sí llegó (la respuesta se perdió): el documento que ya se creó, sin repetirlo.
    const requestKey = z.uuid().safeParse(req.headers.get("X-Pizarro-Request-Key")).data;
    const previous = async () => {
      const row = requestKey ? await documentByRequestKey(requestKey, projectId, user.id) : null;
      return row && NextResponse.json(row, { status: 201 });
    };
    const done = await previous();
    if (done) return done;

    const name = sanitizeDocumentName(file.name);
    // El tipo sale de la extensión y se confirma con el contenido (cabecera de PDF, UTF-8 válido, sharp para imágenes).
    // Para eso basta el principio del fichero (confirmDocumentKind mira como mucho los primeros 64 KB); solo sharp
    // necesita el contenido entero en un Buffer. El resto se escribe en flujo desde el File, sin otra copia en memoria.
    const declared = detectDocumentKind(name, file.type);
    let kind: DocumentKindName = declared === "IMAGE" ? declared : confirmDocumentKind(declared, new Uint8Array(await file.slice(0, KIND_SAMPLE_BYTES).arrayBuffer()));
    let stored: Buffer | Blob = file;
    if (kind === "IMAGE") {
      // Sin miniatura: la Documentación solo guarda la imagen completa.
      const image = await processImage(Buffer.from(await file.arrayBuffer()), { thumb: false }).catch((err) => {
        if (err instanceof AppError && err.status === 503) throw err; // cola llena: no se guarda como archivo normal
        return null;
      });
      if (image) stored = image.full;
      else kind = "OTHER"; // no es una imagen que sharp entienda: queda como descarga
    }
    const storedBytes = Buffer.isBuffer(stored) ? stored.length : stored.size;
    const mimeType = documentMime(kind, sanitizeMime(file.type));
    // Comprobación previa, orientativa y sin candado (la definitiva va con el alta, más abajo): si ya no cabe, se rechaza
    // con el mismo mensaje antes de escribir nada en el disco.
    const early = await documentLimitProblem(projectId, storedBytes);
    if (early) throw await limitError(early, projectId, user.role === "ADMIN");
    // Primero el fichero y después la fila (ver newFileId): un corte entre medias deja como mucho un fichero sin fila, que
    // borra la limpieza de huérfanos; nunca un documento roto que además cuenta en la cuota.
    const id = newFileId();
    try {
      await saveDocumentFile(id, stored);
    } catch (err) {
      await removeDocumentFiles([id]);
      throw uploadWriteError(err, { action: "documents.noSpace", bytes: storedBytes, details: { projectId } });
    }
    const created = await createDocumentWithinLimit({ id, projectId, name, mimeType, size: storedBytes, kind, createdById: user.id, clientRequestId: requestKey }, undefined, user).catch(async (err) => {
      await removeDocumentFiles([id]);
      // Otro envío con la misma clave ha ganado la carrera.
      if (isRetryKeyConflict(err)) return null;
      throw err;
    });
    if (!created?.ok) {
      await removeDocumentFiles([id]);
      // Con la misma clave, el que ganó puede haber ocupado él el último hueco.
      const winner = await previous();
      if (winner) return winner;
      if (!created) throw new AppError("No se pudo subir el archivo.", 409);
      throw await limitError(created, projectId, user.role === "ADMIN");
    }
    const document = created.document;
    logEvent({
      category: "api", action: "documents.upload", label: { k: "Documento «{name}» subido ({size})", p: { name: document.name, size: logSize(storedBytes) } },
      userId: user.id, userName: user.name, path: `/api/projects/${projectId}/documents`, ip, durationMs: performance.now() - start,
      details: { projectId, documentId: document.id, original: fileInfo, storedBytes, kind, mime: mimeType, sizeMb: roundMb(storedBytes) },
    });
    publishChange({ projectId, userId: user.id, action: "documents.upload" });
    return NextResponse.json(document, { status: 201 });
  } catch (err) {
    // El cliente cortó la subida (red caída, pestaña cerrada): nadie lee la respuesta y no es un fallo del servidor.
    if (clientGone(req, err)) return new Response(null, { status: 499 });
    const user = await getCurrentUser().catch(() => null);
    logEvent({
      level: err instanceof AppError ? "warn" : "error", category: "api", action: "documents.uploadFailed",
      label: { k: "Fallo al subir documento: {error}", p: { error: logError(err) } },
      userId: user?.id ?? null, userName: user?.name ?? null, path: `/api/projects/${projectIdForLog}/documents`, ip, durationMs: performance.now() - start,
      details: { projectId: projectIdForLog, file: fileInfo, status: err instanceof AppError ? err.status : 500 },
    });
    const t = await getT();
    if (err instanceof AppError) {
      const headers = err.code === "upload_busy" ? { "Retry-After": "5" } : err.code === "rate_limited" ? { "Retry-After": String(rateLimited || 60) } : undefined;
      return NextResponse.json({ error: t(err.message), ...(err.code ? { code: err.code } : {}) }, { status: err.status, headers });
    }
    console.error("[documents upload]", err);
    return NextResponse.json({ error: t("No se pudo procesar el archivo.") }, { status: 500 });
  } finally {
    release?.();
  }
}

/** La comprobación de acceso anota el proyecto en el contexto: así el log de la subida lo lleva. */
export async function POST(req: Request, ctx: { params: Promise<{ projectId: string }> }) {
  return withUploadCapHeader(await actionContext.run({}, () => handlePost(req, ctx)));
}
