import { headers } from "next/headers";
import { db } from "@/lib/db";
import { getMailSettingsView } from "@/lib/mail-config";
import { getGoogleSettingsView } from "@/lib/google-config";
import { detectUrlMismatch, originFromHeaders } from "@/lib/google-config-core";
import { getInstanceSettings } from "@/lib/instance";
import { outboxDir } from "@/lib/mail";
import { requireAdminPage } from "@/lib/session";
import { getT } from "@/i18n/server";
import { getMessagingAdminView } from "@/lib/messaging";
import { MailSettingsSection } from "./MailSettingsSection";
import { GoogleSettingsSection } from "./GoogleSettingsSection";
import { MessagingSettingsSection } from "./MessagingSettingsSection";

export async function generateMetadata() {
  const t = await getT();
  return { title: t("Integraciones") };
}

/**
 * Administración → Integraciones: los servicios externos con credenciales (1. email/SMTP, 2. acceso con Google y Google
 * Docs, 3. Telegram y WhatsApp). Antes iban en Ajustes (la redirección de sus anclas antiguas se retiró en la v1.72).
 */
export default async function IntegrationsPage() {
  const me = await requireAdminPage();
  // Dirección con la que entra el administrador ahora (para avisar si no coincide con APP_URL).
  const h = await headers();
  const origin = originFromHeaders({ host: h.get("host"), forwardedHost: h.get("x-forwarded-host"), forwardedProto: h.get("x-forwarded-proto") });
  const [mail, google, messaging, instance, codeUsers] = await Promise.all([getMailSettingsView(Boolean(outboxDir())), getGoogleSettingsView(origin), getMessagingAdminView(), getInstanceSettings(), db.user.findMany({ where: { active: true, twoFactorMethod: "EMAIL" }, select: { id: true } })]);
  // Los enlaces de los emails salen de APP_URL: sin ella (o con otra dirección) llevan a localhost o a una dirección vieja.
  const links = { missing: !process.env.APP_URL?.trim(), mismatch: detectUrlMismatch(process.env.APP_URL, origin) };
  return (
    <div className="space-y-4">
      <MailSettingsSection initial={mail.settings} env={mail.env} outbox={mail.outbox} links={links} orgName={instance.orgName} codeUsers={{ count: codeUsers.length, me: codeUsers.some((u) => u.id === me.id) }} />
      <GoogleSettingsSection view={google} />
      <MessagingSettingsSection view={messaging} />
    </div>
  );
}
