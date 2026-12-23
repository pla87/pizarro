// Lo que devuelve «Deshacer» cuando dos personas cambian lo mismo casi a la vez: los valores de justo antes del cambio de
// quien deshace (los que dejó la otra persona), no los que había al pulsar. Cada acción los lee dentro de su transacción,
// con la fila ya bloqueada.
import assert from "node:assert/strict";
import { test } from "node:test";
import * as C from "../../src/actions/columns";
import * as T from "../../src/actions/tasks";
import { undoChecked } from "../../src/actions/undo";
import { db, expectOk, loginAs, makeKind, makeProject, makeTask, makeUser } from "./helpers";
import { as, race, row } from "./races";

async function team() {
  const ana = await makeUser({ name: "Ana" });
  const bruno = await makeUser({ name: "Bruno" });
  const f = await makeProject({ members: [ana, bruno] });
  /** Bruno cambia algo y Ana, a la vez, otra cosa (sale después); luego Ana deshace lo suyo. */
  const both = async (lock: Parameters<typeof race>[0], first: () => Promise<unknown>, second: () => Promise<unknown>) => {
    const [b, a] = await race(lock, () => as(bruno, first), () => as(ana, second));
    expectOk(b as never);
    expectOk(a as never);
    await loginAs(ana);
    let r = await undoChecked(f.project.id, null);
    if (r.ok && r.data.conflict) r = await undoChecked(f.project.id, null, r.data.conflict.entryId);
    expectOk(r);
  };
  return { ana, bruno, f, both };
}
const task = (id: string) => db.task.findUniqueOrThrow({ where: { id }, include: { column: true, subtasks: { orderBy: { position: "asc" } } } });

test("fecha límite: vuelve la que puso la otra persona", async () => {
  const { f, both } = await team();
  const t = await makeTask(f, { title: "Cita", dueDate: new Date("2026-12-10") });
  await both(row("Task", t.id), () => T.updateTask(t.id, { dueDate: "2026-12-20" }), () => T.updateTask(t.id, { dueDate: "2026-12-15" }));
  assert.equal((await task(t.id)).dueDate?.toISOString().slice(0, 10), "2026-12-20");
});

test("mover: el historial dice de qué columna salió de verdad", async () => {
  const { ana, bruno, f } = await team();
  const t = await makeTask(f, { title: "Mueve" });
  await race(row("Task", t.id), () => as(bruno, () => T.moveTask(t.id, f.columns.doing, null, null)), () => as(ana, () => T.moveTask(t.id, f.columns.done, null, null)));
  const event = await db.taskEvent.findFirstOrThrow({ where: { taskId: t.id, userId: ana.id } });
  const doing = await db.column.findUniqueOrThrow({ where: { id: f.columns.doing } });
  assert.equal((JSON.parse(event.label) as { p: { from: string } }).p.from, doing.name);
});

test("mover y archivar: vuelve a la columna a la que la había llevado la otra persona", async () => {
  const { f, both } = await team();
  const t = await makeTask(f, { title: "Mueve" });
  await both(row("Task", t.id), () => T.moveTask(t.id, f.columns.doing, null, null), () => T.moveTask(t.id, f.columns.done, null, null));
  assert.equal((await task(t.id)).columnId, f.columns.doing);
  const u = await makeTask(f, { title: "Archiva" });
  await both(row("Task", u.id), () => T.moveTask(u.id, f.columns.doing, null, null), () => T.archiveTask(u.id));
  const after = await task(u.id);
  assert.deepEqual([after.columnId, after.archivedAt], [f.columns.doing, null]);
});

test("lote (mover y archivar): cada tarjeta vuelve a donde estaba al ejecutarse", async () => {
  const { f, both } = await team();
  for (const act of ["mover", "archivar"] as const) {
    const ts = [];
    for (let i = 0; i < 3; i++) ts.push(await makeTask(f, { title: `${act} ${i}`, position: 1000 * (i + 1) }));
    const ids = ts.map((t) => t.id);
    await both(row("Task", ids[1]!), () => T.moveTask(ids[1]!, f.columns.doing, null, null), () => (act === "mover" ? T.moveTasks(ids, f.columns.done) : T.archiveTasks(ids)));
    assert.deepEqual(await Promise.all(ids.map(async (id) => (await task(id)).columnId)), [f.columns.todo, f.columns.doing, f.columns.todo], act);
  }
});

test("subtareas: renombrar, reordenar y borrar devuelven lo que dejó la otra persona", async () => {
  const { f, both } = await team();
  const t = await makeTask(f, { title: "S", subtasks: ["uno", "dos", "tres", "cuatro"] });
  const s = (await task(t.id)).subtasks;
  const titles = async () => (await task(t.id)).subtasks.map((x) => `${x.done ? "x " : ""}${x.title}`);
  await both(row("Task", t.id), () => T.updateSubtask(s[0]!.id, { title: "de Bruno" }), () => T.updateSubtask(s[0]!.id, { title: "de Ana" }));
  assert.equal((await titles())[0], "de Bruno");
  await both(row("Task", t.id), () => T.reorderSubtask(s[3]!.id, null, s[0]!.id), () => T.reorderSubtask(s[3]!.id, s[0]!.id, s[1]!.id));
  assert.deepEqual(await titles(), ["cuatro", "de Bruno", "dos", "tres"]);
  await both(row("Task", t.id), () => T.updateSubtask(s[1]!.id, { title: "hecha por Bruno", done: true }), () => T.deleteSubtask(s[1]!.id));
  assert.deepEqual(await titles(), ["cuatro", "de Bruno", "x hecha por Bruno", "tres"]);
});

test("columnas: nombre, límite de tarjetas y borrado devuelven lo que dejó la otra persona", async () => {
  const { f, both } = await team();
  const id = f.columns.doing;
  const column = () => db.column.findUniqueOrThrow({ where: { id } });
  await both(row("Column", id), () => C.renameColumn(id, "De Bruno"), () => C.renameColumn(id, "De Ana"));
  assert.equal((await column()).name, "De Bruno");
  await both(row("Column", id), () => C.setColumnWipLimit(id, 5), () => C.setColumnWipLimit(id, 9));
  assert.equal((await column()).wipLimit, 5);
  await both(row("Column", id), () => C.renameColumn(id, "Otra vez Bruno"), () => C.deleteColumn(id));
  assert.equal((await column()).name, "Otra vez Bruno");
});

test("cambio de tipo con un título de otra persona: el título se queda", async () => {
  const { f, both } = await team();
  const kind = await makeKind(f.project.id);
  const t = await makeTask(f, { title: "Uno" });
  await both(row("Task", t.id), () => T.updateTask(t.id, { title: "Uno de Bruno" }), () => T.changeTaskKind(t.id, { kindId: kind.id }));
  const after = await task(t.id);
  assert.deepEqual([after.title, after.kindId], ["Uno de Bruno", t.kindId]);
});
