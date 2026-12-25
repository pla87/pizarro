BEGIN;

-- De qué adjunto de una tarea es cada copia guardada con la release: la nota sigue enseñando la imagen cuando se borra la tarea.
-- Columna nueva y nula: la versión anterior la ignora, y las copias de antes se quedan como están.
ALTER TABLE "ReleaseAttachment" ADD COLUMN "sourceId" TEXT;
CREATE INDEX "ReleaseAttachment_sourceId_idx" ON "ReleaseAttachment"("sourceId");

COMMIT;
