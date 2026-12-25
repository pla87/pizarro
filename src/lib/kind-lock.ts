// Candado de los tipos de tarea (fuera de los ficheros "use server" para que no se exponga como acción).
import type { Prisma } from "@/generated/prisma/client";
import { db } from "./db";
import { AppError } from "./errors";
import { getT } from "@/i18n/server";

/**
 * Candado de los tipos de un ámbito hasta el final de la transacción: recuento, nombre único y alta (o renombrado) van
 * juntos, y dos peticiones a la vez no pueden pasarse del tope ni repetir nombre. Un tipo general no puede repetir el
 * nombre de ningún tipo de ningún proyecto: toma el candado general en exclusiva. Uno de proyecto toma el de su proyecto
 * en exclusiva y el general compartido (así los de proyectos distintos no se esperan entre sí). Siempre en el mismo orden.
 * También lo toma quien oculta un tipo general en un proyecto (project-kinds.ts), para que dos a la vez no lo dejen sin tipos.
 */
export async function lockKindScope(tx: Prisma.TransactionClient, projectId: string | null): Promise<void> {
  if (projectId === null) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('pz:kinds:general'))::text`;
    return;
  }
  await tx.$executeRaw`SELECT pg_advisory_xact_lock_shared(hashtext('pz:kinds:general'))::text`;
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`pz:kinds:${projectId}`}))::text`;
}

/**
 * Al quitar un tipo y pasar sus tareas a otro: los dos se siguen llamando como en la pantalla de quien lo pide (`names`, nombre
 * por id). Si otra persona los ha renombrado entretanto, las tareas acabarían en un tipo que no es el que se leía: no se
 * mueve nada y se dice. Con el candado de los tipos ya tomado; sin `names` (una pestaña de antes), no comprueba.
 */
export async function assertKindNamesSeen(tx: Prisma.TransactionClient, ids: (string | null)[], names: unknown): Promise<void> {
  if (!names || typeof names !== "object") return;
  const kinds = await tx.taskKind.findMany({ where: { id: { in: ids.filter((id) => id !== null) } }, select: { id: true, name: true } });
  const renamed = kinds.find((k) => Object.hasOwn(names, k.id) && (names as Record<string, unknown>)[k.id] !== k.name);
  if (!renamed) return;
  const t = await getT();
  throw new AppError(t("Otra persona acaba de cambiar el nombre de un tipo, que ahora se llama «{name}». No se ha movido ninguna tarea: comprueba los nombres y vuelve a intentarlo.", { name: renamed.name }), 409);
}

/**
 * Los tipos deben ser generales (no ocultos en el proyecto) o del propio proyecto. Con `tx`, dentro de la transacción que
 * los pone: la fila del tipo bloqueada hace esperar a quien lo oculta o lo borra (o se espera a que termine), y así ninguna
 * tarea nace con un tipo que el proyecto acaba de dejar de tener.
 */
export async function assertKindsInProject(kindIds: (string | undefined)[], projectId: string, tx?: Prisma.TransactionClient): Promise<void> {
  const ids = [...new Set(kindIds.filter((id): id is string => !!id))].sort();
  if (!ids.length) return;
  if (tx) await tx.$queryRaw`SELECT "id" FROM "TaskKind" WHERE "id" = ANY(${ids}::text[]) ORDER BY "id" FOR KEY SHARE`;
  const count = await (tx ?? db).taskKind.count({
    where: { id: { in: ids }, OR: [{ projectId: null, hiddenIn: { none: { projectId } } }, { projectId }] },
  });
  if (count !== ids.length) throw new AppError("El tipo de tarea no existe.");
}
