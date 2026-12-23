import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { assertNotArchivedRow, assertStillAllowed, loadTaskWithAccess } from "@/lib/access";
import { AppError, notFound } from "@/lib/errors";
import * as v from "@/lib/validation";
import { actionContext } from "@/lib/action-context";
import { logError, logEvent } from "@/lib/log";
import { publishChange } from "@/lib/realtime";
import { rateLimit, rateLimitRetryAfterSec } from "@/lib/rate-limit";
import { saveUndo } from "@/lib/undo";
import { encodeLabel } from "@/lib/undo-label";
import { clientIp, isSameOrigin } from "@/lib/request";
import { getCurrentUser, requireUser } from "@/lib/session";
import { intlLocale } from "@/i18n/core";
import { getLocale, getT } from "@/i18n/server";
import { mbNumber, quotaError } from "@/lib/quota-message";
import { attachmentLimitProblem, createAttachmentWithinLimit, roundMb, type AttachmentLimitProblem } from "@/lib/attachment-limit";
import { assertDiskRoom, uploadWriteError } from "@/lib/disk-space";
import { uploadDir } from "@/lib/upload-dir";
import { IMAGE_QUEUE_FULL_MESSAGE, imageQueueFull, newFileId, processImage, removeAttachmentFiles, sanitizeMime, saveAttachmentFiles, saveRawAttachmentFile } from "@/lib/uploads";
import { attachmentTotals } from "@/lib/board";
import { acquireUploadSlot, clientGone, BodyTooLargeError, withUploadCapHeader, declaredLength, readBodyLimited, UPLOAD_TOO_SLOW_MESSAGE, UploadTooSlowError } from "@/lib/upload-slots";
import { effectiveFileMaxMb, MULTIPART_OVERHEAD_BYTES } from "@/lib/upload-size";
import type { UploadedAttachment } from "@/lib/types";
import { cleanFileName } from "@/lib/file-name";
import { isRetryKeyConflict } from "@/lib/retry-key-conflict";
import { isUntypedImage } from "@/lib/document-kind";
import { logSize } from "@/lib/format-size";

export const runtime = "nodejs";

/** Lo que la ruta devuelve de un adjunto. */
const ATTACHMENT_SELECT = { id: true, originalName: true, mimeType: true, isImage: true, width: true, height: true, size: true } as const;

/** Tope de la tarea o cuota superados: el mismo error en la comprobación previa y en la definitiva. */
async function limitError(problem: AttachmentLimitProblem, projectId: string, isAdmin: boolean): Promise<AppError> {
  const t = await getT();
  const locale = intlLocale(await getLocale());
  if (problem.reason === "quota") return quotaError(t, problem.quota, { projectId, isAdmin, locale });
  return new AppError(
    t("Los adjuntos de la tarea superarían el máximo del proyecto ({limit} MB por tarea; ya tiene {used} MB). Puedes cambiarlo en los ajustes del proyecto.", {
      limit: mbNumber(problem.limitMb, locale), used: mbNumber(roundMb(problem.usedBytes), locale),
    }),
    413,
    "task_total",
  );
}

/** Sube un archivo cualquiera (imagen → WebP + miniatura; otros tal cual) (campo "file" de un multipart/form-data) a una tarea. */
async function handlePost(req: Request, ctx: { params: Promise<{ taskId: string }> }) {
  const start = performance.now();
  const ip = clientIp(req.headers);
  const taskIdForLog = (await ctx.params).taskId;
  let release: (() => void) | null = null;
  let rateLimited = 0;
  let fileInfo: { name: string; type: string; size: number } | null = null;
  try {
    if (!isSameOrigin(req)) throw new AppError("Origen no permitido.", 403);
    const user = await requireUser();
    const { taskId: rawTaskId } = await ctx.params;
    // Un id con caracteres que PostgreSQL no admite (el nulo) es «no encontrado», no un 500 (22021) en los logs.
    const parsedId = v.id.safeParse(rawTaskId);
    if (!parsedId.success) throw notFound();
    const taskId = parsedId.data;
    const task = await loadTaskWithAccess(user, taskId, { archivedAt: true, project: { select: { fileMaxMb: true } } });
    assertNotArchivedRow(task);
    const { projectId } = task;
    // Tope de subidas por persona: evita llenar el disco o la memoria (sharp) con un bucle.
    if (!rateLimit(`upload:${user.id}`, 300, 60_000)) {
      rateLimited = rateLimitRetryAfterSec(`upload:${user.id}`);
      throw new AppError("Demasiadas peticiones", 429, "rate_limited");
    }
    // Sin Content-Length (algún proxy la quita) el tamaño se comprueba al leer el archivo.
    const length = declaredLength(req.headers);
    // Límite de un archivo: el del proyecto (y, si existe, el tope MAX_UPLOAD_MB del servidor), leído en cada subida.
    const fileMaxMb = effectiveFileMaxMb(task.project.fileMaxMb);
    const maxBytes = fileMaxMb * 1024 * 1024;
    const tooBig = async () => {
      const t = await getT();
      return new AppError(t("El archivo supera el tamaño máximo del proyecto ({mb} MB por archivo).", { mb: fileMaxMb }), 413);
    };
    // Antes de leer el cuerpo: si la petición ya declara más que el archivo máximo (más el envoltorio multipart), se rechaza.
    if (length !== null && length > maxBytes + MULTIPART_OVERHEAD_BYTES) throw await tooBig();
    // Cola de imágenes llena: se rechaza antes de leer el cuerpo (no se sabe si es imagen, pero el servidor está saturado).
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
    await assertStillAllowed(user, (await db.task.findUnique({ where: { id: taskId }, select: { projectId: true } }))?.projectId);
    const file = form.get("file");
    if (!(file instanceof File)) throw new AppError("No se ha recibido ningún archivo.");
    fileInfo = { name: file.name, type: file.type, size: file.size };
    if (file.size > maxBytes) throw await tooBig();
    if (file.size === 0) throw new AppError("El archivo está vacío.");

    // Reintento de una subida que sí llegó (la respuesta se perdió): el adjunto que ya se creó, sin repetirlo.
    const requestKey = z.uuid().safeParse(req.headers.get("X-Pizarro-Request-Key")).data ?? null;
    const previous = async () => {
      if (!requestKey) return null;
      const row = await db.taskAttachment.findFirst({ where: { clientRequestId: requestKey, taskId, createdById: user.id }, select: ATTACHMENT_SELECT });
      return row && NextResponse.json<UploadedAttachment>({ ...row, totals: await attachmentTotals(taskId) }, { status: 201 });
    };
    const done = await previous();
    if (done) return done;

    // Imágenes (salvo SVG, que puede llevar scripts): WebP + miniatura. Si sharp no puede
    // procesarla (p. ej. HEIC sin soporte), se guarda como un archivo cualquiera. Solo sharp necesita el contenido en un
    // Buffer; el resto se escribe en flujo desde el File, sin una segunda copia en memoria. Sin tipo (o con el genérico)
    // y con extensión de imagen (una .avif en algunos Windows, o lo compartido con «Compartir → Pizarro»), también se
    // prueba con sharp.
    let image: Awaited<ReturnType<typeof processImage>> | null = null;
    if ((/^image\//i.test(file.type) && !/svg/i.test(file.type)) || isUntypedImage(file.name, file.type)) {
      image = await processImage(Buffer.from(await file.arrayBuffer())).catch((err) => {
        if (err instanceof AppError && err.status === 503) throw err; // cola llena: no se guarda como archivo normal
        return null;
      });
    }
    // Como lo escribió la persona (paréntesis, comas, &…); si es muy largo se recorta el nombre, no la extensión.
    const originalName = cleanFileName(file.name, "captura");
    const mimeType = image ? "image/webp" : sanitizeMime(file.type);
    const storedBytes = image ? image.full.length : file.size;
    // Comprobación previa, orientativa y sin candado (la definitiva va con el alta, más abajo): si ya no cabe, se rechaza
    // con el mismo mensaje antes de escribir nada en el disco.
    const early = await attachmentLimitProblem(taskId, storedBytes);
    if (early) throw await limitError(early, projectId, user.role === "ADMIN");
    // Primero el fichero y después la fila (newFileId): un corte entre medias (apagado que no da tiempo, caída) deja como
    // mucho un fichero sin fila, que borra la limpieza de huérfanos; nunca un adjunto roto que además cuenta en la cuota.
    const id = newFileId();
    try {
      if (image) await saveAttachmentFiles(id, image);
      else await saveRawAttachmentFile(id, file);
    } catch (err) {
      await removeAttachmentFiles([id]);
      throw uploadWriteError(err, { action: "attachments.noSpace", bytes: storedBytes, details: { taskId, projectId } });
    }
    // Tope del proyecto para la suma de adjuntos de la tarea y cuotas de almacenamiento (por proyecto y, si está
    // configurada, total): sumas y alta atómicas. Si no cabe, se rechaza con el uso actual (y se borra el fichero).
    const created = await createAttachmentWithinLimit(
      { id, taskId, originalName, mimeType, isImage: !!image, width: image?.width ?? null, height: image?.height ?? null, size: storedBytes, createdById: user.id, clientRequestId: requestKey },
      ATTACHMENT_SELECT,
      user,
    ).catch(async (err) => {
      await removeAttachmentFiles([id]);
      // Otro envío con la misma clave ha ganado la carrera.
      if (isRetryKeyConflict(err)) return null;
      throw err;
    });
    if (!created?.ok) {
      await removeAttachmentFiles([id]);
      // Con la misma clave, el que ganó puede haber llenado él la tarea.
      const winner = await previous();
      if (winner) return winner;
      if (!created) throw new AppError("No se pudo subir el archivo.", 409);
      throw await limitError(created, projectId, user.role === "ADMIN");
    }
    const attachment = created.attachment;
    logEvent({
      category: "api", action: "attachments.upload", label: { k: image ? "Imagen «{name}» subida ({size})" : "Archivo «{name}» subido ({size})", p: { name: attachment.originalName, size: logSize(storedBytes) } },
      userId: user.id, userName: user.name, path: `/api/tasks/${taskId}/attachments`, ip, durationMs: performance.now() - start,
      details: {
        taskId, attachmentId: attachment.id, original: fileInfo, storedBytes, mime: mimeType, isImage: !!image,
        width: image?.width ?? null, height: image?.height ?? null,
      },
    });
    // Deshacer la subida borra el adjunto. Con ?alCrear=1 (adjuntos de «Nueva tarea»), si lo último del
    // usuario es crear esta tarea, la subida va con esa acción: deshacer la creación ya se lleva el adjunto.
    const withCreation =
      new URL(req.url).searchParams.get("alCrear") === "1" &&
      (await db.undoEntry.findFirst({ where: { userId: user.id, projectId, kind: "UNDO" }, orderBy: { createdAt: "desc" }, select: { taskId: true, ops: true } }).then(
        (last) => last?.taskId === taskId && JSON.stringify(last.ops).includes('"task.remove"'),
      ));
    publishChange({ projectId, userId: user.id, action: "attachments.upload", taskId, taskIds: [taskId] });
    if (!withCreation) {
      await saveUndo(user.id, projectId, encodeLabel({ k: "Subió «{name}»", p: { name: attachment.originalName } }), [{ t: "attachment.remove", id: attachment.id }], taskId).catch((err) =>
        console.error("[undo] no se pudo guardar", err),
      );
    }
    // Contadores reales de la tarea (solo filas existentes): el cliente los aplica tal cual, sin sumar a ciegas.
    return NextResponse.json<UploadedAttachment>({ ...attachment, totals: await attachmentTotals(taskId) }, { status: 201 });
  } catch (err) {
    // El cliente cortó la subida (red caída, pestaña cerrada): nadie lee la respuesta y no es un fallo del servidor.
    if (clientGone(req, err)) return new Response(null, { status: 499 });
    const user = await getCurrentUser().catch(() => null);
    logEvent({
      level: err instanceof AppError ? "warn" : "error", category: "api", action: "attachments.uploadFailed",
      label: { k: "Fallo al subir archivo: {error}", p: { error: logError(err) } },
      userId: user?.id ?? null, userName: user?.name ?? null, path: `/api/tasks/${taskIdForLog}/attachments`, ip, durationMs: performance.now() - start,
      details: { taskId: taskIdForLog, file: fileInfo, status: err instanceof AppError ? err.status : 500 },
    });
    const t = await getT();
    if (err instanceof AppError) {
      const headers = err.code === "upload_busy" ? { "Retry-After": "5" } : err.code === "rate_limited" ? { "Retry-After": String(rateLimited || 60) } : undefined;
      return NextResponse.json({ error: t(err.message), ...(err.code ? { code: err.code } : {}) }, { status: err.status, headers });
    }
    console.error("[upload]", err);
    return NextResponse.json({ error: t("No se pudo procesar el archivo.") }, { status: 500 });
  } finally {
    release?.();
  }
}

/** La comprobación de acceso anota el proyecto en el contexto: así el log de la subida lo lleva. */
export async function POST(req: Request, ctx: { params: Promise<{ taskId: string }> }) {
  return withUploadCapHeader(await actionContext.run({}, () => handlePost(req, ctx)));
}
