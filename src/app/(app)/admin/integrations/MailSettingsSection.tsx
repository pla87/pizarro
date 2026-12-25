"use client";

import { Loader2, Mail } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import { saveMailSettings, sendMailTest } from "@/actions/mail-settings";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { InfoTip } from "@/components/ui/InfoTip";
import { useToast } from "@/components/ui/Toast";
import { useRadioGroup } from "@/components/ui/useRadioGroup";
import { useT } from "@/i18n/client";
import type { UrlMismatch } from "@/lib/google-config-core";
import { EditConflictNotice } from "@/components/ui/EditConflictNotice";
import { isEditConflict } from "@/lib/edit-conflict-core";
import { detectMailPreset, emailCodeWarning, GMAIL_PRESET, mailSettingsVersion, MAIL_PRESETS, type MailMode, type MailSettings } from "@/lib/mail-settings-core";
import { actionThrowResult } from "@/lib/stale-action";

interface EnvView {
  host: string;
  port: number;
  secure: boolean;
  hasUser: boolean;
  from: string;
}

/** «Avisos por email»: cómo envía Pizarro los avisos y los emails de las cuentas (o, si el servidor define SMTP_*, solo lectura). */
export function MailSettingsSection({ initial, env, outbox, links, orgName, codeUsers }: {
  initial: MailSettings;
  env: EnvView | null;
  outbox: boolean;
  /** APP_URL, de la que salen los enlaces de los emails: si falta o no es la dirección por la que se entra. */
  links: { missing: boolean; mismatch: UrlMismatch | null };
  /** Nombre de la organización: el remitente por defecto si no se escribe otro. */
  orgName: string;
  /** Cuántas personas entran con un código por email, y si quien mira es una. */
  codeUsers: { count: number; me: boolean };
}) {
  const t = useT();
  const toast = useToast();
  const confirm = useConfirm();
  const router = useRouter();
  const [pending, start] = useTransition();
  const [testing, startTest] = useTransition();
  const [saved, setSaved] = useState(initial);
  const toForm = (s: MailSettings) => ({ host: s.host, port: String(s.port), secure: s.secure, user: s.user, fromName: s.fromName, fromAddress: s.fromAddress });
  const [mode, setMode] = useState<MailMode>(initial.mode);
  const [form, setForm] = useState(toForm(initial));
  const [password, setPassword] = useState("");
  const [replacing, setReplacing] = useState(!initial.hasPassword);
  const [clearPassword, setClearPassword] = useState(false);
  const [testError, setTestError] = useState<string | null>(null);
  // Otro administrador guardó la configuración con esta página abierta.
  const [conflict, setConflict] = useState(false);
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) => setForm((f) => ({ ...f, [k]: v }));

  // En la opción de Gmail el servidor es siempre el de Gmail y la dirección es a la vez usuario y remitente.
  const gmail = mode === "gmail";
  const effective = gmail
    ? { host: GMAIL_PRESET.host, port: GMAIL_PRESET.port, secure: GMAIL_PRESET.secure, user: form.user, fromName: form.fromName, fromAddress: form.user.trim() }
    : { host: form.host, port: Number(form.port), secure: form.secure, user: form.user, fromName: form.fromName, fromAddress: form.fromAddress };

  // En la opción de Gmail el servidor, el puerto y la conexión los pone la opción, no quien edita: no cuentan como cambio
  // (sin nada guardado, saved.host está vacío y el botón de la prueba quedaba desactivado sin haber tocado nada).
  const serverChanged = gmail ? false : effective.host !== saved.host || effective.port !== saved.port || effective.secure !== saved.secure;
  const dirty =
    mode !== saved.mode || serverChanged || effective.user !== saved.user ||
    effective.fromName !== saved.fromName || effective.fromAddress !== saved.fromAddress || password !== "" || clearPassword;
  // Por qué no se puede enviar la prueba (se muestra junto al botón desactivado).
  const testBlocked = dirty ? t("Guarda los cambios antes de enviar la prueba.") : !saved.host && !outbox ? t("Guarda antes una configuración de email para poder enviar la prueba.") : null;

  // Con la contraseña guardada, cambiar de servidor, puerto o usuario obliga a escribirla de nuevo (si no, iría al nuevo destino).
  const targetChanged = saved.hasPassword && saved.host !== "" && (effective.host !== saved.host.trim() || effective.port !== saved.port || effective.user.trim() !== saved.user);

  const apply = (s: MailSettings) => {
    setSaved(s);
    setMode(s.mode);
    setForm(toForm(s));
    setPassword("");
    setClearPassword(false);
    setReplacing(!s.hasPassword);
    setTestError(null);
    setConflict(false);
  };

  const save = (disable = false) =>
    start(async () => {
      const payload = disable ? { host: "", port: 465, secure: true, user: "", fromName: "", fromAddress: "" } : effective;
      const res = await saveMailSettings({ ...payload, mode, password: disable ? "" : password, clearPassword: disable ? true : clearPassword, since: mailSettingsVersion(saved) }).catch((e) => actionThrowResult(e, t));
      if (isEditConflict(res)) return setConflict(true);
      if (!res.ok) return toast(res.error, "error");
      apply(res.data.settings);
      toast(res.data.settings.host ? t("Configuración de email guardada.") : t("Envío de emails desactivado."), "success");
      router.refresh();
    });

  const disable = async () => {
    const message = t("Nadie recibirá avisos, invitaciones, códigos de acceso ni enlaces para restablecer la contraseña. Se borran el servidor, el usuario y la contraseña: para volver a activarlo habrá que escribirlos otra vez.");
    const outside = emailCodeWarning(codeUsers, t);
    if (await confirm({ title: t("Desactivar el envío de emails"), message: outside ? `${outside} ${message}` : message, confirmLabel: t("Desactivar"), danger: true })) save(true);
  };

  const test = () =>
    startTest(async () => {
      setTestError(null);
      const res = await sendMailTest().catch((e) => actionThrowResult(e, t));
      if (!res.ok) {
        setTestError(res.error);
        return;
      }
      toast(t("Email de prueba enviado a {to}.", { to: res.data.to }), "success");
    });

  const chooseMode = (m: MailMode) => {
    if (m === mode) return;
    setMode(m);
    // Al pasar a «empresa» no se arrastra el servidor de Gmail: se deja elegir el proveedor.
    if (m === "company" && form.host === GMAIL_PRESET.host) setForm((f) => ({ ...f, host: "", fromAddress: "" }));
  };
  const modeGroup = useRadioGroup(2, gmail ? 0 : 1, (i) => chooseMode(i === 0 ? "gmail" : "company"));

  const preset = detectMailPreset(form.host, Number(form.port));
  const choosePreset = (id: string) => {
    const p = MAIL_PRESETS.find((x) => x.id === id);
    if (!p) return;
    setForm((f) => ({ ...f, host: p.host, port: String(p.port), secure: p.secure, user: p.user ?? (f.user === "apikey" ? "" : f.user) }));
  };

  // Al cambiar el tipo de conexión se ajusta el puerto habitual si aún tiene el del otro.
  const setSecure = (secure: boolean) =>
    setForm((f) => ({ ...f, secure, port: secure && f.port === "587" ? "465" : !secure && f.port === "465" ? "587" : f.port }));

  const connection = (secure: boolean) => (secure ? t("SSL/TLS (puerto 465)") : t("STARTTLS (puerto 587)"));

  // Mismo aviso que en «Acceso con Google»: los enlaces de los emails (avisos, invitaciones, resumen) salen de APP_URL.
  const linksWarning = links.missing ? (
    <p role="alert" className="rounded-md border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200" data-testid="mail-app-url-missing">
      {t("Falta la variable APP_URL del servidor (la dirección pública de Pizarro): los enlaces de los emails llevarán a http://localhost:3000 y no funcionarán. Defínela (por ejemplo https://pizarro.tuempresa.com) y redespliega.")}
    </p>
  ) : links.mismatch ? (
    <div role="alert" className="rounded-md border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200" data-testid="mail-url-mismatch">
      {links.mismatch.kind === "own" ? (
        <p>{t("Entras por {current} pero APP_URL es {app}. Si ya usas tu dominio propio, cambia APP_URL en el servidor (Railway → Variables) a {current} y redespliega.", { current: links.mismatch.current, app: links.mismatch.app })}</p>
      ) : (
        <p>{t("Entras por {current} pero APP_URL es {app}, y los enlaces de los emails salen de APP_URL. Es normal si aún usas la dirección antigua; para usar {current}, cambia APP_URL (Railway → Variables) y redespliega.", { current: links.mismatch.current, app: links.mismatch.app })}</p>
      )}
    </div>
  ) : null;

  const header = (
    <div>
      <h2 className="flex items-center gap-1.5 text-base font-semibold"><Mail size={16} /> {t("1. Avisos por email")}</h2>
      <p className="mt-0.5 flex items-center gap-1 text-xs text-slate-500">
        {t("Avisos, enlaces de acceso e informes.")}
        <InfoTip topic={t("1. Avisos por email")}>{t("Es independiente de «Acceso con Google» (sección 2).")}</InfoTip>
      </p>
    </div>
  );

  if (env) {
    return (
      <section id="avisos-email" className="card space-y-3 p-5">
        {header}
        {linksWarning}
        <p className="text-xs text-slate-500">{t("Configurado en el servidor (variables SMTP_*); aquí solo se muestra.")}</p>
        <dl className="grid gap-x-4 gap-y-1 text-sm sm:grid-cols-[10rem_1fr]">
          <dt className="text-slate-500">{t("Servidor SMTP")}</dt><dd>{env.host}</dd>
          <dt className="text-slate-500">{t("Puerto")}</dt><dd>{env.port} · {connection(env.secure)}</dd>
          <dt className="text-slate-500">{t("Usuario")}</dt><dd>{env.hasUser ? t("configurado en el servidor") : t("sin autenticación")}</dd>
          <dt className="text-slate-500">{t("Remitente")}</dt><dd>{env.from}</dd>
        </dl>
        <TestRow testing={testing} onTest={test} error={testError} t={t} />
      </section>
    );
  }

  const passwordField = (
    <div className="block text-sm">
      <div className="flex items-center gap-1">
        <label htmlFor="mail-pass" className="font-medium">{gmail ? t("Contraseña de aplicación") : t("Contraseña")}</label>
        <InfoTip topic={gmail ? t("Contraseña de aplicación") : t("Contraseña")}>{t("La contraseña se guarda cifrada y no se vuelve a mostrar.")}</InfoTip>
      </div>
      {saved.hasPassword && !replacing && !clearPassword && !targetChanged ? (
        <div className="mt-1 flex flex-wrap items-center gap-2">
          <span className="rounded-md bg-slate-100 px-2 py-1 text-xs dark:bg-slate-800">{t("guardada")}</span>
          <button type="button" className="btn-secondary px-2 py-1 text-xs" onClick={() => setReplacing(true)}>{t("Reemplazar")}</button>
          <button type="button" className="btn-secondary px-2 py-1 text-xs" onClick={() => setClearPassword(true)}>{t("Quitar")}</button>
        </div>
      ) : clearPassword ? (
        <div className="mt-1 flex flex-wrap items-center gap-2">
          <span className="text-xs text-slate-500">{t("Se quitará al guardar.")}</span>
          <button type="button" className="btn-secondary px-2 py-1 text-xs" onClick={() => setClearPassword(false)}>{t("Cancelar")}</button>
        </div>
      ) : (
        <input id="mail-pass" className="input mt-1 w-full" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" maxLength={500} placeholder={saved.hasPassword ? t("Contraseña nueva") : ""} />
      )}
      {targetChanged && !clearPassword && <p className="mt-1 text-xs text-amber-600">{t("Escribe la contraseña de nuevo al cambiar de servidor, puerto o usuario.")}</p>}
    </div>
  );

  const nameField = (
    <label className="block text-sm">
      <span className="font-medium">{t("Nombre del remitente")}</span>
      <input className="input mt-1 w-full" value={form.fromName} onChange={(e) => set("fromName", e.target.value)} placeholder={orgName || "Pizarro"} maxLength={100} />
    </label>
  );

  return (
    <section id="avisos-email" className="card space-y-4 p-5">
      {header}
      {linksWarning}
      {conflict && <EditConflictNotice />}
      {outbox && <p className="text-xs text-amber-600">{t("El buzón de pruebas (MAIL_OUTBOX_DIR) está activo: los emails se guardan en disco en vez de enviarse.")}</p>}

      <div {...modeGroup.groupProps} aria-label={t("Cómo se envían los emails")} className="grid gap-3 sm:grid-cols-2">
        <ModeCard radio={modeGroup.radioProps(0)} onSelect={() => chooseMode("gmail")} title={t("Gmail de un administrador (uso familiar)")}
          text={t("Gratis y sencillo, para equipos pequeños. Google limita los envíos diarios.")} />
        <ModeCard radio={modeGroup.radioProps(1)} onSelect={() => chooseMode("company")} title={t("Servicio de correo de la empresa")}
          text={t("Servidor SMTP profesional (Workspace, Brevo, SendGrid, SES…): más envíos y mejor entrega.")} />
      </div>

      {gmail ? (
        <div className="space-y-3">
          <p className="rounded-md bg-slate-50 p-3 text-xs text-slate-600 dark:bg-slate-800/50 dark:text-slate-300">
            {t("Necesitas una contraseña de aplicación de Google: no vale la normal.")}
          </p>
          <details className="text-xs text-slate-600 dark:text-slate-300">
            <summary className="cursor-pointer font-medium">{t("Cómo crear la contraseña de aplicación")}</summary>
            <ol className="mt-2 list-decimal space-y-1 pl-5">
              <li>{t("Activa la «Verificación en dos pasos» en tu cuenta de Google.")}</li>
              <li>{t("Abre myaccount.google.com/apppasswords, ponle un nombre (p. ej. «Pizarro») y pulsa Crear.")}</li>
              <li>{t("Copia la contraseña de 16 letras y pégala aquí (con o sin espacios).")}</li>
            </ol>
            <p className="mt-2"><a className="underline" href="https://myaccount.google.com/apppasswords" target="_blank" rel="noopener noreferrer">myaccount.google.com/apppasswords</a></p>
          </details>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-sm">
              <span className="font-medium">{t("Dirección de Gmail")}</span>
              <input className="input mt-1 w-full" type="email" value={form.user} onChange={(e) => set("user", e.target.value)} placeholder={t("nombre@gmail.com")} autoComplete="off" maxLength={200} />
            </label>
            {passwordField}
            {nameField}
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          <label className="block text-sm sm:max-w-md">
            <span className="font-medium">{t("Proveedor")}</span>
            <select className="input mt-1 w-full" value={preset?.id ?? "other"} onChange={(e) => e.target.value !== "other" && choosePreset(e.target.value)}>
              <option value="other">{preset ? t("Otro (rellenar a mano)") : t("Elige un proveedor o rellena a mano")}</option>
              {MAIL_PRESETS.map((p) => <option key={p.id} value={p.id}>{t(p.label)}</option>)}
            </select>
          </label>
          {preset && <p className="rounded-md bg-slate-50 p-3 text-xs text-slate-600 dark:bg-slate-800/50 dark:text-slate-300">{t(preset.hint)}</p>}
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-sm">
              <span className="font-medium">{t("Servidor SMTP")}</span>
              <input className="input mt-1 w-full" value={form.host} onChange={(e) => set("host", e.target.value)} placeholder="smtp.example.com" autoComplete="off" maxLength={255} />
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="block text-sm">
                <span className="font-medium">{t("Puerto")}</span>
                <input className="input mt-1 w-full" type="number" inputMode="numeric" min={1} max={65535} value={form.port} onChange={(e) => set("port", e.target.value)} />
              </label>
              <label className="block text-sm">
                <span className="font-medium">{t("Conexión")}</span>
                <select className="input mt-1 w-full" value={form.secure ? "ssl" : "starttls"} onChange={(e) => setSecure(e.target.value === "ssl")}>
                  <option value="ssl">SSL/TLS</option>
                  <option value="starttls">STARTTLS</option>
                </select>
              </label>
            </div>
            <label className="block text-sm">
              <span className="font-medium">{t("Usuario")}</span>
              <input className="input mt-1 w-full" value={form.user} onChange={(e) => set("user", e.target.value)} autoComplete="off" maxLength={200} />
            </label>
            {passwordField}
            {nameField}
            <label className="block text-sm">
              <span className="font-medium">{t("Email del remitente")}</span>
              <input className="input mt-1 w-full" type="email" value={form.fromAddress} onChange={(e) => set("fromAddress", e.target.value)} placeholder="pizarro@example.com" maxLength={200} />
            </label>
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <button className="btn-primary py-1.5" onClick={() => save()} disabled={pending || !dirty}>
          {pending && <Loader2 size={15} className="animate-spin" />} {t("Guardar")}
        </button>
        {saved.host !== "" && (
          <button className="btn-secondary py-1.5" onClick={disable} disabled={pending}>{t("Desactivar el envío de emails")}</button>
        )}
      </div>
      <TestRow testing={testing} onTest={test} error={testError} blocked={testBlocked} t={t} />
    </section>
  );
}

function ModeCard({ radio, onSelect, title, text }: { radio: ReturnType<ReturnType<typeof useRadioGroup>["radioProps"]>; onSelect: () => void; title: string; text: string }) {
  // Nombre accesible = el título; la descripción va aparte (aria-describedby), no dentro del nombre.
  const id = useId();
  return (
    <button
      type="button"
      {...radio}
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-text`}
      onClick={onSelect}
      className="choice-card rounded-lg bg-white p-3 text-left dark:bg-transparent"
    >
      <span id={`${id}-title`} className="block text-sm font-semibold text-slate-900 dark:text-slate-100">{title}</span>
      <span id={`${id}-text`} className="mt-1 block text-xs text-slate-600 dark:text-slate-300">{text}</span>
    </button>
  );
}

/** `blocked`: por qué no se puede enviar ahora (el botón queda desactivado y se explica al lado). */
function TestRow({ testing, onTest, error, blocked, t }: { testing: boolean; onTest: () => void; error: string | null; blocked?: string | null; t: ReturnType<typeof useT> }) {
  return (
    <div className="space-y-2 border-t border-slate-200 pt-3 dark:border-slate-700">
      <div className="flex flex-wrap items-center gap-2">
        <button className="btn-secondary py-1.5" onClick={onTest} disabled={testing || !!blocked} aria-describedby={blocked ? "mail-test-blocked" : undefined}>
          {testing && <Loader2 size={15} className="animate-spin" />} {t("Enviar email de prueba")}
        </button>
        {blocked
          ? <span id="mail-test-blocked" className="text-xs text-amber-700 dark:text-amber-300">{blocked}</span>
          : <span className="text-xs text-slate-500">{t("A tu email, con la configuración guardada.")}</span>}
      </div>
      {error && <p role="alert" className="break-words rounded-md bg-red-50 p-2 text-xs text-red-700 dark:bg-red-950/40 dark:text-red-300">{error}</p>}
    </div>
  );
}
