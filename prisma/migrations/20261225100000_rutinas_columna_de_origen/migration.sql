BEGIN;

-- «Rutinas»: una tarea que ya estaba en la columna cuando se le puso el rol no quedaba apuntada como rutina, y al terminarla la
-- siguiente nacía en la primera columna del tablero en vez de en la de rutinas (o en su destino). Ahora también cuenta al
-- salir de una columna de rutinas. Solo cambia la función del disparador: ni columnas ni datos, y vale con la versión anterior.
CREATE OR REPLACE FUNCTION "task_routine_origin"() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'INSERT' OR NEW."columnId" IS DISTINCT FROM OLD."columnId" THEN
    IF EXISTS (SELECT 1 FROM "Column" WHERE "id" = NEW."columnId" AND "role" = 'ROUTINES') THEN
      NEW."routineColumnId" := NEW."columnId";
    ELSIF TG_OP = 'UPDATE' AND EXISTS (SELECT 1 FROM "Column" WHERE "id" = OLD."columnId" AND "role" = 'ROUTINES') THEN
      NEW."routineColumnId" := OLD."columnId";
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

COMMIT;
