import "server-only";
import { headers } from "next/headers";
import { sendNewLoginMail } from "./auth-mail";
import { registerDevice, TRUST_DEVICE_DAYS } from "./devices";
import { db } from "./db";
import { logEvent } from "./log";
import { emailEnabled, sendMailInBackground } from "./mail";
import { clientIp } from "./request";
import { createSession } from "./session";
import { deviceLabel } from "./user-agent";
import { makeT, toLocale } from "../i18n/core";

interface LoginUser {
  id: string;
  name: string;
  email: string;
  locale: string;
  mustChangePassword: boolean;
}

/**
 * Último paso de TODOS los accesos (contraseña, contraseña + segundo paso, Google): abre la sesión, anota el
 * dispositivo (con aviso por email si es nuevo) y deja constancia en el registro. Es el único sitio que
 * llama a createSession para un acceso nuevo: hasta aquí getCurrentUser() devuelve null.
 * Quien llama redirige después. `false`: lo comprobado (`proof`) ya no vale y no se ha entrado (ver createSession).
 */
export async function completeLogin(
  user: LoginUser,
  how: { method: "password" | "google" | "password+2fa" | "google+2fa"; rememberDevice?: boolean; path: string; proof?: { passwordHash: string } | { challengeId: string } },
): Promise<boolean> {
  // La marca se respeta con cualquier método (también Google): quien tiene el cambio pendiente aterriza en /change-password y
  // no puede usar la app hasta elegir contraseña. La cuenta conserva una clave provisional que no debe seguir vigente
  // (sirve de respaldo y para el acceso de emergencia). Lo prueba tests/db/accounts.test.ts («Con Google… solo ve /change-password»).
  if (!(await createSession(user.id, { mustChangePassword: user.mustChangePassword, proof: how.proof }))) return false;
  const ip = clientIp(await headers());
  const device = await registerDevice(user.id, how.rememberDevice ? { trustDays: TRUST_DEVICE_DAYS } : {});
  if (device.alert && emailEnabled()) {
    const ua = (await headers()).get("user-agent");
    sendMailInBackground("aviso de nuevo inicio de sesión", () =>
      sendNewLoginMail(user, { when: new Date(), device: deviceLabel(ua, makeT(toLocale(user.locale))), ip: ip === "unknown" ? null : ip }),
    );
  }
  // Entrar con la contraseña (y 2FA si la hay) levanta el bloqueo de re-enlazado tras desvincular Google: el siguiente acceso con Google vuelve a enlazar.
  if (how.method !== "google" && how.method !== "google+2fa") {
    const { count } = await db.user.updateMany({ where: { id: user.id, googleRelinkBlocked: true }, data: { googleRelinkBlocked: false } });
    if (count > 0) logEvent({ category: "auth", action: "auth.googleRelinkAllowed", label: { k: "{name} ha entrado con su contraseña: Google podrá volver a vincularse", p: { name: user.name } }, userId: user.id, userName: user.name, path: how.path, ip, details: { by: "password" } });
  }
  logEvent({
    category: "auth", action: "auth.login",
    label: {
      k: how.method === "google" ? "{name} ha iniciado sesión con Google"
        : how.method === "google+2fa" ? "{name} ha iniciado sesión con Google y verificación en dos pasos"
        : how.method === "password+2fa" ? "{name} ha iniciado sesión (con verificación en dos pasos)"
        : "{name} ha iniciado sesión",
      p: { name: user.name },
    },
    userId: user.id, userName: user.name, path: how.path, ip, details: { email: user.email, method: how.method },
  });
  return true;
}
