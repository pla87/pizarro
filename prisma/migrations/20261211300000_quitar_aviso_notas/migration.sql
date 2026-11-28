BEGIN;

-- Contraer: la v1.79.0 dejó de leer y escribir User.noteMentionEmail (las menciones en notas siguen la casilla de
-- menciones, notifyEmail).
ALTER TABLE "User" DROP COLUMN "noteMentionEmail";

COMMIT;
