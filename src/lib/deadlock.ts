import { pgErrorCodes } from "./log-clean";

/** Postgres abortó la transacción por un interbloqueo (40P01) o un fallo de serialización (40001). */
export function isConcurrencyAbort(err: unknown): boolean {
  // P2034: el mismo caso con el código de Prisma (por si el adaptador deja de dar el de PostgreSQL).
  return (err as { code?: unknown } | null)?.code === "P2034" || pgErrorCodes(err).some((c) => c === "40P01" || c === "40001");
}

const TRIES = 3;

/**
 * Repite una transacción que Postgres abortó para romper un interbloqueo: no llegó a guardar nada y la otra ya ha pasado. Para
 * las que tocan de una vez cosas que las demás acciones bloquean en otro orden (borrar un proyecto, una cuenta o un tipo).
 * `tx` tiene que ser la transacción entera, sin nada fuera de la base que no se pueda repetir.
 */
export async function retryDeadlock<T>(tx: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await tx();
    } catch (err) {
      if (attempt >= TRIES || !isConcurrencyAbort(err)) throw err;
      await new Promise((resolve) => setTimeout(resolve, 20 + Math.random() * 80));
    }
  }
}
