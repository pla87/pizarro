BEGIN;

-- Clave de reintento de «Guardar en Documentación» del plan para IA: si el envío se repite porque la conexión se cortó
-- antes de la respuesta, no se guarda otra versión. Columna nueva y nula: la versión anterior la ignora. (Importar tareas
-- usa la de "Task", que ya existe.)
ALTER TABLE "ProjectDocument" ADD COLUMN "clientRequestId" TEXT;

CREATE UNIQUE INDEX "ProjectDocument_clientRequestId_key" ON "ProjectDocument"("clientRequestId");

COMMIT;
