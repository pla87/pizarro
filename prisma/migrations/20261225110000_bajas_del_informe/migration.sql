BEGIN;

-- Informe semanal: las direcciones que se dieron de baja antes que la última (`unsubscribedEmail` solo guardaba esa, y a quien se
-- había dado de baja antes se le podía volver a enviar). Columna nueva y vacía: la versión anterior la ignora.
ALTER TABLE "ReportSchedule" ADD COLUMN "earlierUnsubscribed" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

COMMIT;
