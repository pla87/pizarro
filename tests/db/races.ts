// Dos personas a la vez, contra PostgreSQL real: cada una con su sesión y un candado que coloca el cruce siempre en el
// mismo punto (sin esperas a ojo). No es un fichero de pruebas: lo usan los races-*.test.ts.
import type { AsyncLocalStorage } from "node:async_hooks";
import { db } from "./helpers";
import type { Prisma } from "../../src/generated/prisma/client";
import { createSession } from "../../src/lib/session";

type Tx = Prisma.TransactionClient;

/** Una petición de `user` con su propia cookie (varias a la vez no se mezclan, a diferencia de loginAs). */
export function as<T>(user: { id: string }, fn: () => Promise<T>): Promise<T> {
  const { scope } = (globalThis as unknown as { __pzTestRequest: { scope: AsyncLocalStorage<unknown> } }).__pzTestRequest;
  const jar = new Map<string, string>();
  const store = {
    get: (n: string) => (jar.has(n) ? { name: n, value: jar.get(n)! } : undefined),
    set: (n: string, v: unknown) => void jar.set(n, String(v)),
    delete: (n: string) => void jar.delete(n),
    has: (n: string) => jar.has(n),
    getAll: () => [...jar].map(([name, value]) => ({ name, value })),
  };
  return scope.run(store, async () => {
    await createSession(user.id);
    return fn();
  });
}

/** Espera a que `n` conexiones de esta base estén esperando un candado (o a que pase el plazo). Devuelve si llegaron. */
async function waiting(n: number, ms = 1500): Promise<boolean> {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 10))) {
    const [row] = await db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'`;
    if (row!.n >= n) return true;
  }
  return false;
}

export const row = (table: "Task" | "Project" | "Column" | "User" | "TaskLink" | "ProjectDocument", id: string) => (tx: Tx) =>
  tx.$queryRawUnsafe(`SELECT "id" FROM "${table}" WHERE "id" = $1 FOR NO KEY UPDATE`, id);
export const membership = (projectId: string, userId: string) => (tx: Tx) => tx.$queryRaw`SELECT "userId" FROM "ProjectMember" WHERE "projectId" = ${projectId} AND "userId" = ${userId} FOR UPDATE`;
export const kindScope = (projectId: string) => (tx: Tx) => tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`pz:kinds:${projectId}`}))`;
export const columnOrder = (id: string) => (tx: Tx) => tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`task-position:${id}`}, 0))`;

/**
 * Con `lock` tomado, empieza `first` y, cuando ya está esperando, `second`; al acabar esta (o quedarse también esperando) se
 * suelta. Con `before`, lo último que hace quien tenía el candado antes de soltarlo. Devuelve los dos resultados.
 */
export async function race<A, B>(lock: (tx: Tx) => Promise<unknown>, first: () => Promise<A>, second?: () => Promise<B>, before?: (tx: Tx) => Promise<unknown>): Promise<[A, B]> {
  let free!: () => void;
  const gate = new Promise<void>((r) => (free = r));
  let a!: Promise<A>;
  let b: Promise<B> | undefined;
  await db.$transaction(async (tx) => {
    await lock(tx);
    a = first();
    if (!(await waiting(1, 5000))) throw new Error("la primera acción no llegó a esperar el candado");
    b = second?.();
    if (b) await Promise.race([b, waiting(2)]);
    await before?.(tx);
    free();
  }, { timeout: 20_000, maxWait: 10_000 });
  await gate;
  return [await a, (await b) as B];
}
