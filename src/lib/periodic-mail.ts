import "server-only";
import { reportRecipientAllowed } from "./report-recipient";
import { intlLocale, makeT, toLocale, type T } from "../i18n/core";
import { visibleProjectsWhere, workingProjectsWhere } from "./access";
import { appTimeZone } from "./board";
import { isoToDate, todayIso } from "./dates";
import { db } from "./db";
import { buildDigest, digestEmail, digestPeriod, emptyDigestInput, type DigestInput, type DigestItem } from "./digest";
import { logEvent, logText } from "./log";
import { maskEmail, maskEmailsIn } from "./mask-email";
import { assignedBatchCount } from "./notification-text";
import { appUrl, emailEnabled, escapeHtml, mailUnconfirmed, noReplyNote, sendMail, unsubscribeFooter } from "./mail";
import { PROJECT_EMAIL_FIELDS } from "./unsubscribe-core";
import { unsubscribeLinks } from "./unsubscribe-links";
import { getInstanceSettings } from "./instance";
import { claimMail, keepClaim, recoverClaims, returnClaim } from "./mail-claims";
import { generateProjectReportPdf } from "./report-build";
import { WEEKLY_REPORT_LIST_LIMIT } from "./report";
import { PDF_OUT_OF_MEMORY_MESSAGE } from "./report-render";
import { digestDue, isFutureDate, reportDue } from "./schedule";
import type { CurrentUser } from "./session";
import { isShuttingDown, onShutdown, trackInFlight } from "./shutdown";
import { sameText } from "./same-text";

// Envíos periódicos por email (resumen diario e informe semanal). Los lanza el mantenimiento cada hora;
// ver schedule.ts para cuándo toca cada uno. Se «reserva» el envío antes de hacerlo (compare-and-set de la
// fecha del último) para que dos procesos no manden el mismo correo, y se devuelve la reserva si falla.
// Reserva, envío y devolución van juntos como trabajo en curso (trackInFlight): un apagado a mitad (reunir los datos,
// generar el PDF) los espera dentro de su plazo en vez de salir con el día reservado y el correo sin mandar. Con el
// apagado ya en marcha no se reserva nada más (lo que quede sale en la primera pasada del proceso nuevo).

const DAY_MS = 24 * 60 * 60 * 1000;
/** Filas de cada apartado que se leen: el total que dice el resumen se cuenta con ellas (300 se quedaba corto). */
const MAX_ROWS = 5000;

const taskSelect = { id: true, title: true, project: { select: { id: true, name: true } } } as const;
type TaskRow = { id: string; title: string; project: { id: string; name: string } };
const item = (t: TaskRow, extra: Partial<DigestItem> = {}): DigestItem => ({ taskId: t.id, title: t.title, projectId: t.project.id, projectName: t.project.name, ...extra });

/**
 * Lo ocurrido desde el resumen anterior (o en las últimas 24 h) en los proyectos en los que trabaja la persona (los de sus menús: un admin, los
 * de equipo que eligió en su perfil y sus privados; ver workingProjectsWhere), y lo que le toca a ella en
 * cualquier proyecto que pueda ver.
 */
export async function gatherDigest(user: DigestPrefsUser, now: Date, today: string, lastSentAt: Date | null = null): Promise<DigestInput> {
  // Desde el envío anterior (así no se pierde ni se repite nada aunque salga a otra hora), como mucho 48 h atrás;
  // sin envío anterior, las últimas 24 h.
  const floor = now.getTime() - 2 * DAY_MS;
  const since = new Date(lastSentAt ? Math.min(now.getTime(), Math.max(lastSentAt.getTime(), floor)) : now.getTime() - DAY_MS);
  // Hasta `now`, que es la marca que se guarda: lo que pase mientras se envían los demás resúmenes sale en el siguiente.
  const period = { gte: since, lt: now };
  const working = workingProjectsWhere(user as CurrentUser);
  const live = { project: working, archivedAt: null };
  // Lo asignado a la persona sale aunque un admin no haya elegido ese proyecto (sigue pudiendo verlo).
  const mine = { project: visibleProjectsWhere(user as CurrentUser), archivedAt: null };
  // El resumen trae lo que la persona tiene marcado en «Emails sobre proyectos» (Mi perfil → Avisos): menciones en tareas y
  // notas, asignaciones, fechas límite (vencidas, cambios de fecha y recordatorios de «Esperando») y comentarios de las
  // tareas que sigue. Las tareas nuevas y las terminadas salen siempre.
  // Sin las casillas (quien llama no las da), todas marcadas.
  const wants = { mentions: user.notifyEmail ?? true, assigned: user.notifyAssignedEmail ?? true, due: user.notifyDueEmail ?? true, comments: user.notifyCommentEmail ?? true };
  const none = Promise.resolve([]);
  const [created, done, comments, assigned, assignedNew, due, noteMentions, taskMentions, dueNotices] = await Promise.all([
    // «Tareas nuevas»: las que crearon otras personas (las suyas ya las conoce, como sus comentarios).
    db.task.findMany({ where: { ...live, createdAt: period, OR: [{ createdById: null }, { createdById: { not: user.id } }] }, orderBy: { createdAt: "desc" }, take: MAX_ROWS, select: taskSelect }),
    // «Terminadas»: también las que se archivaron después de terminarlas (archivar lo terminado es lo normal antes del envío), y no las que se han vuelto a abrir.
    db.taskEvent.findMany({ where: { code: "done", createdAt: period, task: { project: working, OR: [{ archivedAt: { not: null } }, { column: { isDone: true } }] } }, orderBy: { createdAt: "desc" }, take: MAX_ROWS, select: { task: { select: taskSelect } } }),
    // Solo las tareas que sigue (misma regla que notifyComment, ver followers.ts): una fila de seguimiento sin silenciar, o,
    // sin fila suya, haberla creado o tenerla asignada. Una fila silenciada gana al seguimiento implícito.
    !wants.comments ? none : db.taskComment.findMany({
      where: {
        deletedAt: null, createdAt: period, OR: [{ authorId: null }, { authorId: { not: user.id } }],
        task: { ...live, OR: [{ followers: { some: { userId: user.id, muted: false } } }, { followers: { none: { userId: user.id } }, OR: [{ createdById: user.id }, { assigneeId: user.id }] }] },
      },
      orderBy: { createdAt: "desc" }, take: MAX_ROWS, select: { id: true, task: { select: taskSelect } },
    }),
    // «Asignadas a ti», de los avisos: solo si la tarea sigue siendo suya (si se la pasaron a otra persona, ya no).
    !wants.assigned ? none : db.notification.findMany({
      where: { userId: user.id, type: "ASSIGNED", createdAt: period, task: { ...mine, assigneeId: user.id } },
      orderBy: { createdAt: "desc" },
      take: MAX_ROWS,
      select: { actorId: true, excerpt: true, createdAt: true, task: { select: { ...taskSelect, createdById: true, createdAt: true } } },
    }),
    // …y las que otra persona creó ya asignadas a ella: un lote («Varias tareas», importar) lleva un solo aviso, enlazado
    // a la primera. Sin las copias de una tarea que se repite (siguen siendo suyas, no es una asignación nueva).
    !wants.assigned ? none : db.task.findMany({
      where: { ...mine, assigneeId: user.id, createdAt: period, recurrenceFromId: null, OR: [{ createdById: null }, { createdById: { not: user.id } }] },
      orderBy: { createdAt: "desc" },
      take: MAX_ROWS,
      select: taskSelect,
    }),
    !wants.due ? none : db.task.findMany({
      where: { ...mine, assigneeId: user.id, column: { isDone: false }, dueDate: { lte: isoToDate(today) } },
      // De la más reciente a la más antigua: con cientos de vencidas, las de hoy no se quedan fuera del tope (MAX_ROWS);
      // abajo, las vencidas se vuelven a ordenar de la más antigua a la más reciente.
      orderBy: [{ dueDate: "desc" }, { position: "asc" }],
      take: MAX_ROWS,
      select: { ...taskSelect, dueDate: true },
    }),
    wants.mentions
      ? db.notification.findMany({
          where: { userId: user.id, type: "MENTION", createdAt: period, document: { deletedAt: null, project: visibleProjectsWhere(user as CurrentUser) } },
          orderBy: { createdAt: "desc" },
          take: MAX_ROWS,
          select: { document: { select: { id: true, name: true, project: { select: { id: true, name: true } } } } },
        })
      : none,
    // Menciones en tareas (v1.79): las de tareas que sigue pudiendo ver y que no están archivadas.
    wants.mentions
      ? db.notification.findMany({
          where: { userId: user.id, type: "MENTION", createdAt: period, task: mine },
          orderBy: { createdAt: "desc" },
          take: MAX_ROWS,
          select: { commentId: true, task: { select: taskSelect } },
        })
      : none,
    // Cambios de fecha límite y recordatorios de «Esperando» (v1.79): con resumen diario ya no salen al momento, así que
    // llegan aquí (si «Cambios de fecha límite y recordatorios» está marcada), también los de tareas que ya no son suyas.
    !wants.due ? none : db.notification.findMany({
      where: { userId: user.id, type: { in: ["DUE_CHANGED", "WAITING"] }, createdAt: period, task: mine },
      orderBy: { createdAt: "desc" },
      take: MAX_ROWS,
      select: { task: { select: taskSelect } },
    }),
  ]);
  const out = emptyDigestInput();
  out.created = created.map((t) => item(t));
  out.done = done.map((e) => item(e.task));
  out.assigned = assignedItems(assigned, assignedNew);
  // Un comentario que ya sale en «Te han mencionado en tareas» no se repite en «Comentarios nuevos».
  const mentionedComments = new Set((taskMentions as { commentId: string | null }[]).map((n) => n.commentId).filter((id): id is string => !!id));
  const counts = new Map<string, DigestItem>();
  for (const c of comments as { id: string; task: TaskRow }[]) {
    if (mentionedComments.has(c.id)) continue;
    const prev = counts.get(c.task.id);
    if (prev) prev.count = (prev.count ?? 1) + 1;
    else counts.set(c.task.id, item(c.task, { count: 1 }));
  }
  out.comments = [...counts.values()];
  const notes = new Map<string, DigestItem>();
  for (const n of noteMentions) {
    const d = n.document;
    if (!d) continue;
    const prev = notes.get(d.id);
    if (prev) prev.count = (prev.count ?? 1) + 1;
    else notes.set(d.id, { taskId: "", docId: d.id, title: d.name, projectId: d.project.id, projectName: d.project.name, count: 1 });
  }
  out.notes = [...notes.values()];
  const mentions = new Map<string, DigestItem>();
  for (const n of taskMentions as { task: TaskRow | null }[]) {
    if (!n.task) continue;
    const prev = mentions.get(n.task.id);
    if (prev) prev.count = (prev.count ?? 1) + 1;
    else mentions.set(n.task.id, item(n.task, { count: 1 }));
  }
  out.mentions = [...mentions.values()];
  const changes = new Map<string, DigestItem>();
  for (const n of dueNotices as { task: TaskRow | null }[]) {
    if (!n.task) continue;
    const prev = changes.get(n.task.id);
    if (prev) prev.count = (prev.count ?? 1) + 1;
    else changes.set(n.task.id, item(n.task, { count: 1 }));
  }
  out.changes = [...changes.values()];
  const overdue: (TaskRow & { dueDate: Date | null })[] = [];
  for (const task of due) {
    if (task.dueDate!.toISOString().slice(0, 10) === today) out.dueToday.push(item(task));
    else overdue.push(task);
  }
  // Orden estable: dentro del mismo día se conserva el de la columna.
  overdue.sort((a, b) => a.dueDate!.getTime() - b.dueDate!.getTime());
  out.overdue = overdue.map((task) => item(task));
  return out;
}

/** Quien recibe el resumen, con las casillas de «Emails sobre proyectos» que dicen qué trae (sin ellas, ver gatherDigest). */
type DigestPrefsUser = { id: string; role: "ADMIN" | "MEMBER"; notifyEmail?: boolean; notifyAssignedEmail?: boolean; notifyDueEmail?: boolean; notifyCommentEmail?: boolean };

/** Cuánto puede tardar el aviso de un lote recién creado en salir después de crear sus tareas (importar muchas, p. ej.). */
const BATCH_NOTICE_LAG_MS = 5 * 60 * 1000;

type AssignedNotice = { actorId: string | null; excerpt: string; createdAt: Date; task: (TaskRow & { createdById: string | null; createdAt: Date }) | null };

/**
 * «Asignadas a ti»: primero las de los avisos y después las creadas ya asignadas, sin repetir ninguna. Un aviso
 * de un lote (`assignedBatchExcerpt`) enlaza solo a la primera tarea. Si el lote es de tareas recién creadas por quien
 * avisa, las demás ya salen entre las creadas; si no (las que entraron en una columna con «Asignación a persona», que no
 * guarda cuándo se asignó cada una), sale la primera con «y N más».
 */
function assignedItems(notices: AssignedNotice[], created: TaskRow[]): DigestItem[] {
  const createdIds = new Set(created.map((t) => t.id));
  const out: DigestItem[] = [];
  const seen = new Set<string>();
  for (const n of notices) {
    if (!n.task || seen.has(n.task.id)) continue;
    seen.add(n.task.id);
    const count = assignedBatchCount(n.excerpt) ?? 1;
    const createdWithNotice = createdIds.has(n.task.id) && n.task.createdById === n.actorId
      && n.createdAt.getTime() - n.task.createdAt.getTime() <= BATCH_NOTICE_LAG_MS;
    out.push(item(n.task, count > 1 && !createdWithNotice ? { more: count - 1 } : {}));
  }
  for (const t of created) if (!seen.has(t.id)) out.push(item(t));
  return out;
}

/** Códigos de nodemailer de un servidor de correo que no responde o no acepta el acceso (no de un email en concreto). */
const SMTP_DOWN_CODES = new Set(["ECONNECTION", "ETIMEDOUT", "ESOCKET", "EAUTH", "EDNS"]);

/**
 * ¿Falló el envío porque el SMTP no responde o rechaza el acceso? Entonces los demás envíos de la pasada fallarían igual:
 * se corta (cada uno esperaba hasta 10 s a la conexión y, el informe, generaba antes su PDF). Lo pendiente sale en la
 * pasada siguiente, porque la reserva ya se devolvió. Solo se mira con el error de sendMail: un ETIMEDOUT de la base al
 * reunir los datos no es del SMTP.
 */
const smtpDown = (err: unknown): boolean => SMTP_DOWN_CODES.has(String((err as { code?: unknown } | null)?.code ?? ""));

/**
 * ¿Rechazó el servidor de correo para siempre al destinatario (un buzón que no existe, un dominio que no acepta correo…)?
 * Solo cuenta la fase RCPT TO con una respuesta 5xx (nodemailer pone `command` en sus errores) y la dirección que
 * nodemailer no acepta antes de enviar (EENVELOPE sin respuesta del servidor). Reintentarlo en una hora daría lo mismo.
 * Lo demás es de la instalación y se reintenta cada hora: el remitente rechazado (MAIL FROM 530/553, p. ej. un SMTP_FROM
 * que el servidor no admite, o el que nodemailer no acepta), el mensaje rechazado en DATA y el acceso (EAUTH, con
 * smtpDown). Un 4xx (p. ej. una lista gris) es temporal.
 */
export function smtpRejected(err: unknown): boolean {
  if (smtpDown(err)) return false;
  const e = err as { code?: unknown; responseCode?: unknown; command?: unknown; message?: unknown } | null;
  if (e?.code !== "EENVELOPE") return false;
  const status = typeof e.responseCode === "number" ? e.responseCode : 0;
  if (e.command === "RCPT TO") return status >= 500 && status < 600;
  // Sin respuesta del servidor: la dirección del destinatario no vale (nodemailer: «Invalid recipient …», «No recipients
  // defined»); la del remitente («Invalid sender …») es de la configuración.
  return !status && e.command !== "MAIL FROM" && !/^Invalid sender/.test(String(e.message ?? ""));
}

function logSmtpDown(what: string, err: unknown): void {
  logEvent({ level: "warn", category: "notify", action: "mail.smtpDown", label: { k: "SMTP sin respuesta ({what}): {error}. Lo pendiente se intentará en la siguiente pasada.", p: { what: logText(what), error: logText(maskEmailsIn((err as Error).message)) } } });
}

// Si un envío falla (SMTP caído, PDF atascado…), no se reintenta en cada pasada del mantenimiento: como mucho una vez
// por hora y proyecto (informe) o persona (resumen). Así, si el correo de alguien falla siempre (con el SMTP caído, la
// pasada se corta en él), la pasada siguiente lo salta y sigue con los de detrás. Se guarda en memoria; al reiniciar el
// servidor se vuelve a intentar.
export const REPORT_RETRY_MS = 60 * 60 * 1000;

function failureMemory() {
  const failedAt = new Map<string, number>();
  return {
    /** ¿Se puede (re)intentar ya? */
    allowed(key: string, now: Date): boolean {
      const at = failedAt.get(key);
      return at === undefined || now.getTime() - at >= REPORT_RETRY_MS;
    },
    note: (key: string, now: Date) => void failedAt.set(key, now.getTime()),
    clear: (key: string) => void failedAt.delete(key),
  };
}

const reportFailures = failureMemory();
const digestFailures = failureMemory();
/** ¿Se puede (re)intentar ya el informe de este proyecto? */
export const reportRetryAllowed = reportFailures.allowed;
export const noteReportFailure = reportFailures.note;
export const clearReportFailure = reportFailures.clear;

/** Envía el resumen diario a quien lo tiene activado, ya es su hora y hoy no lo ha recibido. Devuelve cuántos ha enviado. */
export async function sendDueDigests(now: Date = new Date()): Promise<number> {
  if (!emailEnabled()) return 0;
  // La zona horaria guardada en Ajustes (appTimeZone la lee de la copia en memoria que rellena getInstanceSettings).
  await getInstanceSettings();
  await recoverClaims("digest", now);
  const tz = appTimeZone();
  const users = await db.user.findMany({
    // Casilla principal marcada y alguna de «Emails sobre proyectos»: sin ninguna no hay nada que traer.
    where: { active: true, dailyDigest: true, emailNotices: true, OR: PROJECT_EMAIL_FIELDS.map((f) => ({ [f]: true })) },
    select: { id: true, name: true, email: true, locale: true, role: true, digestHour: true, lastDigestAt: true, notifyEmail: true, notifyAssignedEmail: true, notifyDueEmail: true, notifyCommentEmail: true },
  });
  let sent = 0;
  for (const u of users) {
    if (!digestDue(now, tz, { hour: u.digestHour, lastSentAt: u.lastDigestAt })) continue;
    if (!digestFailures.allowed(u.id, now)) continue;
    if (isShuttingDown()) break;
    const result = await trackInFlight(() => sendDigest(u, now, tz));
    if (result === true) sent++;
    else if (result !== false) {
      logSmtpDown("resumen diario", result.smtpDown);
      break;
    }
  }
  return sent;
}

type DigestUser = DigestPrefsUser & { name: string; email: string; locale: string | null; lastDigestAt: Date | null };

/**
 * Reserva, reúne y envía el resumen de una persona (o devuelve la reserva si falla). true si se ha enviado; si el envío
 * falló con el SMTP caído, `{ smtpDown }` con el error para cortar la pasada (un error de la base al reunir los datos,
 * aunque sea también un ETIMEDOUT, no corta nada).
 */
async function sendDigest(u: DigestUser, now: Date, tz: string): Promise<boolean | { smtpDown: unknown }> {
  // Reserva del envío: si otro proceso se adelantó, no hace nada.
  if (!(await claimMail("digest", u.id, u.lastDigestAt, now))) return false;
  // Una fecha futura es de cuando el reloj del servidor iba adelantado: como si no hubiera anterior (las últimas 24 h). Sin
  // esto el periodo quedaba vacío y ese día no llegaba nada.
  const last = isFutureDate(u.lastDigestAt, now) ? null : u.lastDigestAt;
  const t0 = performance.now();
  let sending = false;
  try {
    const digest = buildDigest(await gatherDigest(u, now, todayIso(tz, now), last));
    await keepClaim("digest", u.id);
    if (digest.empty) return false; // sin novedades no se manda nada (el día queda reservado)
    const t: T = makeT(toLocale(u.locale));
    const unsub = unsubscribeLinks("digest", u.id, u.email);
    sending = true;
    await sendMail({ to: u.email, ...digestEmail(digest, { name: u.name, baseUrl: appUrl(), period: digestPeriod(last, now), unsubscribeUrl: unsub.page }, t), headers: unsub.headers });
    sending = false;
    digestFailures.clear(u.id);
    logEvent({ category: "notify", action: "digest.sent", label: { k: "Resumen diario enviado a {name}", p: { name: u.name } }, userId: u.id, userName: u.name, durationMs: performance.now() - t0 });
    return true;
  } catch (err) {
    if (sending && smtpRejected(err)) {
      // El servidor de correo rechaza al destinatario para siempre: devolver la reserva lo reintentaría cada hora, todos
      // los días. Como con el informe semanal, la reserva se queda (el próximo resumen es el de mañana) y se avisa una vez por día (no cada hora).
      digestFailures.clear(u.id);
      logEvent({ level: "warn", category: "notify", action: "digest.rejected", label: { k: "Resumen diario no enviado a {name}: el servidor de correo rechaza la dirección ({error}). No se reintenta hasta mañana", p: { name: u.name, error: logText(maskEmailsIn((err as Error).message)) } }, userId: u.id, userName: u.name, durationMs: performance.now() - t0 });
      return false;
    }
    if (sending && mailUnconfirmed(err)) {
      // El servidor se quedó con el mensaje y no contestó: lo normal es que llegue. Devolver la reserva lo mandaría cada hora.
      digestFailures.clear(u.id);
      logEvent({ level: "warn", category: "notify", action: "digest.unconfirmed", label: { k: "Resumen diario a {name}: el servidor de correo recibió el mensaje y no confirmó que lo aceptaba ({error}). No se repite, para no mandarlo dos veces", p: { name: u.name, error: logText(maskEmailsIn((err as Error).message)) } }, userId: u.id, userName: u.name, durationMs: performance.now() - t0 });
      return false;
    }
    digestFailures.note(u.id, now);
    await returnClaim("digest", u.id, u.lastDigestAt, now);
    logEvent({ level: "error", category: "notify", action: "digest.failed", label: { k: "Fallo al enviar el resumen diario a {name}: {error}", p: { name: u.name, error: logText(maskEmailsIn((err as Error).message)) } }, userId: u.id, userName: u.name, durationMs: performance.now() - t0 });
    return sending && smtpDown(err) ? { smtpDown: err } : false;
  }
}

/** Correo del informe semanal: el PDF va adjunto. Dice de qué organización es y quién lo configuró. */
function reportMail(opts: { projectName: string; url: string; orgName: string; setBy: string; unsubscribeUrl: string }, t: T) {
  const subject = t("Informe semanal de «{project}»", { project: opts.projectName });
  const intro = opts.orgName
    ? t("Adjuntamos el informe PDF de estado del proyecto «{project}» de {org}.", { project: opts.projectName, org: opts.orgName })
    : t("Adjuntamos el informe PDF de estado del proyecto «{project}».", { project: opts.projectName });
  const note = t("Recibes este correo porque {name} configuró el informe semanal en los ajustes del proyecto.", { name: opts.setBy });
  const noReply = noReplyNote(t);
  const unsub = unsubscribeFooter(opts.unsubscribeUrl, t);
  const text = `${intro}\n\n${t("Abrir el proyecto")}: ${opts.url}\n\n${note}\n${unsub.text}${noReply}\n`;
  const html = `<div lang="${t("es")}" style="font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;font-size:15px;color:#0f172a;max-width:560px">
<p>${escapeHtml(intro)}</p>
<p><a href="${escapeHtml(opts.url)}" style="display:inline-block;background:#4f46e5;color:#fff;padding:9px 16px;border-radius:8px;text-decoration:none">${escapeHtml(t("Abrir el proyecto"))}</a></p>
<p style="color:#64748b;font-size:12px">${escapeHtml(note)}<br>${escapeHtml(noReply)}${unsub.html}</p></div>`;
  return { subject, text, html };
}

/** Aviso a quien configuró el informe semanal de que esta vez no ha salido, con el motivo y qué puede hacer. */
function reportNotSentMail(opts: { name: string; projectName: string; url: string }, body: string[], t: T) {
  const subject = t("No se ha podido enviar el informe semanal de «{project}»", { project: opts.projectName });
  const paragraphs = [t("Hola, {name}:", { name: opts.name }), ...body];
  const open = t("Abrir el proyecto");
  const noReply = noReplyNote(t);
  const text = `${paragraphs.join("\n\n")}\n\n${open}: ${opts.url}\n\n${noReply}\n`;
  const html = `<div lang="${t("es")}" style="font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;font-size:15px;color:#0f172a;max-width:560px">
${paragraphs.map((p) => `<p>${escapeHtml(p)}</p>`).join("\n")}
<p><a href="${escapeHtml(opts.url)}" style="display:inline-block;background:#4f46e5;color:#fff;padding:9px 16px;border-radius:8px;text-decoration:none">${escapeHtml(open)}</a></p>
<p style="color:#64748b;font-size:12px">${escapeHtml(noReply)}</p></div>`;
  return { subject, text, html };
}

/** El PDF no cabe en la memoria del generador (proyecto con muchísimas tareas): sin tecnicismos. */
function reportTooLargeMail(opts: { name: string; projectName: string; url: string }, t: T) {
  return reportNotSentMail(opts, [
    t("El informe semanal del proyecto «{project}» no se ha enviado esta vez: el proyecto tiene tantas tareas que el PDF no cabe en la memoria que Pizarro reserva para generarlo.", { project: opts.projectName }),
    t("Para que vuelva a salir, haz el informe más corto: deja menos tareas pendientes (borra o termina las que ya no hagan falta) o archiva las tareas cerradas. El próximo informe se intentará el día y a la hora de siempre."),
    t("Si necesitas el informe tal como está, pide a un administrador que dé más memoria al generador de PDF (PDF_WORKER_MAX_MB)."),
  ], t);
}

/**
 * El servidor de correo rechaza al destinatario: el nombre de la persona de Pizarro si lo es (quien configuró el informe
 * puede no ver su email) y, si no, la dirección (externa: solo la pone un administrador). Sin la respuesta del servidor de correo.
 */
function reportRejectedMail(opts: { name: string; projectName: string; recipient: string; url: string }, t: T) {
  return reportNotSentMail(opts, [
    t("El informe semanal del proyecto «{project}» no se ha enviado esta vez: el servidor de correo no acepta la dirección de {recipient}.", { project: opts.projectName, recipient: opts.recipient }),
    t("Comprueba el destinatario en los ajustes del proyecto (Informe semanal por email). Si no cambia, se volverá a intentar el día y a la hora de siempre."),
  ], t);
}

/** ¿Falló el PDF porque el generador se quedó sin memoria? (report-render.ts) */
function pdfOutOfMemory(err: unknown): boolean {
  const e = err as { message?: unknown; cause?: { code?: unknown } } | null;
  return (typeof e?.message === "string" && e.message.startsWith(PDF_OUT_OF_MEMORY_MESSAGE)) || e?.cause?.code === "ERR_WORKER_OUT_OF_MEMORY";
}

type GenerateReport = typeof generateProjectReportPdf;

/**
 * Envía los informes semanales cuyo día y hora han llegado. Devuelve cuántos ha enviado. `generate`: quién hace el PDF
 * (las pruebas lo sustituyen para simular un fallo).
 */
export async function sendDueReports(now: Date = new Date(), opts: { generate?: GenerateReport } = {}): Promise<number> {
  if (!emailEnabled()) return 0;
  await getInstanceSettings();
  await recoverClaims("report", now);
  const tz = appTimeZone();
  const schedules = await db.reportSchedule.findMany({ where: { enabled: true } });
  let sent = 0;
  for (const s of schedules) {
    if (!reportDue(now, tz, s)) continue;
    if (!reportRetryAllowed(s.projectId, now)) continue;
    // La persona que lo configuró debe seguir activa y con acceso al proyecto (si no, no se manda nada de un proyecto que ya no ve).
    const creator = s.createdById ? await db.user.findFirst({ where: { id: s.createdById, active: true }, select: { id: true, name: true, email: true, role: true, locale: true } }) : null;
    const allowed = creator ? await db.project.count({ where: { id: s.projectId, ...visibleProjectsWhere(creator as CurrentUser) } }) : 0;
    // El destinatario también se comprueba al enviar: pudo perder el acceso después de programarlo.
    const recipientOk = creator && allowed ? await reportRecipientAllowed(s.projectId, s.recipient, creator.role) : false;
    if (!creator || !allowed || !recipientOk) {
      await db.reportSchedule.update({ where: { projectId: s.projectId }, data: { enabled: false } });
      logEvent({ level: "warn", category: "notify", action: "report.scheduleDisabled", label: { k: "Informe semanal desactivado: quien lo configuró o su destinatario ya no tiene acceso al proyecto" }, projectId: s.projectId });
      continue;
    }
    if (isShuttingDown()) break;
    const result = await trackInFlight(() => sendReport(s, creator, now, opts.generate ?? generateProjectReportPdf));
    if (result === true) sent++;
    else if (result !== false) {
      // Los demás informes no generan su PDF para nada: salen en la pasada siguiente.
      logSmtpDown("informe semanal", result.smtpDown);
      break;
    }
  }
  return sent;
}

type Schedule = { projectId: string; recipient: string; lastSentAt: Date | null };

/** El programa sigue activo hacia esa dirección, y quien lo configuró y el destinatario siguen teniendo acceso (como al empezar, sendDueReports). */
async function reportStillStands(s: Schedule): Promise<boolean> {
  const now = await db.reportSchedule.findUnique({ where: { projectId: s.projectId }, select: { enabled: true, recipient: true, createdById: true } });
  if (!now?.enabled || now.recipient !== s.recipient || !now.createdById) return false;
  const creator = await db.user.findFirst({ where: { id: now.createdById, active: true }, select: { id: true, role: true } });
  if (!creator || !(await db.project.count({ where: { id: s.projectId, ...visibleProjectsWhere(creator as CurrentUser) } }))) return false;
  return reportRecipientAllowed(s.projectId, s.recipient, creator.role);
}

/**
 * Informes reservados que aún no han empezado a enviarse (reuniendo datos o generando el PDF). Si llega un apagado y el
 * PDF tarda más que su plazo, el proceso saldría con la reserva puesta y el informe no saldría hasta la semana siguiente:
 * al empezar el apagado se devuelven estas reservas (y sendReport ya no envía), y el proceso nuevo lo manda en su primera
 * pasada.
 */
const pendingReports = new Map<string, { previous: Date | null; claimedAt: Date }>();
onShutdown("periodic-mail", async () => {
  for (const [projectId, c] of [...pendingReports]) {
    pendingReports.delete(projectId);
    await db.reportSchedule.updateMany({ where: { projectId, lastSentAt: c.claimedAt }, data: { lastSentAt: c.previous } });
  }
});
type Creator = { id: string; name: string; email: string; locale: string | null };

/**
 * Reserva, genera y envía un informe semanal (o devuelve la reserva si falla). true si se ha enviado; si el envío falló
 * con el SMTP caído, `{ smtpDown }` con el error para cortar la pasada. Va en el idioma
 * del destinatario si es una persona de Pizarro; a una dirección externa, en el de quien lo configuró.
 */
async function sendReport(s: Schedule, creator: Creator, now: Date, generate: GenerateReport): Promise<boolean | { smtpDown: unknown }> {
  if (!(await claimMail("report", s.projectId, s.lastSentAt, now))) return false;
  // El apagado pudo empezar mientras se reservaba (su gancho ya pasó): se devuelve y lo manda el proceso nuevo.
  if (isShuttingDown()) {
    await returnClaim("report", s.projectId, s.lastSentAt, now);
    return false;
  }
  pendingReports.set(s.projectId, { previous: s.lastSentAt, claimedAt: now });
  const t0 = performance.now();
  const base = { category: "notify", userId: creator.id, userName: creator.name, projectId: s.projectId };
  const url = `${appUrl()}/p/${s.projectId}`;
  let sending = false;
  try {
    const person = await db.user.findFirst({ where: { email: sameText(s.recipient), active: true }, select: { locale: true } });
    const locale = toLocale(person ? person.locale : creator.locale);
    // Corto aunque el proyecto sea enorme: como mucho WEEKLY_REPORT_LIST_LIMIT tareas por listado, con «… y N más» y un
    // enlace al tablero (la descarga desde la app sigue con todas).
    const report = await generate(s.projectId, { generatedBy: creator.name, locale, listLimit: WEEKLY_REPORT_LIST_LIMIT, boardUrl: url });
    if (!report) throw new Error("proyecto no encontrado");
    const { orgName } = await getInstanceSettings();
    // La baja de este email apaga este informe (el destinatario puede no tener cuenta en Pizarro).
    const unsub = unsubscribeLinks("report", s.projectId, s.recipient);
    const mail = reportMail({ projectName: report.project.name, url, orgName, setBy: creator.name, unsubscribeUrl: unsub.page }, makeT(locale));
    // Apagado en marcha: su reserva ya se ha devuelto (o se devuelve en el catch); lo envía el proceso nuevo.
    pendingReports.delete(s.projectId);
    if (isShuttingDown()) throw new Error("apagado en curso: se enviará al volver a arrancar");
    // El PDF tarda: justo antes de enviar se vuelve a mirar que siga en pie. Si no, se devuelve la reserva y la próxima pasada decide.
    if (!(await reportStillStands(s))) {
      await returnClaim("report", s.projectId, s.lastSentAt, now);
      return false;
    }
    await keepClaim("report", s.projectId);
    sending = true;
    await sendMail({ to: s.recipient, ...mail, headers: unsub.headers, attachments: [{ filename: report.filename, content: Buffer.from(report.pdf), contentType: "application/pdf" }] });
    sending = false;
    clearReportFailure(s.projectId);
    logEvent({ ...base, action: "report.scheduledSent", label: { k: "Informe semanal de «{project}» enviado a {to}", p: { project: report.project.name, to: maskEmail(s.recipient) } }, durationMs: performance.now() - t0, details: { to: maskEmail(s.recipient), bytes: report.pdf.length, locale: intlLocale(locale) } });
    return true;
  } catch (err) {
    // El catch decide qué pasa con la reserva (devolverla o dejarla): el apagado ya no la toca.
    pendingReports.delete(s.projectId);
    // Aplazado por un apagado (sin haber empezado a enviar): no es un fallo. La reserva se devuelve (si el gancho no lo
    // hizo ya) y el proceso nuevo lo manda; ni error en Logs ni el aviso de «demasiado grande».
    if (isShuttingDown() && !sending) {
      await returnClaim("report", s.projectId, s.lastSentAt, now);
      logEvent({ ...base, action: "report.scheduledDeferred", label: { k: "Informe semanal a {to} aplazado por un reinicio: sale al volver a arrancar", p: { to: maskEmail(s.recipient) } }, details: { to: maskEmail(s.recipient) } });
      return false;
    }
    if (pdfOutOfMemory(err)) {
      // Sin memoria para el PDF: reintentarlo cada hora volvería a fallar y ocuparía la cola de PDF todo el día. Se deja
      // la reserva (ya no se intenta más hasta el próximo envío, tampoco en otro proceso) y se avisa una vez a quien lo
      // configuró.
      await keepClaim("report", s.projectId).catch(() => {});
      clearReportFailure(s.projectId);
      logEvent({ ...base, level: "error", action: "report.scheduledTooLarge", label: { k: "Informe semanal no enviado a {to}: {error}. No se reintenta hasta el próximo envío; se avisa a quien lo configuró", p: { to: maskEmail(s.recipient), error: logText(maskEmailsIn((err as Error).message)) } }, durationMs: performance.now() - t0, details: { to: maskEmail(s.recipient) } });
      await notifyReportTooLarge(s.projectId, creator, url);
      return false;
    }
    if (sending && smtpRejected(err)) {
      // El servidor de correo rechaza al destinatario para siempre: reintentarlo cada hora volvería a generar
      // el PDF para nada hasta medianoche. Como sin memoria para el PDF, se deja la reserva hasta el próximo envío.
      clearReportFailure(s.projectId);
      logEvent({ ...base, level: "error", action: "report.scheduledRejected", label: { k: "Informe semanal no enviado a {to}: el servidor de correo lo rechaza ({error}). No se reintenta hasta el próximo envío", p: { to: maskEmail(s.recipient), error: logText(maskEmailsIn((err as Error).message)) } }, durationMs: performance.now() - t0, details: { to: maskEmail(s.recipient) } });
      await notifyReportRejected(s, creator, url, now);
      return false;
    }
    if (sending && mailUnconfirmed(err)) {
      // El servidor se quedó con el mensaje y no contestó: lo normal es que llegue. Devolver la reserva lo mandaría cada hora.
      clearReportFailure(s.projectId);
      logEvent({ ...base, level: "warn", action: "report.scheduledUnconfirmed", label: { k: "Informe semanal a {to}: el servidor de correo recibió el mensaje y no confirmó que lo aceptaba ({error}). No se repite, para no mandarlo dos veces", p: { to: maskEmail(s.recipient), error: logText(maskEmailsIn((err as Error).message)) } }, durationMs: performance.now() - t0, details: { to: maskEmail(s.recipient) } });
      return false;
    }
    noteReportFailure(s.projectId, now);
    await returnClaim("report", s.projectId, s.lastSentAt, now);
    logEvent({ ...base, level: "error", action: "report.scheduledFailed", label: { k: "Fallo al enviar el informe semanal a {to}: {error}", p: { to: maskEmail(s.recipient), error: logText(maskEmailsIn((err as Error).message)) } }, durationMs: performance.now() - t0, details: { to: maskEmail(s.recipient) } });
    return sending && smtpDown(err) ? { smtpDown: err } : false;
  }
}

/** Email a quien configuró el informe de que no ha salido por su tamaño (en su idioma). Un fallo solo se registra. */
async function notifyReportTooLarge(projectId: string, creator: Creator, url: string): Promise<void> {
  const base = { category: "notify", userId: creator.id, userName: creator.name, projectId };
  try {
    const project = await db.project.findUnique({ where: { id: projectId }, select: { name: true } });
    if (!project) return;
    await sendMail({ to: creator.email, ...reportTooLargeMail({ name: creator.name, projectName: project.name, url }, makeT(toLocale(creator.locale))) });
    logEvent({ ...base, action: "report.tooLargeNotified", label: { k: "Aviso a {name}: el informe semanal de «{project}» es demasiado grande", p: { name: creator.name, project: project.name } }, details: { to: maskEmail(creator.email) } });
  } catch (err) {
    logEvent({ ...base, level: "error", action: "report.tooLargeNotifyFailed", label: { k: "Fallo al avisar a {name} del informe demasiado grande: {error}", p: { name: creator.name, error: logText(maskEmailsIn((err as Error).message)) } } });
  }
}

/** Como mucho un aviso de destinatario rechazado por proyecto y semana. */
const REJECTED_NOTICE_GAP_MS = 7 * DAY_MS;

/**
 * Email a quien configuró el informe de que el servidor de correo rechaza a su destinatario (en su idioma), como mucho
 * una vez por semana y proyecto: el último aviso se busca en los Logs («report.rejectedNotified»; con LOG_RETENTION_DAYS
 * por debajo de 7 podría repetirse antes si se cambia el día del informe). Un fallo solo se registra.
 */
async function notifyReportRejected(s: Schedule, creator: Creator, url: string, now: Date): Promise<void> {
  const base = { category: "notify", userId: creator.id, userName: creator.name, projectId: s.projectId };
  // Quien se programó el informe a sí mismo: el aviso iría a la misma dirección rechazada y volvería a fallar cada
  // semana (el rechazo ya queda en los Logs como «report.scheduledRejected»).
  if (creator.email.trim().toLowerCase() === s.recipient.trim().toLowerCase()) return;
  try {
    // Con la categoría, la consulta usa el índice [category, createdAt] en vez de recorrer toda la semana de Logs.
    const recent = await db.appLog.count({ where: { category: "notify", action: "report.rejectedNotified", projectId: s.projectId, createdAt: { gt: new Date(now.getTime() - REJECTED_NOTICE_GAP_MS) } } });
    if (recent) return;
    const [project, person] = await Promise.all([
      db.project.findUnique({ where: { id: s.projectId }, select: { name: true } }),
      db.user.findFirst({ where: { email: sameText(s.recipient) }, select: { name: true } }),
    ]);
    if (!project) return;
    const t = makeT(toLocale(creator.locale));
    await sendMail({ to: creator.email, ...reportRejectedMail({ name: creator.name, projectName: project.name, recipient: person?.name ?? s.recipient, url }, t) });
    logEvent({ ...base, action: "report.rejectedNotified", label: { k: "Aviso a {name}: el servidor de correo rechaza al destinatario del informe semanal de «{project}»", p: { name: creator.name, project: project.name } }, details: { to: maskEmail(creator.email) } });
  } catch (err) {
    logEvent({ ...base, level: "error", action: "report.rejectedNotifyFailed", label: { k: "Fallo al avisar a {name} del destinatario rechazado: {error}", p: { name: creator.name, error: logText(maskEmailsIn((err as Error).message)) } } });
  }
}
