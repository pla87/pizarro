// Dos personas (o la misma en dos pestañas) con los mismos ajustes abiertos: cada una guarda solo lo que ha tocado, así
// que la segunda no devuelve lo que la primera acaba de cambiar.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { db, expectFail, expectOk, loginAs, makeProject, makeUser } from "./helpers";
import { saveGoogleSettings } from "../../src/actions/google-settings";
import { saveMailSettings } from "../../src/actions/mail-settings";
import { saveChannelPrefs, saveWhatsappSettings } from "../../src/actions/messaging";
import { createLabel, setAttachmentLimits, updateLabel, updateProject } from "../../src/actions/projects";
import { savePushPrefs } from "../../src/actions/push";
import { saveReportSchedule } from "../../src/actions/report-schedule";
import { saveAppShortName } from "../../src/actions/settings";
import { APP_SHORT_NAME_KEY } from "../../src/lib/app-icon";
import { appStateVersion } from "../../src/lib/edit-conflict";
import { getMessagingAdminView } from "../../src/lib/messaging";
import { reloadMessagingConfig } from "../../src/lib/messaging-config";
import { getGoogleSettingsView, refreshGoogleConfig } from "../../src/lib/google-config";
import { googleSettingsVersion } from "../../src/lib/google-config-core";
import { getMailSettingsView, refreshMailConfig } from "../../src/lib/mail-config";
import { mailSettingsVersion } from "../../src/lib/mail-settings-core";
import { flushLogs } from "../../src/lib/log";

describe("ajustes abiertos por dos personas a la vez", () => {
  test("etiqueta: cambiar el color no devuelve el nombre de antes, y la respuesta trae la guardada", async () => {
    const u = await makeUser();
    const f = await makeProject({ members: [u] });
    await loginAs(u);
    const label = expectOk(await createLabel(f.project.id, { name: "Uno", color: "#64748b" }));
    expectOk(await updateLabel(label.id, { name: "Dos" }));
    assert.deepEqual(expectOk(await updateLabel(label.id, { color: "#ef4444" })), { id: label.id, name: "Dos", color: "#ef4444" });
    // Quien la abrió cuando se llamaba de otra forma no pisa el nombre nuevo; el color sí, o el mismo nombre.
    expectFail(await updateLabel(label.id, { name: "Tres" }, "Uno"), /ha llamado «Dos»/);
    expectOk(await updateLabel(label.id, { name: "Dos" }, "Uno"));
    expectOk(await updateLabel(label.id, { color: "#ef4444" }, "Uno"));
    const other = expectOk(await createLabel(f.project.id, { name: "Tres", color: "#64748b" }));
    expectFail(await updateLabel(other.id, { name: "Dos" }), /Ya existe/);
  });

  test("proyecto: Logs dice qué cambió de verdad (el nombre, con el de antes; la descripción; los dos o nada)", async () => {
    const u = await makeUser({ role: "ADMIN" });
    const { project } = await makeProject();
    await loginAs(u);
    const old = project.name;
    for (const input of [{ name: "Nuevo" }, { description: "Texto" }, { name: "Otro", description: "Más" }, { name: "Otro" }, {}]) expectOk(await updateProject(project.id, input));
    await flushLogs();
    const rows = await db.appLog.findMany({ where: { action: "projects.updateProject", projectId: project.id }, orderBy: { createdAt: "asc" }, select: { message: true } });
    assert.deepEqual(rows.map((r) => r.message).slice(0, 3), [
      `Cambió el nombre del proyecto «${old}» a «Nuevo»`,
      "Cambió la descripción del proyecto «Nuevo»",
      "Cambió el nombre del proyecto «Nuevo» a «Otro» y su descripción",
    ]);
    for (const r of rows.slice(3)) assert.doesNotMatch(r.message, /Cambió/);
  });

  test("topes de adjuntos: el que no se toca se queda como lo dejó la otra persona, y se comprueban juntos", async () => {
    await loginAs(await makeUser({ role: "ADMIN" }));
    const { project } = await makeProject();
    const read = () => db.project.findUniqueOrThrow({ where: { id: project.id }, select: { fileMaxMb: true, taskAttachMaxMb: true, releaseZipMaxMb: true } });
    expectOk(await setAttachmentLimits(project.id, 20, 80, 90));
    expectOk(await setAttachmentLimits(project.id, 30, null, null));
    expectOk(await setAttachmentLimits(project.id, null, null, 100));
    assert.deepEqual(await read(), { fileMaxMb: 30, taskAttachMaxMb: 80, releaseZipMaxMb: 100 });
    expectFail(await setAttachmentLimits(project.id, null, 25, null), /no puede ser menor/);
    assert.deepEqual(await read(), { fileMaxMb: 30, taskAttachMaxMb: 80, releaseZipMaxMb: 100 });
  });

  test("avisos por push y por Telegram: solo cambian las casillas tocadas", async () => {
    const u = await makeUser();
    await loginAs(u);
    expectOk(await savePushPrefs({ notifyMention: false }));
    expectOk(await savePushPrefs({ notifyComment: true }));
    assert.deepEqual(await db.user.findUniqueOrThrow({ where: { id: u.id }, select: { pushNotifyMention: true, pushNotifyAssigned: true, pushNotifyDue: true, pushNotifyComment: true } }), {
      pushNotifyMention: false, pushNotifyAssigned: true, pushNotifyDue: true, pushNotifyComment: true,
    });
    await db.userChannel.create({ data: { userId: u.id, channel: "TELEGRAM", address: "1", verifiedAt: new Date() } });
    expectOk(await saveChannelPrefs("TELEGRAM", { notifyDue: false }));
    expectOk(await saveChannelPrefs("TELEGRAM", { notifyAssigned: false }));
    const ch = await db.userChannel.findFirstOrThrow({ where: { userId: u.id } });
    assert.deepEqual([ch.notifyMention, ch.notifyAssigned, ch.notifyDue], [true, false, false]);
  });

  test("correo saliente: quien abrió la configuración anterior recibe el aviso en vez de pisar la nueva", async () => {
    const keys = ["SMTP_HOST", "SMTP_FROM", "SMTP_PORT", "SMTP_USER", "SMTP_PASS", "MAIL_OUTBOX_DIR"] as const;
    const before = keys.map((k) => [k, process.env[k]] as const);
    try {
      for (const k of keys) process.env[k] = "";
      await loginAs(await makeUser({ role: "ADMIN" }));
      const form = { host: "smtp.example.com", port: 465, secure: true, user: "buzon@example.com", fromName: "Pizarro", fromAddress: "pizarro@example.com" };
      expectOk(await saveMailSettings({ ...form, password: "x" }));
      const since = mailSettingsVersion((await getMailSettingsView(false)).settings);
      expectOk(await saveMailSettings({ ...form, host: "smtp2.example.com", password: "y", since }));
      const late = await saveMailSettings({ ...form, fromName: "Otro", since });
      assert.equal(late.ok, false);
      assert.equal(!late.ok && late.code, "edit_conflict");
      assert.equal((await getMailSettingsView(false)).settings.host, "smtp2.example.com");
    } finally {
      for (const [k, v] of before) if (v === undefined) delete process.env[k]; else process.env[k] = v;
      await db.appState.deleteMany({ where: { key: { startsWith: "mail." } } });
      await refreshMailConfig();
    }
  });

  test("dos administradores guardan en el mismo instante con la misma versión: uno guarda y el otro recibe el aviso (email, Google, WhatsApp y nombre bajo el icono)", async () => {
    const keys = ["SMTP_HOST", "SMTP_FROM", "SMTP_PORT", "SMTP_USER", "SMTP_PASS", "MAIL_OUTBOX_DIR", "GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "GOOGLE_WORKSPACE_DOMAIN"] as const;
    const before = keys.map((k) => [k, process.env[k]] as const);
    try {
      for (const k of keys) process.env[k] = "";
      await loginAs(await makeUser({ role: "ADMIN" }));
      const mail = { port: 465, secure: true, user: "buzon@example.com", fromName: "Pizarro", fromAddress: "pizarro@example.com", password: "x" };
      const wa = { phoneNumberId: "1234567890", templateName: "aviso_pizarro", templateLang: "es", templateLangEn: "" };
      const clientId = (n: string) => `${n}-abcdef.apps.googleusercontent.com`;
      const forms: [string, () => Promise<string>, (n: string, since: string) => Promise<{ ok: boolean; code?: string }>][] = [
        ["email", async () => mailSettingsVersion((await getMailSettingsView(false)).settings), (n, since) => saveMailSettings({ ...mail, host: `smtp${n}.example.com`, since })],
        ["Google", async () => googleSettingsVersion((await getGoogleSettingsView()).settings), (n, since) => saveGoogleSettings({ clientId: clientId(n), workspaceDomain: "", secret: "s", since })],
        ["WhatsApp", async () => (await getMessagingAdminView()).whatsapp.version, (n, since) => saveWhatsappSettings({ ...wa, dailyLimit: n, since })],
        ["icono", () => appStateVersion([APP_SHORT_NAME_KEY]), (n, since) => saveAppShortName(`App ${n}`, since)],
      ];
      for (const [name, version, save] of forms) {
        for (let i = 1; i <= 4; i++) {
          const since = await version();
          const res = await Promise.all([save(`${i}1`, since), save(`${i}2`, since)]);
          assert.deepEqual(res.map((x) => (x.ok ? "ok" : x.code)).sort(), ["edit_conflict", "ok"], `${name}, vuelta ${i}`);
        }
      }
    } finally {
      for (const [k, v] of before) if (v === undefined) delete process.env[k]; else process.env[k] = v;
      await db.appState.deleteMany({ where: { OR: [{ key: { startsWith: "mail." } }, { key: { startsWith: "google." } }, { key: { startsWith: "whatsapp." } }, { key: APP_SHORT_NAME_KEY }] } });
      await refreshMailConfig();
      await refreshGoogleConfig();
      await reloadMessagingConfig();
    }
  });

  test("acceso con Google: guardar el contacto desde una página abierta antes no apaga lo que otra persona acaba de configurar", async () => {
    const keys = ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "GOOGLE_WORKSPACE_DOMAIN"] as const;
    const before = keys.map((k) => [k, process.env[k]] as const);
    try {
      for (const k of keys) process.env[k] = "";
      await loginAs(await makeUser({ role: "ADMIN" }));
      const read = async () => (await getGoogleSettingsView()).settings;
      const opened = await read();
      const since = googleSettingsVersion(opened);
      const clientId = "1234567890-abcdef.apps.googleusercontent.com";
      expectOk(await saveGoogleSettings({ clientId, workspaceDomain: "empresa.example", secret: "secreto", since }));
      const late = await saveGoogleSettings({ clientId: opened.clientId, workspaceDomain: opened.workspaceDomain, publicContactEmail: "privacidad@example.com", since });
      assert.equal(!late.ok && late.code, "edit_conflict");
      assert.deepEqual(await read(), { clientId, workspaceDomain: "empresa.example", hasSecret: true, publicContactEmail: "" });
      // Con el ID y el secreto puestos por el servidor, el dominio y el contacto se comprueban igual.
      process.env.GOOGLE_CLIENT_ID = "env-id.apps.googleusercontent.com";
      process.env.GOOGLE_CLIENT_SECRET = "de-entorno";
      const lateExtras = await saveGoogleSettings({ clientId: "", workspaceDomain: "", since });
      assert.equal(!lateExtras.ok && lateExtras.code, "edit_conflict");
      expectOk(await saveGoogleSettings({ clientId: "", workspaceDomain: "otra.example", since: googleSettingsVersion(await read()) }));
      assert.equal((await read()).workspaceDomain, "otra.example");
    } finally {
      for (const [k, v] of before) if (v === undefined) delete process.env[k]; else process.env[k] = v;
      await db.appState.deleteMany({ where: { key: { startsWith: "google." } } });
      await refreshGoogleConfig();
    }
  });

  test("informe semanal: cambiar la hora no lo reactiva ni devuelve el destinatario anterior", async () => {
    const [admin, a, b] = [await makeUser({ role: "ADMIN" }), await makeUser(), await makeUser()];
    const f = await makeProject({ members: [admin, a, b] });
    await loginAs(admin);
    expectOk(await saveReportSchedule(f.project.id, { enabled: true, recipient: { userId: a.id }, weekday: 2, hour: 9 }));
    // Otra persona cambia el destinatario y lo apaga; la primera, con la página de antes, solo toca la hora.
    expectOk(await saveReportSchedule(f.project.id, { enabled: false, recipient: { userId: b.id } }));
    expectOk(await saveReportSchedule(f.project.id, { hour: 11 }));
    const s = await db.reportSchedule.findUniqueOrThrow({ where: { projectId: f.project.id } });
    const { email } = await db.user.findUniqueOrThrow({ where: { id: b.id } });
    assert.deepEqual([s.enabled, s.recipient, s.weekday, s.hour], [false, email, 2, 11]);
  });
});
