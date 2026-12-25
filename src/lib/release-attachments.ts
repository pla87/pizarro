import "server-only";
import { readFile, stat } from "node:fs/promises";
import { z } from "zod";
import { Prisma } from "../generated/prisma/client";
import { db } from "./db";
import { logError, logEvent } from "./log";
import { attachmentFileNames } from "./release";
import { attachmentPath, compactImage, copyReleaseAttachmentFile, releaseAttachmentFileSize, removeReleaseAttachmentFiles, saveReleaseAttachmentFile } from "./uploads";

/** Trabajo de copiar los adjuntos de las tareas de una release al histórico; se guarda en `Release.attachmentsPending`. */
const pendingJobSchema = z.object({
  items: z.array(z.object({ taskId: z.string(), code: z.string() })),
  /** Tareas que entraron en la release (solo de esas se copian adjuntos). */
  allowed: z.array(z.string()),
  projectId: z.string(),
  userId: z.string(),
  userName: z.string(),
});
export type PendingJob = z.infer<typeof pendingJobSchema>;

// Una release no se copia dos veces a la vez en este proceso (el despliegue y la reanudación del arranque).
const running = ((globalThis as unknown as { __pzReleaseCopies?: Set<string> }).__pzReleaseCopies ??= new Set<string>());

/**
 * Copia los adjuntos y, al terminar (bien o con errores por adjunto, que se registran), limpia el trabajo pendiente.
 * Si el proceso muere a mitad, el pendiente queda en la BD y `resumePendingReleaseAttachments` lo retoma.
 * Es idempotente: se omiten los adjuntos cuya copia (mismo nombre) ya existe en la release.
 */
async function saveReleaseAttachments(releaseId: string, job: PendingJob): Promise<void> {
  if (running.has(releaseId)) return;
  running.add(releaseId);
  try {
    await copyAttachments(releaseId, job);
    // updateMany: no falla si la release se borró mientras tanto.
    await db.release.updateMany({ where: { id: releaseId }, data: { attachmentsPending: Prisma.DbNull } });
  } finally {
    running.delete(releaseId);
  }
}

async function copyAttachments(releaseId: string, { items, allowed, projectId, userId, userName }: PendingJob) {
  const allowedSet = new Set(allowed);
  const valid = items.filter((i) => allowedSet.has(i.taskId));
  if (new Set(valid.map((i) => i.taskId)).size !== valid.length || new Set(valid.map((i) => i.code)).size !== valid.length) return;
  const tasks = await db.task.findMany({
    where: { id: { in: valid.map((i) => i.taskId) } },
    select: { id: true, attachments: { orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: { id: true, originalName: true, isImage: true } } },
  });
  const byId = new Map(tasks.map((t) => [t.id, t.attachments]));
  const saved: string[] = [];
  // La release ya no está (deshecha o borrada antes de empezar): no hay nada que copiar.
  const releaseGone = async () => !(await db.release.count({ where: { id: releaseId } }));
  if (await releaseGone()) return;
  // Reanudación: lo ya copiado (por nombre) se omite y las posiciones siguen a las existentes.
  // Una fila sin fichero (el proceso murió entre crearla y escribirlo) se retira para volver a copiarla.
  const rows = await db.releaseAttachment.findMany({ where: { releaseId }, select: { id: true, fileName: true, position: true } });
  const orphan = (await Promise.all(rows.map(async (r) => ((await releaseAttachmentFileSize(r.id)) === null ? r.id : null)))).filter((x): x is string => !!x);
  if (orphan.length) await db.releaseAttachment.deleteMany({ where: { id: { in: orphan } } });
  const existing = rows.filter((r) => !orphan.includes(r.id));
  const done = new Set(existing.map((a) => a.fileName));
  let position = existing.reduce((max, a) => Math.max(max, a.position + 1), 0);
  outer: for (const item of valid) {
    // Tarea o adjuntos borrados mientras tanto: simplemente no hay nada que copiar de ellos.
    const attachments = byId.get(item.taskId) ?? [];
    const names = attachmentFileNames(item.code, attachments);
    for (const [i, att] of attachments.entries()) {
      if (done.has(names[i]!)) continue;
      let rowId: string | null = null;
      try {
        // Las imágenes se compactan (son pequeñas: 1280 px como mucho); el resto, hasta el tope de un archivo (cientos de
        // MB), se copia tal cual sin pasar por la memoria.
        const source = attachmentPath(att.id, att.isImage ? "full" : "file");
        const data = att.isImage ? await compactImage(await readFile(source)) : null;
        const size = data ? data.length : (await stat(source)).size;
        const row = await createIfStillPending(releaseId, { fileName: names[i]!, size, isImage: att.isImage, position: position++, sourceId: att.id });
        // «Borrar adjuntos» (quita el pendiente) o release borrada mientras se copiaba: no se copia nada más.
        if (!row) break outer;
        rowId = row.id;
        if (data) await saveReleaseAttachmentFile(row.id, data, "webp");
        else await copyReleaseAttachmentFile(row.id, source);
        saved.push(row.id);
      } catch (err) {
        // Otro proceso (el contenedor anterior durante un despliegue) ya la copió: misma release y nombre.
        if (!rowId && err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") continue;
        if (rowId) await db.releaseAttachment.delete({ where: { id: rowId } }).catch(() => {});
        // La release se ha borrado o deshecho a mitad: se para aquí, sin un error por cada adjunto restante.
        if (await releaseGone()) break outer;
        // Fichero ausente o ilegible (p. ej. el adjunto se borró mientras tanto): se omite; si ya había fila, se ha retirado para no dejarla sin fichero.
        logEvent({
          level: "error", category: "system", action: "releases.saveAttachments",
          label: { k: "Adjunto omitido en la release: «{name}» ({error})", p: { name: names[i] ?? att.originalName, error: logError(err) } },
          userId, userName, projectId, details: { releaseId, attachmentId: att.id },
        });
      }
    }
  }
  // Se guardan después de responder: si mientras tanto se ha borrado o deshecho la release, sus filas ya no
  // están y los ficheros recién escritos sobran.
  if (saved.length) {
    const alive = new Set((await db.releaseAttachment.findMany({ where: { id: { in: saved } }, select: { id: true } })).map((a) => a.id));
    const gone = saved.filter((id) => !alive.has(id));
    if (gone.length) await removeReleaseAttachmentFiles(gone);
  }
}

/**
 * Crea la fila de un adjunto copiado solo si la copia sigue pendiente (`attachmentsPending`), con la release bloqueada:
 * «Borrar adjuntos» quita el pendiente y borra las filas en una transacción que también la bloquea, así que una fila
 * nunca se cuela después del borrado (antes, los adjuntos que se estaban copiando volvían a aparecer). null: ya no hay
 * que copiar (pendiente quitado o release borrada).
 */
function createIfStillPending(releaseId: string, data: { fileName: string; size: number; isImage: boolean; position: number; sourceId: string }) {
  return db.$transaction(async (tx) => {
    const live = await tx.$queryRaw<{ id: string }[]>`
      SELECT "id" FROM "Release" WHERE "id" = ${releaseId} AND "attachmentsPending" IS NOT NULL FOR UPDATE`;
    if (!live.length) return null;
    return tx.releaseAttachment.create({ data: { releaseId, ...data }, select: { id: true } });
  });
}

/** Lanza la copia registrando en el log cualquier fallo global (nunca lanza). */
export function runReleaseAttachmentsJob(releaseId: string, job: PendingJob): Promise<void> {
  return saveReleaseAttachments(releaseId, job).catch((err) =>
    logEvent({
      level: "error", category: "system", action: "releases.saveAttachments",
      label: { k: "No se pudieron guardar los adjuntos de la release: {error}", p: { error: logError(err) } },
      userId: job.userId, userName: job.userName, projectId: job.projectId, details: { releaseId },
    }),
  );
}

/**
 * Al arrancar: retoma las copias de adjuntos que quedaron a medias (reinicio del servidor durante el despliegue).
 * Devuelve cuántas releases ha retomado. Un pendiente ilegible se descarta con un aviso en el log.
 */
export async function resumePendingReleaseAttachments(): Promise<number> {
  const pending = await db.release.findMany({ where: { NOT: { attachmentsPending: { equals: Prisma.DbNull } } }, select: { id: true, attachmentsPending: true } });
  let resumed = 0;
  for (const r of pending) {
    const parsed = pendingJobSchema.safeParse(r.attachmentsPending);
    if (!parsed.success) {
      logEvent({ level: "warn", category: "system", action: "releases.resumeAttachments", label: { k: "Trabajo pendiente de adjuntos de release ilegible: se descarta" }, details: { releaseId: r.id } });
      await db.release.updateMany({ where: { id: r.id }, data: { attachmentsPending: Prisma.DbNull } });
      continue;
    }
    await runReleaseAttachmentsJob(r.id, parsed.data);
    resumed++;
    logEvent({ category: "system", action: "releases.resumeAttachments", label: { k: "Copia de adjuntos de release retomada tras el reinicio" }, projectId: parsed.data.projectId, details: { releaseId: r.id } });
  }
  return resumed;
}
