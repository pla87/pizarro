-- Rechazar una petición de acceso ya no la borra: la conserva con la fecha del rechazo (`rejectedAt`) para no volver a
-- avisar si la misma persona pide otra vez en menos de 24 h. Solo se añade una columna nullable (expandir y contraer).
BEGIN;

ALTER TABLE "ProjectAccessRequest" ADD COLUMN "rejectedAt" TIMESTAMP(3);

COMMIT;
