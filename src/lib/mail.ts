import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";
import { randomBytes } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { PassThrough, type Readable } from "node:stream";
import { after } from "next/server";
import nodemailer from "nodemailer";
import { resolveAppUrl } from "./app-url";
import { envFlag } from "./env-flag";
import { escapeHtml } from "./html-escape";
import { logEvent, logText } from "./log";
import { getInstanceSettings } from "./instance";
import { loadMailConfig, peekMailConfig, savedMailEnabled } from "./mail-config";
import { withSenderName, type MailConfig } from "./mail-settings-core";
import { logMailError, maskEmailsIn } from "./mask-email";
import { detached, isShuttingDown, onShutdown, trackInFlight } from "./shutdown";

// Envío de emails: SMTP con nodemailer. La configuración sale de las variables SMTP_* del servidor o, si no hay, de lo
// que un administrador guarda en Administración → Integraciones (lib/mail-config.ts). Con MAIL_OUTBOX_DIR (solo desarrollo y
// pruebas) cada email se guarda como JSON en esa carpeta en vez de enviarse.

let outboxWarned = false;

/**
 * Carpeta del buzón de pruebas, o null si no se usa. En producción se ignora (los enlaces de acceso y los
 * códigos acabarían en disco y nadie recibiría los emails) salvo que MAIL_OUTBOX_IN_PRODUCTION=1 lo permita
 * explícitamente (p. ej. pruebas locales con `npm start`); al ignorarla se avisa en el registro.
 */
export function outboxDir(env: NodeJS.ProcessEnv = process.env): string | null {
  const dir = env.MAIL_OUTBOX_DIR?.trim();
  if (!dir) return null;
  if (env.NODE_ENV !== "production" || envFlag(env.MAIL_OUTBOX_IN_PRODUCTION) === true) return dir;
  if (!outboxWarned && env === process.env) {
    outboxWarned = true;
    const message = "MAIL_OUTBOX_DIR está definida en producción y se ignora: los emails se envían por SMTP (o no se envían si no hay SMTP). Quítala de las variables del servicio.";
    console.error(`[mail] ${message}`);
    logEvent({ level: "error", category: "system", action: "mail.outboxIgnored", label: { k: message } });
  }
  return null;
}

export function emailEnabled(): boolean {
  return Boolean(outboxDir() || savedMailEnabled());
}

/** URL pública de la app; todos los enlaces de los emails salen de aquí, nunca de la petición. */
export function appUrl(): string {
  // Sin APP_URL, la dirección pública de Railway (lib/app-url.ts, la misma regla que el arranque).
  return (resolveAppUrl().url ?? "http://localhost:3000").replace(/\/$/, "");
}

export { escapeHtml };

/** Pie de los avisos, el resumen y el informe: la dirección del remitente no la lee nadie. */
export const noReplyNote = (t: (key: string) => string): string => t("No respondas a este email: contesta en Pizarro.");

/**
 * Enlace del pie para dejar de recibir un tipo de email (avisos, resumen, informe; ver lib/unsubscribe.ts): una línea de
 * texto plano y el enlace en HTML. Vacío sin enlace.
 */
export function unsubscribeFooter(url: string | undefined, t: (key: string) => string): { text: string; html: string } {
  if (!url) return { text: "", html: "" };
  const label = t("Dejar de recibir estos emails");
  return { text: `${label}: ${url}\n`, html: `<br><a href="${escapeHtml(url)}" style="color:#64748b">${escapeHtml(label)}</a>` };
}

interface Transport {
  t: ReturnType<typeof nodemailer.createTransport>;
  signature: string;
  /** Envíos en curso por este transporte (en su cola o en la conexión). */
  sending: number;
  /** Sustituido (otra configuración) o cerrado al apagar: se cierra en cuanto termina su último envío. */
  retired: boolean;
}

// En globalThis: instrumentation.ts (el apagado) y las rutas se compilan en paquetes distintos y deben ver el mismo.
const mailState = ((globalThis as unknown as { __pzMailTransport?: { current: Transport | null } }).__pzMailTransport ??= { current: null });

/** Cierra el transporte si ya no se usa: los envíos que esperan en su cola salen antes (cerrarlo los haría fallar). */
function closeIfDone(tr: Transport): void {
  if (tr.retired && tr.sending === 0) tr.t.close();
}

function retire(tr: Transport): void {
  tr.retired = true;
  closeIfDone(tr);
}

/**
 * Transporte de nodemailer con una conexión SMTP que se reutiliza (`pool`, una sola: los servidores de correo limitan
 * las conexiones a la vez y los envíos van en fila). Antes cada email abría su conexión, con su TLS y su AUTH. Si el
 * servidor la cierra (o se cae), nodemailer la quita y abre otra con el siguiente envío; un email cuya conexión se cierra
 * a medias vuelve a la cola, y la que lleva `socketTimeout` (15 s) sin usarse la cierra nodemailer: se reutiliza dentro de
 * una ráfaga de envíos (un resumen a muchas personas), que es donde ahorra. Se
 * rehace cuando cambia la configuración (al guardar los ajustes o cambiar las variables) y se cierra al apagar.
 */
function mailer(c: MailConfig): Transport {
  const signature = JSON.stringify(c);
  const cur = mailState.current;
  if (cur && cur.signature === signature) return cur;
  if (cur) retire(cur);
  const t = nodemailer.createTransport({
    pool: true,
    maxConnections: 1,
    host: c.host,
    port: c.port,
    secure: c.secure,
    requireTLS: c.requireTLS,
    ...(c.anyCert ? { tls: { rejectUnauthorized: false } } : {}),
    auth: c.user ? { user: c.user, pass: c.pass } : undefined,
    connectionTimeout: 10_000,
    socketTimeout: 15_000,
  });
  t.use("stream", (mail, done) => {
    const content = (mail.data as { pzContent?: ContentState }).pzContent;
    if (content) mail.message.processFunc((input: Readable) => watchContent(input, content));
    done();
  });
  // Un fallo de la conexión ya llega al envío que la usaba; esto solo evita un «error» sin escuchar.
  t.on("error", (err) => logMailError("[mail] conexión SMTP", err));
  return (mailState.current = { t, signature, sending: 0, retired: false });
}

/** Cierra la conexión SMTP (al apagar): los envíos en curso terminan antes. El siguiente envío abriría otra. */
export function closeMailTransport(): void {
  const cur = mailState.current;
  if (!cur) return;
  mailState.current = null;
  retire(cur);
}

onShutdown("mail", closeMailTransport);

interface MailAttachment {
  filename: string;
  content: Buffer;
  contentType?: string;
}

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  html?: string;
  attachments?: MailAttachment[];
  /** Cabeceras propias de este email (List-Unsubscribe…), además de las de todo email de Pizarro. */
  headers?: Record<string, string>;
  /** A quién se responde (p. ej. quien envía un informe y pide respuesta). */
  replyTo?: string;
  /**
   * El remitente va como «Pizarro <dirección de envío>», sin el nombre de la organización ni el configurado: para los
   * emails que salen de la instalación hacia fuera (informes al equipo de Pizarro), que no deben decir de quién es.
   */
  plainSender?: boolean;
}

/**
 * Cabeceras de todo email de Pizarro: lo envía un programa, no una persona (RFC 3834). Así los contestadores automáticos
 * («Estoy de vacaciones…») no responden y Outlook/Exchange no manda sus respuestas automáticas a la dirección del
 * remitente, que nadie lee.
 */
const AUTO_MAIL_HEADERS: Readonly<Record<string, string>> = { "Auto-Submitted": "auto-generated", "X-Auto-Response-Suppress": "All" };

/** Remitente efectivo: sin nombre configurado, el de la organización (Administración → Ajustes) o «Pizarro». */
async function senderOf(from: string): Promise<string> {
  if (!from || from.includes("<")) return from;
  return withSenderName(from, (await getInstanceSettings()).orgName);
}

/** «Pizarro <dirección>»: solo la dirección de envío, sin el nombre que lleve (ver MailMessage.plainSender). */
function plainSenderOf(from: string): string {
  const address = (/<([^<>]+)>\s*$/.exec(from)?.[1] ?? from).trim();
  return address ? withSenderName(address, "Pizarro") : from;
}

/** ¿Ha empezado a salir el contenido? Desde ahí, un corte no dice si el servidor se ha quedado con el email. */
interface ContentState {
  started: boolean;
}

/** nodemailer solo lee el mensaje (`pipe`) cuando el servidor ha aceptado DATA: ahí se anota que el contenido sale. */
function watchContent(input: Readable, content: ContentState): Readable {
  const out = new PassThrough();
  const pipe = out.pipe.bind(out);
  out.pipe = <T extends NodeJS.WritableStream>(destination: T, options?: { end?: boolean }) => {
    content.started = true;
    return pipe(destination, options);
  };
  input.on("error", (err) => out.destroy(err));
  input.pipe(out);
  return out;
}

const CONNECTION_ERRORS = new Set(["ECONNECTION", "ETIMEDOUT", "ESOCKET", "EDNS"]);

/**
 * ¿Es un fallo pasajero que se puede repetir sin riesgo de mandar el email dos veces? Un 4xx (el servidor dice que no lo
 * ha aceptado) o un fallo de conexión o DNS antes de mandar el contenido. Ni los 5xx ni las credenciales.
 */
function transientMailError(err: unknown, contentStarted: boolean): boolean {
  const e = err as { code?: unknown; responseCode?: unknown } | null;
  const code = String(e?.code ?? "");
  if (code === "EAUTH") return false;
  if (typeof e?.responseCode === "number" && e.responseCode > 0) return e.responseCode >= 400 && e.responseCode < 500;
  return !contentStarted && CONNECTION_ERRORS.has(code);
}

// Los que se cortaron con el contenido ya mandado y sin respuesta: el servidor puede habérselo quedado y entregarlo.
const unconfirmed = new WeakSet<object>();

/**
 * ¿Falló `sendMail` sin que se sepa si el email llegará? El servidor recibió el mensaje entero y cortó, o tardó de más en
 * contestar (un antivirus). Quien manda de forma periódica lo da por enviado: repetirlo mandaría el mismo una y otra vez.
 */
export const mailUnconfirmed = (err: unknown): boolean => typeof err === "object" && err !== null && unconfirmed.has(err);

/** Espera antes del único reintento (las pruebas la acortan). */
export const mailRetry = { delayMs: 60_000 };
/** Reintentos esperando a la vez, como mucho: con el correo caído no se acumulan sin fin. */
const MAX_PENDING_RETRIES = 200;

// En globalThis, como el transporte. Cada entrada da por fallido su reintento sin esperar más (al apagar).
const pendingRetries = ((globalThis as unknown as { __pzMailRetries?: Set<() => void> }).__pzMailRetries ??= new Set<() => void>());
onShutdown("mail-retry", () => {
  for (const giveUp of [...pendingRetries]) giveUp();
});

/** Dentro de sendMailInBackground nadie espera la respuesta: sendMail aguarda al reintento antes de fallar. */
const waitsForRetry = new AsyncLocalStorage<boolean>();

/** Resultado final de un envío: `error` null si ha salido; `deferred` si se sabe después de haber vuelto sendMailRetrying. */
type Settle = (error: Error | null, deferred: boolean) => void | Promise<void>;

/**
 * Envía un email y, si el fallo es pasajero (transientMailError), lo intenta UNA vez más al cabo de `mailRetry.delayMs`,
 * en memoria. Resuelve tras el primer intento, sin esperar al reintento; `settle` se llama una sola vez, con el resultado.
 */
export function sendMailRetrying(m: MailMessage, settle: Settle): Promise<void> {
  return trackInFlight(async () => {
    const { error, transient } = await tryMail(m);
    if (error && transient && !isShuttingDown() && pendingRetries.size < MAX_PENDING_RETRIES) {
      logMailError("[mail] fallo pasajero, se reintentará", error);
      scheduleRetry(m, error, settle);
      return;
    }
    await settle(error, false);
  });
}

/**
 * Un solo intento, sin lanzar: `transient` dice si el fallo es pasajero y se puede repetir sin riesgo de mandarlo dos
 * veces. Para quien guarda el reintento por su cuenta (los avisos, en la base: notify.ts).
 */
export function tryMail(m: MailMessage): Promise<{ error: Error | null; transient: boolean }> {
  return trackInFlight(async () => {
    const content: ContentState = { started: false };
    try {
      await deliverMail(m, content);
      return { error: null, transient: false };
    } catch (err) {
      return { error: err as Error, transient: transientMailError(err, content.started) };
    }
  });
}

function scheduleRetry(m: MailMessage, first: Error, settle: Settle): void {
  const finish = (retry: boolean) => {
    pendingRetries.delete(giveUp);
    clearTimeout(timer);
    // Trabajo nuevo para el apagado: el envío que lo programó ya ha terminado.
    void detached(() =>
      trackInFlight(async () => {
        let error: Error | null = first;
        try {
          if (retry) {
            await deliverMail(m);
            error = null;
          }
        } catch (err) {
          error = err as Error;
        }
        await settle(error, true);
      }),
    ).catch((err) => console.error("[mail] reintento", err));
  };
  const giveUp = () => finish(false);
  const timer = setTimeout(() => finish(true), mailRetry.delayMs);
  timer.unref?.();
  pendingRetries.add(giveUp);
}

/**
 * Envía un email; lanza si falla (en segundo plano, después de reintentar lo pasajero). El apagado ordenado del servidor
 * espera a los envíos en curso (lib/shutdown.ts).
 */
export function sendMail(m: MailMessage): Promise<void> {
  if (!waitsForRetry.getStore()) return trackInFlight(() => deliverMail(m));
  return new Promise<void>((resolve, reject) => {
    sendMailRetrying(m, (error) => (error ? reject(error) : resolve())).catch(reject);
  });
}

async function deliverMail(m: MailMessage, content: ContentState = { started: false }): Promise<void> {
  const dir = outboxDir();
  // Con el buzón de pruebas no se toca la BD: solo se anota el remitente conocido.
  const config = dir ? peekMailConfig() : await loadMailConfig();
  if (dir) {
    // Llevan enlaces y códigos de acceso: solo legibles por el usuario del proceso.
    await mkdir(dir, { recursive: true, mode: 0o700 });
    const base = `${Date.now()}-${randomBytes(4).toString("hex")}`;
    // Los adjuntos se guardan como ficheros junto al JSON (que solo anota nombre y tamaño).
    const { attachments, headers, plainSender, ...rest } = m;
    const saved: { filename: string; bytes: number; file: string }[] = [];
    for (const [i, a] of (attachments ?? []).entries()) {
      const file = `${base}-${i}.attachment`;
      await writeFile(join(dir, file), a.content, { mode: 0o600 });
      saved.push({ filename: a.filename, bytes: a.content.length, file });
    }
    await writeFile(join(dir, `${base}.json`), JSON.stringify({ from: (plainSender && config.from ? plainSenderOf(config.from) : config.from) || null, headers: { ...AUTO_MAIL_HEADERS, ...headers }, ...rest, ...(saved.length ? { attachments: saved } : {}), createdAt: new Date().toISOString() }, null, 2), { mode: 0o600 });
    return;
  }
  if (!config.host) throw new Error("El envío de emails no está configurado.");
  const { plainSender, ...message } = m;
  const from = plainSender ? plainSenderOf(config.from) : await senderOf(config.from);
  const tr = mailer(config);
  tr.sending++;
  try {
    const data = { from, ...message, headers: { ...AUTO_MAIL_HEADERS, ...m.headers }, pzContent: content };
    await tr.t.sendMail(data);
  } catch (err) {
    const e = err as { code?: unknown; responseCode?: unknown } | null;
    if (e && content.started && !e.responseCode && CONNECTION_ERRORS.has(String(e.code))) unconfirmed.add(e);
    throw err;
  } finally {
    tr.sending--;
    closeIfDone(tr);
  }
}

/** `send`, repitiendo una vez al cabo de un minuto los envíos con un fallo pasajero. Solo donde nadie espera la respuesta. */
export const withMailRetry = <R>(send: () => Promise<R>): Promise<R> => waitsForRetry.run(true, send);

/**
 * Envía un email tras responder a la persona (los avisos no deben alargar la petición ni delatar
 * si existe una cuenta). Los fallos solo se registran. `send` devuelve false si al final no había nada que enviar.
 */
export function sendMailInBackground(label: string, send: () => Promise<void | false>): void {
  const run = () => trackInFlight(runSend);
  const runSend = async () => {
    try {
      if ((await withMailRetry(send)) === false) return;
      logEvent({ category: "auth", action: "auth.emailSent", label: { k: "Email enviado: {what}", p: { what: logText(label) } } });
    } catch (err) {
      logMailError(`[mail] ${label}`, err);
      logEvent({ level: "error", category: "auth", action: "auth.emailFailed", label: { k: "Fallo al enviar el email ({what}): {error}", p: { what: logText(label), error: logText(maskEmailsIn((err as Error).message)) } } });
    }
  };
  try {
    after(run);
  } catch {
    void run();
  }
}
