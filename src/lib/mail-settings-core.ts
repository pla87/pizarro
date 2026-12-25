// Parte pura (sin base de datos ni «server-only») de la configuración del envío de emails: claves, validación,
// preajustes y la regla de precedencia (las variables SMTP_* del servidor ganan a lo guardado en Administración).
// La usan el cliente (preajuste de Gmail), el servidor y el script de rotación de claves.

import type { T } from "@/i18n/shared";
import { editVersion } from "./edit-conflict-core";
import { envText } from "./env-flag";

export const MAIL_HOST_KEY = "mail.host";
export const MAIL_PORT_KEY = "mail.port";
export const MAIL_SECURE_KEY = "mail.secure";
export const MAIL_USER_KEY = "mail.user";
/** Contraseña SMTP cifrada con ENCRYPTION_KEY (lib/keyring.ts); nunca viaja al cliente. */
export const MAIL_PASS_KEY = "mail.passEnc";
export const MAIL_FROM_NAME_KEY = "mail.fromName";
export const MAIL_FROM_ADDRESS_KEY = "mail.fromAddress";
/** Solo para la pantalla: qué opción eligió el administrador («gmail» o «company»). No cambia cómo se envía. */
export const MAIL_MODE_KEY = "mail.mode";
export const MAIL_KEYS = [MAIL_HOST_KEY, MAIL_PORT_KEY, MAIL_SECURE_KEY, MAIL_USER_KEY, MAIL_PASS_KEY, MAIL_FROM_NAME_KEY, MAIL_FROM_ADDRESS_KEY, MAIL_MODE_KEY] as const;

export type MailMode = "gmail" | "company";

export interface MailSettings {
  host: string;
  port: number;
  /** true: SSL/TLS directo (puerto 465). false: STARTTLS (587). */
  secure: boolean;
  user: string;
  fromName: string;
  fromAddress: string;
  hasPassword: boolean;
  /** Opción de la pantalla; si no se guardó, se deduce del servidor (smtp.gmail.com = Gmail). */
  mode: MailMode;
}

/** Versión de lo guardado (edit-conflict-core.ts): el formulario manda la que abrió y no se pisa lo que otra persona guardó entretanto. */
export const mailSettingsVersion = (s: MailSettings): string => editVersion([s.host, s.port, s.secure, s.user, s.fromName, s.fromAddress, s.hasPassword, s.mode]);

export const GMAIL_PRESET = { host: "smtp.gmail.com", port: 465, secure: true } as const;

export const EMPTY_MAIL_SETTINGS: MailSettings = { host: "", port: 465, secure: true, user: "", fromName: "", fromAddress: "", hasPassword: false, mode: "gmail" };

/** Proveedor de correo con preajuste. `hint`: qué usuario y contraseña espera (clave de traducción). */
interface MailPreset {
  id: string;
  label: string;
  host: string;
  port: number;
  secure: boolean;
  /** Usuario fijo que exige el proveedor (SendGrid: «apikey»). */
  user?: string;
  hint: string;
}

export const MAIL_PRESETS: readonly MailPreset[] = [
  { id: "workspace", label: "Google Workspace (buzón con contraseña de aplicación)", host: "smtp.gmail.com", port: 465, secure: true, hint: "Usuario: la dirección del buzón. Contraseña: su contraseña de aplicación (myaccount.google.com/apppasswords, con verificación en dos pasos)." },
  { id: "workspace-relay", label: "Google Workspace (relay SMTP)", host: "smtp-relay.gmail.com", port: 587, secure: false, hint: "Usuario: un buzón de tu dominio. Contraseña: su contraseña de aplicación. Un administrador debe activar el relay SMTP en la consola de Google (Gmail → Enrutamiento)." },
  { id: "brevo", label: "Brevo", host: "smtp-relay.brevo.com", port: 587, secure: false, hint: "Usuario: el login SMTP de Brevo → SMTP y API → SMTP (parece un email). Contraseña: la clave SMTP que generas ahí, no la de tu cuenta." },
  { id: "mandrill", label: "Mailchimp Transactional (Mandrill)", host: "smtp.mandrillapp.com", port: 587, secure: false, hint: "Usuario: cualquier nombre o el email de tu cuenta de Mandrill. Contraseña: una clave de API de los ajustes de Mandrill." },
  { id: "sendgrid", label: "SendGrid", host: "smtp.sendgrid.net", port: 587, secure: false, user: "apikey", hint: "Usuario: la palabra apikey, tal cual. Contraseña: una clave de API de SendGrid con permiso de envío." },
  { id: "ses", label: "Amazon SES", host: "email-smtp.eu-west-1.amazonaws.com", port: 587, secure: false, hint: "Usuario y contraseña: las credenciales SMTP creadas en SES → SMTP settings (no tus claves de AWS). Cambia eu-west-1 por tu región." },
  { id: "mailgun", label: "Mailgun", host: "smtp.mailgun.org", port: 587, secure: false, hint: "Usuario: el login SMTP de las credenciales SMTP del dominio en Mailgun. Contraseña: la de esas credenciales." },
  { id: "microsoft365", label: "Outlook / Microsoft 365", host: "smtp.office365.com", port: 587, secure: false, hint: "Usuario: la dirección del buzón. Contraseña: la del buzón o una contraseña de aplicación (SMTP AUTH debe estar activado)." },
];

/** Preajuste que corresponde a un servidor y puerto (SES vale con cualquier región), o null si es otro. */
export function detectMailPreset(host: string, port: number): MailPreset | null {
  const h = host.trim().toLowerCase();
  if (/^email-smtp\.[a-z0-9-]+\.amazonaws\.com$/.test(h)) return MAIL_PRESETS.find((p) => p.id === "ses")!;
  return MAIL_PRESETS.find((p) => p.host === h && p.port === port) ?? null;
}

const EMAIL_RE = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]{2,}$/;
const HOST_RE = /^[A-Za-z0-9]([A-Za-z0-9.-]{0,253}[A-Za-z0-9])?$/;

const isEmailAddress = (s: string) => s.length <= 200 && EMAIL_RE.test(s);
const isMailHost = (s: string) => HOST_RE.test(s);

/**
 * Modo guardado; sin él (ajustes de versiones anteriores) se deduce del servidor. Con smtp.gmail.com, si el remitente
 * es otra dirección que el usuario o hay nombre de remitente, era un Workspace con alias (antes de la v1.33): «company».
 */
export function parseMailMode(value: string, host: string, from?: { user: string; fromName: string; fromAddress: string }): MailMode {
  if (value === "gmail" || value === "company") return value;
  if (host === "") return "gmail";
  if (host.toLowerCase() !== GMAIL_PRESET.host) return "company";
  if (from && ((from.fromAddress !== "" && from.fromAddress.toLowerCase() !== from.user.toLowerCase()) || from.fromName !== "")) return "company";
  return "gmail";
}

/** Lee los ajustes guardados (AppState); la contraseña solo se indica como presente o no. */
export function parseMailSettings(rows: { key: string; value: string }[]): MailSettings {
  const get = (k: string) => rows.find((r) => r.key === k)?.value ?? "";
  const port = Number(get(MAIL_PORT_KEY));
  const host = get(MAIL_HOST_KEY).trim();
  const user = get(MAIL_USER_KEY).trim();
  const fromName = get(MAIL_FROM_NAME_KEY).trim();
  const fromAddress = get(MAIL_FROM_ADDRESS_KEY).trim();
  return {
    host,
    port: Number.isInteger(port) && port >= 1 && port <= 65535 ? port : 465,
    secure: get(MAIL_SECURE_KEY) === "" ? true : get(MAIL_SECURE_KEY) === "true",
    user,
    fromName,
    fromAddress,
    hasPassword: get(MAIL_PASS_KEY) !== "",
    mode: parseMailMode(get(MAIL_MODE_KEY), host, { user, fromName, fromAddress }),
  };
}

/**
 * Remitente «Nombre <dirección>» (el nombre sin comillas, saltos de línea, ángulos ni barras invertidas: no se puede
 * inyectar una cabecera, y un nombre que acaba en «\» no escapa la comilla de cierre y rompe la dirección).
 */
export function formatFrom(name: string, address: string): string {
  const clean = name.replace(/[\r\n"<>\\]/g, " ").replace(/\s+/g, " ").trim();
  return clean ? `"${clean}" <${address}>` : address;
}

/**
 * Remitente con nombre: si `from` es solo una dirección (sin nombre en Administración, o SMTP_FROM sin él), le pone
 * `fallbackName` (el nombre de la organización o «Pizarro»). Sin nombre, muchos programas de correo muestran solo la
 * dirección y el aviso parece de un desconocido. Si ya trae nombre («Nombre <dirección>»), no se toca.
 */
export function withSenderName(from: string, fallbackName: string): string {
  const f = from.trim();
  if (!f || f.includes("<")) return from;
  return formatFrom(fallbackName.trim() || "Pizarro", f);
}

/** Configuración efectiva para enviar. */
export interface MailConfig {
  /** De dónde sale: variables del servidor, ajustes de Administración o ninguno. */
  source: "env" | "db" | "none";
  host: string;
  port: number;
  secure: boolean;
  /** Solo STARTTLS: no seguir si el servidor no lo ofrece (lo guardado en Administración nunca baja a texto plano). */
  requireTLS: boolean;
  /**
   * Vale cualquier certificado: solo con el servidor en la propia máquina, adonde se puede enviar incluso sin cifrar. El
   * suyo suele ser autofirmado y, sin esto, ofrecer cifrado era peor que no ofrecerlo (no salía ningún email).
   */
  anyCert?: boolean;
  user: string;
  pass: string;
  from: string;
}

type Env = Record<string, string | undefined>;

export const NO_MAIL_CONFIG: MailConfig = { source: "none", host: "", port: 465, secure: true, requireTLS: false, user: "", pass: "", from: "" };

/** Servidor SMTP en la propia máquina: la conexión no sale de ella y puede ir sin cifrar. */
export function isLocalSmtpHost(host: string): boolean {
  const h = host.trim().toLowerCase();
  return h === "localhost" || h === "127.0.0.1" || h === "::1" || h === "[::1]";
}

/** SMTP_PORT, o 465 (el documentado) si está vacía o no es un puerto. */
export function smtpPort(env: Env = process.env): number {
  const n = Number(envText(env.SMTP_PORT) || 465);
  return Number.isInteger(n) && n > 0 && n < 65536 ? n : 465;
}

/** SMTP_ALLOW_PLAINTEXT: «1» o «true» permite, a propósito, enviar sin cifrar a un servidor que no ofrece STARTTLS. */
export function smtpPlaintextAllowed(env: Env = process.env): boolean {
  const v = env.SMTP_ALLOW_PLAINTEXT?.trim().toLowerCase();
  return v === "1" || v === "true";
}

/**
 * Variables SMTP_* del servidor (SMTP_HOST y SMTP_FROM definidos), o null. Con el puerto 465, TLS directo; con otro,
 * STARTTLS obligatorio (si el servidor no lo ofrece no se envía: la contraseña y los enlaces de acceso no viajan en
 * claro), salvo con un servidor local o con SMTP_ALLOW_PLAINTEXT. Lo guardado en Administración tampoco baja nunca a
 * texto plano (resolveMailConfig).
 */
export function envMailConfig(env: Env = process.env): MailConfig | null {
  if (!env.SMTP_HOST || !env.SMTP_FROM) return null;
  const port = smtpPort(env);
  const secure = port === 465;
  const local = isLocalSmtpHost(env.SMTP_HOST);
  const requireTLS = !secure && !local && !smtpPlaintextAllowed(env);
  return { source: "env", host: env.SMTP_HOST, port, secure, requireTLS, ...(local ? { anyCert: true } : {}), user: env.SMTP_USER ?? "", pass: env.SMTP_PASS ?? "", from: env.SMTP_FROM };
}

/** Precedencia: si hay SMTP_* en el servidor mandan; si no, lo guardado (con su contraseña ya descifrada). */
export function resolveMailConfig(env: Env, saved: MailSettings, password: string): MailConfig {
  const fromEnv = envMailConfig(env);
  if (fromEnv) return fromEnv;
  if (!saved.host || !saved.fromAddress) return NO_MAIL_CONFIG;
  return { source: "db", host: saved.host, port: saved.port, secure: saved.secure, requireTLS: !saved.secure, user: saved.user, pass: password, from: formatFrom(saved.fromName, saved.fromAddress) };
}

export interface MailSettingsInput {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  fromName: string;
  fromAddress: string;
  /** Opción elegida en la pantalla (opcional: se conserva el modo deducido del servidor). */
  mode?: MailMode;
}

/** Valida y normaliza el formulario. Devuelve el mensaje de error (en español, clave de traducción) o los datos limpios. */
export function validateMailSettings(input: MailSettingsInput): { ok: true; value: MailSettingsInput } | { ok: false; error: string } {
  const host = String(input.host ?? "").trim();
  const user = String(input.user ?? "").trim();
  const fromName = String(input.fromName ?? "").replace(/[\r\n"<>\\]/g, " ").replace(/\s+/g, " ").trim();
  const fromAddress = String(input.fromAddress ?? "").trim();
  const port = Number(input.port);
  // Sin servidor se desactiva el envío: se guarda vacío y no se exige nada más.
  if (host === "") return { ok: true, value: { host: "", port: 465, secure: true, user: "", fromName: "", fromAddress: "", mode: input.mode === "company" ? "company" : "gmail" } };
  if (!isMailHost(host)) return { ok: false, error: "El servidor SMTP no es válido." };
  if (!Number.isInteger(port) || port < 1 || port > 65535) return { ok: false, error: "El puerto debe estar entre 1 y 65535." };
  if (user.length > 200 || /[\r\n]/.test(user)) return { ok: false, error: "El usuario no es válido." };
  if (fromName.length > 100) return { ok: false, error: "El nombre del remitente es demasiado largo." };
  if (!isEmailAddress(fromAddress)) return { ok: false, error: "El email del remitente no es válido." };
  const mode = parseMailMode(String(input.mode ?? ""), host, { user, fromName, fromAddress });
  return { ok: true, value: { host, port, secure: Boolean(input.secure), user, fromName, fromAddress, mode } };
}

/**
 * Quién se queda fuera al desactivar el email: las personas activas que entran con un código que les llega por ahí (`me`: también
 * quien lo desactiva). Podía ser toda la administración y la pregunta no lo decía.
 */
export function emailCodeWarning(users: { count: number; me: boolean }, t: T): string {
  const { count, me } = users;
  if (!count) return "";
  const who =
    count === 1
      ? me ? t("Tú entras con un código que te llega por email: si sales, no podrás volver a entrar.") : t("1 persona entra con un código que le llega por email y no podrá volver a entrar.")
      : me ? t("{n} personas, y tú entre ellas, entran con un código que les llega por email y no podrán volver a entrar.", { n: count }) : t("{n} personas entran con un código que les llega por email y no podrán volver a entrar.", { n: count });
  return `${who} ${t("Antes hay que cambiar a la app de autenticación en Mi perfil → Verificación en dos pasos.")}`;
}

/** Qué revisar en los fallos de conexión más comunes (el texto del sistema sale en inglés y no lo dice); null si no es uno de ellos. */
export function smtpErrorHint(message: string): string | null {
  if (/wrong version number|Greeting never received/i.test(message)) return "El cifrado no parece el de ese puerto: prueba SSL/TLS con el 465 o STARTTLS con el 587.";
  if (/ECONNREFUSED|ETIMEDOUT|EHOSTUNREACH|ENETUNREACH|Connection timeout/i.test(message)) return "No se llega al servidor: revisa el servidor y el puerto, y que tu proveedor no bloquee la salida de correo.";
  if (/ENOTFOUND|EAI_AGAIN|EDNS/i.test(message)) return "Ese servidor no existe o no se encuentra: revisa cómo está escrito.";
  if (/certificate|ERR_TLS_CERT/i.test(message)) return "El certificado del servidor no es de confianza (autofirmado, caducado o de otro nombre).";
  if (/\b535\b|Invalid login/i.test(message)) return "Usuario o contraseña no aceptados. En Gmail hace falta una contraseña de aplicación.";
  return null;
}

/** Mensaje de error de SMTP apto para mostrar: sin la contraseña ni el usuario, sin saltos de línea y acotado. */
export function sanitizeSmtpError(err: unknown, secrets: string[] = []): string {
  const e = err as { message?: unknown; response?: unknown } | null;
  let text = String(e?.message ?? err ?? "").trim();
  const response = typeof e?.response === "string" ? e.response.trim() : "";
  if (response && !text.includes(response)) text = `${text} (${response})`;
  for (const s of secrets) if (s.length >= 3) text = text.split(s).join("***");
  text = text.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim();
  return text.length > 300 ? `${text.slice(0, 300)}…` : text || "Error desconocido";
}
