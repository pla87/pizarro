// El aviso de que el reloj del servidor ha dado un salto: se guarda, sale en Logs, solo lo quita un administrador.
import assert from "node:assert/strict";
import { test } from "node:test";
import { db, expectFail, expectOk, loginAs, makeUser } from "./helpers";
import { dismissClockNotice } from "../../src/actions/clock-notice";
import { getClockJumps, lastSeenTime, recordClockJump } from "../../src/lib/clock-watch";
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
  expectFail(await dismissClockNotice());
  assert.deepEqual(await getClockJumps(), [jump]);
  await loginAs(await makeUser({ role: "ADMIN" }));
  expectOk(await dismissClockNotice());
  assert.deepEqual(await getClockJumps(), []);
});

test("lo último que se vio en el reloj es la fecha más reciente de las tareas de fondo", async () => {
  await db.jobRun.deleteMany({});
  assert.equal(await lastSeenTime(), null);
  const later = new Date("2027-03-24T12:00:00Z");
  await db.jobRun.createMany({ data: [{ name: "zz-a", lastStartedAt: new Date("2026-12-24T12:00:00Z"), lastFinishedAt: later }, { name: "zz-b", lastStartedAt: new Date("2026-12-24T13:00:00Z") }] });
  assert.equal(await lastSeenTime(), later.getTime());
  await db.jobRun.deleteMany({});
});
