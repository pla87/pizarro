// Cortes y relojes: la base que se cae a mitad, el servidor de correo caído y un reloj que estuvo adelantado. Nada de eso
// debe perder un envío, parar las copias en silencio ni decir que se ha hecho algo que no se ha hecho.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, describe, mock, test } from "node:test";
import { afterDone, db, expectFail, makeProject, makeUser, withSmtpDown } from "./helpers";
import { requestPasswordReset } from "../../src/actions/auth";
import { GET as pageGet } from "../../src/app/x/[token]/route";
import { POST as actionPost } from "../../src/app/x/[token]/t/[taskId]/route";
import { createBackup, dailyBackupJob, latestBackupPath, latestBackupTime, monthlyRestoreTestJob, runRestoreTest, syncExternal } from "../../src/lib/backup";
import { parseSource, resolveStem } from "../../src/lib/backup-restore";
import { computeBackupAlert, notifyBackupAlertIfDue } from "../../src/lib/backup-alert";
import { runJob } from "../../src/lib/jobs";
import { getPublicLegalSettings } from "../../src/lib/legal";
import { claimMail, keepClaim, recoverClaims } from "../../src/lib/mail-claims";
import { reportDue } from "../../src/lib/schedule";
import { emailCodeStatus, sendEmailCode, startChallenge } from "../../src/lib/two-factor";

const DAY = 86_400_000;
const down = async () => { throw new Error("Can't reach database server"); };

/** Durante `fn`, ese método de la base falla como con la conexión cortada. */
async function broken<T>(target: object, method: string, fn: () => Promise<T>): Promise<T> {
  const t = target as Record<string, unknown>;
  const original = t[method];
  t[method] = down;
  try {
    return await fn();
  } finally {
    t[method] = original;
  }
}

describe("reservas de los envíos periódicos", () => {
  test("si el proceso muere antes de enviar, una pasada posterior devuelve la reserva; si ya se enviaba, no", async () => {
    const u = await makeUser();
    const f = await makeProject({ members: [u] });
    const before = new Date("2026-03-02T08:00:00Z");
    const at = new Date("2026-03-09T08:00:00Z");
    await db.reportSchedule.create({ data: { projectId: f.project.id, recipient: "a@example.com", weekday: 1, hour: 8, lastSentAt: before, createdById: u.id } });
    const read = async () => (await db.reportSchedule.findUniqueOrThrow({ where: { projectId: f.project.id } })).lastSentAt?.toISOString();
    assert.equal(await claimMail("report", f.project.id, before, at), true);
    assert.equal(await claimMail("report", f.project.id, before, at), false, "otro proceso no la reserva también");
    assert.equal(await recoverClaims("report", new Date(at.getTime() + 5 * 60_000)), 0, "reciente: puede estar en marcha");
    assert.equal(await recoverClaims("report", new Date(at.getTime() + 60 * 60_000)), 1);
    assert.equal(await read(), before.toISOString());
    // Enviado: la reserva se queda como último envío.
    assert.equal(await claimMail("report", f.project.id, before, at), true);
    await keepClaim("report", f.project.id);
    assert.equal(await recoverClaims("report", new Date(at.getTime() + DAY)), 0);
    assert.equal(await read(), at.toISOString());
  });
});

describe("reloj que estuvo adelantado", () => {
  let dir: string;
  const saved: Record<string, string | undefined> = {};
  const VARS = ["UPLOAD_DIR", "BACKUP_KEY", "BACKUP_EXTERNAL_DIR", "BACKUP_PAUSE", "BACKUP_S3_ENDPOINT", "BACKUP_S3_BUCKET", "MAIL_OUTBOX_DIR", "SMTP_HOST", "SMTP_FROM"];
  before(async () => {
    dir = await mkdtemp(path.join(tmpdir(), "pz-outage-"));
    for (const k of VARS) { saved[k] = process.env[k]; delete process.env[k]; }
    Object.assign(process.env, { UPLOAD_DIR: dir, BACKUP_KEY: randomBytes(32).toString("base64") });
  });
  after(async () => {
    for (const k of VARS) if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k];
    await rm(dir, { recursive: true, force: true });
  });

  test("una copia con fecha futura no cuenta como reciente: se hace la de hoy y el aviso la ve", async () => {
    const run = await createBackup();
    assert.equal(run.ok, true, run.error ?? "");
    // Dos días después, con esa como única copia, toca otra; con el reloj 90 días atrás respecto a la copia, también.
    const past = Date.now() - 90 * DAY;
    assert.equal(await latestBackupTime(past), null);
    assert.deepEqual(await computeBackupAlert(past), { active: true, reason: "none", lastAt: null });
    assert.deepEqual(await dailyBackupJob(Date.now()), { skipped: "alreadyToday" });
    assert.equal(await dailyBackupJob(past), undefined, "hace una copia en vez de saltársela");
  });

  test("tras corregir el reloj, la copia de hoy es la que sale fuera, se descarga y se prueba; la futura sigue ahí", async () => {
    const external = await mkdtemp(path.join(tmpdir(), "pz-outage-ext-"));
    process.env.BACKUP_EXTERNAL_DIR = external;
    try {
      await writeFile(path.join(dir, "a.bin"), "uno");
      mock.timers.enable({ apis: ["Date"], now: Date.now() + 90 * DAY });
      const ahead = await createBackup();
      const sent = await syncExternal();
      mock.timers.reset();
      assert.deepEqual([ahead.ok, sent.map((r) => [r.ok, r.file])], [true, [[true, ahead.file!.replace(".pzbak", "")]]]);

      const today = await createBackup();
      const stem = today.file!.replace(".pzbak", "");
      assert.ok(today.ok && today.file! < ahead.file!);
      assert.deepEqual((await syncExternal()).map((r) => [r.ok, r.file]), [[true, stem]], "la de hoy sale al destino externo");
      assert.deepEqual(await syncExternal(), [], "y ya no queda nada que subir");
      assert.equal((await latestBackupPath())?.name, today.file);
      assert.equal((await resolveStem(parseSource("external:latest", { localDir: path.join(dir, "backups") }))).stem, stem);
      const test = await runRestoreTest();
      assert.deepEqual([test.ok, test.file], [true, today.file], test.error);
      // La prueba mensual, con la última marcada en el futuro: se hace ahora, no cuando llegue esa fecha.
      assert.deepEqual(await monthlyRestoreTestJob(), { skipped: "notThisMonth" });
      assert.equal(await monthlyRestoreTestJob(Date.now() - 2 * 3600_000), undefined);
      for (const folder of [external, path.join(dir, "backups")]) assert.ok((await readdir(folder)).includes(ahead.file!), "no se borra ninguna");
    } finally {
      mock.timers.reset();
      delete process.env.BACKUP_EXTERNAL_DIR;
      await rm(external, { recursive: true, force: true });
    }
  });

  test("aviso de copia atrasada con el correo caído: no gasta el turno del día", async () => {
    await makeUser({ role: "ADMIN" });
    await db.appState.deleteMany({ where: { key: "backupAlertMailAt" } });
    await writeFile(path.join(dir, "vacio"), "");
    const now = Date.now() + 10 * DAY;
    assert.equal(await withSmtpDown(() => notifyBackupAlertIfDue(now)), 0);
    const outbox = await mkdtemp(path.join(tmpdir(), "pz-outage-mail-"));
    process.env.MAIL_OUTBOX_DIR = outbox;
    try {
      assert.ok((await notifyBackupAlertIfDue(now + 60 * 60_000)) > 0, "a la hora siguiente, con el correo de vuelta, sale");
      assert.equal(await notifyBackupAlertIfDue(now + 2 * 60 * 60_000), 0, "y ya no se repite ese día");
    } finally {
      delete process.env.MAIL_OUTBOX_DIR;
      await rm(outbox, { recursive: true, force: true });
      await db.appState.deleteMany({ where: { key: "backupAlertMailAt" } });
    }
  });

  test("tareas periódicas e informe semanal: una fecha futura no los para", async () => {
    let runs = 0;
    const job = { name: `test.clock.${Date.now()}`, everyMs: DAY, run: async () => void runs++ } as Parameters<typeof runJob>[0];
    const now = new Date();
    assert.equal(await runJob(job, new Date(now.getTime() + 90 * DAY)), "ok");
    assert.equal(await runJob(job, now), "ok");
    assert.equal(await runJob(job, new Date(now.getTime() + 60_000)), "skipped");
    assert.equal(runs, 2);
    await db.jobRun.deleteMany({ where: { name: job.name } });
    const monday = new Date("2026-03-09T10:00:00Z");
    const s = { weekday: 1, hour: 8, updatedAt: new Date("2026-01-01T00:00:00Z") };
    assert.equal(reportDue(monday, "UTC", { ...s, lastSentAt: new Date(monday.getTime() + 90 * DAY) }), true);
    assert.equal(reportDue(monday, "UTC", { ...s, lastSentAt: new Date(monday.getTime() - 60 * 60_000) }), false);
  });
});

describe("la base o el correo caídos: se dice lo que ha pasado", () => {
  test("código de acceso por email que no sale: la pantalla no dice «te hemos enviado»", async () => {
    const u = await makeUser();
    const row = await db.user.findUniqueOrThrow({ where: { id: u.id } });
    await withSmtpDown(async () => {
      const ch = (await startChallenge(u.id, "LOGIN", { next: "/", passwordHash: row.passwordHash }))!;
      await assert.rejects(() => sendEmailCode(ch, row), /No se pudo enviar/);
      const after = await db.loginChallenge.findUniqueOrThrow({ where: { id: ch.id } });
      assert.equal(after.codeHash, null);
      assert.equal(await emailCodeStatus(after), "failed");
    });
  });

  test("«¿Olvidaste tu contraseña?» con la base caída da error, no «te hemos enviado»", async () => {
    const outbox = await mkdtemp(path.join(tmpdir(), "pz-outage-mail-"));
    const saved = process.env.MAIL_OUTBOX_DIR;
    process.env.MAIL_OUTBOX_DIR = outbox;
    try {
      expectFail(await broken(db, "$queryRaw", () => requestPasswordReset("nadie@example.com")), /./);
      await afterDone();
    } finally {
      if (saved === undefined) delete process.env.MAIL_OUTBOX_DIR; else process.env.MAIL_OUTBOX_DIR = saved;
      await rm(outbox, { recursive: true, force: true });
    }
  });

  test("páginas legales: el texto propio leído antes, no el de serie", async () => {
    await db.appState.upsert({ where: { key: "legal.privacy.es" }, create: { key: "legal.privacy.es", value: "Texto propio" }, update: { value: "Texto propio" } });
    const read = JSON.stringify(await getPublicLegalSettings());
    assert.equal(JSON.stringify(await broken(db.appState, "findMany", () => getPublicLegalSettings())), read);
    await db.appState.deleteMany({ where: { key: "legal.privacy.es" } });
  });

  test("«Compartir fuera»: 503 que lo dice y conserva el comentario escrito", async () => {
    const token = "a".repeat(43);
    const headers = { "x-real-ip": "198.51.100.77", "sec-fetch-site": "same-origin", origin: "null" };
    const page = await broken(db.columnShare, "findUnique", () => broken(db.columnShare, "findFirst", () => pageGet(new Request(`http://localhost:3000/x/${token}`, { headers }), { params: Promise.resolve({ token }) })));
    assert.equal(page.status, 503);
    assert.match(await page.text(), /No disponible ahora mismo/);
    const body = new URLSearchParams({ op: "comment", body: "Un texto <largo>" });
    const res = await broken(db.columnShare, "findUnique", () => broken(db.columnShare, "findFirst", () =>
      actionPost(new Request(`http://localhost:3000/x/${token}/t/t1`, { method: "POST", headers, body }), { params: Promise.resolve({ token, taskId: "t1" }) })));
    assert.equal(res.status, 503);
    assert.match(await res.text(), /Cópialo antes de salir[\s\S]*Un texto &lt;largo&gt;/);
  });
});
