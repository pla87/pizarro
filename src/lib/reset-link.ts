import { db } from "./db";
import { issueAuthToken } from "./auth-token-issue";
import { englishLogMessage, LOG_LABEL_KEY } from "./log-message";
import { renderLabelEs } from "./undo-label";
import { sameEmail, sameText } from "./same-text";

// Enlace de restablecimiento sin email (node dist/reset-link.mjs). Sin «server-only»: lo usa el script de línea de órdenes.

type ResetLinkResult =
  | { ok: true; url: string; name: string; twoFactorCleared: boolean }
  | { ok: false; error: string };

/** Genera un enlace de un solo uso (30 min) para elegir contraseña nueva; con reset2fa borra también su verificación en dos pasos. */
export async function createResetLink(email: string, opts: { appUrl: string; reset2fa?: boolean }): Promise<ResetLinkResult> {
  const user = await db.user.findFirst({ where: { email: sameText(email.trim()) }, select: { id: true, name: true, email: true, active: true, twoFactorMethod: true } });
  if (!user || !sameEmail(user.email, email)) return { ok: false, error: "No existe ningún usuario con ese email." };
  if (!user.active) return { ok: false, error: "Ese usuario está desactivado: reactívalo antes (Administración → Usuarios)." };
  // Primero el token: si falla, no se ha tocado nada (ni la verificación en dos pasos ni el registro).
  const token = await issueAuthToken(user.id, "PASSWORD_RESET");
  const twoFactorCleared = Boolean(opts.reset2fa) && !!user.twoFactorMethod;
  // Rastro en el registro de actividad (Administración → Logs). Se escribe la fila directamente: log.ts es «server-only»
  // y su cola en memoria no llegaría a vaciarse antes de que el script termine. Nunca lleva el enlace ni el token.
  const label = {
    k: opts.reset2fa ? "Enlace de restablecimiento generado desde la consola para «{name}» y verificación en dos pasos reiniciada" : "Enlace de restablecimiento generado desde la consola para «{name}»",
    p: { name: user.name },
  };
  const message = renderLabelEs(label);
  const audit = db.appLog.create({
    data: {
      level: "info",
      category: "auth",
      action: "auth.resetLinkCli",
      message,
      messageEn: englishLogMessage({ message, details: { [LOG_LABEL_KEY]: label } }),
      userId: user.id,
      userName: user.name,
      details: { reset2fa: Boolean(opts.reset2fa), twoFactorCleared, [LOG_LABEL_KEY]: label },
    },
  });
  try {
    if (opts.reset2fa) {
      // Igual que clearTwoFactor (two-factor.ts), que no se puede importar desde aquí por su «server-only».
      // El reinicio y su anotación van juntos: no queda uno sin el otro.
      await db.$transaction([
        db.user.update({ where: { id: user.id }, data: { twoFactorMethod: null, totpSecretEnc: null, totpLastStep: null } }),
        db.recoveryCode.deleteMany({ where: { userId: user.id } }),
        db.loginChallenge.deleteMany({ where: { userId: user.id } }),
        db.knownDevice.updateMany({ where: { userId: user.id, trustedUntil: { not: null } }, data: { trustedUntil: null } }),
        audit,
      ]);
    } else {
      await audit;
    }
  } catch (err) {
    if (opts.reset2fa) throw err;
    console.error("[reset-link] No se pudo anotar en el registro de actividad:", err instanceof Error ? err.message : err);
  }
  return { ok: true, url: `${opts.appUrl.replace(/\/$/, "")}/reset/${token}`, name: user.name, twoFactorCleared };
}
