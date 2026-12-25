import "server-only";
import { timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import type { Prisma } from "@/generated/prisma/client";
import { sendTwoFactorCodeMail } from "./auth-mail";
import { authTokenHashes, hashAuthToken, newToken } from "./auth-token-core";
import { decryptSecretInfo, encryptSecret } from "./crypto";
import { db } from "./db";
import { isKnownDevice, isTrustedDevice, revokeTrustedDevices } from "./devices";
import { AppError } from "./errors";
import { emailEnabled, mailUnconfirmed } from "./mail";
import { logEvent, logText } from "./log";
import { logMailError, maskEmailsIn } from "./mask-email";
import { rateLimit, rateLimitReached } from "./rate-limit";
import { cookieSecure } from "./session-config";
import { lockUserIf } from "./user-lock";
import {
  EMAIL_CODE_TTL_MS, RECOVERY_CODE_COUNT, emailCodeHashes, generateEmailCode, generateRecoveryCodes, hashEmailCode, hashRecoveryCode, normalizeRecoveryCode,
  recoveryCodeHashes, verifyTotp,
} from "./two-factor-core";

// Verificación en dos pasos del acceso con contraseña. Estado pendiente: una fila LoginChallenge cuyo token
// (aleatorio, 10 min) viaja en la cookie pz_2fa y de la que en la BD solo queda el HMAC. Mientras exista,
// NO hay sesión: getCurrentUser() sigue devolviendo null hasta completeLogin().

export const CHALLENGE_COOKIE = "pz_2fa";
export const CHALLENGE_TTL_MS = 10 * 60_000;
/** El alta del segundo paso (SETUP) deja tiempo para instalar una app de autenticación y volver (sobre todo en el móvil). */
const SETUP_CHALLENGE_TTL_MS = 30 * 60_000;
/** Cuánto vale un desafío de acceso según su tipo. */
function challengeTtlMs(kind: "LOGIN" | "SETUP"): number {
  return kind === "SETUP" ? SETUP_CHALLENGE_TTL_MS : CHALLENGE_TTL_MS;
}
/** Fallos permitidos por cada contraseña correcta, y por persona y hora. */
const MAX_ATTEMPTS = 5;
const MAX_ATTEMPTS_PER_USER_HOUR = 20;

const challengeInclude = {
  user: { select: { id: true, name: true, email: true, locale: true, role: true, active: true, mustChangePassword: true, twoFactorMethod: true, totpSecretEnc: true, totpLastStep: true } },
} satisfies Prisma.LoginChallengeInclude;
type Challenge = Prisma.LoginChallengeGetPayload<{ include: typeof challengeInclude }>;

/** ¿Hay que pedir un segundo paso tras la contraseña? VERIFY: ya tiene método; SETUP: administrador sin método. */
export async function secondStepFor(user: { id: string; role: "ADMIN" | "MEMBER"; twoFactorMethod: "TOTP" | "EMAIL" | null }): Promise<"VERIFY" | "SETUP" | null> {
  if (user.twoFactorMethod) return (await isTrustedDevice(user.id)) ? null : "VERIFY";
  return user.role === "ADMIN" ? "SETUP" : null;
}

function setChallengeCookie(token: string, maxAgeMs: number) {
  return cookies().then((store) =>
    store.set(CHALLENGE_COOKIE, token, { httpOnly: true, secure: cookieSecure(), sameSite: "lax", path: "/", maxAge: Math.floor(maxAgeMs / 1000) }),
  );
}

async function clearChallengeCookie(): Promise<void> {
  (await cookies()).delete(CHALLENGE_COOKIE);
}

/**
 * Abre el estado pendiente de este navegador (sustituye a cualquier otro de la misma persona). `passwordHash`: el que se
 * acaba de comprobar; si la contraseña ya es otra, no lo abre y devuelve null (lockUserIf).
 */
export async function startChallenge(userId: string, kind: "LOGIN" | "SETUP", opts?: { next?: string; via: "google" }): Promise<Challenge>;
export async function startChallenge(userId: string, kind: "LOGIN" | "SETUP", opts: { next?: string; passwordHash: string }): Promise<Challenge | null>;
export async function startChallenge(userId: string, kind: "LOGIN" | "SETUP", opts: { next?: string; via?: "google"; passwordHash?: string } = {}): Promise<Challenge | null> {
  const token = newToken();
  const ttl = challengeTtlMs(kind);
  await db.loginChallenge.deleteMany({ where: { expiresAt: { lt: new Date() } } });
  const row = await db.$transaction(async (tx) => {
    if (!(await lockUserIf(tx, userId, opts.passwordHash))) return null;
    await tx.loginChallenge.deleteMany({ where: { userId, kind: { in: ["LOGIN", "SETUP"] } } });
    return tx.loginChallenge.create({
      data: { userId, kind, tokenHash: hashAuthToken(token), next: opts.next?.slice(0, 500) || null, via: opts.via ?? null, expiresAt: new Date(Date.now() + ttl) },
      include: challengeInclude,
    });
  });
  if (!row) return null;
  await setChallengeCookie(token, ttl);
  return row;
}

/** El estado pendiente de esta petición, si la cookie es válida, no ha caducado y la cuenta sigue activa. */
export async function readChallenge(): Promise<Challenge | null> {
  const token = (await cookies()).get(CHALLENGE_COOKIE)?.value;
  if (!token || token.length > 100) return null;
  const row = await db.loginChallenge.findFirst({ where: { tokenHash: { in: authTokenHashes(token) } }, include: challengeInclude });
  // Solo los del acceso: los de «Mi perfil» (ENROLL, ACCOUNT_DELETE) van ligados a la sesión, nunca a esta cookie.
  if (!row || (row.kind !== "LOGIN" && row.kind !== "SETUP") || row.expiresAt.getTime() < Date.now() || !row.user.active) return null;
  return row;
}

export async function dropChallenge(id: string): Promise<void> {
  await db.loginChallenge.deleteMany({ where: { id } });
  await clearChallengeCookie();
}

/** Tras abrir la sesión (que ya ha gastado el desafío): quita la cookie. */
export { clearChallengeCookie };

const safeEq = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

/** `code` del error de sendEmailCode cuando el envío ha fallado (no por un tope). */
export const CODE_MAIL_FAILED = "code_mail_failed";

/** Códigos por email que se envían como mucho a una persona por hora, entre todos sus desafíos (salvo a un dispositivo conocido). */
const EMAIL_CODES_PER_USER_HOUR = 10;
const perUserSendKey = (userId: string) => `2fa:send-user:${userId}`;

/** ¿Está lleno el tope de la persona para este navegador? Un dispositivo conocido de la cuenta no lo tiene. */
async function perUserSendCapped(userId: string): Promise<boolean> {
  return rateLimitReached(perUserSendKey(userId), EMAIL_CODES_PER_USER_HOUR) && !(await isKnownDevice(userId));
}

/**
 * Envía un código de 6 dígitos al email de la cuenta y lo deja anotado (solo su HMAC) en el desafío. Dos topes: por
 * desafío (5 en la vida del código) y por persona (EMAIL_CODES_PER_USER_HOUR por hora): cada inicio de sesión con la
 * contraseña crea un desafío nuevo, así que sin el de la persona quien la tuviera podía mandarle un código tras otro.
 * El de la persona no frena a quien lo pide desde un dispositivo conocido de la cuenta (ya ha entrado desde ese
 * navegador): con la contraseña filtrada, un tercero lo llenaba y dejaba al dueño una hora sin código. Vale igual para
 * el código de borrar la cuenta (con sesión, el navegador quedó anotado al entrar; el tope por desafío sigue).
 */
export async function sendEmailCode(ch: Pick<Challenge, "id" | "userId">, user: { name: string; email: string; locale: string }): Promise<void> {
  if (!emailEnabled()) throw new AppError("El envío de emails no está configurado.");
  const perUser = perUserSendKey(ch.userId);
  // El dispositivo solo se mira con el tope ya lleno (perUserSendCapped); si no lo está, ningún await hasta anotar el
  // envío: dos peticiones a la vez no pueden ver el mismo contador.
  const capped = rateLimitReached(perUser, EMAIL_CODES_PER_USER_HOUR) && !(await isKnownDevice(ch.userId));
  if (capped || !rateLimit(`2fa:send:${ch.id}`, 5, EMAIL_CODE_TTL_MS)) throw new AppError("Demasiados envíos. Espera unos minutos.");
  rateLimit(perUser, EMAIL_CODES_PER_USER_HOUR, 60 * 60_000);
  const code = generateEmailCode();
  await db.loginChallenge.update({ where: { id: ch.id }, data: { codeHash: hashEmailCode(ch.id, code), codeExpiresAt: new Date(Date.now() + EMAIL_CODE_TTL_MS) } });
  try {
    await sendTwoFactorCodeMail(user, code);
  } catch (err) {
    logMailError("[2fa] envío del código", err);
    // El servidor recibió el mensaje y no contestó a tiempo: el código llegará y tiene que valer.
    if (mailUnconfirmed(err)) return;
    logEvent({ level: "error", category: "auth", action: "auth.emailFailed", label: { k: "Fallo al enviar el email ({what}): {error}", p: { what: logText("código de la verificación en dos pasos"), error: logText(maskEmailsIn((err as Error).message)) } }, userId: ch.userId, userName: user.name });
    // No ha salido: la pantalla no debe decir «te hemos enviado un código».
    await db.loginChallenge.updateMany({ where: { id: ch.id, codeHash: hashEmailCode(ch.id, code) }, data: { codeHash: null, codeExpiresAt: null } }).catch(() => {});
    throw new AppError("No se pudo enviar el código por email.", 400, CODE_MAIL_FAILED);
  }
}

/**
 * Pantalla del segundo paso con código por email: «sent» si el código salió; «capped» si no salió porque la persona ha
 * llegado a su tope de envíos (la pantalla lo dice en vez de esperar un email que no va a llegar); «failed» si el envío
 * falló (el servidor de correo caído o que lo rechaza). Solo llega aquí quien
 * ha escrito la contraseña correcta (el desafío), así que no delata nada a un tercero.
 */
export async function emailCodeStatus(ch: Pick<Challenge, "userId" | "codeHash">): Promise<"sent" | "capped" | "failed"> {
  if (ch.codeHash) return "sent";
  return (await perUserSendCapped(ch.userId)) ? "capped" : "failed";
}

export async function verifyEmailCode(ch: Challenge, code: string): Promise<boolean> {
  if (!ch.codeHash || !ch.codeExpiresAt || ch.codeExpiresAt.getTime() < Date.now() || !/^\d{6}$/.test(code)) return false;
  if (!emailCodeHashes(ch.id, code).some((h) => safeEq(ch.codeHash!, h))) return false;
  // Un solo uso: solo una petición consigue gastarlo.
  const { count } = await db.loginChallenge.updateMany({ where: { id: ch.id, codeHash: ch.codeHash }, data: { codeHash: null, codeExpiresAt: null } });
  return count === 1;
}

/** Con ENCRYPTION_KEY cambiada (un servidor restaurado sin sus claves) ningún código vale: se dice cómo entrar. */
function openTotpSecret(secretEnc: string): ReturnType<typeof decryptSecretInfo> {
  try {
    return decryptSecretInfo(secretEnc);
  } catch (err) {
    console.error("[2fa] no se puede descifrar el secreto de la app de autenticación:", err instanceof Error ? err.message : err);
    throw new AppError("Ha cambiado la clave de cifrado del servidor y tu app de autenticación no se puede comprobar. Entra con un código de recuperación o pide a quien administra Pizarro que restablezca tu verificación en dos pasos.");
  }
}

export async function verifyTotpFor(secretEnc: string | null, code: string, userId: string | null, lastStep: number | null): Promise<boolean> {
  if (!secretEnc) return false;
  const { plain, stale } = openTotpSecret(secretEnc);
  const step = verifyTotp(plain, code, Date.now(), { lastStep });
  if (step === null) return false;
  if (userId === null) return true; // alta: el código aún no se «gasta»
  // Cifrado con la clave anterior o en el formato antiguo: se vuelve a cifrar con la actual (solo si nadie lo ha cambiado).
  if (stale) await db.user.updateMany({ where: { id: userId, totpSecretEnc: secretEnc }, data: { totpSecretEnc: encryptSecret(plain) } }).catch(() => {});
  // Un paso de 30 s solo se acepta una vez.
  const { count } = await db.user.updateMany({ where: { id: userId, OR: [{ totpLastStep: null }, { totpLastStep: { lt: step } }] }, data: { totpLastStep: step } });
  return count === 1;
}

async function consumeRecoveryCode(userId: string, code: string): Promise<boolean> {
  const { count } = await db.recoveryCode.updateMany({ where: { userId, codeHash: { in: recoveryCodeHashes(code) }, usedAt: null }, data: { usedAt: new Date() } });
  return count === 1;
}

/**
 * Comprueba el código que escribe la persona contra el desafío. Cuenta el intento ANTES de mirar el código
 * (5 por contraseña correcta y 20 por persona y hora). «locked»: el desafío se ha destruido y hay que volver a empezar.
 */
export async function checkCode(ch: Challenge, input: string): Promise<"ok" | "wrong" | "locked"> {
  if (!rateLimit(`2fa:user:${ch.userId}`, MAX_ATTEMPTS_PER_USER_HOUR, 60 * 60_000)) {
    await dropChallenge(ch.id);
    return "locked";
  }
  const { count } = await db.loginChallenge.updateMany({ where: { id: ch.id, attempts: { lt: MAX_ATTEMPTS } }, data: { attempts: { increment: 1 } } });
  if (count === 0) {
    await dropChallenge(ch.id);
    return "locked";
  }
  const code = input.trim().slice(0, 40);
  let ok = false;
  // Acceso y «Borrar mi cuenta»: el método que la persona ya tiene, o un código de recuperación.
  if (ch.kind === "LOGIN" || ch.kind === "ACCOUNT_DELETE") {
    const recovery = normalizeRecoveryCode(code);
    if (recovery) ok = await consumeRecoveryCode(ch.userId, recovery);
    else if (ch.user.twoFactorMethod === "TOTP") ok = await verifyTotpFor(ch.user.totpSecretEnc, code, ch.userId, ch.user.totpLastStep);
    // Sin verificación en dos pasos, la baja de quien entra con Google se confirma con un código por email (solo existe
    // si lo pidió con sendAccountDeleteCode, que comprueba que puede usarlo).
    else if (ch.user.twoFactorMethod === "EMAIL" || ch.kind === "ACCOUNT_DELETE") ok = await verifyEmailCode(ch, code.replace(/\s/g, ""));
  } else if (ch.method === "TOTP") {
    ok = await verifyTotpFor(ch.pendingSecretEnc, code, null, null);
  } else if (ch.method === "EMAIL") {
    ok = await verifyEmailCode(ch, code.replace(/\s/g, ""));
  }
  if (ok) return "ok";
  if (ch.attempts + 1 >= MAX_ATTEMPTS) {
    await dropChallenge(ch.id);
    return "locked";
  }
  return "wrong";
}

/**
 * Desafío de «Borrar mi cuenta» de esta persona: el vigente (con sus intentos y su código por email, si lo pidió) o uno
 * nuevo. Sin cookie: lo encuentra la propia sesión. Sirve para comprobar el código con checkCode (mismos límites que el acceso).
 */
export async function accountDeleteChallenge(userId: string): Promise<Challenge> {
  const live = await db.loginChallenge.findFirst({
    where: { userId, kind: "ACCOUNT_DELETE", expiresAt: { gt: new Date() } },
    orderBy: { createdAt: "desc" },
    include: challengeInclude,
  });
  if (live) return live;
  await db.loginChallenge.deleteMany({ where: { userId, kind: "ACCOUNT_DELETE" } });
  return db.loginChallenge.create({
    data: { userId, kind: "ACCOUNT_DELETE", tokenHash: hashAuthToken(newToken()), expiresAt: new Date(Date.now() + CHALLENGE_TTL_MS) },
    include: challengeInclude,
  });
}

/**
 * «Volver a entrar con Google» para borrar la cuenta: la vuelta de Google (con la misma cuenta de Google enlazada) deja
 * el desafío de la baja confirmado, para esta sesión y durante 10 minutos (en `next` va el id de la sesión; `via`,
 * "google"). deleteMyAccount lo comprueba con accountDeleteGoogleConfirmed.
 */
export async function confirmAccountDeleteWithGoogle(userId: string, sessionId: string): Promise<void> {
  const ch = await accountDeleteChallenge(userId);
  await db.loginChallenge.update({ where: { id: ch.id }, data: { via: "google", confirmed: true, next: sessionId, expiresAt: new Date(Date.now() + CHALLENGE_TTL_MS) } });
}

/** ¿Ha vuelto a entrar con Google, desde esta sesión, en los últimos 10 minutos para borrar su cuenta? */
export async function accountDeleteGoogleConfirmed(userId: string, sessionId: string | null): Promise<boolean> {
  if (!sessionId) return false;
  return (await db.loginChallenge.count({ where: { userId, kind: "ACCOUNT_DELETE", via: "google", confirmed: true, next: sessionId, expiresAt: { gt: new Date() } } })) > 0;
}

/**
 * Deja activado un método (alta o cambio): guarda el secreto, genera 10 códigos de recuperación nuevos
 * (solo su HMAC en la BD) y quita la confianza de los dispositivos recordados. Devuelve los códigos en claro: se muestran una vez.
 */
export async function commitEnrollment(userId: string, method: "TOTP" | "EMAIL", secretEnc: string | null): Promise<string[]> {
  const codes = generateRecoveryCodes(RECOVERY_CODE_COUNT);
  await db.$transaction([
    db.user.update({ where: { id: userId }, data: { twoFactorMethod: method, totpSecretEnc: method === "TOTP" ? secretEnc : null, totpLastStep: null } }),
    db.recoveryCode.deleteMany({ where: { userId } }),
    db.recoveryCode.createMany({ data: codes.map((c) => ({ userId, codeHash: hashRecoveryCode(c) })) }),
    db.loginChallenge.deleteMany({ where: { userId, kind: "ENROLL" } }),
  ]);
  await revokeTrustedDevices(userId);
  return codes;
}

/** Cambia los códigos de recuperación por 10 nuevos. */
export async function replaceRecoveryCodes(userId: string): Promise<string[]> {
  const codes = generateRecoveryCodes(RECOVERY_CODE_COUNT);
  await db.$transaction(async (tx) => {
    // En fila: pedidos a la vez desde dos pestañas, valían los 20 (y se creían anulados 10).
    await lockUserIf(tx, userId);
    await tx.recoveryCode.deleteMany({ where: { userId } });
    await tx.recoveryCode.createMany({ data: codes.map((c) => ({ userId, codeHash: hashRecoveryCode(c) })) });
  });
  return codes;
}

/** Quita el método y todo lo que cuelga de él (desactivar por la persona o restablecer por un administrador). */
export async function clearTwoFactor(userId: string): Promise<void> {
  await db.$transaction([
    db.user.update({ where: { id: userId }, data: { twoFactorMethod: null, totpSecretEnc: null, totpLastStep: null } }),
    db.recoveryCode.deleteMany({ where: { userId } }),
    db.loginChallenge.deleteMany({ where: { userId } }),
  ]);
  await revokeTrustedDevices(userId);
}

export async function recoveryCodesLeft(userId: string): Promise<number> {
  return db.recoveryCode.count({ where: { userId, usedAt: null } });
}

/** Borra los desafíos caducados (mantenimiento horario). */
export async function purgeExpiredChallenges(now: Date = new Date()): Promise<number> {
  const { count } = await db.loginChallenge.deleteMany({ where: { expiresAt: { lt: now } } });
  return count;
}
