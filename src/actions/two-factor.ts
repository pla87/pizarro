"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import QRCode from "qrcode";
import { z } from "zod";
import { runAction } from "@/lib/action";
import { describeAction } from "@/lib/action-context";
import { sendTwoFactorChangedMail } from "@/lib/auth-mail";
import { hashAuthToken, newToken } from "@/lib/auth-token-core";
import { encryptSecret } from "@/lib/crypto";
import { db } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { completeLogin } from "@/lib/login";
import { logEvent } from "@/lib/log";
import { emailEnabled, sendMailInBackground } from "@/lib/mail";
import { envMailConfig } from "@/lib/mail-settings-core";
import { verifyPasswordCounted } from "@/lib/password";
import { rateIp, rateLimit } from "@/lib/rate-limit";
import { clientIp } from "@/lib/request";
import { safeNextPath } from "@/lib/redirect";
import { requireUser } from "@/lib/session";
import {
  CHALLENGE_TTL_MS, CODE_MAIL_FAILED, checkCode, clearChallengeCookie, clearTwoFactor, commitEnrollment, dropChallenge, readChallenge, replaceRecoveryCodes, sendEmailCode, verifyEmailCode, } from "@/lib/two-factor";
import { generateTotpSecret, otpauthUri } from "@/lib/two-factor-core";
import { getT } from "@/i18n/server";

// Acciones de la verificación en dos pasos. NUNCA se pasan códigos ni contraseñas como args de runAction:
// los args van al registro de actividad.

const ISSUER = "Pizarro";
const methodSchema = z.enum(["TOTP", "EMAIL"]);

export interface VerifyState {
  error?: string;
}

async function ipLimit(): Promise<string> {
  const ip = clientIp(await headers());
  if (!rateLimit(`2fa:ip:${rateIp(ip)}`, 60, 15 * 60_000)) throw new AppError("Demasiados intentos. Espera unos minutos.");
  return ip;
}

// --- Durante el inicio de sesión (sin sesión: solo el estado pendiente de la cookie pz_2fa) ---

/** Segundo paso de un acceso: código de la app, código por email o código de recuperación. */
export async function verifyLoginCode(_prev: VerifyState, formData: FormData): Promise<VerifyState> {
  const t = await getT();
  const ch = await readChallenge();
  if (!ch || ch.kind !== "LOGIN") redirect("/login?error=twofactor_expired");
  const ip = clientIp(await headers());
  if (!rateLimit(`2fa:ip:${rateIp(ip)}`, 60, 15 * 60_000)) return { error: t("Demasiados intentos. Espera unos minutos.") };
  let result: Awaited<ReturnType<typeof checkCode>>;
  try {
    result = await checkCode(ch, String(formData.get("code") ?? ""));
  } catch (err) {
    if (err instanceof AppError) return { error: t(err.message) };
    throw err;
  }
  if (result === "locked") {
    logEvent({ level: "warn", category: "auth", action: "auth.secondStepLocked", label: { k: "{name}: demasiados códigos incorrectos, hay que volver a entrar", p: { name: ch.user.name } }, userId: ch.userId, userName: ch.user.name, path: "/login/verify", ip });
    // El desafío ya no existe: la página se volvería a pintar redirigiendo a /login, así que el aviso viaja allí.
    redirect("/login?error=twofactor_locked");
  }
  if (result === "wrong") {
    logEvent({ level: "warn", category: "auth", action: "auth.secondStepFailed", label: { k: "{name}: código de verificación incorrecto", p: { name: ch.user.name } }, userId: ch.userId, userName: ch.user.name, path: "/login/verify", ip });
    return { error: t("Código incorrecto o caducado.") };
  }
  const entered = await completeLogin(ch.user, { method: ch.via === "google" ? "google+2fa" : "password+2fa", rememberDevice: formData.get("remember") === "on", path: "/login/verify", proof: { challengeId: ch.id } });
  await clearChallengeCookie();
  if (!entered) redirect("/login?error=twofactor_expired");
  redirect(ch.user.mustChangePassword ? "/change-password" : safeNextPath(ch.next ?? ""));
}

/** Método del segundo paso para los mensajes de Logs (plantilla anidada: se traduce al leerla). */
const methodLog = (m: "TOTP" | "EMAIL") => ({ k: m === "TOTP" ? "App de autenticación" : "Código por email" });

/** Reenvía el código por email del segundo paso. */
export async function resendLoginCode() {
  return runAction({ name: "auth.resendLoginCode", args: [] }, async () => {
    await ipLimit();
    const ch = await readChallenge();
    if (!ch || ch.kind !== "LOGIN" || ch.user.twoFactorMethod !== "EMAIL") throw new AppError("La verificación ha caducado. Vuelve a entrar.");
    await sendEmailCode(ch, ch.user);
    describeAction("{name} pidió otro código por email para entrar", { name: ch.user.name });
  });
}

/**
 * «Volver»: descarta el estado pendiente. Quien llama vuelve a /login con una recarga completa (BackToLogin): el acceso
 * sale en el idioma de la instalación y esta pantalla en el de la persona, y en la navegación de cliente el layout raíz
 * conservaría el de esta pantalla.
 */
export async function cancelSecondStep(): Promise<void> {
  const ch = await readChallenge();
  if (ch) await dropChallenge(ch.id);
}

/**
 * Con el email configurado pero roto, un administrador nuevo no puede activar ningún método (los dos piden un código por
 * email) y quizá es el único: se le dice quién lo arregla y dónde. La exigencia del código no cambia.
 */
function explainMailDown(err: unknown): never {
  if (!(err instanceof AppError) || err.code !== CODE_MAIL_FAILED) throw err;
  throw new AppError(
    envMailConfig()
      ? "El email de Pizarro no funciona y el código no ha salido. Inténtalo de nuevo; si sigue igual, quien instaló Pizarro debe corregir las variables SMTP_* del servidor (o quitarlas de momento) y reiniciarlo."
      : "El email de Pizarro no funciona y el código no ha salido. Inténtalo de nuevo; si sigue igual, otro administrador puede corregirlo en Administración → Integraciones, o quien instaló Pizarro, con las variables SMTP_* del servidor.",
    err.status,
    err.code,
  );
}

/** Administrador sin método: elige cuál configurar. TOTP devuelve el secreto para la app; EMAIL envía un código de prueba. */
export async function chooseSetupMethod(method: string) {
  return runAction({ name: "auth.chooseSetupMethod", args: [] }, async () => {
    await ipLimit();
    const m = methodSchema.parse(method);
    const ch = await readChallenge();
    if (!ch || ch.kind !== "SETUP" || ch.confirmed) throw new AppError("La verificación ha caducado. Vuelve a entrar.");
    const started = await startMethod(ch, ch.user, m).catch(explainMailDown);
    describeAction("{name} eligió configurar la verificación en dos pasos con «{method}»", { name: ch.user.name, method: methodLog(m) });
    // App nueva con email disponible: también se pide un código enviado al email, para que quien solo tenga
    // la contraseña (filtrada) no pueda registrar su propia app en una cuenta que aún no tenía segundo paso.
    if (m === "TOTP" && emailEnabled()) {
      await sendEmailCode(ch, ch.user).catch(explainMailDown);
      return { ...started, emailCodeSent: true };
    }
    return started;
  });
}

/** Comprueba el primer código del método elegido, lo deja activado y devuelve los códigos de recuperación (se ven una sola vez). */
export async function confirmSetup(code: string, emailCode?: string) {
  return runAction({ name: "auth.confirmSetup", args: [] }, async () => {
    await ipLimit();
    const ch = await readChallenge();
    if (!ch || ch.kind !== "SETUP" || ch.confirmed || !ch.method) throw new AppError("La verificación ha caducado. Vuelve a entrar.");
    const result = await checkCode(ch, String(code));
    if (result === "locked") throw new AppError("Demasiados intentos. Vuelve a introducir tu contraseña.");
    if (result === "wrong") throw new AppError("Código incorrecto o caducado.");
    if (ch.method === "TOTP" && emailEnabled() && !(await verifyEmailCode(ch, String(emailCode ?? "").replace(/\s/g, "")))) {
      throw new AppError("El código del email no es correcto o ha caducado.");
    }
    const codes = await commitEnrollment(ch.userId, ch.method, ch.pendingSecretEnc);
    await db.loginChallenge.update({ where: { id: ch.id }, data: { confirmed: true, pendingSecretEnc: null } });
    describeAction("{name} activó la verificación en dos pasos con «{method}»", { name: ch.user.name, method: methodLog(ch.method) });
    logEvent({ category: "auth", action: "auth.twoFactorEnabled", label: { k: "{name} ha activado la verificación en dos pasos ({method})", p: { name: ch.user.name, method: ch.method } }, userId: ch.userId, userName: ch.user.name, details: { method: ch.method } });
    if (emailEnabled()) sendMailInBackground("aviso de verificación en dos pasos", () => sendTwoFactorChangedMail(ch.user, "enabled"));
    return { codes };
  });
}

/** Tras guardar los códigos de recuperación: abre la sesión (solo si el alta se confirmó con un código válido). */
export async function finishSetup(): Promise<void> {
  const ch = await readChallenge();
  if (!ch || ch.kind !== "SETUP" || !ch.confirmed) redirect("/login");
  const entered = await completeLogin(ch.user, { method: ch.via === "google" ? "google+2fa" : "password+2fa", path: "/login/verify", proof: { challengeId: ch.id } });
  await clearChallengeCookie();
  if (!entered) redirect("/login?error=twofactor_expired");
  redirect(ch.user.mustChangePassword ? "/change-password" : safeNextPath(ch.next ?? ""));
}

async function startMethod(ch: { id: string; userId: string }, user: { name: string; email: string; locale: string }, method: "TOTP" | "EMAIL") {
  const challengeId = ch.id;
  if (method === "EMAIL") {
    if (!emailEnabled()) throw new AppError("El envío de emails no está configurado.");
    await db.loginChallenge.update({ where: { id: challengeId }, data: { method, pendingSecretEnc: null, codeHash: null, codeExpiresAt: null } });
    await sendEmailCode(ch, user);
    return { method };
  }
  const secret = generateTotpSecret();
  await db.loginChallenge.update({ where: { id: challengeId }, data: { method, pendingSecretEnc: encryptSecret(secret), codeHash: null, codeExpiresAt: null } });
  const uri = otpauthUri({ secret, account: user.email, issuer: ISSUER });
  // QR como SVG generado aquí y entregado como data: URL, para pintarlo con <img> sin inyectar HTML.
  const svg = await QRCode.toString(uri, { type: "svg", margin: 1, errorCorrectionLevel: "M" });
  return { method, secret, uri, qr: `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}` };
}

// --- Desde «Mi perfil» (con sesión) ---

async function requirePassword(userId: string, password: string): Promise<void> {
  const rateKey = `2fa:pw:${userId}`;
  if (!rateLimit(rateKey, 10, 15 * 60_000)) throw new AppError("Demasiados intentos. Espera unos minutos.");
  const row = await db.user.findUniqueOrThrow({ where: { id: userId }, select: { passwordHash: true } });
  // Con el servidor ocupado, el intento no cuenta (verifyPasswordCounted lo devuelve).
  if (!(await verifyPasswordCounted(String(password).slice(0, 200), row.passwordHash, rateKey))) throw new AppError("La contraseña actual no es correcta.");
}

const enrollInclude = {
  user: { select: { id: true, name: true, email: true, locale: true, role: true, active: true, mustChangePassword: true, twoFactorMethod: true, totpSecretEnc: true, totpLastStep: true } },
} as const;

/** Empieza a activar o cambiar el método (pide la contraseña). Igual que en el acceso: secreto TOTP o código por email. */
export async function beginEnrollment(method: string, password: string) {
  return runAction({ name: "profile.beginTwoFactor", args: [] }, async () => {
    const user = await requireUser();
    const m = methodSchema.parse(method);
    await requirePassword(user.id, password);
    const me = await db.user.findUniqueOrThrow({ where: { id: user.id }, select: { name: true, email: true, locale: true } });
    await db.loginChallenge.deleteMany({ where: { userId: user.id, kind: "ENROLL" } });
    const row = await db.loginChallenge.create({
      data: { userId: user.id, kind: "ENROLL", tokenHash: hashAuthToken(newToken()), expiresAt: new Date(Date.now() + CHALLENGE_TTL_MS) },
      select: { id: true, userId: true },
    });
    describeAction("Empezó a configurar la verificación en dos pasos con «{method}»", { method: methodLog(m) });
    return startMethod(row, me, m);
  });
}

/** Comprueba el código del método nuevo, lo activa y devuelve 10 códigos de recuperación nuevos. */
export async function confirmEnrollment(code: string) {
  return runAction({ name: "profile.confirmTwoFactor", args: [] }, async () => {
    const user = await requireUser();
    const ch = await db.loginChallenge.findFirst({ where: { userId: user.id, kind: "ENROLL", expiresAt: { gt: new Date() } }, orderBy: { createdAt: "desc" }, include: enrollInclude });
    if (!ch?.method) throw new AppError("La configuración ha caducado. Empieza de nuevo.");
    const result = await checkCode(ch, String(code));
    if (result === "locked") throw new AppError("Demasiados intentos. Empieza de nuevo.");
    if (result === "wrong") throw new AppError("Código incorrecto o caducado.");
    const codes = await commitEnrollment(user.id, ch.method, ch.pendingSecretEnc);
    describeAction("Activó la verificación en dos pasos con «{method}»", { method: methodLog(ch.method) });
    logEvent({ category: "auth", action: "auth.twoFactorEnabled", label: { k: "{name} ha activado la verificación en dos pasos ({method})", p: { name: user.name, method: ch.method } }, userId: user.id, userName: user.name, details: { method: ch.method } });
    if (emailEnabled()) sendMailInBackground("aviso de verificación en dos pasos", () => sendTwoFactorChangedMail(ch.user, "enabled"));
    return { codes };
  });
}

/** Desactiva el segundo paso (no para administradores, donde es obligatorio). */
export async function disableTwoFactor(password: string) {
  return runAction({ name: "profile.disableTwoFactor", args: [] }, async () => {
    const user = await requireUser();
    if (user.role === "ADMIN") throw new AppError("La verificación en dos pasos es obligatoria para administradores. Puedes cambiar de método.");
    await requirePassword(user.id, password);
    await clearTwoFactor(user.id);
    describeAction("Desactivó la verificación en dos pasos");
    logEvent({ category: "auth", action: "auth.twoFactorDisabled", label: { k: "{name} ha desactivado la verificación en dos pasos", p: { name: user.name } }, userId: user.id, userName: user.name });
    if (emailEnabled()) {
      const me = await db.user.findUniqueOrThrow({ where: { id: user.id }, select: { name: true, email: true, locale: true } });
      sendMailInBackground("aviso de verificación en dos pasos", () => sendTwoFactorChangedMail(me, "disabled"));
    }
  });
}

/** Genera 10 códigos de recuperación nuevos y anula los anteriores. */
export async function regenerateRecoveryCodes(password: string) {
  return runAction({ name: "profile.regenerateRecoveryCodes", args: [] }, async () => {
    const user = await requireUser();
    const me = await db.user.findUniqueOrThrow({ where: { id: user.id }, select: { twoFactorMethod: true } });
    if (!me.twoFactorMethod) throw new AppError("Activa primero la verificación en dos pasos.");
    await requirePassword(user.id, password);
    const codes = await replaceRecoveryCodes(user.id);
    describeAction("Generó códigos de recuperación nuevos (los anteriores dejan de valer)");
    logEvent({ category: "auth", action: "auth.recoveryCodesRegenerated", label: { k: "{name} ha generado códigos de recuperación nuevos", p: { name: user.name } }, userId: user.id, userName: user.name });
    return { codes };
  });
}
