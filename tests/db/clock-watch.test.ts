// El aviso de que el reloj del servidor ha dado un salto: se guarda, sale en Logs, solo lo quita un administrador.
import assert from "node:assert/strict";
import { test } from "node:test";
import { db, expectFail, expectOk, loginAs, makeProject, makeTask, makeUser } from "./helpers";
import { dismissClockNotice } from "../../src/actions/clock-notice";
import { getClockJumps, lastSeenTime, recordClockJump, settleFutureTimes } from "../../src/lib/clock-watch";
import { flushLogs } from "../../src/lib/log";

const jump = { from: "2026-12-24T12:01:00.000Z", to: "2027-03-24T12:01:00.000Z" };

test("un salto queda en el aviso y en Logs una sola vez, y lo quita un administrador", async () => {
  await db.appState.deleteMany({ where: { key: "clockJumps" } });
  const since = new Date();
  await recordClockJump(jump);
  await recordClockJump(jump);
  assert.deepEqual(await getClockJumps(), [jump]);
  await flushLogs();
  const logs = await db.appLog.findMany({ where: { action: "system.clockJump", createdAt: { gte: since } } });
  assert.equal(logs.length, 1);
  assert.equal(logs[0]!.level, "warn");
  await loginAs(await makeUser());
  expectFail(await dismissClockNotice([jump]));
  assert.deepEqual(await getClockJumps(), [jump]);
  await loginAs(await makeUser({ role: "ADMIN" }));
  // Otro salto mientras se leía el aviso: quitarlo no se lleva el que no se ha visto.
  const other = { from: "2027-03-24T12:10:00.000Z", to: "2026-12-24T12:10:00.000Z" };
  await recordClockJump(other);
  expectOk(await dismissClockNotice([jump]));
  assert.deepEqual(await getClockJumps(), [other]);
  expectOk(await dismissClockNotice([other]));
  assert.deepEqual(await getClockJumps(), []);
});

test("corregido un reloj que iba adelantado: lo que esperaba sale ya, y las tareas de fondo no quedan en el futuro", async () => {
  await db.jobRun.deleteMany({});
  const [ana, me] = [await makeUser(), await makeUser()];
  const f = await makeProject({ members: [ana, me] });
  const [a, b] = [await makeTask(f), await makeTask(f)];
  const now = new Date();
  const at = (min: number) => new Date(now.getTime() + min * 60_000);
  await db.pendingAssignedNotice.createMany({ data: [{ taskId: a.id, batchId: "x", sendAfter: at(120) }, { taskId: b.id, batchId: "y", sendAfter: at(0.3) }] });
  await db.pendingDueNotice.createMany({ data: [{ taskId: a.id, recipientId: ana.id, sendAfter: at(120) }, { taskId: b.id, recipientId: ana.id, sendAfter: at(5) }] });
  const [late, soon] = await Promise.all([at(48 * 60), at(1)].map((emailRetryAt) => db.notification.create({ data: { userId: ana.id, type: "COMMENT", emailRetryAt } })));
  await db.jobRun.create({ data: { name: "zz-a", lastStartedAt: at(120), lastFinishedAt: at(121) } });
  await settleFutureTimes(now);
  const waits = (rows: { sendAfter: Date }[]) => rows.map((x) => (x.sendAfter.getTime() - now.getTime()) / 60_000).sort((x, y) => x - y);
  assert.deepEqual(waits(await db.pendingAssignedNotice.findMany({ where: { taskId: { in: [a.id, b.id] } } })), [0, 0.3]);
  assert.deepEqual(waits(await db.pendingDueNotice.findMany({ where: { recipientId: ana.id } })), [0, 5]);
  assert.deepEqual(await db.notification.findUnique({ where: { id: late!.id }, select: { emailRetryAt: true } }), { emailRetryAt: now });
  assert.deepEqual(await db.notification.findUnique({ where: { id: soon!.id }, select: { emailRetryAt: true } }), { emailRetryAt: at(1) });
  assert.equal(await lastSeenTime(), now.getTime(), "el arranque siguiente ya no ve un salto");
  await db.pendingAssignedNotice.deleteMany({ where: { taskId: { in: [a.id, b.id] } } });
  await db.pendingDueNotice.deleteMany({ where: { recipientId: ana.id } });
  await db.jobRun.deleteMany({});
});

test("lo último que se vio en el reloj es la fecha más reciente de las tareas de fondo", async () => {
  await db.jobRun.deleteMany({});
  assert.equal(await lastSeenTime(), null);
  const later = new Date("2027-03-24T12:00:00Z");
  await db.jobRun.createMany({ data: [{ name: "zz-a", lastStartedAt: new Date("2026-12-24T12:00:00Z"), lastFinishedAt: later }, { name: "zz-b", lastStartedAt: new Date("2026-12-24T13:00:00Z") }] });
  assert.equal(await lastSeenTime(), later.getTime());
  await db.jobRun.deleteMany({});
});
