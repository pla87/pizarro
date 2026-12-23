import "server-only";
import { revokeUser } from "./revoke";
import { db } from "./db";
import { consumeToken, INVALID_LINK } from "./auth-token";
import { AppError } from "./errors";
import { lockUserIf } from "./user-lock";
import { sendPasswordChangedMail } from "./auth-mail";
import { emailEnabled, sendMailInBackground } from "./mail";

export const PASSWORD_CHANGED_MEANWHILE = "Tu contraseña ha cambiado mientras tanto. Vuelve a entrar.";

/**
 * Guarda una contraseña nueva ya cifrada: quita la marca de «cambio obligatorio», cierra TODAS las
 * sesiones del usuario, descarta TODOS los enlaces pendientes (contraseña, cambio de email e invitación: con otra
 * contraseña, un cambio de email pedido por quien conocía la anterior ya no puede confirmarse) y avisa por email.
 * Quien llama abre después la sesión nueva si procede (createSession con este mismo hash).
 *
 * `by`: con qué se autoriza, comprobado aquí con la fila de la persona bloqueada: la contraseña que se acaba de verificar
 * o el enlace de un solo uso, que se gasta en la misma transacción. Si mientras tanto ha cambiado, no se guarda nada.
 */
export async function applyNewPassword(userId: string, passwordHash: string, by: { currentHash: string } | { tokenId: string }, opts: { notice?: boolean } = {}): Promise<void> {
  const user = await db.$transaction(async (tx) => {
    const same = await lockUserIf(tx, userId, "currentHash" in by ? by.currentHash : undefined);
    if (!same) throw new AppError(PASSWORD_CHANGED_MEANWHILE, 409);
    if ("tokenId" in by && !(await consumeToken(by.tokenId, tx))) throw new AppError(INVALID_LINK);
    const updated = await tx.user.update({ where: { id: userId }, data: { passwordHash, mustChangePassword: false }, select: { name: true, email: true, locale: true } });
    await tx.session.deleteMany({ where: { userId } });
    await tx.authToken.deleteMany({ where: { userId, purpose: { in: ["INVITE", "PASSWORD_RESET", "PASSWORD_CHANGE", "EMAIL_CHANGE"] } } });
    // Con otra contraseña, también se deja de confiar en los dispositivos recordados para el segundo paso.
    await tx.knownDevice.updateMany({ where: { userId, trustedUntil: { not: null } }, data: { trustedUntil: null } });
    // Y los accesos a medio completar (contraseña ya comprobada, falta el segundo paso o configurarlo): eran de la
    // contraseña anterior y no deben poder terminarse con ella.
    await tx.loginChallenge.deleteMany({ where: { userId, kind: { in: ["LOGIN", "SETUP"] } } });
    return updated;
  });
  // Sesiones borradas: también se cortan sus canales en vivo (SSE, presencia).
  revokeUser(userId);
  if (opts.notice !== false && emailEnabled()) {
    sendMailInBackground("aviso de contraseña cambiada", () => sendPasswordChangedMail(user));
  }
}
