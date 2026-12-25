// Un solo email con todas las tareas de una persona que llevan esperando más de la cuenta (columnas «Esperando»): antes salía
// uno por tarea. Función pura (sin BD), con las listas del resumen diario (digest.ts).
import type { T } from "../i18n/core";
import { DIGEST_MAX_ITEMS } from "./digest";
import { escapeHtml, noReplyNote, unsubscribeFooter } from "./mail";

export interface WaitingItem {
  title: string;
  projectId: string;
  projectName: string;
  url: string;
  /** Días que lleva esperando. */
  days: number;
}

export function waitingEmail(items: WaitingItem[], opts: { baseUrl: string; unsubscribeUrl?: string }, t: T) {
  const subject = t("{n} tareas siguen esperando respuesta", { n: items.length });
  // Primero las que más llevan; las que no caben están en Avisos, como todas.
  const shown = [...items].sort((a, b) => b.days - a.days).slice(0, DIGEST_MAX_ITEMS);
  const hidden = items.length - shown.length;
  const projects = [...Map.groupBy(shown, (i) => i.projectId).values()].sort((a, b) => a[0]!.projectName.localeCompare(b[0]!.projectName));
  const title = (i: WaitingItem) => t("«{title}»", { title: i.title });
  const wait = (i: WaitingItem) => t("Lleva {n} d en espera", { n: i.days });
  const url = `${opts.baseUrl}/notifications`;
  const optOut = t("Puedes desactivar estos avisos en «Mi perfil» de Pizarro.");
  const noReply = noReplyNote(t);
  const unsub = unsubscribeFooter(opts.unsubscribeUrl, t);

  const text = [
    `${subject}:`,
    ...projects.map((list) => [list[0]!.projectName, ...list.map((i) => `  - ${title(i)} · ${wait(i)} ${i.url}`)].join("\n")),
    ...(hidden ? [t("… y {n} más", { n: hidden })] : []),
    `${t("Abrir Pizarro")}: ${url}`,
    `${optOut}\n${unsub.text}${noReply}`,
  ].join("\n\n") + "\n";

  const html = `<div lang="${t("es")}" style="font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;font-size:15px;color:#0f172a;max-width:600px">
<p>${escapeHtml(subject)}:</p>
${projects
  .map(
    (list) => `<p style="margin:12px 0 2px;color:#64748b;font-size:13px">${escapeHtml(list[0]!.projectName)}</p>
<ul style="margin:0;padding-left:20px">${list.map((i) => `<li><a href="${escapeHtml(i.url)}" style="color:#4f46e5;text-decoration:none">${escapeHtml(title(i))}</a> <span style="color:#64748b;font-size:13px">· ${escapeHtml(wait(i))}</span></li>`).join("")}</ul>`,
  )
  .join("\n")}${hidden ? `\n<p style="margin:4px 0;color:#64748b;font-size:13px">${escapeHtml(t("… y {n} más", { n: hidden }))}</p>` : ""}
<p style="margin-top:24px"><a href="${escapeHtml(url)}" style="display:inline-block;background:#4f46e5;color:#fff;padding:9px 16px;border-radius:8px;text-decoration:none">${escapeHtml(t("Abrir Pizarro"))}</a></p>
<p style="color:#64748b;font-size:12px">${escapeHtml(optOut)}<br>${escapeHtml(noReply)}${unsub.html}</p></div>`;
  return { subject, text, html };
}
