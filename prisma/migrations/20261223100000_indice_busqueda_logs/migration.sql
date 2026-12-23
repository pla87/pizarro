-- «Buscar» en Admin > Logs con índice (logWhere en src/lib/log-query.ts: ILIKE '%…%' en el evento, el mensaje en los dos
-- idiomas y la ruta). Con 200.000 registros, un término poco frecuente recorría la tabla entera dos veces, la lista y el
-- recuento por nivel: de unos 150 ms cada una a 2 ms. Un solo índice GIN con las cuatro columnas: la condición es un OR, y
-- el planificador lo recorre una vez por columna (si faltara una, no usaría ninguna). Un término frecuente sigue yendo
-- por la fecha, que ya era inmediato. Coste medido: 0,07 ms más por registro y algo más de la mitad de lo que ocupa la tabla.
--
-- Como en 20261213100000_indice_busqueda_archivadas: si pg_trgm no está y no se puede crear (un PostgreSQL sin contrib), la
-- migración no falla: avisa y sigue sin índice, y la búsqueda funciona como antes.
BEGIN;

DO $$
BEGIN
  BEGIN
    CREATE EXTENSION IF NOT EXISTS pg_trgm;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'Pizarro: no se pudo crear la extensión pg_trgm (%): la búsqueda en Logs funciona sin índice.', SQLERRM;
  END;
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_trgm') THEN
    BEGIN
      CREATE INDEX IF NOT EXISTS "AppLog_search_idx" ON "AppLog" USING gin ("action" gin_trgm_ops, "message" gin_trgm_ops, "messageEn" gin_trgm_ops, "path" gin_trgm_ops);
    EXCEPTION WHEN OTHERS THEN
      RAISE WARNING 'Pizarro: no se pudo crear el índice de búsqueda de Logs (%): la búsqueda funciona sin él.', SQLERRM;
    END;
  END IF;
END
$$;

COMMIT;
