import "server-only";
import { Prisma } from "@/generated/prisma/client";

/**
 * P2002 de una columna única `clientRequestId` (clave de reintento, ver lib/retry-key.ts): otra petición con la misma
 * clave ganó la carrera. Quien llama devuelve lo que creó la ganadora.
 */
export function isRetryKeyConflict(err: unknown): boolean {
  return err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002" && JSON.stringify(err.meta ?? {}).includes("clientRequestId");
}
