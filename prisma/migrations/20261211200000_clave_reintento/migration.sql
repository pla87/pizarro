BEGIN;

-- Clave de reintento que genera el navegador al crear una tarea o un comentario: si el envío se repite porque la
-- conexión se cortó antes de la respuesta, no se crea otra fila. Columnas nuevas y nulas: la versión anterior las ignora.
ALTER TABLE "Task" ADD COLUMN "clientRequestId" TEXT;
ALTER TABLE "TaskComment" ADD COLUMN "clientRequestId" TEXT;

CREATE UNIQUE INDEX "Task_clientRequestId_key" ON "Task"("clientRequestId");
CREATE UNIQUE INDEX "TaskComment_clientRequestId_key" ON "TaskComment"("clientRequestId");

COMMIT;
