import type { Prisma } from "@/generated/prisma/client";
import { db } from "./db";
import { lockUserIf } from "./user-lock";
import { hashAuthToken, newToken, tokenExpiry, type TokenPurpose } from "./auth-token-core";

// Sin «server-only»: lo comparten la app y el script de línea de órdenes reset-link.

/**
 * Crea un enlace nuevo y devuelve el token en claro (para el email). Sustituye al anterior pendiente del mismo tipo: con la
 * fila de la persona bloqueada, para que dos a la vez no dejen dos enlaces vivos. `passwordHash`: el que se acaba de
 * comprobar (lockUserIf); si la contraseña ya es otra, no se crea y devuelve null.
 */
export async function issueAuthToken(userId: string, purpose: TokenPurpose, data?: Prisma.InputJsonValue): Promise<string>;
export async function issueAuthToken(userId: string, purpose: TokenPurpose, data: Prisma.InputJsonValue | undefined, passwordHash: string): Promise<string | null>;
export async function issueAuthToken(userId: string, purpose: TokenPurpose, data?: Prisma.InputJsonValue, passwordHash?: string): Promise<string | null> {
  const token = newToken();
  return db.$transaction(async (tx) => {
    if (!(await lockUserIf(tx, userId, passwordHash))) return null;
    await tx.authToken.deleteMany({ where: { userId, purpose } });
    await tx.authToken.create({ data: { userId, purpose, tokenHash: hashAuthToken(token), data, expiresAt: tokenExpiry(purpose) } });
    return token;
  });
}
