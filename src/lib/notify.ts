import "server-only";
import { isShuttingDown, trackInFlight } from "./shutdown";
import { after } from "next/server";
import type { Prisma } from "@/generated/prisma/client";
import { intlLocale, makeT, toLocale, type Locale, type T } from "../i18n/core";
import { projectUsersWhere } from "./access";
import { actionContext } from "./action-context";
import { db } from "./db";
import { appUrl, emailEnabled, escapeHtml, noReplyNote, mailRetry, tryMail, unsubscribeFooter, type MailMessage } from "./mail";
import { ellipsize } from "./graphemes";
import type { Label } from "./undo-label";
import { logEvent, logText } from "./log";
import { maskEmail, maskEmailsIn } from "./mask-email";
import { excerpt as makeExcerpt, extractMentionIds, mentionsToPlain } from "./mentions";
import { ACCESS_APPROVED_EXCERPT, EXTERNAL_EXCERPT_PREFIX, externalExcerpt, externalNotice, isAccessApproved, noticeActorName, notificationHeadline, projectNoticeActor, projectNoticePath, quotesWriting, shareRevokedExcerpt, shareRevokedParts, type NotificationKind } from "./notification-text";
import { loadMessagingConfig, type MessagingConfig } from "./messaging-config";
import {
  CHANNEL_LIMIT_PER_HOUR, channelUsable, channelWants, classifyFailure, maskPhone, noticeBody, noticeLinkLabel, quoteIntro, scrubSecrets, telegramNoticeText, type ChannelPrefs, type NoticeMessage,
  whatsappLocale,
} from "./messaging-core";
import { disconnectTelegramChat, sendTelegramMessage } from "./telegram";
import { sendWhatsappNotice } from "./whatsapp";
import { followerIds } from "./followers";
import { noticeTimer } from "./notice-timer";
import { rateLimit, releaseRateLimit } from "./rate-limit";
import { publishUnread } from "./realtime";
import { reserveWhatsappNotice } from "./whatsapp-quota";
import { EMAIL_PREF_FIELD, noticeEmailKind } from "./unsubscribe-core";
import { unsubscribeLinks } from "./unsubscribe-links";
import { pushIcon, pushWanted, PUSH_USER_SELECT, sendPushToUser } from "./web-push";
import { PUSH_LIMIT_PER_HOUR } from "./web-push-core";
import { pushNoticeMessage } from "./web-push-text";
import { waitingEmail } from "./waiting-email";

// Avisos (menciones, asignaciones, cambios de fecha, comentarios y respuestas): en la app (tabla Notification), por
// email (SMTP), por los canales que cada persona conecta en Mi perfil → Avisos (Telegram y WhatsApp, si el
// administrador los ha activado en Administración → Integraciones) y como aviso push a los dispositivos que haya activado
// (lib/web-push.ts; gratis y sin configurar nada). Los envíos externos se hacen tras responder al usuario (after), para
// que avisar no añada espera.

export { emailEnabled };

/** Datos de un aviso para el email y los mensajes (mismo contenido en todos los canales). */
type MentionMessage = NoticeMessage;

/**
 * Email de un aviso: asunto, texto plano y HTML (todo el contenido del usuario va escapado). Lo que ha escrito una
 * persona (comentario, respuesta, texto con la mención) va como cita suya: «Ana ha escrito:» y el extracto en un bloque
 * de cita, separado de la cabecera, para que un nombre o un texto no pueda pasar por un mensaje de Pizarro.
 * `unsubscribeUrl`: el enlace del pie para dejar de recibir este tipo de aviso (lib/unsubscribe.ts).
 */
export function mentionEmail(m: MentionMessage, t: T = makeT("es"), opts: { unsubscribeUrl?: string } = {}) {
  const type = m.type ?? "MENTION";
  // Sin repetir el título en una asignación (ya va en el asunto y en la cabecera).
  const body = noticeBody(m, t);
  const quoted = body !== "" && quotesWriting(type);
  // Las comillas del título van en la plantilla traducida: «…» en español, “…” en inglés. Recortado como en Telegram y
  // WhatsApp: un título de cientos de caracteres no cabe en el asunto (muchos programas lo cortan o lo parten).
  const task = t("«{title}»", { title: ellipsize(m.taskTitle.replace(/\s+/g, " ").trim(), 120) });
  const subject = notificationHeadline(type, t, { actor: m.actorName, task, excerpt: m.excerpt, note: m.note });
  const open = noticeLinkLabel(m, t);
  const optOut = t("Puedes desactivar estos avisos en «Mi perfil» de Pizarro.");
  const noReply = noReplyNote(t);
  const unsub = unsubscribeFooter(opts.unsubscribeUrl, t);
  const intro = quoted ? quoteIntro(m, t) : "";
  const bodyText = !body ? "" : quoted ? `\n\n${intro}\n${body.split("\n").map((l) => `> ${l}`).join("\n")}` : `:\n\n${body}`;
  const text = `${subject} (${m.projectName})${bodyText}\n\n${open}: ${m.url}\n\n${optOut}\n${unsub.text}${noReply}\n`;
  // Todo lo que viene de una persona va escapado en el HTML, también la columna de SHARE_REVOKED (sale del extracto).
  const column = type === "SHARE_REVOKED" ? escapeHtml(shareRevokedParts(m.excerpt).column) : undefined;
  const headline = notificationHeadline(type, t, { actor: `<strong>${escapeHtml(m.actorName)}</strong>`, task: `<strong>${escapeHtml(task)}</strong>`, excerpt: m.excerpt, column, note: m.note });
  const quote = `<blockquote style="margin:${quoted ? "4px" : "12px"} 0 12px;padding:8px 12px;border-left:4px solid #6366f1;background:#f8fafc;color:#334155">${escapeHtml(body)}</blockquote>`;
  const html = `<div lang="${t("es")}" style="font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;font-size:15px;color:#0f172a;max-width:560px">
<p>${headline} · ${escapeHtml(m.projectName)}</p>
${quoted ? `<p style="margin:12px 0 0;color:#475569">${escapeHtml(intro)}</p>\n` : ""}${body ? quote : ""}
<p><a href="${escapeHtml(m.url)}" style="display:inline-block;background:#4f46e5;color:#fff;padding:9px 16px;border-radius:8px;text-decoration:none">${escapeHtml(open)}</a></p>
<p style="color:#64748b;font-size:12px">${escapeHtml(optOut)}<br>${escapeHtml(noReply)}${unsub.html}</p></div>`;
  return { subject, text, html };
}

/**
 * Datos de un aviso de proyecto (PROJECT_TO_TEAM, REPORT_UNSUBSCRIBED) para el email y los mensajes: el proyecto ocupa
 * el lugar de la tarea y el extracto (la cuenta borrada o quien se dio de baja), el del autor.
 */
function projectNoticeMessage(n: { type: NotificationKind; excerpt: string; project: { id: string; name: string }; actor?: { name: string } | null; taskId?: string | null }, locale: Locale, t: T): MentionMessage {
  return {
    type: n.type,
    locale: intlLocale(locale),
    // En una petición de acceso quien provoca el aviso es una persona (actor); en los demás, lo que guarda el extracto.
    actorName: (n.type === "ACCESS_REQUEST" ? n.actor?.name : projectNoticeActor(n.type, n.excerpt)) || (n.type === "ACCESS_REQUEST" ? t("Alguien") : t("Usuario eliminado")),
    taskTitle: n.project.name,
    projectName: n.project.name,
    excerpt: n.excerpt,
    url: `${appUrl()}${projectNoticePath(n.type, n.project.id, { excerpt: n.excerpt, taskId: n.taskId })}`,
  };
}

/** Casillas de email de una persona que decide emailWanted (Mi perfil → Avisos → Notificaciones por email). */
type EmailPrefs = {
  /** Casilla principal: apagada, no sale ningún email de avisos. */
  emailNotices: boolean;
  notifyEmail: boolean;
  notifyAssignedEmail: boolean;
  notifyDueEmail: boolean;
  notifyCommentEmail: boolean;
  notifyAdminEmail: boolean;
  /** Frecuencia de los emails sobre proyectos: true = en el resumen diario, no al momento. */
  dailyDigest: boolean;
};

/**
 * ¿Sale ahora, al momento, el email de este tipo de aviso? (en la app se crean siempre). Casilla principal apagada: ninguno.
 * Los de administración (noticeEmailKind «admin») salen siempre al momento si su casilla está marcada. Los demás, solo si
 * la frecuencia es «Al momento» y está marcada la casilla de su grupo; con «Resumen diario» van en el resumen (gatherDigest).
 * Los recordatorios de «Esperando» van con las fechas límite (como en Telegram y WhatsApp, channelWants) y las menciones
 * en notas, con las de tareas.
 */
export function emailWanted(type: NotificationKind, u: EmailPrefs): boolean {
  if (!u.emailNotices) return false;
  const kind = noticeEmailKind(type);
  if (kind === "admin") return u.notifyAdminEmail;
  return !u.dailyDigest && u[EMAIL_PREF_FIELD[kind]];
}

/**
 * ¿Puede salir este aviso por fuera ahora? Email solo con el correo configurado en la instalación (emailEnabled),
 * Telegram/WhatsApp solo si están activados y conectados (channelsFor) y push solo con algún dispositivo suscrito
 * (pushWanted). Es lo que cuenta «con envío externo» en Logs: sin email ni canales, las preferencias de la persona (el
 * email de menciones viene activado) no cuentan.
 */
function externalWanted(type: NotificationKind, u: Parameters<typeof emailWanted>[1] & Parameters<typeof pushWanted>[1] & { channels: ChannelRow[] }, cfg: MessagingConfig): boolean {
  return (emailEnabled() && emailWanted(type, u)) || channelsFor(type, u.channels, cfg).length > 0 || pushWanted(type, u);
}

const CHANNEL_SELECT = { channel: true, address: true, verifiedAt: true, consentAt: true, notifyMention: true, notifyAssigned: true, notifyDue: true, notifyComment: true } as const;
/** Preferencias de envío externo de una persona: email por tipo, sus canales y sus avisos push. */
const EMAIL_PREFS_SELECT = { emailNotices: true, notifyEmail: true, notifyAssignedEmail: true, notifyDueEmail: true, notifyCommentEmail: true, notifyAdminEmail: true, dailyDigest: true } as const;
const EXTERNAL_PREFS_SELECT = { ...EMAIL_PREFS_SELECT, channels: { select: CHANNEL_SELECT }, ...PUSH_USER_SELECT } as const;
type ChannelRow = { channel: "TELEGRAM" | "WHATSAPP"; address: string; verifiedAt: Date | null; consentAt: Date | null } & ChannelPrefs;

/**
 * Canales por los que puede salir este aviso ahora: activados por el administrador, conectados y queridos para este tipo.
 * Las peticiones de acceso (ACCESS_REQUEST) no salen por Telegram ni WhatsApp: solo campana, email y push.
 */
function channelsFor(type: NotificationKind, channels: ChannelRow[], cfg: MessagingConfig): ChannelRow[] {
  if (type === "ACCESS_REQUEST") return [];
  return channels.filter((ch) =>
    (ch.channel === "TELEGRAM" ? cfg.telegram.active : cfg.whatsapp.active) && channelUsable(ch, type, cfg.whatsapp.legacy) && channelWants(type, ch));
}

/**
 * Envía por email, Telegram, WhatsApp y push los avisos indicados (tras responder). Con `emailRetry`, solo el segundo
 * intento de su email (retryNoticeEmails): lo demás ya salió o falló. Exportada para los tests.
 */
export async function deliver(notificationIds: string[], { emailRetry = false }: { emailRetry?: boolean } = {}): Promise<void> {
  if (!notificationIds.length) return;
  const messaging = await loadMessagingConfig();
  // Sin email ni canales activados, solo puede salir algo por push (si alguno de los destinatarios tiene un dispositivo).
  if (!emailEnabled() && !messaging.telegram.active && !messaging.whatsapp.active && !(await db.pushSubscription.findFirst({ where: { user: { notifications: { some: { id: { in: notificationIds } } } } }, select: { id: true } }))) return;
  const rows = await db.notification.findMany({
    where: { id: { in: notificationIds } },
    select: {
      id: true,
      type: true,
      excerpt: true,
      deliveryError: true,
      user: { select: { id: true, name: true, email: true, locale: true, active: true, ...EMAIL_PREFS_SELECT, channels: { select: CHANNEL_SELECT }, ...PUSH_USER_SELECT } },
      actor: { select: { name: true } },
      task: { select: { id: true, title: true, project: { select: { id: true, name: true, isPrivate: true } } } },
      project: { select: { id: true, name: true, isPrivate: true } },
      document: { select: { id: true, name: true, deletedAt: true, project: { select: { id: true, name: true, isPrivate: true } } } },
    },
  });
  /** Proyecto del aviso: el de su tarea, el de su nota o, en un aviso de proyecto, el suyo. */
  const projectOf = (n: (typeof rows)[number]) => n.task?.project ?? n.document?.project ?? n.project;
  // El envío sale después de crear el aviso: se vuelve a comprobar que cada persona sigue pudiendo ver el
  // proyecto (p. ej. la han sacado de un proyecto privado entre medias). Si no, no sale nada por fuera.
  const allowed = new Set<string>();
  const byProject = new Map<string, { isPrivate: boolean; userIds: string[] }>();
  for (const n of rows) {
    const project = projectOf(n);
    if (!project) continue;
    const entry = byProject.get(project.id) ?? { isPrivate: project.isPrivate, userIds: [] };
    entry.userIds.push(n.user.id);
    byProject.set(project.id, entry);
  }
  for (const [projectId, { isPrivate, userIds }] of byProject) {
    const ok = await db.user.findMany({ where: mentionRecipientsWhere({ isPrivate }, userIds, projectId), select: { id: true } });
    for (const u of ok) allowed.add(`${projectId}:${u.id}`);
  }
  // Los recordatorios de «Esperando» de una persona van en un solo email, el mismo resultado para todos (los demás canales,
  // uno por aviso).
  const waiting = Map.groupBy(emailEnabled() ? rows.filter((n) => n.type === "WAITING" && n.task && n.user.active && allowed.has(`${n.task.project.id}:${n.user.id}`) && emailWanted(n.type, n.user)) : [], (n) => n.user.id);
  const waitingSent = new Map<string, { update: { emailSentAt?: Date; emailRetryAt?: Date }; errors: string[] }>();
  // Los avisos push salen en paralelo con el resto (un servicio push lento no retrasa el email ni el Telegram de los
  // demás destinatarios); al final se espera a todos y cada aviso guarda su resultado.
  const finishing: Promise<void>[] = [];
  for (const n of rows) {
    const project = projectOf(n);
    if (!project || !n.user.active) continue;
    const taskId = n.task?.id ?? null;
    if (!allowed.has(`${project.id}:${n.user.id}`)) {
      logEvent({ category: "notify", action: "notify.skippedNoAccess", label: { k: "Envío externo omitido: {name} ya no tiene acceso al proyecto", p: { name: n.user.name } }, userId: n.user.id, userName: n.user.name, projectId: project.id, details: { notificationId: n.id, taskId } });
      continue;
    }
    const locale = toLocale(n.user.locale);
    const t = makeT(locale);
    // Mención en una nota: por email solo con «Al momento» (el resumen la recoge aparte) y por push; Telegram y WhatsApp no.
    if (n.document) {
      finishing.push(deliverNoteMention({ ...n, document: n.document }, project, locale, t, emailRetry).catch((err) => console.error("[notify] envío", err)));
      continue;
    }
    // ACCESS_REQUEST es un aviso de proyecto aunque lleve la tarea del enlace (solo para abrirla al dar el acceso).
    const msg: MentionMessage = n.task && n.type !== "ACCESS_REQUEST"
      ? {
          type: n.type,
          locale: intlLocale(locale),
          actorName: noticeActorName(n.actor?.name, n.excerpt, t("Alguien")),
          taskTitle: mentionsToPlain(n.task.title),
          projectName: project.name,
          excerpt: n.excerpt,
          url: `${appUrl()}/p/${project.id}?task=${n.task.id}`,
        }
      : // Aviso de proyecto: en la cabecera va el proyecto (en lugar de la tarea) y la cuenta borrada (el extracto).
        projectNoticeMessage({ type: n.type, excerpt: n.excerpt, project, actor: n.actor, taskId }, locale, t);
    const update: { emailSentAt?: Date; emailRetryAt?: Date; whatsappSentAt?: Date; telegramSentAt?: Date; pushSentAt?: Date; deliveryError?: string } = {};
    const errors: string[] = [];
    const base = { category: "notify", userId: n.user.id, userName: n.user.name, projectId: project.id };
    const pushing = emailRetry ? Promise.resolve() : deliverPush(n, msg, t, project.id, taskId, update, errors).catch((err) => {
      errors.push(`push: ${(err as Error).message}`);
    });
    // «Te han dado acceso» solo sale en la app y por push: el email de «te han añadido» ya lo manda addMemberToProject.
    const group = waiting.get(n.user.id) ?? [];
    if (n.type === "WAITING" && group.length > 1) {
      let result = waitingSent.get(n.user.id);
      if (!result) {
        waitingSent.set(n.user.id, (result = { update: {}, errors: [] }));
        await sendNoticeEmail({
          user: n.user,
          project,
          message: () => {
            const unsub = unsubscribeLinks(noticeEmailKind(n.type), n.user.id, n.user.email);
            const items = group.map((g) => ({ title: ellipsize(mentionsToPlain(g.task!.title), 120), projectId: g.task!.project.id, projectName: g.task!.project.name, url: `${appUrl()}/p/${g.task!.project.id}?task=${g.task!.id}`, days: Number.parseInt(g.excerpt, 10) || 0 }));
            return { to: n.user.email, ...waitingEmail(items, { baseUrl: appUrl(), unsubscribeUrl: unsub.page }, t), headers: unsub.headers };
          },
          sent: { k: "Email de aviso ({type}) enviado a {name}", p: { type: n.type, name: n.user.name } },
          details: { notificationIds: group.map((g) => g.id), to: maskEmail(n.user.email) },
          retry: emailRetry,
          ...result,
        });
      }
      Object.assign(update, result.update);
      errors.push(...result.errors);
    } else if (emailEnabled() && emailWanted(n.type, n.user) && !isAccessApproved(n.type, n.excerpt)) {
      // Con su enlace de baja (solo este grupo de avisos) y las cabeceras de la baja en un clic.
      await sendNoticeEmail({
        user: n.user,
        project,
        message: () => {
          const unsub = unsubscribeLinks(noticeEmailKind(n.type), n.user.id, n.user.email);
          return { to: n.user.email, ...mentionEmail(msg, t, { unsubscribeUrl: unsub.page }), headers: unsub.headers };
        },
        sent: { k: "Email de aviso ({type}) enviado a {name}", p: { type: n.type, name: n.user.name } },
        details: { notificationId: n.id, taskId, to: maskEmail(n.user.email) },
        retry: emailRetry,
        update,
        errors,
      });
    }
    for (const ch of emailRetry ? [] : channelsFor(n.type, n.user.channels, messaging)) {
      const name = ch.channel === "TELEGRAM" ? "Telegram" : "WhatsApp";
      const key = ch.channel === "TELEGRAM" ? "telegram" : "whatsapp";
      const details = { notificationId: n.id, taskId, type: n.type, ...(ch.channel === "WHATSAPP" ? { to: maskPhone(ch.address) } : {}) };
      // Tope por persona y canal: una avalancha de avisos no se convierte en una avalancha de mensajes (ni de gasto).
      if (!rateLimit(`notify:${key}:${n.user.id}`, CHANNEL_LIMIT_PER_HOUR[ch.channel], 60 * 60_000)) {
        if (rateLimit(`notify:${key}:${n.user.id}:warned`, 1, 60 * 60_000)) logEvent({ ...base, level: "warn", action: `notify.${key}RateLimited`, label: { k: "Tope de {max} mensajes por hora de {channel} alcanzado para {name}: los siguientes avisos de esta hora solo quedan en la app", p: { max: CHANNEL_LIMIT_PER_HOUR[ch.channel], channel: name, name: n.user.name } }, details });
        continue;
      }
      // Tope diario de WhatsApp para toda la instalación (cuesta dinero): al llegar, este aviso no sale por WhatsApp (los
      // demás canales, igual) y queda una sola línea en Logs al día. No gasta el tope por persona.
      if (ch.channel === "WHATSAPP") {
        const quota = await reserveWhatsappNotice(messaging.whatsapp.dailyLimit);
        if (!quota.ok) {
          releaseRateLimit(`notify:${key}:${n.user.id}`);
          if (quota.firstBlocked) logEvent({ category: "notify", level: "warn", action: "notify.whatsappDailyLimit", label: { k: "Tope diario de {max} mensajes de WhatsApp alcanzado: hasta mañana, los avisos solo quedan en la app y en los demás canales", p: { max: messaging.whatsapp.dailyLimit } }, details: { day: quota.day, max: messaging.whatsapp.dailyLimit } });
          continue;
        }
      }
      const t0 = performance.now();
      try {
        if (ch.channel === "TELEGRAM") {
          await sendTelegramMessage(messaging.telegram.token, ch.address, telegramNoticeText(msg, t));
          update.telegramSentAt = new Date();
        } else {
          // Sin la plantilla en inglés, el aviso va entero en español (ver whatsappLocale).
          const waLocale = whatsappLocale(messaging.whatsapp, locale);
          const tw = waLocale === locale ? t : makeT(waLocale);
          const waMsg = waLocale === locale ? msg : n.task ? { ...msg, locale: intlLocale(waLocale), actorName: noticeActorName(n.actor?.name, n.excerpt, tw("Alguien")) } : projectNoticeMessage({ type: n.type, excerpt: n.excerpt, project }, waLocale, tw);
          await sendWhatsappNotice(messaging.whatsapp, ch.address, waMsg, tw, waLocale === "en");
          update.whatsappSentAt = new Date();
        }
        logEvent({ ...base, action: `notify.${key}`, label: { k: "{channel}: aviso ({type}) enviado a {name}", p: { channel: name, type: n.type, name: n.user.name } }, durationMs: performance.now() - t0, details });
      } catch (err) {
        const reason = scrubSecrets((err as Error).message, [messaging.telegram.token, messaging.whatsapp.token, ch.address]);
        errors.push(`${key}: ${reason}`);
        logEvent({ ...base, level: "error", action: `notify.${key}Failed`, label: { k: "Fallo al enviar {channel} a {name}: {error}", p: { channel: name, name: n.user.name, error: logText(reason) } }, durationMs: performance.now() - t0, details });
        // Telegram 403: la persona bloqueó el bot o borró el chat. Se desconecta para no seguir intentándolo.
        if (ch.channel === "TELEGRAM" && classifyFailure("TELEGRAM", err) === "disconnect") await disconnectTelegramChat(ch.address, "send-failed").catch(() => {});
      }
    }
    finishing.push(
      pushing.then(() => saveDelivery(n, update, errors)).catch((err) => console.error("[notify] envío", err)),
    );
  }
  await Promise.all(finishing);
}

/** Guarda en el aviso cómo ha ido cada envío. En el reintento del email, sin perder los fallos de los demás canales. */
async function saveDelivery(
  n: { id: string; deliveryError: string | null },
  update: { emailSentAt?: Date; emailRetryAt?: Date; whatsappSentAt?: Date; telegramSentAt?: Date; pushSentAt?: Date; deliveryError?: string },
  errors: string[],
): Promise<void> {
  if (errors.length) {
    console.error("[notify]", n.id, maskEmailsIn(errors.join(" | ")));
    update.deliveryError = [...errors, n.deliveryError].filter(Boolean).join(" | ").slice(0, 500);
  }
  if (!Object.keys(update).length) return;
  // updateMany: el aviso puede haberse retirado mientras salía (deshacer una asignación).
  await db.notification.updateMany({ where: { id: n.id }, data: update });
  if (update.emailRetryAt) armEmailRetry(update.emailRetryAt);
}

/**
 * Email de un aviso. Un fallo pasajero del servidor de correo se reintenta una vez al rato (`emailRetryAt`, en la base) y
 * entonces nada se da por fallido hasta saber cómo ha ido. Con `retry`, este es ese segundo intento, el último.
 */
async function sendNoticeEmail(o: {
  user: { id: string; name: string };
  project: { id: string };
  message: () => MailMessage;
  sent: Label;
  details: Record<string, unknown>;
  retry: boolean;
  update: { emailSentAt?: Date; emailRetryAt?: Date };
  errors: string[];
}): Promise<void> {
  const base = { category: "notify", userId: o.user.id, userName: o.user.name, projectId: o.project.id };
  const t0 = performance.now();
  let error: Error | null;
  try {
    const sent = await tryMail(o.message());
    error = sent.error;
    if (error && sent.transient && !o.retry) {
      console.error("[notify] fallo pasajero del email, se reintentará", maskEmailsIn(error.message));
      o.update.emailRetryAt = new Date(Date.now() + mailRetry.delayMs);
      return;
    }
  } catch (err) {
    error = err as Error;
  }
  if (!error) {
    o.update.emailSentAt = new Date();
    logEvent({ ...base, action: "notify.email", label: o.sent, durationMs: performance.now() - t0, details: o.details });
    return;
  }
  o.errors.push(`email: ${error.message}`);
  logEvent({ ...base, level: "error", action: "notify.emailFailed", label: { k: "Fallo al enviar email a {name}: {error}", p: { name: o.user.name, error: logText(maskEmailsIn(error.message)) } }, durationMs: performance.now() - t0, details: o.details });
}

/** Emails que se reintentan de una vez: pocos, porque salen en serie y el servidor de correo puede tardar en contestar. */
const RETRY_BATCH = 10;
/** Mientras se reintenta, el aviso queda reclamado este tiempo: si el proceso cae a medias, otra pasada lo recoge después. */
const RETRY_CLAIM_MS = 10 * 60_000;
/** Un email de hace más que esto ya no se reintenta: el aviso lleva un día en la campana. */
const RETRY_GIVE_UP_MS = 24 * 60 * 60_000;

/**
 * Segundo intento de los emails que fallaron por algo pasajero, cuando les toca (`now`, inyectable para los tests); también
 * los que dejó pendientes un proceso que se reinició. Vuelve a mirarlo todo como la primera vez: si la persona ha perdido
 * el acceso, ya no quiere esos emails o la nota se borró, no sale. Devuelve cuántos ha intentado.
 */
export async function retryNoticeEmails(now: Date = new Date()): Promise<number> {
  let tried = 0;
  const started = Date.now();
  while (!isShuttingDown()) {
    const claimUntil = new Date(now.getTime() + (Date.now() - started) + RETRY_CLAIM_MS);
    const rows = await db.$queryRaw<{ id: string; createdAt: Date }[]>`
      WITH due AS (
        SELECT "id", "userId", "type" FROM "Notification" WHERE "emailRetryAt" <= ${now} ORDER BY "emailRetryAt" LIMIT ${RETRY_BATCH} FOR UPDATE SKIP LOCKED
      )
      UPDATE "Notification" SET "emailRetryAt" = ${claimUntil} WHERE "id" IN (SELECT "id" FROM due)
        -- Los de «Esperando» de una persona iban en un solo email: se reintentan juntos.
        OR ("type" = 'WAITING' AND "emailRetryAt" <= ${now} AND "userId" IN (SELECT "userId" FROM due WHERE "type" = 'WAITING'))
      RETURNING "id", "createdAt"`;
    if (!rows.length) break;
    const fresh = rows.filter((r) => now.getTime() - r.createdAt.getTime() <= RETRY_GIVE_UP_MS).map((r) => r.id);
    await deliver(fresh, { emailRetry: true });
    // Hecho: salió, falló del todo o ya no tocaba. Si algo de arriba lanza, siguen reclamados y se repite más tarde.
    await db.notification.updateMany({ where: { id: { in: rows.map((r) => r.id) } }, data: { emailRetryAt: null } });
    tried += fresh.length;
  }
  return tried;
}

const armEmailRetry = noticeTimer("notice-emails", () => retryNoticeEmails(), async () =>
  (await db.notification.findFirst({ where: { emailRetryAt: { not: null } }, orderBy: { emailRetryAt: "asc" }, select: { emailRetryAt: true } }))?.emailRetryAt ?? null);

/**
 * Aviso push a los dispositivos de la persona, si lo quiere para este tipo (pushWanted), con su tope por hora (como
 * Telegram). El texto lleva quién y qué tarea o nota, y el proyecto; nunca lo escrito (pushNoticeMessage).
 */
async function deliverPush(
  n: { id: string; type: NotificationKind; user: { id: string; name: string } & Parameters<typeof pushWanted>[1] },
  msg: MentionMessage,
  t: T,
  projectId: string,
  taskId: string | null,
  update: { pushSentAt?: Date },
  errors: string[],
): Promise<void> {
  if (!pushWanted(n.type, n.user)) return;
  const details = { notificationId: n.id, taskId, type: n.type };
  if (!rateLimit(`notify:push:${n.user.id}`, PUSH_LIMIT_PER_HOUR, 60 * 60_000)) {
    if (rateLimit(`notify:push:${n.user.id}:warned`, 1, 60 * 60_000)) logEvent({ category: "notify", level: "warn", action: "notify.pushRateLimited", label: { k: "Tope de {max} avisos push por hora alcanzado para {name}: los siguientes avisos de esta hora solo quedan en la app", p: { max: PUSH_LIMIT_PER_HOUR, name: n.user.name } }, userId: n.user.id, userName: n.user.name, projectId, details });
    return;
  }
  const r = await sendPushToUser(n.user, pushNoticeMessage(msg, t, appUrl(), await pushIcon(), n.id), { projectId, details });
  if (r.sent) update.pushSentAt = new Date();
  if (r.failed) errors.push(`push: ${r.errors.join(", ")}`);
}

/**
 * Email de una mención en una nota (deliver), si la persona lo quiere al momento (emailWanted: menciones marcadas y frecuencia «Al momento»), y aviso push si
 * tiene marcadas las menciones para push, mientras la nota siga fuera de la papelera. El email lleva su propio enlace de
 * baja (el de las menciones). Sin Telegram ni WhatsApp: el texto de una nota se guarda solo cada pocos
 * segundos y WhatsApp cuesta dinero; en la campana sale siempre. El push es gratis y ya tiene su tope por persona y
 * hora (y notifyNoteMentions no repite el aviso de la misma nota en 10 minutos).
 */
async function deliverNoteMention(
  n: { id: string; type: NotificationKind; excerpt: string; deliveryError: string | null; actor: { name: string } | null; document: { id: string; name: string; deletedAt: Date | null }; user: { id: string; name: string; email: string } & EmailPrefs & Parameters<typeof pushWanted>[1] },
  project: { id: string; name: string; isPrivate: boolean },
  locale: Locale,
  t: T,
  emailRetry: boolean,
): Promise<void> {
  if (n.document.deletedAt) return;
  const msg: MentionMessage = {
    type: "MENTION",
    note: true,
    locale: intlLocale(locale),
    actorName: noticeActorName(n.actor?.name, n.excerpt, t("Alguien")),
    taskTitle: n.document.name,
    projectName: project.name,
    excerpt: n.excerpt,
    url: `${appUrl()}/p/${project.id}/docs?doc=${n.document.id}`,
  };
  const details = { notificationId: n.id, documentId: n.document.id, to: maskEmail(n.user.email) };
  const update: { emailSentAt?: Date; emailRetryAt?: Date; pushSentAt?: Date; deliveryError?: string } = {};
  const errors: string[] = [];
  const pushing = emailRetry ? Promise.resolve() : deliverPush({ id: n.id, type: n.type, user: n.user }, msg, t, project.id, null, update, errors);
  if (emailEnabled() && emailWanted("MENTION", n.user)) {
    await sendNoticeEmail({
      user: n.user,
      project,
      message: () => {
        const unsub = unsubscribeLinks("mention", n.user.id, n.user.email);
        return { to: n.user.email, ...mentionEmail(msg, t, { unsubscribeUrl: unsub.page }), headers: unsub.headers };
      },
      sent: { k: "Email de mención en una nota enviado a {name}", p: { name: n.user.name } },
      details,
      retry: emailRetry,
      update,
      errors,
    });
  }
  await pushing.catch((err) => {
    errors.push(`push: ${(err as Error).message}`);
  });
  await saveDelivery(n, update, errors);
}

/**
 * Avisos de las menciones NUEVAS de una nota de Documentación al guardarla (saveNoteRow): quien aparece en `after` y no
 * en `before`, sin quien escribe, activo y con acceso al proyecto. En la campana siempre (enlaza a la nota); por email
 * según «Menciones en tareas y notas» y la frecuencia de sus emails (al momento o en el resumen diario). Para no avisar de más con el guardado automático
 * (cada pocos segundos), a la misma persona por la misma nota no se le crea otro aviso en 10 minutos (quitar y volver a
 * poner una mención mientras se escribe no avisa dos veces). El extracto es el párrafo de la mención. Devuelve a quién avisa.
 */
export async function notifyNoteMentions(opts: { actorId: string; documentId: string; projectId: string; before: string; after: string }): Promise<string[]> {
  const old = new Set(extractMentionIds(opts.before));
  const ids = extractMentionIds(opts.after).filter((id) => !old.has(id) && id !== opts.actorId);
  if (!ids.length) return [];
  const project = await db.project.findUnique({ where: { id: opts.projectId }, select: { isPrivate: true } });
  if (!project) return [];
  const people = await db.user.findMany({ where: mentionRecipientsWhere(project, ids, opts.projectId), select: { id: true, ...EMAIL_PREFS_SELECT, ...PUSH_USER_SELECT } });
  if (!people.length) return [];
  const recent = await db.notification.findMany({
    where: { documentId: opts.documentId, type: "MENTION", userId: { in: people.map((p) => p.id) }, createdAt: { gte: new Date(Date.now() - DEDUPE_MINUTES * 60_000) } },
    select: { userId: true },
  });
  const skip = new Set(recent.map((r) => r.userId));
  const fresh = people.filter((p) => !skip.has(p.id));
  if (!fresh.length) return [];
  const created = await db.notification.createManyAndReturn({
    data: fresh.map((p) => ({ userId: p.id, actorId: opts.actorId, documentId: opts.documentId, type: "MENTION" as const, excerpt: mentionContext(opts.after, p.id) })),
    select: { id: true, userId: true },
  });
  publishUnread(created.map((c) => c.userId));
  // Email al momento o aviso push, con el tope por hora de quien escribe (como los demás avisos que provoca una persona).
  const now = new Set(fresh.filter((p) => (emailEnabled() && emailWanted("MENTION", p)) || pushWanted("MENTION", p)).map((p) => p.id));
  const toDeliver = (await withinHourly(created.filter((c) => now.has(c.userId)), opts.actorId, () => opts.projectId)).map((c) => c.id);
  logEvent({
    category: "notify", action: "notify.note_mention", label: { k: "{n} aviso(s) de mención en una nota creados ({external} con envío externo al momento)", p: { n: created.length, external: toDeliver.length } },
    userId: opts.actorId, projectId: opts.projectId,
    details: { documentId: opts.documentId, recipients: created.map((c) => c.userId), skippedRecent: [...skip] },
  });
  await deliverLater(toDeliver);
  return created.map((c) => c.userId);
}

/** Extracto de una mención en una nota: el párrafo (o línea) donde está la primera mención de esa persona. */
function mentionContext(text: string, userId: string): string {
  for (const block of text.split(/\n\s*\n/)) {
    if (extractMentionIds(block).includes(userId)) return makeExcerpt(block);
  }
  return makeExcerpt(text);
}

/**
 * Quién puede recibir un aviso entre los mencionados: activos y con acceso al proyecto. Con un proyecto
 * privado, solo sus miembros (y solo los mencionados).
 */
export function mentionRecipientsWhere(project: { isPrivate: boolean }, ids: string[], projectId: string): Prisma.UserWhereInput {
  return {
    id: { in: ids },
    active: true,
    ...projectUsersWhere(project, projectId),
  };
}

/**
 * Añade a la gente al seguimiento de la tarea sin tocar a quien ya figura (si dejó de seguirla, sigue sin seguirla).
 * Devuelve a cuántos ha añadido.
 */
export async function followTask(taskId: string, userIds: string[]): Promise<number> {
  const ids = [...new Set(userIds)];
  if (!ids.length) return 0;
  return (await db.taskFollower.createMany({ data: ids.map((userId) => ({ taskId, userId })), skipDuplicates: true })).count;
}

/** Quién sigue la tarea ahora mismo (creador, asignado y filas de seguimiento), sin los excluidos. */
export async function taskFollowerIds(taskId: string, exclude: string[] = []): Promise<string[]> {
  const task = await db.task.findUnique({ where: { id: taskId }, select: { createdById: true, assigneeId: true, followers: { select: { userId: true, muted: true } } } });
  if (!task) return [];
  return followerIds({ createdById: task.createdById, assigneeId: task.assigneeId, rows: task.followers }, exclude);
}

/**
 * Crea avisos de mención para los usuarios indicados que estén activos, no sean el autor
 * y puedan ver el proyecto. Devuelve a quién ha avisado. Quien es mencionado pasa a seguir la tarea.
 */
export async function notifyMentions(opts: {
  actorId: string;
  taskId: string;
  projectId: string;
  recipientIds: string[];
  text: string;
  /** Comentario en el que se menciona (para actualizar el aviso al editarlo o borrarlo). */
  commentId?: string;
}): Promise<string[]> {
  const n = await notifyTask({ type: "MENTION", actorId: opts.actorId, taskId: opts.taskId, projectId: opts.projectId, recipientIds: opts.recipientIds, excerpt: makeExcerpt(opts.text), commentId: opts.commentId });
  if (n.recipients.length) await followTask(opts.taskId, n.recipients);
  return n.recipients;
}

/**
 * Avisos que creó un comentario, para cambiar su extracto al editarlo, deshacer la edición o borrarlo. Los que llevan
 * `commentId` se localizan por él; los anteriores a esa columna, por la heurística de antes: del mismo autor, creados
 * en el primer minuto del comentario y con el extracto de su texto actual (`body`).
 */
function commentNoticesWhere(c: { id: string; taskId: string; authorId: string | null; createdAt: Date; body: string }): Prisma.NotificationWhereInput {
  const legacy: Prisma.NotificationWhereInput[] = c.authorId
    ? [{
        commentId: null, taskId: c.taskId, actorId: c.authorId, type: { in: ["COMMENT", "REPLY", "MENTION"] }, excerpt: makeExcerpt(c.body),
        createdAt: { gte: c.createdAt, lte: new Date(c.createdAt.getTime() + 60_000) },
      }]
    : [];
  return { OR: [{ commentId: c.id }, ...legacy] };
}

/**
 * Cambia el texto de los avisos de un comentario: se vacía al borrarlo (o deshacerlo) y vuelve al devolverlo o editarlo.
 * Los de un comentario hecho desde fuera llevan en el extracto quién lo escribió (externalExcerpt): eso se conserva y solo
 * cambia el texto (antes se vaciaba todo y el aviso pasaba a decir «Alguien ha comentado…»).
 */
export async function setCommentNoticesText(
  client: Pick<Prisma.TransactionClient, "notification">,
  c: Parameters<typeof commentNoticesWhere>[0],
  text: string,
): Promise<void> {
  const where = commentNoticesWhere(c);
  const external = await client.notification.findMany({ where: { AND: [where, { excerpt: { startsWith: EXTERNAL_EXCERPT_PREFIX } }] }, select: { id: true, excerpt: true } });
  const byExcerpt = new Map<string, string[]>();
  for (const n of external) {
    const ext = externalNotice(n.excerpt);
    const next = ext ? externalExcerpt(ext.author, ext.what, text) : text;
    byExcerpt.set(next, [...(byExcerpt.get(next) ?? []), n.id]);
  }
  for (const [excerpt, ids] of byExcerpt) await client.notification.updateMany({ where: { id: { in: ids } }, data: { excerpt } });
  await client.notification.updateMany({ where: { AND: [where, { NOT: { excerpt: { startsWith: EXTERNAL_EXCERPT_PREFIX } } }] }, data: { excerpt: text } });
}

/**
 * Crea avisos (en la app, siempre) del tipo indicado para quienes estén activos, no sean el autor y
 * puedan ver el proyecto (en uno privado, solo sus miembros). Devuelve los destinatarios.
 */
export async function notifyTask(opts: {
  type: NotificationKind;
  /** Quien provoca el aviso; null = el sistema (recordatorios), a quien no se excluye de los destinatarios. */
  actorId: string | null;
  taskId: string;
  projectId: string;
  recipientIds: string[];
  excerpt: string;
  /** Comentario que provoca el aviso (COMMENT, REPLY y MENTION de un comentario). */
  commentId?: string;
  /** Tope propio de sus envíos externos, si no es el de la acción en curso (ActionContext.notifyBucket). */
  bucket?: { key: string; limit: number } | null;
  /** Fuera de una petición (planificador): el envío externo se hace aquí mismo, sin `after`. */
  immediate?: boolean;
  /**
   * En vez de enviarlo por fuera, lo apunta aquí: quien llama manda juntos (deliver) los avisos de una misma persona. Del tope
   * por hora gastan uno entre todos.
   */
  collect?: string[];
}): Promise<{ recipients: string[] }> {
  const ids = [...new Set(opts.recipientIds.filter((id) => id !== opts.actorId))];
  if (!ids.length) return { recipients: [] };
  const project = await db.project.findUnique({ where: { id: opts.projectId }, select: { isPrivate: true } });
  if (!project) return { recipients: [] };
  const recipients = await db.user.findMany({
    where: mentionRecipientsWhere(project, ids, opts.projectId),
    select: { id: true },
  });
  if (!recipients.length) return { recipients: [] };
  const created = await db.notification.createManyAndReturn({
    data: recipients.map((r) => ({ userId: r.id, actorId: opts.actorId, taskId: opts.taskId, type: opts.type, excerpt: opts.excerpt, commentId: opts.commentId ?? null })),
    select: { id: true, userId: true },
  });
  publishUnread(created.map((c) => c.userId));
  const createdIds = created.map((c) => c.id);
  // Por email, Telegram o WhatsApp solo si la persona lo quiere para este tipo (lo decide deliver).
  const external = await externalAllowed(opts.actorId, opts.type, opts.taskId, opts.projectId, opts.excerpt, created.map((c) => c.userId), createdIds, opts.bucket, !!opts.collect?.length);
  logEvent({
    category: "notify", action: `notify.${opts.type.toLowerCase()}`, label: { k: "{n} aviso(s) {type} creados ({external} con envío externo)", p: { n: createdIds.length, type: opts.type, external: external.size } },
    userId: opts.actorId ?? undefined, projectId: opts.projectId,
    details: { taskId: opts.taskId, recipients: created.map((c) => c.userId), externalRecipients: [...external] },
  });
  const toDeliver = created.filter((c) => external.has(c.userId)).map((c) => c.id);
  if (opts.collect) opts.collect.push(...toDeliver);
  else if (toDeliver.length) {
    const send = () => deliver(toDeliver).catch((err) => console.error("[notify] envío", err));
    if (opts.immediate) await send();
    else after(() => trackInFlight(send));
  }
  return { recipients: created.map((c) => c.userId) };
}

/** Ventana en la que no se repite email/Telegram/WhatsApp a la misma persona por la misma tarea. */
const DEDUPE_MINUTES = 10;
/** Máximo de envíos externos por hora que puede provocar una misma persona (o el sistema a una misma persona). */
const MAX_EXTERNAL_PER_HOUR = 40;

/**
 * Gasta uno de los envíos externos de la hora: de quien provoca el aviso (`by`), de quien lo recibe si es del sistema
 * (`to`) o del enlace de «Compartir fuera» (`bucket`). Al llegar al tope devuelve false y deja una línea en Logs por hora.
 */
async function externalRoom(who: { by: string } | { to: string } | { bucket: { key: string; limit: number } }, projectId: string): Promise<boolean> {
  const key = "bucket" in who ? `notify:${who.bucket.key}` : "by" in who ? `notify:${who.by}` : `notify:system:${who.to}`;
  const max = "bucket" in who ? who.bucket.limit : MAX_EXTERNAL_PER_HOUR;
  if (rateLimit(key, max, 60 * 60_000)) return true;
  if (!rateLimit(`${key}:warned`, 1, 60 * 60_000)) return false;
  const person = "bucket" in who ? null : await db.user.findUnique({ where: { id: "by" in who ? who.by : who.to }, select: { id: true, name: true } }).catch(() => null);
  const name = person?.name ?? "";
  logEvent({
    category: "notify", level: "warn", action: "notify.externalRateLimited",
    label: "bucket" in who
      ? { k: "Tope de {max} avisos por hora con envío externo alcanzado en un enlace de «Compartir fuera»: los siguientes de esta hora solo quedan en la app", p: { max } }
      : "by" in who
        ? { k: "Tope de {max} avisos por hora con envío externo provocados por {name}: los siguientes de esta hora solo quedan en la app", p: { max, name } }
        : { k: "Tope de {max} avisos por hora con envío externo alcanzado para {name}: los siguientes de esta hora solo quedan en la app", p: { max, name } },
    userId: person?.id, userName: person?.name, projectId, details: { max },
  });
  return false;
}

/** De `rows`, los que caben en el tope por hora de quien provoca el aviso (`by`) o, si es del sistema, de cada destinatario. */
async function withinHourly<R extends { userId: string }>(rows: R[], by: string | null, projectId: (row: R) => string): Promise<R[]> {
  const out: R[] = [];
  for (const r of rows) if (await externalRoom(by ? { by } : { to: r.userId }, projectId(r))) out.push(r);
  return out;
}

/**
 * Los avisos en la app se crean siempre; el email, Telegram y WhatsApp (que puede costar dinero)
 * se limitan: uno por persona y tarea cada 10 minutos (con otra fecha límite, sale siempre) y un tope por hora: por autor o, en los avisos del sistema,
 * por destinatario; lo hecho desde «Compartir fuera», por enlace (el cubo de la acción, ActionContext.notifyBucket). `counted`:
 * va con otros que ya han gastado el suyo (notifyTask, `collect`).
 */
async function externalAllowed(actorId: string | null, type: NotificationKind, taskId: string, projectId: string, excerpt: string, recipientIds: string[], newIds: string[], ownBucket?: { key: string; limit: number } | null, counted = false): Promise<Set<string>> {
  const since = new Date(Date.now() - DEDUPE_MINUTES * 60_000);
  const recent = await db.notification.findMany({
    where: {
      taskId,
      type,
      userId: { in: recipientIds },
      createdAt: { gte: since },
      // Cualquier aviso previo reciente del mismo tipo (enviado o en curso) basta: así dos comentarios seguidos no
      // duplican, pero un comentario no silencia el email de una asignación.
      id: { notIn: newIds },
      // Otra fecha límite no es una repetición: si no saliera, fuera quedaría escrita la que se corrigió (due-notices.ts ya
      // agrupa los cambios seguidos).
      ...(type === "DUE_CHANGED" ? { excerpt } : {}),
    },
    select: { userId: true },
  });
  const skip = new Set(recent.map((r) => r.userId));
  // Quien no quiere ningún envío externo de este tipo no gasta el límite por hora.
  const [prefs, messaging] = await Promise.all([
    db.user.findMany({
      where: { id: { in: recipientIds } },
      select: { id: true, ...EXTERNAL_PREFS_SELECT },
    }),
    loadMessagingConfig(),
  ]);
  const wanted = new Set(prefs.filter((u) => externalWanted(type, u, messaging)).map((u) => u.id));
  const bucket = ownBucket ?? actionContext.getStore()?.notifyBucket ?? null;
  const allowed = new Set<string>();
  for (const id of recipientIds) {
    if (skip.has(id) || !wanted.has(id)) continue;
    // Los de una persona, con tope por autor (nadie inunda a los demás). Los del sistema (recordatorios de «Esperando»),
    // por destinatario: con uno solo para todos, a partir del 40.º de la hora nadie más recibía el email.
    // Con un cubo propio (lo hecho desde «Compartir fuera»: uno por enlace), el suyo, con su tope, para todos los destinatarios.
    if (!counted && !(await externalRoom(bucket ? { bucket } : actorId ? { by: actorId } : { to: id }, projectId))) {
      if (bucket || actorId) break;
      continue;
    }
    allowed.add(id);
  }
  return allowed;
}

/**
 * Aviso a cada administrador activo de que un proyecto privado ha pasado a ser de equipo al borrarse la cuenta de su
 * único miembro activo (eraseUser): uno por proyecto y administrador, con enlace al proyecto. En la campana siempre; por
 * email, Telegram y WhatsApp según sus preferencias de «Emails de administración» (emailWanted, channelWants). El texto se
 * escribe al leerlo, en el idioma de cada uno. `deletedName` queda en el extracto (la cuenta ya no existe). `excludeId`:
 * el administrador que ha borrado la cuenta, que acaba de ver la lista al confirmar.
 */
export async function notifyProjectsToTeam(projects: readonly { id: string }[], deletedName: string, excludeId: string | null = null): Promise<string[]> {
  if (!projects.length) return [];
  const admins = await db.user.findMany({ where: { role: "ADMIN", active: true, ...(excludeId ? { id: { not: excludeId } } : {}) }, select: { id: true } });
  // Solo los que siguen siendo de equipo (un administrador podría haberlo cambiado ya).
  const still = await db.project.findMany({ where: { id: { in: projects.map((p) => p.id) }, isPrivate: false }, select: { id: true } });
  if (!admins.length || !still.length) return [];
  const created = await db.notification.createManyAndReturn({
    data: still.flatMap((p) => admins.map((a) => ({ userId: a.id, actorId: null, projectId: p.id, type: "PROJECT_TO_TEAM" as const, excerpt: deletedName.slice(0, 200) }))),
    select: { id: true, userId: true, projectId: true },
  });
  publishUnread(created.map((c) => c.userId));
  const [prefs, messaging] = await Promise.all([
    db.user.findMany({ where: { id: { in: admins.map((a) => a.id) } }, select: { id: true, ...EXTERNAL_PREFS_SELECT } }),
    loadMessagingConfig(),
  ]);
  const wanted = new Set(prefs.filter((u) => externalWanted("PROJECT_TO_TEAM", u, messaging)).map((u) => u.id));
  // Mismo tope por hora que los avisos del sistema, por destinatario.
  const toDeliver = (await withinHourly(created.filter((c) => wanted.has(c.userId)), null, (c) => c.projectId!)).map((c) => c.id);
  for (const p of still) {
    logEvent({
      category: "notify", action: "notify.project_to_team", label: { k: "{n} aviso(s) a administradores: un proyecto privado ha pasado a ser de equipo", p: { n: admins.length } },
      projectId: p.id, details: { recipients: admins.map((a) => a.id), externalRecipients: created.filter((c) => c.projectId === p.id && toDeliver.includes(c.id)).map((c) => c.userId) },
    });
  }
  await deliverLater(toDeliver);
  return created.map((c) => c.id);
}

/**
 * Aviso a quien configuró el informe semanal (la última persona que lo guardó, `createdById`) de que su destinatario se
 * ha dado de baja con el enlace del email: el informe ya no sale y solo esa persona puede volver a activarlo para sí
 * misma. `who`: el nombre de la persona que se dio de baja o, si no tiene cuenta, su dirección enmascarada (queda en el
 * extracto). Ver notifyProjectPerson.
 */
export async function notifyReportUnsubscribed(projectId: string, setterId: string, who: string): Promise<string | null> {
  return notifyProjectPerson("REPORT_UNSUBSCRIBED", projectId, setterId, who.slice(0, 200), {
    action: "notify.report_unsubscribed",
    label: "Aviso a quien configuró el informe semanal: su destinatario se ha dado de baja",
    labelExternal: "Aviso a quien configuró el informe semanal: su destinatario se ha dado de baja (con envío externo)",
  });
}

/**
 * Aviso a quien generó la web de «Compartir fuera» (`generatedById`) de que otra persona del proyecto ha revocado su
 * enlace a mano (revokeShareLink). Las revocaciones automáticas (apagar la función, quitar el rol, borrar la columna,
 * caducar) no avisan. Ver notifyProjectPerson; `who` y `column` van en el extracto (shareRevokedExcerpt).
 */
export async function notifyShareRevoked(projectId: string, generatorId: string, who: string, column: string): Promise<string | null> {
  return notifyProjectPerson("SHARE_REVOKED", projectId, generatorId, shareRevokedExcerpt(who, column), {
    action: "notify.share_revoked",
    label: "Aviso a quien generó la web: otra persona ha revocado su enlace",
    labelExternal: "Aviso a quien generó la web: otra persona ha revocado su enlace (con envío externo)",
  });
}

/**
 * Aviso de proyecto a una sola persona (REPORT_UNSUBSCRIBED, SHARE_REVOKED). En la campana siempre; por email, Telegram
 * y WhatsApp según sus preferencias («Emails de administración»: cualquier miembro la tiene, no solo los administradores; emailWanted,
 * channelWants), con el tope por hora de los avisos del sistema. Solo si sigue activa y viendo el proyecto.
 */
async function notifyProjectPerson(type: "REPORT_UNSUBSCRIBED" | "SHARE_REVOKED", projectId: string, userId: string, excerpt: string, log: { action: string; label: string; labelExternal: string }): Promise<string | null> {
  const project = await db.project.findUnique({ where: { id: projectId }, select: { isPrivate: true } });
  if (!project) return null;
  const person = await db.user.findFirst({
    where: mentionRecipientsWhere(project, [userId], projectId),
    select: { id: true, ...EXTERNAL_PREFS_SELECT },
  });
  if (!person) return null;
  const created = await db.notification.create({
    data: { userId: person.id, actorId: null, projectId, type, excerpt },
    select: { id: true },
  });
  publishUnread([person.id]);
  const messaging = await loadMessagingConfig();
  const wanted = externalWanted(type, person, messaging);
  // Mismo tope por hora que los avisos del sistema, por destinatario.
  const external = wanted && (await externalRoom({ to: person.id }, projectId));
  logEvent({
    category: "notify", action: log.action, label: { k: external ? log.labelExternal : log.label },
    projectId, details: { recipients: [person.id], externalRecipients: external ? [person.id] : [] },
  });
  if (external) await deliverLater([created.id]);
  return created.id;
}

/** Como mucho, a tantas personas llega el aviso de una petición de acceso (primero los miembros, luego los administradores). */
export const ACCESS_REQUEST_MAX_RECIPIENTS = 20;
/** Una petición renovada antes de este tiempo no vuelve a avisar. */
export const ACCESS_REQUEST_RENEW_MS = 24 * 60 * 60_000;

/** Envía lo ya creado tras responder (o aquí mismo, fuera de una petición: pruebas y tareas de fondo). */
async function deliverLater(ids: string[]): Promise<void> {
  if (!ids.length) return;
  const send = () => deliver(ids).catch((err) => console.error("[notify] envío", err));
  try {
    after(() => trackInFlight(send));
  } catch {
    await send();
  }
}

/**
 * Aviso a quienes pueden aprobar la petición de acceso de `requesterId` a un proyecto: sus miembros activos y, en uno de
 * equipo, los administradores activos que lo tienen en «Proyectos en los que trabajo» (AdminProjectPick); nunca quien pide
 * y, como mucho, ACCESS_REQUEST_MAX_RECIPIENTS (los miembros primero). `taskId`: la tarea del enlace, solo si sigue en el
 * proyecto. En la campana siempre (lleva a Avisos, donde se aprueba); por email al momento con «Avisos de administración»
 * y por push a quien tenga dispositivos; no por Telegram ni WhatsApp. Tope por hora de quien pide, como el resto de los
 * avisos que provoca una persona. Devuelve a quién avisa.
 */
export async function notifyAccessRequested(opts: { requesterId: string; projectId: string; taskId?: string | null }): Promise<string[]> {
  const project = await db.project.findUnique({ where: { id: opts.projectId }, select: { id: true, isPrivate: true } });
  if (!project) return [];
  const taskId = opts.taskId && (await db.task.count({ where: { id: opts.taskId, projectId: project.id } })) ? opts.taskId : null;
  const select = { id: true, ...EXTERNAL_PREFS_SELECT } as const;
  const base = { active: true, id: { not: opts.requesterId } } as const;
  const members = await db.user.findMany({ where: { ...base, memberships: { some: { projectId: project.id } } }, orderBy: { id: "asc" }, take: ACCESS_REQUEST_MAX_RECIPIENTS, select });
  const admins = project.isPrivate || members.length >= ACCESS_REQUEST_MAX_RECIPIENTS
    ? []
    : await db.user.findMany({
        where: { ...base, role: "ADMIN", projectPicks: { some: { projectId: project.id } }, id: { notIn: [opts.requesterId, ...members.map((m) => m.id)] } },
        orderBy: { id: "asc" },
        take: ACCESS_REQUEST_MAX_RECIPIENTS - members.length,
        select,
      });
  const people = [...members, ...admins];
  if (!people.length) return [];
  const created = await db.notification.createManyAndReturn({
    data: people.map((p) => ({ userId: p.id, actorId: opts.requesterId, projectId: project.id, taskId, type: "ACCESS_REQUEST" as const, excerpt: "" })),
    select: { id: true, userId: true },
  });
  publishUnread(created.map((c) => c.userId));
  const messaging = await loadMessagingConfig();
  const wanted = new Set(people.filter((p) => externalWanted("ACCESS_REQUEST", p, messaging)).map((p) => p.id));
  const toDeliver = (await withinHourly(created.filter((c) => wanted.has(c.userId)), opts.requesterId, () => project.id)).map((c) => c.id);
  logEvent({
    category: "notify", action: "notify.access_request", label: { k: "{n} aviso(s) de petición de acceso creados ({external} con envío externo)", p: { n: created.length, external: toDeliver.length } },
    userId: opts.requesterId, projectId: project.id,
    details: { taskId, recipients: created.map((c) => c.userId), externalRecipients: created.filter((c) => toDeliver.includes(c.id)).map((c) => c.userId) },
  });
  await deliverLater(toDeliver);
  return created.map((c) => c.userId);
}

/**
 * Retira los avisos de «pide acceso» de esa petición (para todos los aprobadores) cuando ya está resuelta: aprobada,
 * rechazada o la persona añadida por otra vía. Se borran (no quedan como leídos): ya no hay nada que hacer con ellos.
 * Acepta la transacción de quien llama para hacerlo junto con el cambio que la resuelve.
 */
export async function clearAccessRequestNotices(client: Pick<typeof db, "notification">, projectId: string, requesterId: string): Promise<number> {
  const { count } = await client.notification.deleteMany({ where: { type: "ACCESS_REQUEST", projectId, actorId: requesterId, excerpt: { not: ACCESS_APPROVED_EXCERPT } } });
  return count;
}

/**
 * Aviso a quien pidió acceso de que ya lo tiene («{actor} te ha dado acceso a {proyecto}»): en la campana (lleva al
 * proyecto o a la tarea del enlace) y por push si tiene dispositivos. Sin email (ya sale el de «te han añadido») ni
 * Telegram/WhatsApp. El extracto lleva la marca `approved` (ACCESS_APPROVED_EXCERPT).
 */
export async function notifyAccessApproved(opts: { approverId: string; userId: string; projectId: string; taskId?: string | null }): Promise<string | null> {
  const project = await db.project.findUnique({ where: { id: opts.projectId }, select: { id: true, isPrivate: true } });
  if (!project) return null;
  const person = await db.user.findFirst({ where: mentionRecipientsWhere(project, [opts.userId], project.id), select: { id: true, ...EXTERNAL_PREFS_SELECT } });
  if (!person || person.id === opts.approverId) return null;
  const taskId = opts.taskId && (await db.task.count({ where: { id: opts.taskId, projectId: project.id } })) ? opts.taskId : null;
  const created = await db.notification.create({
    data: { userId: person.id, actorId: opts.approverId, projectId: project.id, taskId, type: "ACCESS_REQUEST", excerpt: ACCESS_APPROVED_EXCERPT },
    select: { id: true },
  });
  publishUnread([person.id]);
  const push = pushWanted("ACCESS_REQUEST", person);
  logEvent({
    category: "notify", action: "notify.access_approved", label: { k: push ? "Aviso a quien pidió acceso: ya lo tiene (con envío push)" : "Aviso a quien pidió acceso: ya lo tiene" },
    userId: opts.approverId, projectId: project.id, details: { taskId, recipients: [person.id], externalRecipients: push ? [person.id] : [] },
  });
  if (push) await deliverLater([created.id]);
  return created.id;
}
