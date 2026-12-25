// El servidor de correo recibe el mensaje entero y corta sin contestar: no se sabe si llegará, y lo normal es que sí. Los
// envíos periódicos no lo repiten cada hora y el código de acceso que lleva sigue valiendo.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { before, describe, test } from "node:test";
import { afterDone, db, expectOk, logout, makeProject, makeTask, makeUser, nowAfter } from "./helpers";
import { fakeSmtp, type FakeSmtp, type SmtpFault } from "../fake-smtp";
import { requestPasswordReset } from "../../src/actions/auth";
import { notifyBackupAlertIfDue } from "../../src/lib/backup-alert";
import { flushLogs } from "../../src/lib/log";
import { closeMailTransport, mailRetry } from "../../src/lib/mail";
import { sendDueDigests, sendDueReports } from "../../src/lib/periodic-mail";
import { readChallenge, sendEmailCode, startChallenge, verifyEmailCode } from "../../src/lib/two-factor";

const HOUR = 3_600_000;

async function withSmtp(faults: SmtpFault[], fn: (smtp: FakeSmtp) => Promise<void>): Promise<void> {
  const smtp = await fakeSmtp();
  smtp.faults = [...faults];
  const env = { MAIL_OUTBOX_DIR: undefined, SMTP_HOST: "127.0.0.1", SMTP_PORT: String(smtp.port), SMTP_FROM: "pizarro@example.com", APP_TIMEZONE: "UTC", BACKUP_KEY: randomBytes(32).toString("base64") };
  const prev = Object.fromEntries(Object.keys(env).map((k) => [k, process.env[k]]));
  const set = (values: Record<string, string | undefined>) => {
    for (const [k, value] of Object.entries(values)) {
      if (value === undefined) delete process.env[k];
      else process.env[k] = value;
    }
  };
  set(env);
  mailRetry.delayMs = 20;
  try {
    await fn(smtp);
  } finally {
    mailRetry.delayMs = 60_000;
    set(prev);
    closeMailTransport();
    for (const s of smtp.sockets) s.destroy();
    await new Promise<void>((r) => smtp.server.close(() => r()));
  }
}
const logged = async (action: string) => {
  await flushLogs();
  return db.appLog.count({ where: { action } });
};
const cuts = (n: number): SmtpFault[] => Array.from({ length: n }, () => "cutAfter");

describe("mensaje recibido y sin confirmar", () => {
  // La base es la misma para varios ficheros: lo que otro apuntó antes no cuenta.
  before(async () => {
    await flushLogs();
    await db.appLog.deleteMany();
  });

  test("resumen diario: uno solo, no uno cada hora; y las demás personas reciben el suyo", async () => {
    const [ana, bea, other] = [await makeUser(), await makeUser(), await makeUser()];
    const f = await makeProject({ members: [ana, bea, other] });
    await makeTask(f, { title: "Novedad", createdById: other.id });
    await db.user.updateMany({ data: { dailyDigest: false } });
    await db.user.updateMany({ where: { id: { in: [ana.id, bea.id] } }, data: { dailyDigest: true, digestHour: 0, lastDigestAt: null } });
    await withSmtp(cuts(1), async (smtp) => {
      const now = await nowAfter();
      assert.equal(await sendDueDigests(now), 1, "la segunda persona sí queda confirmada");
      for (let h = 1; h <= 3; h++) await sendDueDigests(new Date(now.getTime() + h * 5));
      assert.equal(smtp.subjects.length, 2);
      assert.equal(await db.user.count({ where: { id: { in: [ana.id, bea.id] }, lastDigestAt: now } }), 2);
    });
    assert.deepEqual([await logged("digest.unconfirmed"), await logged("digest.failed"), await logged("mail.smtpDown")], [1, 0, 0]);
  });

  test("informe semanal: uno solo", async () => {
    const user = await makeUser();
    const f = await makeProject({ members: [user] });
    await db.reportSchedule.deleteMany();
    await db.reportSchedule.create({ data: { projectId: f.project.id, enabled: true, recipient: user.email, weekday: 1, hour: 8, createdById: user.id } });
    const generate = (async () => ({ pdf: Buffer.from("%PDF-1.4"), filename: "x.pdf", project: { name: "P" } })) as never;
    await withSmtp(cuts(9), async (smtp) => {
      const monday = new Date("2027-01-04T08:01:00Z").getTime();
      for (let h = 0; h < 4; h++) await sendDueReports(new Date(monday + h * (HOUR + 5)), { generate });
      assert.equal(smtp.subjects.length, 1);
    });
    assert.deepEqual([await logged("report.scheduledUnconfirmed"), await logged("report.scheduledFailed")], [1, 0]);
  });

  test("aviso de copia atrasada: uno a cada administrador, y a quien le falla un momento se le repite", async () => {
    await db.user.updateMany({ data: { role: "MEMBER" } });
    for (let i = 0; i < 3; i++) await makeUser({ role: "ADMIN" });
    const start = Date.now() + 72 * HOUR;
    await db.appState.deleteMany({ where: { key: "backupAlertMailAt" } });
    await withSmtp(cuts(9), async (smtp) => {
      for (let h = 0; h < 4; h++) await notifyBackupAlertIfDue(start + h * HOUR);
      assert.equal(smtp.subjects.length, 3);
    });
    await db.appState.deleteMany({ where: { key: "backupAlertMailAt" } });
    await withSmtp(["451"], async (smtp) => {
      assert.equal(await notifyBackupAlertIfDue(start), 3);
      assert.equal(smtp.subjects.length, 3);
      assert.equal(await notifyBackupAlertIfDue(start + HOUR), 0);
    });
    await db.appState.deleteMany({ where: { key: "backupAlertMailAt" } });
  });

  test("código de acceso por email: el que llega vale", async () => {
    logout();
    const user = await makeUser({ role: "ADMIN" });
    await startChallenge(user.id, "SETUP");
    const ch = (await readChallenge())!;
    await withSmtp(cuts(1), async (smtp) => {
      await sendEmailCode(ch, user);
      const code = /\b(\d{6})\b/.exec(smtp.bodies[0]!)![1]!;
      assert.equal(await verifyEmailCode((await readChallenge())!, code), true);
      // Si no ha salido de verdad, no vale y Logs lo dice.
      smtp.faults = ["550"];
      await assert.rejects(sendEmailCode(ch, user), /No se pudo enviar el código por email/);
      assert.equal((await readChallenge())!.codeHash, null);
      assert.equal(await logged("auth.emailFailed"), 1);
    });
  });
});

test("restablecer la contraseña de una dirección sin cuenta: Logs no dice que ha salido un email", async () => {
  logout();
  const user = await makeUser();
  await withSmtp([], async (smtp) => {
    await db.appLog.deleteMany({ where: { action: "auth.emailSent" } });
    expectOk(await requestPasswordReset("nadie@example.com"));
    await afterDone();
    assert.deepEqual([smtp.subjects.length, await logged("auth.emailSent")], [0, 0]);
    expectOk(await requestPasswordReset(user.email));
    await afterDone();
    assert.deepEqual([smtp.subjects.length, await logged("auth.emailSent")], [1, 1]);
  });
});
