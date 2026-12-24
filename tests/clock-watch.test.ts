// Saltos del reloj del servidor (clock-watch-core.ts): qué cuenta como salto y qué se recuerda.
import assert from "node:assert/strict";
import { test } from "node:test";
import { bootCheckWait, clockJump, clockWentBack, forwardLimit, parseClockJumps, withJump } from "../src/lib/clock-watch-core";

const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR;
const T0 = Date.parse("2026-12-24T12:00:00Z");
const at = (wall: number, up: number) => ({ wall: T0 + wall, up });

test("un salto es la diferencia entre lo que avanza el reloj y lo que lleva encendido el equipo", () => {
  assert.equal(clockJump(at(0, DAY), at(MIN, DAY + MIN)), null);
  // El equipo suspendido una noche entera: el tiempo encendido también cuenta esas horas.
  assert.equal(clockJump(at(0, DAY), at(9 * HOUR, DAY + 9 * HOUR)), null);
  // Un ajuste corriente al sincronizarse.
  assert.equal(clockJump(at(0, DAY), at(4 * MIN, DAY + MIN)), null);
  assert.deepEqual(clockJump(at(0, DAY), at(90 * DAY + MIN, DAY + MIN)), { from: "2026-12-24T12:01:00.000Z", to: "2027-03-24T12:01:00.000Z" });
  assert.deepEqual(clockJump(at(0, DAY), at(-2 * HOUR, DAY + MIN)), { from: "2026-12-24T12:01:00.000Z", to: "2026-12-24T10:00:00.000Z" });
});

test("recién encendido no cuenta: aún se está sincronizando", () => {
  assert.equal(clockJump(at(0, MIN), at(90 * DAY, 2 * MIN)), null);
  assert.equal(clockWentBack(T0 + DAY, at(0, 2 * MIN)), null);
  // La comprobación del arranque espera lo que falta; si para entonces no se ha puesto en hora, es un salto.
  const wait = bootCheckWait(2 * MIN);
  assert.ok(clockWentBack(T0 + DAY, at(wait, 2 * MIN + wait)));
  assert.equal(bootCheckWait(DAY), 0);
});

test("en Docker Desktop y WSL, un salto adelante corto es que se ha suspendido el ordenador; hacia atrás, siempre es un salto", () => {
  for (const release of ["6.6.31-linuxkit", "5.15.153.1-microsoft-standard-WSL2"]) {
    const limit = forwardLimit(release);
    assert.equal(clockJump(at(0, DAY), at(3 * DAY, DAY + MIN), limit), null, release);
    assert.ok(clockJump(at(0, DAY), at(30 * DAY, DAY + MIN), limit), release);
    assert.ok(clockJump(at(0, DAY), at(-HOUR, DAY + MIN), limit), release);
  }
  assert.ok(clockJump(at(0, DAY), at(3 * DAY, DAY + MIN), forwardLimit("6.8.0-45-generic")));
});

test("al arrancar solo se nota un reloj atrasado respecto a lo último anotado", () => {
  assert.equal(clockWentBack(null, at(0, DAY)), null);
  assert.equal(clockWentBack(T0 - 30 * DAY, at(0, DAY)), null, "parado un mes");
  assert.equal(clockWentBack(T0 + MIN, at(0, DAY)), null, "otro proceso acaba de anotar");
  assert.deepEqual(clockWentBack(T0 + DAY, at(0, DAY)), { from: "2026-12-25T12:00:00.000Z", to: "2026-12-24T12:00:00.000Z" });
});

test("se recuerdan los tres últimos, sin repetir el que ya anotó otro proceso", () => {
  const jump = (h: number) => ({ from: new Date(T0 + h * HOUR).toISOString(), to: new Date(T0 + (h + 5) * HOUR).toISOString() });
  const one = withJump([], jump(0))!;
  assert.equal(withJump(one, { from: new Date(T0 + 30_000).toISOString(), to: new Date(T0 + 5 * HOUR + 30_000).toISOString() }), null);
  const all = [1, 2, 3].reduce((list, h) => withJump(list, jump(h))!, one);
  assert.deepEqual(all, [jump(1), jump(2), jump(3)]);
  assert.deepEqual(parseClockJumps(JSON.stringify(all)), all);
  for (const bad of [null, "", "{}", "no", '[null,{"from":"x","to":"y"}]']) assert.deepEqual(parseClockJumps(bad), [], String(bad));
});
