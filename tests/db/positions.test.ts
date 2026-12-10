// Posiciones sin empates: ninguna acción deja dos tareas de la misma columna con la misma posición
// (con un empate, su orden dependía de cómo devolviera las filas PostgreSQL y cambiaba tras cualquier
// refresco). También la migración que renumera los empates que ya existían y resolvePositionTies.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, test } from "node:test";
import { db, expectOk, loginAs, makeProject, makeTask, makeUser, waitForLockWaiter, type Fixture } from "./helpers";
import { archiveTask, createTask, createTasks, deleteTask, duplicateTask, makeEvergreen, moveTask, moveTasks, restoreTask } from "../../src/actions/tasks";
import { deleteColumn } from "../../src/actions/columns";
import { undoLast } from "../../src/actions/undo";
import { POSITION_STEP as STEP } from "../../src/lib/positions";
import { resolvePositionTies } from "../../src/lib/task-positions";
import { runAction } from "../../src/lib/action";
import { flushLogs } from "../../src/lib/log";

async function setup() {
  const user = await makeUser();
  const f = await makeProject({ members: [user] });
  await loginAs(user);
  return { user, f };
}

/** Todas las tareas de la columna (activas, fijas y archivadas) tienen posiciones distintas. */
async function assertNoTies(columnId: string) {
  const rows = await db.task.findMany({ where: { columnId }, select: { id: true, position: true } });
  const seen = new Map<number, string>();
  for (const r of rows) {
    assert.ok(!seen.has(r.position), `empate en la posición ${r.position}: ${seen.get(r.position)} y ${r.id}`);
    seen.set(r.position, r.id);
  }
}

/** Títulos de las tareas activas no fijas de la columna, en el orden del tablero. */
async function order(columnId: string) {
  const rows = await db.task.findMany({ where: { columnId, archivedAt: null, evergreen: false }, orderBy: [{ position: "asc" }, { id: "asc" }], select: { title: true } });
  return rows.map((r) => r.title);
}

const task = (f: Fixture, title: string, position: number, columnId = f.columns.todo) => makeTask(f, { title, position, columnId });

describe("moveTask no crea empates", () => {
  test("vecinas con la misma posición: renumera y la deja entre ellas", async () => {
    const { f } = await setup();
    const p = await task(f, "P", 1000, f.columns.doing);
    const n = await task(f, "N", 1000, f.columns.doing);
    const a = await task(f, "A", 1000);
    const [first, second] = [p, n].sort((x, y) => (x.id < y.id ? -1 : 1));
    expectOk(await moveTask(a.id, f.columns.doing, first!.id, second!.id));
    await assertNoTies(f.columns.doing);
    assert.deepEqual(await order(f.columns.doing), [first!.title, "A", second!.title]);
  });

  test("al final, con una archivada justo detrás de la última visible: la archivada no cuenta (ronda 80)", async () => {
    const { f } = await setup();
    const p = await task(f, "P", STEP, f.columns.doing);
    const x = await task(f, "X", 2 * STEP, f.columns.doing);
    await db.task.update({ where: { id: x.id }, data: { archivedAt: new Date(), archivedFromColumnId: f.columns.doing } });
    const a = await task(f, "A", STEP);
    // La posición de una archivada no se usa (al recuperarla va al final): puede coincidir con la de una activa.
    const { position } = expectOk(await moveTask(a.id, f.columns.doing, p.id, null));
    assert.ok(position > STEP, `posición ${position}`);
    // Recuperar la archivada la deja al final, sin empate.
    expectOk(await restoreTask(x.id));
    await assertNoTies(f.columns.doing);
    assert.deepEqual(await order(f.columns.doing), ["P", "A", "X"]);
  });

  test("sin hueco: renumera solo las activas; las archivadas de la columna no se tocan (ronda 80)", async () => {
    const { f } = await setup();
    const p = await task(f, "P", 1000, f.columns.doing);
    const n = await task(f, "N", 1000.0000000001, f.columns.doing);
    const archived = await Promise.all([5, 1000.00000000005, 9_999_999].map(async (pos, i) => {
      const t = await task(f, `Z${i}`, pos, f.columns.doing);
      await db.task.update({ where: { id: t.id }, data: { archivedAt: new Date(), archivedFromColumnId: f.columns.doing } });
      return db.task.findUniqueOrThrow({ where: { id: t.id }, select: { id: true, position: true, updatedAt: true } });
    }));
    const a = await task(f, "A", STEP);
    expectOk(await moveTask(a.id, f.columns.doing, p.id, n.id));
    assert.deepEqual(await order(f.columns.doing), ["P", "A", "N"]);
    const active = await db.task.findMany({ where: { columnId: f.columns.doing, archivedAt: null }, select: { position: true } });
    assert.equal(new Set(active.map((r) => r.position)).size, active.length, "sin empates entre las activas");
    for (const before of archived) {
      const after = await db.task.findUniqueOrThrow({ where: { id: before.id }, select: { position: true, updatedAt: true } });
      assert.deepEqual(after, { position: before.position, updatedAt: before.updatedAt }, "la archivada sigue igual");
    }
  });

  test("al principio, con una fija delante de la primera visible", async () => {
    const { f } = await setup();
    const e = await task(f, "E", 0, f.columns.doing);
    await db.task.update({ where: { id: e.id }, data: { evergreen: true } });
    const n = await task(f, "N", STEP, f.columns.doing);
    const a = await task(f, "A", STEP);
    const { position } = expectOk(await moveTask(a.id, f.columns.doing, null, n.id));
    assert.ok(position > 0 && position < STEP, `posición ${position}`);
    await assertNoTies(f.columns.doing);
  });

  test("vista desactualizada: entre las vecinas hay otra justo en el punto medio", async () => {
    const { f } = await setup();
    const p = await task(f, "P", 1000, f.columns.doing);
    await task(f, "M", 1500, f.columns.doing); // llegó después de que el cliente cargara el tablero
    const n = await task(f, "N", 2000, f.columns.doing);
    const a = await task(f, "A", 1000);
    const { position } = expectOk(await moveTask(a.id, f.columns.doing, p.id, n.id));
    assert.equal(position, 1250); // justo detrás de P
    await assertNoTies(f.columns.doing);
    assert.deepEqual(await order(f.columns.doing), ["P", "A", "M", "N"]);
  });

  test("vecinas al revés: no reutiliza ninguna posición", async () => {
    const { f } = await setup();
    const p = await task(f, "P", 1000, f.columns.doing);
    const n = await task(f, "N", 2000, f.columns.doing);
    const a = await task(f, "A", 1000);
    expectOk(await moveTask(a.id, f.columns.doing, n.id, p.id));
    await assertNoTies(f.columns.doing);
    assert.deepEqual(await order(f.columns.doing), ["P", "N", "A"]);
  });

  test("varias personas soltando a la vez en el mismo hueco", async () => {
    const { f } = await setup();
    const p = await task(f, "P", 1000, f.columns.doing);
    const n = await task(f, "N", 2000, f.columns.doing);
    const moving = await Promise.all(["A", "B", "C", "D"].map((t) => task(f, t, 1000)));
    const results = await Promise.all(moving.map((m) => moveTask(m.id, f.columns.doing, p.id, n.id)));
    results.forEach(expectOk);
    await assertNoTies(f.columns.doing);
    const list = await order(f.columns.doing);
    assert.equal(list[0], "P");
    assert.equal(list.at(-1), "N");
  });
});

describe("altas, copias y movimientos en bloque no crean empates", () => {
  test("altas simultáneas en la misma columna", async () => {
    const { f } = await setup();
    await task(f, "Z", 1000);
    const created = await Promise.all(
      ["1", "2", "3", "4", "5"].map((title) => createTask({ projectId: f.project.id, columnId: f.columns.todo, title, kindId: f.kindId })),
    );
    created.forEach(expectOk);
    await assertNoTies(f.columns.todo);
  });

  test("alta en bloque y alta suelta a la vez, y un movimiento en bloque", async () => {
    const { f } = await setup();
    const other = await task(f, "O", 1000, f.columns.doing);
    const [bulk, single, many] = await Promise.all([
      createTasks({ projectId: f.project.id, columnId: f.columns.todo, tasks: [{ title: "b1", kindId: f.kindId }, { title: "b2", kindId: f.kindId }] }),
      createTask({ projectId: f.project.id, columnId: f.columns.todo, title: "s", kindId: f.kindId }),
      moveTasks([other.id], f.columns.todo),
    ]);
    expectOk(bulk);
    expectOk(single);
    expectOk(many);
    await assertNoTies(f.columns.todo);
  });

  test("duplicar sin destino: justo detrás de la original, aunque la siguiente esté pegada", async () => {
    const { f } = await setup();
    const a = await task(f, "A", 1000);
    await task(f, "B", 1000 + 1e-7); // sin hueco: obliga a renumerar
    const copy = expectOk(await duplicateTask(a.id));
    await assertNoTies(f.columns.todo);
    assert.deepEqual(await order(f.columns.todo), ["A", copy.title, "B"]);
  });

  test("duplicar en otra columna entre dos vecinas (Ctrl al soltar); deshacer borra solo la copia", async () => {
    const { f } = await setup();
    const a = await task(f, "A", 1000);
    const p = await task(f, "P", 1000, f.columns.doing);
    const n = await task(f, "N", 2000, f.columns.doing);
    const copy = expectOk(await duplicateTask(a.id, { columnId: f.columns.doing, prevId: p.id, nextId: n.id }));
    assert.equal(copy.columnId, f.columns.doing);
    assert.equal(copy.position, 1500);
    assert.deepEqual(await order(f.columns.doing), ["P", copy.title, "N"]);
    assert.deepEqual(await order(f.columns.todo), ["A"]);
    const entry = await db.undoEntry.findFirstOrThrow({ where: { projectId: f.project.id }, orderBy: { createdAt: "desc" } });
    assert.deepEqual(entry.ops, [{ t: "task.remove", id: copy.id }]);
    assert.match(entry.label, /Duplicó «\{title\}» en «\{col\}»/);
    expectOk(await undoLast(f.project.id));
    assert.equal(await db.task.count({ where: { id: copy.id } }), 0);
    assert.deepEqual(await order(f.columns.doing), ["P", "N"]);
    assert.deepEqual(await order(f.columns.todo), ["A"]);
  });

  test("duplicar en la misma columna, arriba del todo y con vecinas empatadas", async () => {
    const { f } = await setup();
    const a = await task(f, "A", 1000);
    const b = await task(f, "B", 2000);
    const c = await task(f, "C", 2000);
    const top = expectOk(await duplicateTask(b.id, { columnId: f.columns.todo, prevId: null, nextId: a.id }));
    assert.ok(top.position < 1000);
    const [first, second] = [b, c].sort((x, y) => (x.id < y.id ? -1 : 1));
    expectOk(await duplicateTask(a.id, { columnId: f.columns.todo, prevId: first!.id, nextId: second!.id }));
    await assertNoTies(f.columns.todo);
  });

  test("duplicar en una columna de otro proyecto falla", async () => {
    const { f } = await setup();
    const a = await task(f, "A", 1000);
    const other = await makeProject({ members: [] });
    const res = await duplicateTask(a.id, { columnId: other.columns.todo, prevId: null, nextId: null });
    assert.equal(res.ok, false);
  });

  test("marcar como fija y recuperar una archivada: al final, sin empates", async () => {
    const { f } = await setup();
    await db.column.update({ where: { id: f.columns.doing }, data: { role: "NEXT_RELEASE" } });
    await task(f, "R", 1000, f.columns.doing);
    const a = await task(f, "A", 1000);
    const b = await task(f, "B", 2000);
    const [ever, move] = await Promise.all([makeEvergreen(a.id), moveTask(b.id, f.columns.doing, null, null)]);
    expectOk(ever);
    expectOk(move);
    await assertNoTies(f.columns.doing);
    expectOk(await archiveTask(b.id));
    const c = await task(f, "C", 1000);
    expectOk(await moveTask(c.id, f.columns.doing, null, null));
    expectOk(await restoreTask(b.id));
    await assertNoTies(f.columns.doing);
  });

  test("repetitiva terminada: la siguiente aparición no comparte posición", async () => {
    const { f } = await setup();
    await task(f, "Z", 1000);
    const daily = await makeTask(f, { title: "Diaria", recurrence: "DAILY", position: 2000, columnId: f.columns.doing });
    const other = await makeTask(f, { title: "Semanal", recurrence: "WEEKLY", position: 3000, columnId: f.columns.doing });
    await Promise.all([moveTask(daily.id, f.columns.done, null, null), moveTask(other.id, f.columns.done, null, null)].map(async (p) => expectOk(await p)));
    assert.equal(await db.task.count({ where: { columnId: f.columns.todo } }), 3);
    await assertNoTies(f.columns.todo);
    await assertNoTies(f.columns.done);
  });

  test("borrar una columna: sus archivadas van al final de la otra sin empates", async () => {
    const { f } = await setup();
    await task(f, "T1", 1000);
    await task(f, "T2", 2000);
    const x = await task(f, "X", 1000, f.columns.doing);
    const y = await task(f, "Y", 2000, f.columns.doing);
    await db.task.updateMany({ where: { id: { in: [x.id, y.id] } }, data: { archivedAt: new Date(), archivedFromColumnId: f.columns.doing } });
    expectOk(await deleteColumn(f.columns.doing));
    await assertNoTies(f.columns.todo);
    const moved = await db.task.findMany({ where: { id: { in: [x.id, y.id] } }, orderBy: { position: "asc" }, select: { title: true, position: true } });
    assert.deepEqual(moved.map((m) => m.title), ["X", "Y"]);
    assert.ok(moved[0]!.position > 2000);
  });
});

describe("arrastrar una selección: moveTasks en bloque entre dos vecinas", () => {
  test("seguidas, en orden de tablero (columna y posición), también las que ya estaban en la columna; un solo deshacer", async () => {
    const { f } = await setup();
    const a = await task(f, "A", 1000);
    const b = await task(f, "B", 2000);
    const p = await task(f, "P", 1000, f.columns.doing);
    const c = await task(f, "C", 1500, f.columns.doing);
    const n = await task(f, "N", 2000, f.columns.doing);
    const d = await task(f, "D", 3000, f.columns.doing);
    const undoBefore = await db.undoEntry.count({ where: { projectId: f.project.id } });
    // Se suelta «D» (con A, B y C seleccionadas) entre P y N: el orden del tablero es A, B (Por hacer) y C, D (En curso).
    const res = expectOk(await moveTasks([d.id, c.id, b.id, a.id], f.columns.doing, { prevId: p.id, nextId: n.id }));
    assert.deepEqual(res.moved.map((m) => m.id), [a.id, b.id, c.id, d.id]);
    assert.deepEqual(await order(f.columns.doing), ["P", "A", "B", "C", "D", "N"]);
    assert.deepEqual(await order(f.columns.todo), []);
    await assertNoTies(f.columns.doing);
    assert.equal(await db.undoEntry.count({ where: { projectId: f.project.id } }), undoBefore + 1);
    // Historial: solo las que cambian de columna.
    const events = await db.taskEvent.findMany({ where: { taskId: { in: [a.id, b.id, c.id, d.id] } }, select: { taskId: true } });
    assert.deepEqual(new Set(events.map((e) => e.taskId)), new Set([a.id, b.id]));
    expectOk(await undoLast(f.project.id));
    assert.deepEqual(await order(f.columns.todo), ["A", "B"]);
    assert.deepEqual(await order(f.columns.doing), ["P", "C", "N", "D"]);
  });

  test("sin hueco entre las vecinas: renumera la columna, sin empates; deshacer conserva el orden de las de esa columna", async () => {
    const { f } = await setup();
    const p = await task(f, "P", 1000, f.columns.doing);
    const n = await task(f, "N", 1000 + 1e-7, f.columns.doing);
    const z = await task(f, "Z", 5000, f.columns.doing);
    const a = await task(f, "A", 1000);
    expectOk(await moveTasks([a.id, z.id], f.columns.doing, { prevId: p.id, nextId: n.id }));
    assert.deepEqual(await order(f.columns.doing), ["P", "A", "Z", "N"]);
    await assertNoTies(f.columns.doing);
    expectOk(await undoLast(f.project.id));
    assert.deepEqual(await order(f.columns.doing), ["P", "N", "Z"]);
    assert.deepEqual(await order(f.columns.todo), ["A"]);
    await assertNoTies(f.columns.doing);
  });

  test("vecina que otra persona ha movido: al final; una archivada mientras tanto no se mueve; las fijas dejan de serlo", async () => {
    const { f } = await setup();
    const p = await task(f, "P", 1000, f.columns.doing);
    const n = await task(f, "N", 2000, f.columns.doing);
    const a = await task(f, "A", 1000);
    const b = await task(f, "B", 2000);
    const x = await task(f, "X", 3000);
    await db.task.update({ where: { id: x.id }, data: { archivedAt: new Date(), archivedFromColumnId: f.columns.todo } });
    await db.task.update({ where: { id: b.id }, data: { evergreen: true } });
    await db.task.update({ where: { id: p.id }, data: { columnId: f.columns.done } });
    const res = expectOk(await moveTasks([a.id, b.id, x.id], f.columns.doing, { prevId: p.id, nextId: n.id }));
    assert.deepEqual(res.moved.map((m) => m.id), [a.id, b.id]);
    assert.deepEqual(await order(f.columns.doing), ["N", "A", "B"]);
    assert.equal((await db.task.findUniqueOrThrow({ where: { id: b.id } })).evergreen, false);
    assert.equal((await db.task.findUniqueOrThrow({ where: { id: x.id } })).columnId, f.columns.todo);
  });

  test("al principio de la columna; hacia la columna de otro proyecto no se mueve ninguna", async () => {
    const { f, user } = await setup();
    const n = await task(f, "N", 1000, f.columns.doing);
    const a = await task(f, "A", 1000);
    const b = await task(f, "B", 2000);
    expectOk(await moveTasks([a.id, b.id], f.columns.doing, { prevId: null, nextId: n.id }));
    assert.deepEqual(await order(f.columns.doing), ["A", "B", "N"]);
    const other = await makeProject({ members: [user] });
    const res = await moveTasks([a.id], other.columns.doing, { prevId: null, nextId: null });
    assert.equal(res.ok, true);
    assert.equal(expectOk(res).moved.length, 0);
    assert.deepEqual(await order(f.columns.doing), ["A", "B", "N"]);
  });

  test("«Mover a…» la columna en la que ya están: no escribe nada y Logs lo dice (no «Movió 0 tareas»)", async () => {
    const { f } = await setup();
    const a = await task(f, "A", 1000);
    const b = await task(f, "B", 2000);
    const before = await db.task.findMany({ where: { id: { in: [a.id, b.id] } }, orderBy: { id: "asc" }, select: { id: true, position: true, updatedAt: true } });
    const since = new Date();
    const res = expectOk(await moveTasks([a.id, b.id], f.columns.todo));
    assert.deepEqual(res.moved, []);
    assert.equal(res.undo.id, undefined, "sin entrada de deshacer");
    const after = await db.task.findMany({ where: { id: { in: [a.id, b.id] } }, orderBy: { id: "asc" }, select: { id: true, position: true, updatedAt: true } });
    assert.deepEqual(after, before);
    assert.equal(await db.undoEntry.count({ where: { projectId: f.project.id, createdAt: { gte: since } } }), 0);
    await flushLogs();
    const logs = await db.appLog.findMany({ where: { action: "tasks.moveTasks", projectId: f.project.id, createdAt: { gte: since } }, select: { message: true } });
    assert.deepEqual(logs.map((l) => l.message), ["No movió nada: las tareas ya estaban en «Por hacer»"]);
  });
});

describe("deshacer no crea empates", () => {
  test("deshacer un borrado cuando otra tarjeta ya ocupa su posición: vuelve justo delante", async () => {
    const { f } = await setup();
    const a = await task(f, "A", STEP);
    const b = await task(f, "B", 2 * STEP);
    const c = await task(f, "C", STEP, f.columns.doing);
    expectOk(await deleteTask(b.id));
    const { position } = expectOk(await moveTask(c.id, f.columns.todo, a.id, null));
    assert.equal(position, 2 * STEP); // el hueco que dejó B
    // Deshacer el movimiento de C y después el borrado de B: B vuelve a 2 * STEP, libre de nuevo.
    expectOk(await undoLast(f.project.id));
    expectOk(await undoLast(f.project.id));
    await assertNoTies(f.columns.todo);
    // Ahora al revés: borrar, mover otra a su sitio y deshacer solo el borrado (la entrada más antigua no se puede
    // saltar, así que se recrea con la acción de otra persona: una tarjeta movida a su posición por SQL).
    expectOk(await deleteTask(b.id));
    await db.task.update({ where: { id: c.id }, data: { columnId: f.columns.todo, position: 2 * STEP } });
    expectOk(await undoLast(f.project.id));
    await assertNoTies(f.columns.todo);
    assert.deepEqual(await order(f.columns.todo), ["A", "B", "C"]);
  });

  test("deshacer un archivado cuando su sitio está ocupado", async () => {
    const { f } = await setup();
    await task(f, "A", STEP);
    const b = await task(f, "B", 2 * STEP);
    expectOk(await archiveTask(b.id));
    // Otra persona deja una tarjeta exactamente en la posición de la archivada.
    await task(f, "Otra", 2 * STEP);
    expectOk(await undoLast(f.project.id));
    await assertNoTies(f.columns.todo);
    assert.deepEqual(await order(f.columns.todo), ["A", "B", "Otra"]);
  });
});

describe("migración 20261028110000_posiciones_sin_empates", () => {
  test("renumera solo las columnas con empates, en orden (posición, creación, id), archivadas y fijas incluidas", async () => {
    const { f } = await setup();
    const t0 = new Date("2026-01-01T00:00:00Z");
    const at = (s: number) => new Date(t0.getTime() + s * 1000);
    const mk = async (title: string, position: number, createdAt: Date, extra: { archived?: boolean; evergreen?: boolean } = {}, columnId = f.columns.todo) => {
      const t = await makeTask(f, { title, position, columnId });
      await db.task.update({ where: { id: t.id }, data: { createdAt, ...(extra.archived ? { archivedAt: new Date(), archivedFromColumnId: columnId } : {}), evergreen: !!extra.evergreen } });
      return t;
    };
    await mk("first", 1024, at(5)); // el problema real: una movida a 1024 con el selector «Columna»
    await mk("moved", 1024, at(9));
    await mk("arch", 1536, at(1), { archived: true });
    await mk("ever", 1536, at(2), { evergreen: true });
    await mk("last", 4096, at(0));
    // Columna sin empates: no se toca.
    await mk("u1", 100, at(0), {}, f.columns.doing);
    await mk("u2", 300.5, at(0), {}, f.columns.doing);
    const sql = await readFile(new URL("../../prisma/migrations/20261028110000_posiciones_sin_empates/migration.sql", import.meta.url), "utf8");
    // Limitada a este proyecto (la base de pruebas tiene empates a propósito en otros tests).
    const scoped = sql.replace(`FROM "Task" GROUP BY`, `FROM "Task" WHERE "projectId" = '${f.project.id}' GROUP BY`);
    assert.notEqual(scoped, sql);
    await db.$executeRawUnsafe(scoped);
    const rows = await db.task.findMany({ where: { columnId: f.columns.todo }, orderBy: { position: "asc" }, select: { title: true, position: true } });
    assert.deepEqual(rows.map((r) => [r.title, r.position]), [["first", 1024], ["moved", 2048], ["arch", 3072], ["ever", 4096], ["last", 5120]]);
    const untouched = await db.task.findMany({ where: { columnId: f.columns.doing }, orderBy: { position: "asc" }, select: { position: true } });
    assert.deepEqual(untouched.map((r) => r.position), [100, 300.5]);
  });
});

describe("resolvePositionTies", () => {
  test("solo mueve las que empatan; renumera la columna si no hay hueco", async () => {
    const f = await makeProject();
    const lo = await makeTask(f, { title: "lo", position: 500 });
    const a = await makeTask(f, { title: "a", position: 1000 });
    const b = await makeTask(f, { title: "b", position: 1000 });
    const c = await makeTask(f, { title: "c", position: 2000 });
    const other = await makeTask(f, { title: "otra", columnId: f.columns.doing, position: 1000 });
    await resolvePositionTies([a.id, c.id, other.id]);
    const pos = async (id: string) => (await db.task.findUniqueOrThrow({ where: { id } })).position;
    assert.ok((await pos(lo.id)) < (await pos(a.id)) && (await pos(a.id)) < (await pos(b.id)), "a pasa justo delante de la que ocupaba su sitio");
    assert.equal(await pos(b.id), 1000);
    assert.equal(await pos(c.id), 2000, "sin empate no se toca");
    assert.equal(await pos(other.id), 1000, "otra columna, sin empate");

    // Sin hueco entre la anterior y el empate: se renumera la columna entera, sin empates.
    const g = await makeProject();
    const p1 = await makeTask(g, { position: 1000 });
    await makeTask(g, { position: 1000.0000001 });
    const p3 = await makeTask(g, { position: 1000.0000001 });
    await resolvePositionTies([p3.id]);
    const ordered = await db.task.findMany({ where: { columnId: g.columns.todo }, orderBy: [{ position: "asc" }, { id: "asc" }], select: { id: true, position: true } });
    assert.equal(new Set(ordered.map((t) => t.position)).size, 3);
    assert.equal(ordered[0]!.id, p1.id);
    assert.ok(ordered.every((t) => t.position % 1024 === 0), "renumerada en múltiplos del paso");
  });
});

describe("interbloqueo o fallo de serialización", () => {
  test("runAction lo cuenta como «Los datos han cambiado», no como error inesperado", async () => {
    await setup();
    for (const err of [
      Object.assign(new Error("Raw query failed. Code: `40P01`"), { code: "P2010", meta: { code: "40P01" } }),
      Object.assign(new Error("serialization"), { cause: { originalCode: "40001" } }),
    ]) {
      const res = await runAction({ name: "test.deadlock" }, async () => { throw err; });
      assert.ok(!res.ok && /Los datos han cambiado/.test(res.error), JSON.stringify(res));
    }
    const other = await runAction({ name: "test.other" }, async () => { throw new Error("otra cosa"); });
    assert.ok(!other.ok && /Error inesperado/.test(other.error));
  });
});

describe("renumerar una columna no se interbloquea con una acción en bloque en marcha", () => {
  test("bloquea las filas de la columna en orden de id antes de renumerar", async () => {
    const { f } = await setup();
    // Dos vecinas pegadas; la de id menor va DESPUÉS en el orden por posición (el plan del UPDATE tocaría primero la otra).
    const x = await task(f, "X", 1000);
    const y = await task(f, "Y", 1000 + 1e-7);
    const [low, high] = [x, y].sort((p, q) => (p.id < q.id ? -1 : 1));
    // (La fila mayor se actualiza primero: queda antes en el disco, y un UPDATE sin ordenar la recorrería la primera.)
    await db.task.update({ where: { id: high!.id }, data: { position: 1000 } });
    await db.task.update({ where: { id: low!.id }, data: { position: 1000 + 1e-7 } });
    const moved = await task(f, "M", 5000, f.columns.doing);
    let pending: ReturnType<typeof moveTask> | undefined;
    // Una acción en bloque que ya tiene la fila menor y todavía va a tomar la mayor (en orden de id).
    await db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "Task" WHERE "id" = ${low!.id} FOR NO KEY UPDATE`;
      pending = moveTask(moved.id, f.columns.todo, high!.id, low!.id);
      await waitForLockWaiter();
      await tx.$queryRaw`SELECT "id" FROM "Task" WHERE "id" = ${high!.id} FOR NO KEY UPDATE`;
    }, { timeout: 15_000 });
    expectOk(await pending!);
    await assertNoTies(f.columns.todo);
  });
});
