import "server-only";
import { stat } from "node:fs/promises";
import { cacheEpoch, cachedFileStat, cachedMeta, dropMeta, storeFileStat, storeMeta, type AttachmentMeta, type Variant } from "./attachment-cache";
import { db } from "./db";
import { attachmentPath } from "./uploads";

/** Metadatos del adjunto (null si no existe), con la caché de 5 s de attachment-cache.ts. */
export async function getAttachmentMeta(id: string): Promise<AttachmentMeta | null> {
  const hit = cachedMeta(id);
  if (hit) return hit;
  const readAt = cacheEpoch();
  const row = await db.taskAttachment.findUnique({
    where: { id },
    select: { id: true, taskId: true, originalName: true, mimeType: true, isImage: true, task: { select: { projectId: true } } },
  });
  if (!row) {
    dropMeta(id);
    return null;
  }
  const meta: AttachmentMeta = { id: row.id, taskId: row.taskId, projectId: row.task.projectId, isImage: row.isImage, originalName: row.originalName, mimeType: row.mimeType };
  storeMeta(meta, readAt);
  return meta;
}

/**
 * Copias guardadas con las releases de una imagen que ya no está (se borró la tarea o el adjunto): la nota de la release la
 * sigue enlazando por el id de antes. Quien llama comprueba el acceso al proyecto de la release.
 */
export const releaseCopiesOf = (id: string): Promise<{ id: string; projectId: string; fileName: string }[]> =>
  db.releaseAttachment
    .findMany({ where: { sourceId: id, isImage: true }, orderBy: { createdAt: "desc" }, take: 20, select: { id: true, fileName: true, release: { select: { projectId: true } } } })
    .then((rows) => rows.map((r) => ({ id: r.id, projectId: r.release.projectId, fileName: r.fileName })));

/** Tamaño y fecha del fichero de una variante. `fresh` lo lee del disco (para servir el cuerpo); si no, puede venir de la caché. Lanza si no existe. */
export async function attachmentFileStat(meta: AttachmentMeta, variant: Variant, fresh: boolean): Promise<{ size: number; mtimeMs: number }> {
  const cached = fresh ? undefined : cachedFileStat(meta.id, variant);
  if (cached) return cached;
  const st = await stat(attachmentPath(meta.id, variant));
  const value = { size: st.size, mtimeMs: st.mtimeMs };
  storeFileStat(meta, variant, value);
  return value;
}
