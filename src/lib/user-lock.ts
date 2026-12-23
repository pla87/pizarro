import type { Prisma } from "@/generated/prisma/client";

// Sin «server-only»: lo usa también el script de línea de órdenes reset-link (auth-token-issue.ts).

/**
 * Bloquea la fila de la persona hasta el final de la transacción: lo que cambia sus accesos (contraseña, sesiones, enlaces,
 * códigos) va en fila. Con `passwordHash` (el que se comprobó antes de abrir la transacción; bcrypt tarda y va fuera)
 * devuelve `false` si la contraseña ya es otra: lo que se iba a hacer con la anterior no vale. También `false` si la
 * persona ya no existe. NO KEY UPDATE: no frena lo que solo apunta a su fila (sus claves foráneas piden KEY SHARE).
 */
export async function lockUserIf(tx: Prisma.TransactionClient, userId: string, passwordHash?: string): Promise<boolean> {
  const [row] = await tx.$queryRaw<{ passwordHash: string }[]>`SELECT "passwordHash" FROM "User" WHERE "id" = ${userId} FOR NO KEY UPDATE`;
  return !!row && (passwordHash === undefined || row.passwordHash === passwordHash);
}
