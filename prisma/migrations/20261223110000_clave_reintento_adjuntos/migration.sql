BEGIN;

-- Clave de reintento de las subidas a una tarea: si la respuesta se perdió y el navegador reenvía la captura, no se crea
-- otro adjunto. Columna nueva y nula: la versión anterior la ignora.
ALTER TABLE "TaskAttachment" ADD COLUMN "clientRequestId" TEXT;

CREATE UNIQUE INDEX "TaskAttachment_clientRequestId_key" ON "TaskAttachment"("clientRequestId");

COMMIT;
