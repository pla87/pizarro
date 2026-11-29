-- Búsqueda en Archivadas con índice (archivedMatchIds en src/actions/tasks.ts). La consulta compara
-- translate(lower("title"), ACCENTED, UNACCENTED) con un patrón LIKE '%…%' ya plegado (foldedContains): minúsculas y sin
-- tildes. Un índice trigram (pg_trgm, GIN) sobre esa misma expresión, solo de las archivadas, evita plegar el título de
-- todas las archivadas del proyecto (con 20.000, de 98 ms a menos de 1 ms con un término selectivo).
--
-- La expresión es translate(lower(…)) con las letras escritas tal cual (las de src/lib/search-accents.ts;
-- tests/search-accents.test.ts comprueba que coinciden), no search_fold(): esa es plpgsql con COST 1000 y el planificador
-- la evitaría aquí. La consulta usa exactamente esta expresión para que el índice sirva.
--
-- Como en 20261127103000_indice_busqueda_releases: si pg_trgm no está y no se puede crear (un PostgreSQL sin contrib), la
-- migración no falla: avisa y sigue sin índice, y la búsqueda funciona como antes.
BEGIN;

DO $$
BEGIN
  BEGIN
    CREATE EXTENSION IF NOT EXISTS pg_trgm;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'Pizarro: no se pudo crear la extensión pg_trgm (%): la búsqueda en Archivadas funciona sin índice.', SQLERRM;
  END;
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_trgm') THEN
    BEGIN
      CREATE INDEX IF NOT EXISTS "Task_title_fold_idx" ON "Task" USING gin ((translate(lower("title"), 'áàäâãéèëêíìïîóòöôõúùüûñçÁÀÄÂÃÉÈËÊÍÌÏÎÓÒÖÔÕÚÙÜÛÑÇ', 'aaaaaeeeeiiiiooooouuuuncaaaaaeeeeiiiiooooouuuunc')) gin_trgm_ops) WHERE "archivedAt" IS NOT NULL;
    EXCEPTION WHEN OTHERS THEN
      RAISE WARNING 'Pizarro: no se pudo crear el índice de búsqueda de archivadas (%): la búsqueda funciona sin él.', SQLERRM;
    END;
  END IF;
END
$$;

COMMIT;
