import "server-only";
import { Prisma } from "@/generated/prisma/client";
import { needOwnRefresh } from "./action-context";
import { columnsLockName } from "./advisory-locks";
import { db } from "./db";
import { blockNeedsRebalance, needsRebalance, positionBetween, POSITION_STEP, spreadPositions } from "./positions";

type Client = Pick<Prisma.TransactionClient, "$executeRaw">;
type Tx = Prisma.TransactionClient;

// --- Posiciones únicas por columna ----------------------------------------------------------
// Dos tarjetas de una misma columna nunca deben tener la misma posición: con un empate, el orden
// entre ellas dependería de cómo devuelva las filas PostgreSQL y podría cambiar tras cualquier
// refresco (las tarjetas «se reordenan solas» al tocar otra columna). Todas las acciones que dan
// posición a una tarea lo hacen dentro de una transacción con la columna bloqueada (lockColumns),
// contando TODAS las tareas de la columna: también las fijas y las archivadas, que conservan su
// columna y su posición y pueden volver (recuperar, deshacer).

/** Orden de las tareas en el servidor: el mismo que compareTaskOrder en el cliente. */
export const TASK_ORDER = [{ position: "asc" }, { id: "asc" }] satisfies Prisma.TaskOrderByWithRelationInput[];

/** Orden de las columnas de un proyecto: por posición y, si dos empatan, por id (un orden fijo entre refrescos). */
export const COLUMN_ORDER = [{ position: "asc" }, { id: "asc" }] satisfies Prisma.ColumnOrderByWithRelationInput[];

/**
 * Bloquea la ordenación de esas columnas hasta el final de la transacción: dos acciones a la vez
 * (dos personas soltando en el mismo hueco, dos altas seguidas) no pueden calcular la misma posición.
 * Siempre en el mismo orden, para no bloquearse entre sí.
 */
export async function lockColumns(tx: Tx, columnIds: string[]): Promise<void> {
  for (const id of [...new Set(columnIds)].sort()) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`task-position:${id}`}, 0))`;
  }
}

/**
 * Bloquea las filas de esas tareas hasta el final de la transacción, en orden de id (como el despliegue de una
 * release). Un UPDATE … WHERE id IN (…) las bloquea en el orden en que las recorre, que puede ser cualquiera: dos
 * acciones en bloque sobre las mismas tareas se interbloquearían (40P01) en vez de esperar una a la otra.
 * FOR NO KEY UPDATE (como lockTaskRow en tasks.ts): basta para lo que hacen (no cambian el id) y no frena las altas
 * que solo apuntan a la tarea (comentarios, adjuntos, historial), que toman FOR KEY SHARE.
 */
export async function lockTaskRows(tx: Tx, ids: string[]): Promise<void> {
  if (ids.length) await tx.$queryRaw`SELECT "id" FROM "Task" WHERE "id" = ANY(${ids}::text[]) ORDER BY "id" FOR NO KEY UPDATE`;
}

/**
 * Bloquea, en orden de id y como lockTaskRows, todas las filas de la columna (también las archivadas). Antes de un UPDATE
 * que toca toda la columna (renumerarla, vaciarla): su plan las bloquearía en otro orden y se cruzaría (40P01) con una
 * acción en bloque que aún está tomando las suyas.
 */
export async function lockColumnTaskRows(tx: Tx, columnId: string, { activeOnly = false }: { activeOnly?: boolean } = {}): Promise<void> {
  const active = activeOnly ? Prisma.sql`AND "archivedAt" IS NULL` : Prisma.empty;
  await tx.$queryRaw`SELECT "id" FROM "Task" WHERE "columnId" = ${columnId} ${active} ORDER BY "id" FOR NO KEY UPDATE`;
}

/**
 * Como lockTaskRows, pero antes de BORRAR esas tareas: FOR UPDATE, el bloqueo que necesita el DELETE. Con FOR NO KEY
 * UPDATE, una alta que apunta a la tarea (comentario, adjunto, historial: FOR KEY SHARE) podría colarse entre el
 * bloqueo y el DELETE, que tendría que subir el bloqueo fila a fila en el orden en que las recorre (y volver a
 * cruzarse con otra transacción, 40P01). También las que dependen de ellas («bloqueada por», la siguiente de una serie):
 * el DELETE les quita el enlace, y sin tenerlas ya se cruzaba con quien las movía en bloque.
 */
export async function lockTaskRowsForDelete(tx: Tx, ids: string[]): Promise<void> {
  if (ids.length) await tx.$queryRaw`SELECT "id" FROM "Task" WHERE "id" = ANY(${ids}::text[]) OR "blockedById" = ANY(${ids}::text[]) OR "recurrenceFromId" = ANY(${ids}::text[]) ORDER BY "id" FOR UPDATE`;
}

/** Última posición de la columna (todas sus tareas, salvo `exclude`), o null si no hay ninguna. */
export async function lastPositionIn(tx: Tx, columnId: string, exclude?: string): Promise<number | null> {
  const last = await tx.task.findFirst({
    where: { columnId, ...(exclude ? { id: { not: exclude } } : {}) },
    orderBy: { position: "desc" },
    select: { position: true },
  });
  return last?.position ?? null;
}

/**
 * Renumera las tareas activas de la columna (1024, 2048…) conservando el orden; deshace también cualquier empate. Las
 * archivadas no se tocan (Ronda 80): podían ser miles y su posición no se usa (al recuperarlas van al final, y los
 * huecos de placeInColumn solo miran las activas); antes las renumeraba todas y bloqueaba sus filas.
 */
async function rebalanceColumn(tx: Tx, columnId: string): Promise<void> {
  // Cambia posiciones de otras tarjetas que el resultado de la acción no incluye.
  needOwnRefresh();
  await lockColumnTaskRows(tx, columnId, { activeOnly: true });
  await tx.$executeRaw`
    UPDATE "Task" AS t SET "position" = r.rn * ${POSITION_STEP}::float8, "updatedAt" = ${new Date()}
    FROM (SELECT "id", ROW_NUMBER() OVER (ORDER BY "position", "id") AS rn FROM "Task" WHERE "columnId" = ${columnId} AND "archivedAt" IS NULL) AS r
    WHERE t."id" = r."id" AND t."position" IS DISTINCT FROM r.rn * ${POSITION_STEP}::float8`;
}

/**
 * Posición para dejar una tarea en `columnId` entre las vecinas `prevId` y `nextId` (por id, como las ve
 * el cliente), sin coincidir con ninguna otra tarea de la columna. Si el cliente no ve alguna tarea que
 * está entre ellas (fijas, archivadas, recién creadas por otra persona), queda justo detrás de `prevId`
 * (o justo delante de `nextId` si no hay anterior). Una vecina que ya no está en la columna, o ninguna
 * vecina, la deja al final. Renumera la columna si no queda hueco. Llamar con la columna bloqueada.
 * `exclude`: la propia tarea que se mueve (su posición actual no cuenta).
 */
export async function placeInColumn(
  tx: Tx,
  columnId: string,
  prevId: string | null,
  nextId: string | null,
  exclude?: string,
): Promise<{ position: number; rebalanced: boolean; stale: boolean }> {
  let rebalanced = false;
  for (;;) {
    const ids = [prevId, nextId].filter((x): x is string => !!x && x !== exclude);
    const rows = ids.length ? await tx.task.findMany({ where: { id: { in: ids }, columnId }, select: { id: true, position: true } }) : [];
    const prev = prevId ? rows.find((r) => r.id === prevId)?.position : null;
    const next = nextId ? rows.find((r) => r.id === nextId)?.position : null;
    // undefined = la vecina indicada ya no está en esa columna (otro usuario la movió): al final.
    const stale = prev === undefined || next === undefined;
    if (stale || (prev == null && next == null)) {
      return { position: positionBetween(await lastPositionIn(tx, columnId, exclude), null), rebalanced, stale };
    }
    const skip = (id: string) => ({ notIn: [id, ...(exclude ? [exclude] : [])] });
    let lo: number | null;
    let hi: number | null;
    // Una tarea con la misma posición que la vecina (un empate de antes) cuenta como «pegada»: obliga a renumerar.
    if (prev != null) {
      // Justo detrás de la anterior: la siguiente REAL de la columna (puede no ser `nextId`).
      lo = prev;
      hi = (await tx.task.findFirst({ where: { columnId, archivedAt: null, id: skip(prevId!), position: { gte: prev } }, orderBy: { position: "asc" }, select: { position: true } }))?.position ?? null;
    } else {
      hi = next!;
      lo = (await tx.task.findFirst({ where: { columnId, archivedAt: null, id: skip(nextId!), position: { lte: next! } }, orderBy: { position: "desc" }, select: { position: true } }))?.position ?? null;
    }
    // Tras renumerar siempre hay hueco (múltiplos de POSITION_STEP): como mucho una vuelta más.
    if (!needsRebalance(lo, hi) || rebalanced) return { position: positionBetween(lo, hi), rebalanced, stale: false };
    await rebalanceColumn(tx, columnId);
    rebalanced = true;
  }
}

/**
 * Como placeInColumn, para un bloque de `count` tareas seguidas (arrastrar una selección): posiciones en orden entre las
 * vecinas `prevId` y `nextId`, sin coincidir con ninguna otra tarea de la columna. `exclude`: las tareas que se mueven
 * (las que ya estaban en la columna no cuentan como vecinas ni ocupan hueco). Las mismas reglas que placeInColumn: si el
 * cliente no ve alguna tarea entre las vecinas, el bloque va justo detrás de `prevId`; una vecina que ya no está en la
 * columna, o ninguna, lo deja al final; sin hueco, se renumera la columna. Llamar con la columna bloqueada.
 */
export async function placeBlockInColumn(
  tx: Tx,
  columnId: string,
  prevId: string | null,
  nextId: string | null,
  exclude: readonly string[],
  count: number,
): Promise<{ positions: number[]; rebalanced: boolean; stale: boolean }> {
  const moving = new Set(exclude);
  if (prevId && moving.has(prevId)) prevId = null;
  if (nextId && moving.has(nextId)) nextId = null;
  const others = { notIn: [...moving] };
  let rebalanced = false;
  for (;;) {
    const ids = [prevId, nextId].filter((x): x is string => !!x);
    const rows = ids.length ? await tx.task.findMany({ where: { id: { in: ids }, columnId }, select: { id: true, position: true } }) : [];
    const prev = prevId ? rows.find((r) => r.id === prevId)?.position : null;
    const next = nextId ? rows.find((r) => r.id === nextId)?.position : null;
    const stale = prev === undefined || next === undefined;
    if (stale || (prev == null && next == null)) {
      const last = await tx.task.findFirst({ where: { columnId, id: others }, orderBy: { position: "desc" }, select: { position: true } });
      return { positions: spreadPositions(last?.position ?? null, null, count), rebalanced, stale };
    }
    let lo: number | null;
    let hi: number | null;
    if (prev != null) {
      lo = prev;
      hi = (await tx.task.findFirst({ where: { columnId, archivedAt: null, id: { notIn: [prevId!, ...moving] }, position: { gte: prev } }, orderBy: { position: "asc" }, select: { position: true } }))?.position ?? null;
    } else {
      hi = next!;
      lo = (await tx.task.findFirst({ where: { columnId, archivedAt: null, id: { notIn: [nextId!, ...moving] }, position: { lte: next! } }, orderBy: { position: "desc" }, select: { position: true } }))?.position ?? null;
    }
    if (!blockNeedsRebalance(lo, hi, count) || rebalanced) return { positions: spreadPositions(lo, hi, count), rebalanced, stale: false };
    await rebalanceColumn(tx, columnId);
    rebalanced = true;
  }
}

/**
 * Después de restaurar posiciones guardadas (deshacer, rehacer), otra tarjeta puede haber ocupado
 * entretanto la posición de alguna: esa tarea pasa justo delante de la que la ocupa (estaba allí antes).
 * Así deshacer tampoco deja empates. Solo entre activas: la posición de una archivada no se usa (ver rebalanceColumn).
 */
export async function resolvePositionTies(taskIds: string[]): Promise<void> {
  const ids = [...new Set(taskIds)];
  if (!ids.length) return;
  await db.$transaction(async (tx) => {
    const columns = await tx.task.findMany({ where: { id: { in: ids } }, select: { columnId: true } });
    await lockColumns(tx, columns.map((c) => c.columnId));
    // Una sola consulta para las que de verdad empatan con otra tarea de su columna (lo normal es ninguna):
    // solo esas se recorren, en el orden del tablero.
    const tied = await tx.$queryRaw<{ id: string }[]>`
      SELECT t."id" FROM "Task" AS t
      WHERE t."id" = ANY(${ids}::text[]) AND t."archivedAt" IS NULL
        AND EXISTS (SELECT 1 FROM "Task" AS o WHERE o."columnId" = t."columnId" AND o."archivedAt" IS NULL AND o."position" = t."position" AND o."id" <> t."id")
      ORDER BY t."position", t."id"`;
    for (const { id } of tied) {
      // Se relee cada una: una renumeración anterior puede haberla movido.
      const r = await tx.task.findUniqueOrThrow({ where: { id }, select: { id: true, columnId: true, position: true } });
      const clash = await tx.task.count({ where: { columnId: r.columnId, archivedAt: null, position: r.position, id: { not: r.id } } });
      if (!clash) continue;
      const lo = (await tx.task.findFirst({ where: { columnId: r.columnId, archivedAt: null, position: { lt: r.position } }, orderBy: { position: "desc" }, select: { position: true } }))?.position ?? null;
      if (needsRebalance(lo, r.position)) {
        // Sin hueco: se renumera la columna entera (el desempate por id deja un orden fijo).
        await rebalanceColumn(tx, r.columnId);
        continue;
      }
      await tx.task.update({ where: { id: r.id }, data: { position: positionBetween(lo, r.position) }, select: { id: true } });
    }
  });
}

/**
 * Lleva varias tareas a `columnId`, cada una con su posición, en una sola sentencia (antes era un UPDATE
 * por tarea: hasta 500 idas y vueltas en un despliegue). Equivale a `task.update({ columnId, position })`
 * por fila, `updatedAt` incluido; con `clearEvergreen` también quita la marca de fija.
 * Como con los update sueltos dentro de una transacción, si alguna tarea ya no existe no se mueve ninguna y
 * se lanza P2025 (runAction lo traduce a «Los datos han cambiado mientras tanto»).
 */
export async function setTaskColumnPositions(
  moves: { id: string; position: number }[],
  columnId: string,
  opts: { clearEvergreen?: boolean; client?: Client } = {},
): Promise<void> {
  if (!moves.length) return;
  const client = opts.client ?? db;
  const ids = moves.map((m) => m.id);
  const evergreen = opts.clearEvergreen ? Prisma.sql`, "evergreen" = false, "evergreenEvery" = 1` : Prisma.empty;
  let count: number;
  try {
    count = await client.$executeRaw`
      UPDATE "Task" AS t
      SET "columnId" = ${columnId}, "position" = m."position", "updatedAt" = ${new Date()}${evergreen}
      FROM unnest(${ids}::text[], ${moves.map((m) => m.position)}::float8[]) AS m("id", "position")
      WHERE t."id" = m."id" AND (SELECT count(*) FROM "Task" WHERE "id" = ANY(${ids}::text[])) = ${new Set(ids).size}`;
  } catch (err) {
    // La columna ha desaparecido a la vez: el mismo error que daría task.update (clave foránea, P2003).
    if (isForeignKeyViolation(err)) throw knownError("P2003", "Foreign key constraint violated on Task.columnId");
    throw err;
  }
  if (count !== new Set(ids).size) throw knownError("P2025", "Some tasks to move no longer exist");
}

function knownError(code: string, message: string) {
  return new Prisma.PrismaClientKnownRequestError(message, { code, clientVersion: Prisma.prismaVersion.client });
}

function isForeignKeyViolation(err: unknown): boolean {
  if (!(err instanceof Prisma.PrismaClientKnownRequestError)) return false;
  if (err.code === "P2003") return true;
  const meta = err.meta as { code?: string; driverAdapterError?: { cause?: { kind?: string; originalCode?: string } } } | undefined;
  return meta?.code === "23503" || meta?.driverAdapterError?.cause?.originalCode === "23503" || meta?.driverAdapterError?.cause?.kind === "ForeignKeyConstraintViolation";
}

/**
 * Después de devolver columnas a una posición guardada (deshacer un borrado o un movimiento), otra columna creada
 * entretanto puede ocupar la misma: si hay algún empate en el proyecto, se renumeran todas sus columnas. En un empate
 * va antes la que vuelve (`returning`; estaba allí antes) y, entre las demás, decide el id. Con el candado de las
 * columnas del proyecto, el de crear y borrar columnas.
 */
export async function resolveColumnPositionTies(projectId: string, returning: string[]): Promise<void> {
  if (!returning.length) return;
  await db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${columnsLockName(projectId)}))`;
    const columns = await tx.column.findMany({ where: { projectId }, orderBy: COLUMN_ORDER, select: { id: true, position: true } });
    if (new Set(columns.map((c) => c.position)).size === columns.length) return;
    const first = new Set(returning);
    const order = columns
      .map((c, i) => ({ ...c, i }))
      .sort((a, b) => a.position - b.position || Number(first.has(b.id)) - Number(first.has(a.id)) || a.i - b.i);
    needOwnRefresh();
    for (const [i, c] of order.entries()) {
      const position = (i + 1) * POSITION_STEP;
      if (c.position !== position) await tx.column.update({ where: { id: c.id }, data: { position }, select: { id: true } });
    }
  });
}

/**
 * Bloquea (en orden de id, como lockTaskRows) las tarjetas de unas personas antes de quitarles el acceso y desasignarlas:
 * el proyecto, si lo bloquea, va ANTES (como al desplegar o cambiar el rol de una columna), y la persona DESPUÉS: quien mueve
 * una de esas tarjetas la tiene ya bloqueada y pide luego a su persona (lockAssignable). Al revés se cruzarían (40P01).
 */
export async function lockTasksAssigned(tx: Tx, where: { projectId?: string; userId: string } | { projectId: string; notMembersNor: string }): Promise<void> {
  const cond = "userId" in where
    ? Prisma.sql`"assigneeId" = ${where.userId} ${where.projectId ? Prisma.sql`AND "projectId" = ${where.projectId}` : Prisma.empty}`
    : Prisma.sql`"projectId" = ${where.projectId} AND "assigneeId" <> ${where.notMembersNor} AND NOT EXISTS (SELECT 1 FROM "ProjectMember" m WHERE m."projectId" = "Task"."projectId" AND m."userId" = "Task"."assigneeId")`;
  await tx.$queryRaw`SELECT "id" FROM "Task" WHERE ${cond} ORDER BY "id" FOR NO KEY UPDATE`;
}
