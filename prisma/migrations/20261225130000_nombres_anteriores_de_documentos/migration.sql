BEGIN;

-- Nombres que tuvo un documento antes de renombrarlo: los enlaces de otros documentos que lo citan por uno de ellos siguen llevando a él.
-- Columna nueva y vacía: la versión anterior la ignora.
ALTER TABLE "ProjectDocument" ADD COLUMN "previousNames" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

COMMIT;
