import { createWriteStream } from "node:fs";
import { mkdir, open, readdir, rm, stat } from "node:fs/promises";
import path from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { randomBytes } from "node:crypto";
import { AppError } from "@/lib/errors";
import { assertDiskRoom } from "@/lib/disk-space";
import { ArchiveError, zipDetail } from "@/lib/project-export/errors";
import { assertStillAllowed } from "@/lib/access";
import { logError, logEvent } from "@/lib/log";
import { assertCsvHeader } from "@/lib/foreign-import/tasks";
import { decodeText, foreignMaxBytes, sniffFormat } from "@/lib/foreign-import/parse";
import { importMaxBytes } from "@/lib/project-export/config";
import { peekProjectArchive } from "@/lib/project-export/read";
import { rateLimit } from "@/lib/rate-limit";
import { clientIp, isSameOrigin } from "@/lib/request";
import { getCurrentUser } from "@/lib/session";
import { assertUserCanQueue, createImportJob } from "@/lib/transfer-jobs";
import { ZipReadError } from "@/lib/zip-read";
import { uploadDir } from "@/lib/upload-dir";
import { acquireUploadSlot, createSlowGuard, withUploadCapHeader, declaredLength, IMPORT_MAX_TOTAL_MS, UPLOAD_TOO_SLOW_MESSAGE, UploadTooSlowError, uploadTotalMs } from "@/lib/upload-slots";
import { getT } from "@/i18n/server";
import { logSize } from "@/lib/format-size";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const STALE_MS = 24 * 60 * 60 * 1000;

/**
 * Borra temporales de importaciones que murieron a medias (más de un día). Solo los *.tmp: los registros de las
 * importaciones en curso (*.import-journal) los revisa recoverImportJournals, que sabe qué ficheros borrar con ellos.
 */
async function sweepStale(dir: string): Promise<void> {
  try {
    for (const name of await readdir(dir)) {
      if (!name.endsWith(".tmp")) continue;
      const file = path.join(dir, name);
      if (Date.now() - (await stat(file)).mtimeMs > STALE_MS) await rm(file, { force: true });
    }
  } catch {
    // carpeta inexistente o carrera con otra limpieza: no importa
  }
}

/** Primeros bytes de un archivo (para reconocer su formato sin leerlo entero). */
async function readHead(file: string, bytes = 8192): Promise<Buffer> {
  const handle = await open(file, "r");
  try {
    const buf = Buffer.alloc(bytes);
    const { bytesRead } = await handle.read(buf, 0, bytes, 0);
    return buf.subarray(0, bytesRead);
  } finally {
    await handle.close();
  }
}

/**
 * Importa un proyecto desde un .pizarro.zip, un JSON exportado de Trello o un CSV de tareas (formato por contenido). El cuerpo de la petición ES el archivo (sin multipart), que se guarda por
 * trozos en un temporal para no cargarlo en memoria. `?private=1` crea el proyecto como privado. Solo administradores.
 * Aquí solo se sube y se comprueba lo barato (directorio del ZIP y manifiesto); la importación en sí es un trabajo en
 * segundo plano (lib/transfer-jobs.ts) y la respuesta (202) lleva su id. El hueco de subida se suelta al terminar de recibir.
 * Todas las respuestas llevan el tope actual de subidas por persona (withUploadCapHeader).
 */
export async function POST(req: Request) {
  return withUploadCapHeader(await handlePost(req));
}

async function handlePost(req: Request): Promise<Response> {
  const t = await getT();
  const start = performance.now();
  const ip = clientIp(req.headers);
  const user = await getCurrentUser();
  let release: (() => void) | null = null;
  let temp: string | null = null;
  try {
    if (!isSameOrigin(req)) throw new AppError("Origen no permitido.", 403);
    if (!user) throw new AppError("No autorizado", 401);
    if (user.role !== "ADMIN") throw new AppError("No tienes permiso para esta acción.", 403);
    if (!rateLimit(`project-import:${user.id}`, 5, 10 * 60_000)) throw new AppError("Demasiadas peticiones", 429);
    const params = new URL(req.url).searchParams;
    const isPrivate = params.get("private") === "1";
    const fileName = (params.get("name") ?? "").slice(0, 200);
    // JSON y CSV de otros Kanban tienen un tope menor que el ZIP: 25 MB o PROJECT_IMPORT_MAX_MB si es menor (si el nombre ya
    // lo anuncia, se corta antes de recibirlo entero; si no, se comprueba al reconocer el formato).
    const foreignMax = foreignMaxBytes();
    const looksForeign = /\.(json|csv|tsv|txt)$/i.test(fileName);
    const max = looksForeign ? foreignMax : importMaxBytes();
    const mb = (bytes: number) => Math.round(bytes / 1024 / 1024);
    const tooBigForeign = () => new AppError(t("El archivo supera el tamaño máximo para JSON y CSV ({mb} MB).", { mb: mb(foreignMax) }), 413);
    const tooBig = () => (looksForeign ? tooBigForeign() : new AppError(t("El archivo supera el tamaño máximo de importación ({mb} MB).", { mb: mb(max) }), 413));
    const length = declaredLength(req.headers);
    if (length !== null && length > max) throw tooBig();
    if (length === 0 || !req.body) throw new AppError("No se ha recibido ningún archivo.");
    await assertUserCanQueue(user.id);
    // Antes de recibir nada: el temporal y la importación (lib/transfer-jobs, IMPORT_FACTOR) deben caber en el disco.
    // Sin Content-Length se cuenta con el máximo admitido.
    await assertDiskRoom(uploadDir(), Math.ceil((length ?? max) * 1.5));
    release = await acquireUploadSlot(user.id, undefined, { signal: req.signal });
    if (!release) {
      // El navegador se fue mientras esperaba turno («Descartar cambios», pestaña cerrada): nadie lee la respuesta y no es
      // un servidor saturado, así que no se anota como fallo.
      if (req.signal.aborted) return new Response(null, { status: 499 });
      throw new AppError("Hay demasiadas subidas en curso. Inténtalo de nuevo en unos segundos.", 429, "upload_busy");
    }

    const dir = path.join(/*turbopackIgnore: true*/ uploadDir(), "imports");
    await mkdir(dir, { recursive: true });
    await sweepStale(dir);
    temp = path.join(dir, `${randomBytes(8).toString("hex")}.tmp`);
    let received = 0;
    const limiter: Transform = new Transform({
      transform(chunk: Buffer, _enc, cb) {
        guard.add(chunk.length);
        received += chunk.length;
        if (received > max) cb(tooBig());
        else cb(null, chunk);
      },
    });
    // Subida demasiado lenta o eterna: se destruye el flujo (el pipeline falla y el finally suelta el hueco). Un proyecto
    // grande con una conexión normal tarda bastante más que un adjunto: tope total de 3 h en vez de 30 min (la ventana de
    // velocidad mínima sigue cortando el goteo).
    const expected = length ?? max;
    const guard = createSlowGuard(() => limiter.destroy(new UploadTooSlowError()), { expectedBytes: expected, totalMs: uploadTotalMs(expected, IMPORT_MAX_TOTAL_MS) });
    try {
      await pipeline(Readable.fromWeb(req.body as never), limiter, createWriteStream(temp));
    } finally {
      guard.stop();
    }
    // Recibirlo puede tardar horas: se vuelve a mirar la cuenta (activa, sin cambio de contraseña forzado y aún administradora).
    if ((await assertStillAllowed(user)) !== "ADMIN") throw new AppError("No tienes permiso para esta acción.", 403);
    if (received === 0) throw new AppError("No se ha recibido ningún archivo.");

    const head = await readHead(temp);
    const format = sniffFormat(head, fileName);
    if (!format) throw new AppError("Formato de archivo no reconocido. Sube un .pizarro.zip de Pizarro, un JSON exportado de Trello o un CSV.");
    if (format === "pizarro") await peekProjectArchive(temp);
    else {
      if (received > foreignMax) throw tooBigForeign();
      // Comprobación barata antes de encolar: un CSV sin cabecera con título no llega a ser un trabajo.
      if (format === "csv") assertCsvHeader(decodeText(head));
    }
    // Desde aquí el temporal es del trabajo (lo borra al terminar).
    const job = await createImportJob(user.id, temp, received, isPrivate, fileName.replace(/\.(pizarro\.zip|zip|json|csv|tsv|txt)$/i, "").trim() || undefined, format);
    temp = null;
    logEvent({
      category: "api", action: "projects.importQueued", label: { k: "Importación de un proyecto en cola ({size})", p: { size: logSize(received) } },
      userId: user.id, userName: user.name, path: "/api/projects/import", ip, durationMs: performance.now() - start, details: { jobId: job.id, bytes: received, isPrivate, format },
    });
    return Response.json({ ok: true, jobId: job.id }, { status: 202, headers: { "Cache-Control": "private, no-store" } });
  } catch (rawErr) {
    const err = rawErr instanceof UploadTooSlowError ? new AppError(UPLOAD_TOO_SLOW_MESSAGE, 408) : rawErr;
    const status = err instanceof AppError ? err.status : 500;
    const known = err instanceof AppError ? err : err instanceof ZipReadError ? new ArchiveError("El archivo está dañado.", zipDetail(err.message)) : null;
    logEvent({
      level: known ? "warn" : "error", category: "api", action: "projects.importFailed",
      label: { k: "Fallo al importar un proyecto: {error}", p: { error: logError(err) } },
      userId: user?.id ?? null, userName: user?.name ?? null, path: "/api/projects/import", ip, durationMs: performance.now() - start, details: { status },
    });
    if (known) {
      const headers = known.code === "upload_busy" ? { "Retry-After": "5" } : undefined;
      const message = known instanceof ArchiveError ? known.text(t) : t(known.message);
      return Response.json({ error: message, ...(known.code ? { code: known.code } : {}) }, { status: known.status, headers });
    }
    console.error("[project import]", err);
    return Response.json({ error: t("No se pudo importar el proyecto.") }, { status: 500 });
  } finally {
    if (temp) await rm(temp, { force: true }).catch(() => {});
    release?.();
  }
}
