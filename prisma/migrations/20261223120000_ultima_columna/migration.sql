BEGIN;

-- Columna en la que cada persona creó su última tarea en cada proyecto: con ella se abre «Compartir → Pizarro». Columna
-- nueva y nula, sin clave ajena: quien la lee comprueba que siga en el proyecto. La versión anterior la ignora.
ALTER TABLE "ProjectVisit" ADD COLUMN "lastColumnId" TEXT;

COMMIT;
