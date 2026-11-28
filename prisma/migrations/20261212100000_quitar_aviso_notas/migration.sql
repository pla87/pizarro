-- Contraer: la columna User.noteMentionEmail (v1.77) salió del esquema en la v1.80 y ya nada la lee ni la escribe.
BEGIN;
ALTER TABLE "User" DROP COLUMN IF EXISTS "noteMentionEmail";
COMMIT;
