import { maxUsersConfig } from "./limits";
import { parseBackupKey } from "./backup-core";
import { trustProxy } from "./client-ip";
import { APP_URL_INVALID_VAR, normalizeAppUrl } from "./app-url";
import { envFlag, envText } from "./env-flag";
import { validTimeZone } from "./format";
import { isLocalSmtpHost, smtpPlaintextAllowed, smtpPort } from "./mail-settings-core";
import { parseWhatsappSettings, resolveWhatsappConfig, TELEGRAM_ENABLED_KEY, TELEGRAM_TOKEN_KEY, telegramMode } from "./messaging-core";

// Parte pura del diagnóstico para soporte (Administración → Ajustes → «Descargar diagnóstico» y node dist/doctor.mjs):
// qué variables se comprueban, cómo se describen sin revelar su valor y cómo se limpian los textos.
// Regla: el informe NUNCA lleva valores de variables, emails, nombres ni mensajes de los logs.

type Env = Record<string, string | undefined>;

/**
 * Variables de la app documentadas (.env.example, deploy/.env.example, README, docs/INSTALL.md). Solo se informa de si
 * están definidas. tests/doctor.test.ts falla si .env.example, deploy/.env.example o la tabla del README documentan una
 * que no esté aquí (salvo las que solo usan Docker Compose o la compilación).
 */
export const DOCUMENTED_ENV_VARS = [
  "DATABASE_URL", "SESSION_SECRET", "TOKEN_SECRET", "TOKEN_SECRET_PREVIOUS", "ENCRYPTION_KEY", "ENCRYPTION_KEY_PREVIOUS",
  "APP_URL", "CANONICAL_REDIRECT", "LANDING_AT_ROOT", "SETUP_TOKEN", "UPLOAD_DIR", "PORT", "NODE_ENV",
  "SEED_ADMIN_EMAIL", "SEED_ADMIN_PASSWORD", "SEED_ADMIN_NAME",
  "MAX_USERS", "MAX_UPLOAD_MB", "DATABASE_POOL_SIZE", "DATABASE_CONNECT_TIMEOUT_MS", "TRUST_PROXY", "LIVE_REFRESH_JITTER_MS", "BCRYPT_WORKERS", "COOKIE_SECURE", "UPLOAD_QUOTA_MB_PER_PROJECT", "UPLOAD_QUOTA_MB_TOTAL",
  "PROJECT_IMPORT_MAX_MB", "PROJECT_TRANSFER_CONCURRENCY", "PDF_WORKER_MAX_MB", "DISK_MIN_FREE_MB",
  "BACKUP_KEY", "BACKUP_PAUSE", "BACKUP_LOCAL_FILES", "BACKUP_EXTERNAL_DIR",
  "BACKUP_S3_ENDPOINT", "BACKUP_S3_BUCKET", "BACKUP_S3_ACCESS_KEY_ID", "BACKUP_S3_SECRET_ACCESS_KEY", "BACKUP_S3_REGION", "BACKUP_S3_PREFIX",
  "APP_TIMEZONE", "LOG_RETENTION_DAYS", "HEALTH_MIN_FREE_MB", "EXIT_ON_UNCAUGHT_EXCEPTION", "UPDATE_CHECK",
  "GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "GOOGLE_WORKSPACE_DOMAIN", "GOOGLE_SHARE_ROLE", "AUTH_GOOGLE_ONLY", "AUTH_ALLOW_ADMIN_PASSWORD",
  "SMTP_HOST", "SMTP_PORT", "SMTP_USER", "SMTP_PASS", "SMTP_FROM", "SMTP_ALLOW_PLAINTEXT", "MAIL_OUTBOX_DIR", "MAIL_OUTBOX_IN_PRODUCTION",
  "WHATSAPP_TOKEN", "WHATSAPP_PHONE_NUMBER_ID", "WHATSAPP_TEMPLATE_NAME", "WHATSAPP_TEMPLATE_LANG", "WHATSAPP_API_VERSION",
] as const;

/** Claves que deben tener al menos 32 caracteres: de ellas se dice también si el valor no sirve (sin decir cuál es). */
const MIN32 = new Set(["SESSION_SECRET", "TOKEN_SECRET", "TOKEN_SECRET_PREVIOUS", "ENCRYPTION_KEY", "ENCRYPTION_KEY_PREVIOUS"]);

/** Interruptores: un valor que no es sí ni no se ignora, y se señala. */
const FLAGS = new Set(["AUTH_GOOGLE_ONLY", "AUTH_ALLOW_ADMIN_PASSWORD", "COOKIE_SECURE", "LANDING_AT_ROOT", "CANONICAL_REDIRECT", "TRUST_PROXY", "MAIL_OUTBOX_IN_PRODUCTION"]);

/** Los interruptores definidos con un valor que no se entiende (se avisa al arrancar). */
export const invalidFlags = (env: Env = process.env): string[] => [...FLAGS].filter((name) => env[name]?.trim() && envFlag(env[name]) === undefined);

type EnvPresence = "set" | "unset" | "invalid";

/** Nombre → «set» / «unset» (o «invalid» si una clave está definida pero no es válida). Nunca el valor. */
export function envPresence(env: Env = process.env): Record<string, EnvPresence> {
  const out: Record<string, EnvPresence> = {};
  for (const name of DOCUMENTED_ENV_VARS) {
    const v = env[name];
    if (v === undefined || v.trim() === "") out[name] = "unset";
    else if (MIN32.has(name) && v.length < 32) out[name] = "invalid";
    else if (FLAGS.has(name) && envFlag(v) === undefined) out[name] = "invalid";
    else if (name === "BACKUP_KEY" && !parseBackupKey(v)) out[name] = "invalid";
    // Mal escrita, la app la ignora (lib/format.ts): sin esta marca no se vería por qué no manda la variable.
    else if (name === "APP_TIMEZONE" && !validTimeZone(v.trim())) out[name] = "invalid";
    // Solo vale «1»/«true» (o «0»/«false»): otro valor no permite enviar sin cifrar y se señala.
    // Un MAX_USERS que no es un número no cuenta: no se aplica ningún tope (lib/limits.ts).
    else if (name === "MAX_USERS" && maxUsersConfig(env).source === "invalid") out[name] = "invalid";
    else if (name === "SMTP_ALLOW_PLAINTEXT" && !["1", "true", "0", "false"].includes(v.trim().toLowerCase())) out[name] = "invalid";
    else out[name] = "set";
  }
  return out;
}

/** ¿Qué está activado? (las mismas condiciones que la app: lib/google.ts, lib/mail.ts, lib/notify.ts, lib/auth-policy.ts) */
export function configFlags(env: Env = process.env) {
  const google = Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET && env.APP_URL);
  const outbox = Boolean(env.MAIL_OUTBOX_DIR?.trim() && (env.NODE_ENV !== "production" || envFlag(env.MAIL_OUTBOX_IN_PRODUCTION) === true));
  return {
    google,
    googleWorkspaceDomain: Boolean(env.GOOGLE_WORKSPACE_DOMAIN),
    authGoogleOnly: envFlag(env.AUTH_GOOGLE_ONLY) === true && google,
    smtp: Boolean(env.SMTP_HOST && env.SMTP_FROM),
    mailOutbox: outbox,
    email: outbox || Boolean(env.SMTP_HOST && env.SMTP_FROM),
    // Solo con las variables WHATSAPP_* (el diagnóstico completo lo corrige con lo guardado en Ajustes: messagingFlags).
    whatsapp: Boolean(env.WHATSAPP_TOKEN && env.WHATSAPP_PHONE_NUMBER_ID && env.WHATSAPP_TEMPLATE_NAME),
    backups: Boolean(parseBackupKey(env.BACKUP_KEY)),
    separateTokenSecret: Boolean(env.TOKEN_SECRET?.trim()),
    separateEncryptionKey: Boolean(env.ENCRYPTION_KEY?.trim()),
    keyRotationInProgress: Boolean(env.TOKEN_SECRET_PREVIOUS?.trim() || env.ENCRYPTION_KEY_PREVIOUS?.trim()),
    // ¿Se toma la IP del cliente de X-Real-IP / X-Forwarded-For? (TRUST_PROXY o, sin ella, Docker y Railway)
    trustProxy: trustProxy(env),
  };
}

/**
 * Avisos de configuración para quien lee el diagnóstico (sin valores). `smtp_starttls_required`: con SMTP_HOST en otra
 * máquina, un puerto distinto de 465 y sin SMTP_ALLOW_PLAINTEXT, el envío exige STARTTLS (envMailConfig,
 * mail-settings-core.ts). Antes se enviaba sin cifrar si el servidor no lo ofrecía; tras actualizar, con un servidor
 * así los emails dejan de salir.
 */
export function configWarnings(env: Env = process.env): { code: string; text: string }[] {
  const out: { code: string; text: string }[] = [];
  const host = env.SMTP_HOST?.trim();
  if (host && !isLocalSmtpHost(host) && smtpPort(env) !== 465 && !smtpPlaintextAllowed(env)) {
    out.push({
      code: "smtp_starttls_required",
      text: "SMTP_HOST apunta a otro servidor con un puerto distinto de 465: ahora se exige STARTTLS. Si el servidor no lo ofrece, los emails no salen; usa el puerto 465 (TLS directo) o, para un relay de la red privada sin TLS, SMTP_ALLOW_PLAINTEXT=1 (todo irá en claro).",
    });
  }
  if (envText(env.SMTP_PORT) && String(smtpPort(env)) !== envText(env.SMTP_PORT)) {
    out.push({ code: "smtp_port_invalid", text: "SMTP_PORT no es un número de puerto: se usa el 465." });
  }
  if (env[APP_URL_INVALID_VAR] || (env.APP_URL?.trim() && !normalizeAppUrl(env.APP_URL))) {
    out.push({
      code: "app_url_invalid",
      text: "APP_URL no es una dirección válida y no se usa: escríbela entera, como https://pizarro.example.com. Hasta entonces, los enlaces de los emails y Google no funcionan bien.",
    });
  }
  // --max-old-space-size vale para todo el proceso: anula el resourceLimits del worker de PDF (report-render.ts), y un PDF
  // demasiado grande ya no falla solo, sino que puede tumbar la app. Node ya ajusta su montón al límite del contenedor.
  if (/--max-old-space-size/.test(env.NODE_OPTIONS ?? "")) {
    out.push({
      code: "node_options_heap",
      text: "NODE_OPTIONS lleva --max-old-space-size: vale para todo el proceso y anula el techo de memoria del generador de PDF (PDF_WORKER_MAX_MB), así que un PDF demasiado grande puede tumbar la app. Quítalo: Node ajusta su memoria al límite del contenedor.",
    });
  }
  // Docker Compose la pasaba como --max-old-space-size (hasta la 1.66); ya no se usa.
  if (env.APP_HEAP_MB?.trim()) {
    out.push({ code: "app_heap_mb_unused", text: "APP_HEAP_MB ya no se usa: Node ajusta su memoria al límite del contenedor (APP_MEM_LIMIT). Puedes borrarla de deploy/.env." });
  }
  // Railway da 0 s entre SIGTERM y SIGKILL si no se le pide margen: sin la variable (guía de Railway,
  // docs/web/instalar.md#railway) cada despliegue corta lo que esté a medias. Las instalaciones anteriores a la 1.70 no
  // la tienen. Con el margen solo en el panel (Teardown) también sale: Pizarro no lo ve y solo aprovecha 5 s (shutdown.ts).
  const railway = Boolean(env.RAILWAY_ENVIRONMENT || env.RAILWAY_PROJECT_ID);
  if (railway && !(Number(env.RAILWAY_DEPLOYMENT_DRAINING_SECONDS) > 0)) {
    out.push({
      code: "railway_no_draining",
      text: "Falta RAILWAY_DEPLOYMENT_DRAINING_SECONDS=15 en las variables del servicio de Railway: sin ella, Railway corta el apagado y una subida, un email o un registro a medias se pierde en cada despliegue. Añádela en Variables (vale desde el siguiente despliegue).",
    });
  }
  return out;
}

/**
 * Telegram y WhatsApp (Administración → Integraciones y variables WHATSAPP_*), sin valores: si están configurados y activos,
 * de dónde sale cada dato de WhatsApp y cómo recibe Pizarro los mensajes del bot (webhook o sondeo).
 */
export function messagingFlags(env: Env, rows: { key: string; value: string }[], channels: { telegram: number; whatsapp: number; whatsappPending: number } | null = null) {
  const has = (k: string) => rows.some((r) => r.key === k && r.value.trim() !== "");
  const telegramConfigured = has(TELEGRAM_TOKEN_KEY);
  const saved = parseWhatsappSettings(rows);
  // El token no se descifra: basta saber si está guardado.
  const wa = resolveWhatsappConfig(env, saved, saved.hasToken ? "saved" : "");
  return {
    telegram: telegramConfigured && rows.some((r) => r.key === TELEGRAM_ENABLED_KEY && r.value === "true"),
    telegramConfigured,
    telegramMode: telegramMode(env.APP_URL).mode,
    whatsapp: wa.active,
    whatsappConfigured: wa.complete,
    // Nombres que el limpiador del informe no tacha (quita los campos llamados token, phone…).
    whatsappSources: { credential: wa.sources.token, numberId: wa.sources.phoneNumberId, template: wa.sources.templateName, language: wa.sources.templateLang },
    whatsappLegacyTemplate: wa.legacy,
    ...(channels ? { connectedChannels: channels } : {}),
  };
}

/** ¿El nombre de la variable sugiere un secreto? (sus valores se buscan y se tachan en todo el informe) */
const SECRET_NAME = /SECRET|KEY|PASS|TOKEN|DATABASE_URL|CLIENT_ID|PHONE_NUMBER/i;
/** Claves de objeto que nunca se copian al informe. */
const SECRET_FIELD = /pass(word)?|token|secret|authorization|cookie|phone|email|^name$|userName|^ip$/i;

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
/** Credenciales dentro de una URL (postgresql://usuario:clave@host). */
const URL_CREDENTIALS = /\b([a-z][a-z0-9+.-]*:\/\/)[^\s/@:]+(:[^\s/@]*)?@/gi;
/** Cadenas largas tipo token/clave (base64, hex) de 24 caracteres o más. */
const LONG_TOKEN = /[A-Za-z0-9+/_-]{24,}={0,2}/g;
/** Raíz del nombre de una copia: es larga, pero solo lleva la fecha, y sin ella no se sabe de qué copia habla el informe. */
const BACKUP_NAME = /(pizarro-backup-\d{8}T\d{6}Z)/;

export interface ScrubContext {
  /** Valores concretos que deben desaparecer: los de las variables con aspecto de secreto, nombres de personas… */
  literals: string[];
  /** Rutas del servidor que se sustituyen por un marcador (p. ej. UPLOAD_DIR → «[UPLOAD_DIR]»). */
  paths?: Record<string, string>;
  /** Tachar también cadenas largas tipo token (por defecto sí). No en la pasada final: romperían nombres de migraciones. */
  tokens?: boolean;
  /** Quitar campos con nombre sensible (email, name, token…) de los objetos (por defecto sí). */
  dropFields?: boolean;
}

/** Valores de las variables de entorno con aspecto de secreto (los que hay que buscar y tachar). */
export function secretEnvValues(env: Env = process.env): string[] {
  return Object.entries(env)
    .filter(([k, v]) => SECRET_NAME.test(k) && typeof v === "string" && v.trim().length >= 8)
    .map(([, v]) => v!);
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Limpia un texto: sin secretos conocidos, credenciales de URL, emails, nombres conocidos ni tokens largos. */
export function scrubText(text: string, ctx: ScrubContext): string {
  let s = text;
  // Primero los más largos: un valor que contiene a otro no deja restos.
  for (const lit of [...new Set(ctx.literals)].filter((l) => l && l.trim().length >= 3).sort((a, b) => b.length - a.length)) {
    s = s.replace(new RegExp(escapeRe(lit), "gi"), "[oculto]");
  }
  for (const [p, label] of Object.entries(ctx.paths ?? {}).sort((a, b) => b[0].length - a[0].length)) {
    if (p && p.length > 1) s = s.split(p).join(label);
  }
  s = s.replace(URL_CREDENTIALS, "$1[oculto]@").replace(EMAIL, "[email]");
  // Al partir por los nombres de copia (con paréntesis en la expresión), quedan en las posiciones impares.
  if (ctx.tokens !== false) s = s.split(BACKUP_NAME).map((part, i) => (i % 2 ? part : part.replace(LONG_TOKEN, "[token]"))).join("");
  return s.length > 300 ? `${s.slice(0, 300)}…` : s;
}

/** Copia limpia de un valor cualquiera: textos limpiados y campos sensibles fuera. */
export function scrubDeep(value: unknown, ctx: ScrubContext, depth = 0): unknown {
  if (value === null || value === undefined) return null;
  if (typeof value === "string") return scrubText(value, ctx);
  if (typeof value === "number" || typeof value === "boolean") return value;
  if (typeof value === "bigint") return Number(value);
  if (value instanceof Date) return value.toISOString();
  if (depth > 6) return "[…]";
  if (Array.isArray(value)) return value.slice(0, 500).map((v) => scrubDeep(v, ctx, depth + 1));
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (ctx.dropFields !== false && SECRET_FIELD.test(k)) continue;
      out[k] = scrubDeep(v, ctx, depth + 1);
    }
    return out;
  }
  return null;
}

interface MigrationStatus {
  folder: number;
  applied: number;
  /** En la carpeta pero sin aplicar (falta `prisma migrate deploy`). */
  pending: string[];
  /** Aplicadas en la BD pero que esta versión no conoce (BD más nueva que la app). */
  unknown: string[];
  /** Empezadas y sin terminar ni deshacer (hay que resolverlas a mano). */
  failed: string[];
  /** No se encontró la carpeta de migraciones (solo se informa de lo aplicado). */
  folderFound: boolean;
}

export function migrationStatus(
  folder: string[] | null,
  rows: { migration_name: string; finished_at: Date | null; rolled_back_at: Date | null }[],
): MigrationStatus {
  const applied = rows.filter((r) => r.finished_at && !r.rolled_back_at).map((r) => r.migration_name);
  const failed = rows.filter((r) => !r.finished_at && !r.rolled_back_at).map((r) => r.migration_name);
  const appliedSet = new Set(applied);
  const folderSet = new Set(folder ?? []);
  return {
    folder: folder?.length ?? 0,
    applied: applied.length,
    pending: folder ? folder.filter((m) => !appliedSet.has(m)).sort() : [],
    unknown: folder ? applied.filter((m) => !folderSet.has(m)).sort() : [],
    failed: failed.sort(),
    folderFound: folder !== null,
  };
}

/** Recuento de errores y avisos de las últimas 24 h por acción (sin mensajes). */
export function groupLogCounts(rows: { level: string; action: string; _count: { _all: number } }[]) {
  const out: { level: string; action: string; count: number }[] = rows
    .filter((r) => r.level === "error" || r.level === "warn")
    .map((r) => ({ level: r.level, action: r.action, count: r._count._all }));
  return out.sort((a, b) => b.count - a.count || a.action.localeCompare(b.action));
}
