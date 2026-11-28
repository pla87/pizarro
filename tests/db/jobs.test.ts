// Tareas de fondo: bloqueo de Postgres (un proceso a la vez) y última ejecución persistente en JobRun.
import assert from "node:assert/strict";
import { createServer, type Socket } from "node:net";
import { describe, test } from "node:test";
import { db } from "./helpers";
import { runJob, withAdvisoryLock, listJobRuns } from "../../src/lib/jobs";

const KEY = 990_001;

describe("bloqueo del mantenimiento", () => {
  test("mientras uno lo tiene, otro no entra; al soltarlo, sí", async () => {
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    let entered!: () => void;
    const inside = new Promise<void>((r) => (entered = r));
    const first = withAdvisoryLock(KEY, async () => {
      entered();
      await held;
      return "primero";
    });
    await inside;
    // Otra conexión (como otro proceso) no consigue el bloqueo y no espera.
    let ran = false;
    const second = await withAdvisoryLock(KEY, async () => (ran = true));
    assert.deepEqual(second, { ran: false });
    assert.equal(ran, false);
    release();
    assert.deepEqual(await first, { ran: true, value: "primero" });
    assert.deepEqual(await withAdvisoryLock(KEY, async () => 2), { ran: true, value: 2 });
  });

  test("si la base no contesta, falla al cumplirse el tope para conectar (no se queda esperando) y no ejecuta la tarea", async () => {
    const open = new Set<Socket>();
    const server = createServer((sock) => {
      open.add(sock);
      sock.resume();
      sock.on("close", () => open.delete(sock));
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const { port } = server.address() as { port: number };
    let ran = false;
    try {
      const started = Date.now();
      await assert.rejects(withAdvisoryLock(KEY, async () => (ran = true), { url: `postgresql://postgres:x@127.0.0.1:${port}/nada`, connectTimeoutMs: 200 }), /timeout|terminated/i);
      assert.ok(Date.now() - started < 5_000);
      assert.equal(ran, false);
      await new Promise((r) => setTimeout(r, 100));
      assert.equal(open.size, 0, "la conexión fallida se cierra");
    } finally {
      for (const s of open) s.destroy();
      await new Promise((r) => server.close(() => r(undefined)));
    }
    // La siguiente pasada, con la base de verdad, entra.
    assert.deepEqual(await withAdvisoryLock(KEY, async () => "ok"), { ran: true, value: "ok" });
  });

  test("si la tarea falla, el error sale y el bloqueo queda libre", async () => {
    await assert.rejects(withAdvisoryLock(KEY, async () => { throw new Error("boom"); }), /boom/);
    assert.deepEqual(await withAdvisoryLock(KEY, async () => "ok"), { ran: true, value: "ok" });
  });

  test("dos pasadas a la vez: la tarea se ejecuta una sola vez", async () => {
    let count = 0;
    const pass = () => withAdvisoryLock(KEY, () => runJob({ name: "test-once", run: async () => { count++; await new Promise((r) => setTimeout(r, 200)); } }));
    const results = await Promise.all([pass(), pass(), pass()]);
    assert.equal(results.filter((r) => r.ran).length, 1);
    assert.equal(count, 1);
  });
});

describe("JobRun", () => {
  test("anota inicio, fin y resultado", async () => {
    assert.equal(await runJob({ name: "test-ok", run: async () => 1 }), "ok");
    const row = await db.jobRun.findUniqueOrThrow({ where: { name: "test-ok" } });
    assert.ok(row.lastStartedAt && row.lastFinishedAt && row.lastFinishedAt >= row.lastStartedAt);
    assert.equal(row.lastOk, true);
    assert.equal(row.lastError, null);
  });

  test("un error queda anotado (recortado) y no se propaga; la siguiente vez correcta lo limpia", async () => {
    assert.equal(await runJob({ name: "test-err", run: async () => { throw new Error("x".repeat(2000)); } }), "error");
    let row = await db.jobRun.findUniqueOrThrow({ where: { name: "test-err" } });
    assert.equal(row.lastOk, false);
    assert.equal(row.lastError?.length, 500);
    assert.equal(await runJob({ name: "test-err", run: async () => {} }), "ok");
    row = await db.jobRun.findUniqueOrThrow({ where: { name: "test-err" } });
    assert.equal(row.lastOk, true);
    assert.equal(row.lastError, null);
  });

  test("everyMs: no se repite antes de tiempo, aunque sea otro proceso o tras reiniciar", async () => {
    let count = 0;
    const job = { name: "test-daily", run: async () => void count++, everyMs: 23 * 3_600_000 };
    const t0 = new Date("2026-10-25T08:00:00Z");
    assert.equal(await runJob(job, t0), "ok");
    assert.equal(await runJob(job, new Date(t0.getTime() + 3_600_000)), "skipped");
    assert.equal(await runJob(job, new Date(t0.getTime() + 23 * 3_600_000)), "ok");
    assert.equal(count, 2);
  });

  test("everyMs: si la tarea falla, no cuenta como arrancada y se reintenta en la pasada siguiente", async () => {
    let fail = true;
    const job = { name: "test-daily-fail", run: async () => { if (fail) throw new Error("sin disco"); }, everyMs: 23 * 3_600_000 };
    const t0 = new Date("2026-10-26T08:00:00Z");
    assert.equal(await runJob(job, t0), "error");
    assert.equal((await db.jobRun.findUniqueOrThrow({ where: { name: job.name } })).lastStartedAt, null);
    fail = false;
    assert.equal(await runJob(job, new Date(t0.getTime() + 3_600_000)), "ok");
    assert.equal(await runJob(job, new Date(t0.getTime() + 2 * 3_600_000)), "skipped");
    // Un fallo posterior conserva el arranque de la última vez que fue bien.
    fail = true;
    assert.equal(await runJob(job, new Date(t0.getTime() + 24 * 3_600_000)), "error");
    assert.equal((await db.jobRun.findUniqueOrThrow({ where: { name: job.name } })).lastStartedAt?.getTime(), t0.getTime() + 3_600_000);
  });

  // Antes, un despliegue que cortaba la tarea a mitad dejaba el arranque anotado sin final y se saltaba everyMs enteras.
  test("everyMs: un arranque cortado (sin final) hace más de 30 minutos no cuenta; uno reciente sí", async () => {
    let count = 0;
    const job = { name: "test-daily-cut", run: async () => void count++, everyMs: 23 * 3_600_000 };
    const t0 = new Date("2026-10-27T08:00:00Z");
    // Sin final (nunca terminó): lo que deja una caída entre el arranque y el final.
    await db.jobRun.create({ data: { name: job.name, lastStartedAt: t0 } });
    assert.equal(await runJob(job, new Date(t0.getTime() + 10 * 60_000)), "skipped", "a los 10 min aún puede estar en marcha");
    assert.equal(await runJob(job, new Date(t0.getTime() + 31 * 60_000)), "ok", "a los 31 min ya no puede: se ejecuta");
    assert.equal(count, 1);
    // Con un final anterior al arranque, igual.
    const t1 = new Date(t0.getTime() + 2 * 3_600_000);
    await db.jobRun.update({ where: { name: job.name }, data: { lastStartedAt: t1, lastFinishedAt: t0 } });
    assert.equal(await runJob(job, new Date(t1.getTime() + 3_600_000)), "ok");
    assert.equal(count, 2);
    // Terminada bien, vuelve a respetar everyMs.
    assert.equal(await runJob(job, new Date(t1.getTime() + 2 * 3_600_000)), "skipped");
  });

  test("una tarea que no hace nada a propósito anota el motivo: correcta, sin error y con `skipped`", async () => {
    assert.equal(await runJob({ name: "test-skip", run: async () => ({ skipped: "alreadyToday" }) }), "ok");
    let run = (await listJobRuns()).find((r) => r.name === "test-skip");
    assert.deepEqual([run?.lastOk, run?.lastError, run?.skipped], [true, null, "alreadyToday"]);
    // La siguiente vez que sí hace su trabajo, el motivo desaparece.
    assert.equal(await runJob({ name: "test-skip", run: async () => 3 }), "ok");
    run = (await listJobRuns()).find((r) => r.name === "test-skip");
    assert.deepEqual([run?.lastOk, run?.lastError, run?.skipped], [true, null, null]);
  });

  test("listJobRuns devuelve fechas en ISO", async () => {
    const runs = await listJobRuns();
    const ok = runs.find((r) => r.name === "test-ok");
    assert.ok(ok && typeof ok.lastStartedAt === "string" && ok.lastOk === true);
  });
});

describe("correo programado", () => {
  test("va con su propio bloqueo: sale aunque la pasada de mantenimiento (copias) siga en marcha", async () => {
    const { LOCK_MAINTENANCE } = await import("../../src/lib/advisory-locks");
    const { MAIL_JOBS, MAINTENANCE_JOBS, SCHEDULED_JOBS, runMail } = await import("../../src/lib/maintenance");
    const mail: string[] = MAIL_JOBS.map((j) => j.name);
    assert.deepEqual(mail, ["periodicMail", "waitingReminders"]);
    assert.ok(!MAINTENANCE_JOBS.some((j) => mail.includes(j.name)), "el correo ya no espera detrás de las copias");
    assert.ok(["backup", "backupExternal", "restoreTest"].every((n) => MAINTENANCE_JOBS.some((j) => j.name === n)));
    assert.deepEqual(SCHEDULED_JOBS.slice(0, 2).map((j) => j.name), mail, "en Administración, el correo primero");
    await db.jobRun.deleteMany({ where: { name: { in: mail } } });
    // Una copia larga tiene el bloqueo del mantenimiento (otro proceso, o este mismo en otra conexión).
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    let entered!: () => void;
    const inside = new Promise<void>((r) => (entered = r));
    const backup = withAdvisoryLock(LOCK_MAINTENANCE, async () => {
      entered();
      await held;
    });
    await inside;
    try {
      await runMail();
      const rows = await db.jobRun.findMany({ where: { name: { in: mail } } });
      assert.equal(rows.length, 2, "el correo se ejecutó sin esperar a la copia");
      assert.ok(rows.every((r) => r.lastOk === true && r.lastFinishedAt));
    } finally {
      release();
      await backup;
    }
  });
});
