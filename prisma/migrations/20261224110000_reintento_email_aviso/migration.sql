BEGIN;

-- Cuándo se reintenta el email de un aviso que falló por algo pasajero. Columna nueva y nula: la versión anterior la ignora
-- (y sigue reintentando en memoria).
ALTER TABLE "Notification" ADD COLUMN "emailRetryAt" TIMESTAMP(3);
CREATE INDEX "Notification_emailRetryAt_idx" ON "Notification"("emailRetryAt");

COMMIT;
