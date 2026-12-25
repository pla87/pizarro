// Subtareas pegadas con varias líneas (addSubtasks): al final de la lista, una sola entrada de deshacer, una línea de
// historial y el tope de subtareas por tarea.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { db, expectFail, expectOk, loginAs, makeProject, makeTask, makeUser } from "./helpers";
import { addSubtask, addSubtasks, deleteSubtask, getSubtasks, getTaskDetail, reorderSubtask, updateSubtask } from "../../src/actions/tasks";
import { redoChecked, undoEntry, undoLast } from "../../src/actions/undo";
import { flushLogs } from "../../src/lib/log";

const titles = (taskId: string) => db.subtask.findMany({ where: { taskId }, orderBy: { position: "asc" } }).then((l) => l.map((s) => s.title));

describe("addSubtasks", () => {
  test("añade al final, en orden, y un solo deshacer las quita todas", async () => {
    const u = await makeUser();
    const f = await makeProject({ members: [u] });
    const task = await makeTask(f, { title: "Pegar" });
    await loginAs(u);
    expectOk(await addSubtask(task.id, "Ya estaba"));
    const before = await db.undoEntry.count({ where: { projectId: f.project.id } });
    const res = expectOk(await addSubtasks(task.id, ["uno", "dos", "tres"]));
    assert.deepEqual([res.created.map((s) => s.title), res.skipped], [["uno", "dos", "tres"], 0]);
    assert.ok(res.undo.id, "devuelve la entrada de deshacer");
    assert.deepEqual(await titles(task.id), ["Ya estaba", "uno", "dos", "tres"]);
    assert.equal(await db.undoEntry.count({ where: { projectId: f.project.id } }), before + 1, "una sola entrada de deshacer");
    const events = await db.taskEvent.findMany({ where: { taskId: task.id }, orderBy: { createdAt: "asc" } });
    assert.equal(events.filter((e) => e.code === "subtask").length, 2, "una línea de historial por acción");
    expectOk(await undoLast(f.project.id, task.id));
    assert.deepEqual(await titles(task.id), ["Ya estaba"]);
  });

  test("borrar una subtarea devuelve su entrada de deshacer: la recupera en su sitio, marcada como estaba", async () => {
    const u = await makeUser();
    const f = await makeProject({ members: [u] });
    const task = await makeTask(f, { title: "Borrar", subtasks: ["uno", "dos", "tres"] });
    await loginAs(u);
    const two = await db.subtask.findFirstOrThrow({ where: { taskId: task.id, title: "dos" } });
    expectOk(await updateSubtask(two.id, { done: true }));
    const res = expectOk(await deleteSubtask(two.id));
    assert.deepEqual(await titles(task.id), ["uno", "tres"]);
    assert.ok(res.undo.id, "devuelve la entrada de deshacer");
    expectOk(await undoEntry(res.undo.id));
    assert.deepEqual(await titles(task.id), ["uno", "dos", "tres"]);
    assert.equal((await db.subtask.findUniqueOrThrow({ where: { id: two.id } })).done, true);
  });

  test("respeta el máximo de 100 subtareas: añade las que caben y dice cuántas no", async () => {
    const u = await makeUser();
    const f = await makeProject({ members: [u] });
    const task = await makeTask(f, { title: "Llena", subtasks: Array.from({ length: 98 }, (_, i) => `s${i}`) });
    await loginAs(u);
    const res = expectOk(await addSubtasks(task.id, ["a", "b", "c", "d"]));
    assert.deepEqual([res.created.map((s) => s.title), res.skipped], [["a", "b"], 2]);
    assert.equal(await db.subtask.count({ where: { taskId: task.id } }), 100);
    expectFail(await addSubtasks(task.id, ["x", "y"]), /100 subtareas/);
  });

  test("rechaza títulos vacíos o demasiado largos y listas vacías", async () => {
    const u = await makeUser();
    const f = await makeProject({ members: [u] });
    const task = await makeTask(f, { title: "Validar" });
    await loginAs(u);
    expectFail(await addSubtasks(task.id, []));
    expectFail(await addSubtasks(task.id, ["bien", " "]));
    expectFail(await addSubtasks(task.id, ["x".repeat(211)]));
    assert.equal(await db.subtask.count({ where: { taskId: task.id } }), 0);
  });

  test("sin acceso a la tarea no añade nada", async () => {
    const owner = await makeUser();
    const other = await makeUser();
    const f = await makeProject({ members: [owner] });
    const task = await makeTask(f, { title: "Ajena" });
    await loginAs(other);
    expectFail(await addSubtasks(task.id, ["a", "b"]));
    assert.equal(await db.subtask.count({ where: { taskId: task.id } }), 0);
  });
});

describe("reorderSubtask a la vez", () => {
  test("dos reordenaciones al mismo hueco no dejan dos subtareas en la misma posición", async () => {
    const u = await makeUser();
    const f = await makeProject({ members: [u] });
    const task = await makeTask(f, { title: "Orden", subtasks: ["s1", "s2", "s3", "s4"] });
    await loginAs(u);
    const [s1, s2, s3, s4] = await db.subtask.findMany({ where: { taskId: task.id }, orderBy: { position: "asc" } });
    // Las dos arrastran entre s1 y s2 (las vecinas que cada navegador veía), a la vez.
    const res = await Promise.all([reorderSubtask(s4!.id, s1!.id, s2!.id), reorderSubtask(s3!.id, s1!.id, s2!.id)]);
    for (const r of res) expectOk(r);
    const rows = await db.subtask.findMany({ where: { taskId: task.id }, orderBy: { position: "asc" } });
    assert.equal(new Set(rows.map((r) => r.position)).size, rows.length, "posiciones distintas");
    const order = rows.map((r) => r.title);
    assert.equal(order[0], "s1");
    assert.equal(order[3], "s2");
    assert.deepEqual(order.slice(1, 3).sort(), ["s3", "s4"]);
  });
});

describe("deshacer un orden que obligó a renumerar", () => {
  test("la subtarea vuelve a su sitio aunque su número de antes sea ahora el de otra", async () => {
    const u = await makeUser();
    const f = await makeProject({ members: [u] });
    await loginAs(u);
    const task = await makeTask(f, { subtasks: ["a", "b", "c", "d"] });
    const id = Object.fromEntries((await db.subtask.findMany({ where: { taskId: task.id } })).map((s) => [s.title, s.id])) as Record<string, string>;
    // Otra persona acaba de poner «x» entre «a» y «b», y con la lista de antes se lleva «d» (o «c») a ese mismo hueco.
    const x = await db.subtask.create({ data: { taskId: task.id, title: "x", position: 1500 } });
    for (const from of ["d", "c"]) {
      expectOk(await reorderSubtask(id[from]!, id.a!, id.b!));
      const moved = await titles(task.id);
      assert.deepEqual(moved.slice(0, 3), ["a", from, "x"]);
      expectOk(await undoLast(f.project.id));
      assert.deepEqual(await titles(task.id), ["a", "x", "b", "c", "d"], `«${from}» vuelve a su sitio`);
      expectOk(await redoChecked(f.project.id));
      assert.deepEqual(await titles(task.id), moved);
      for (const [i, key] of ["a", "b", "c", "d"].entries()) await db.subtask.update({ where: { id: id[key]! }, data: { position: (i + 1) * 1000 } });
      await db.subtask.update({ where: { id: x.id }, data: { position: 1500 } });
    }
  });
});

describe("getSubtasks (el detalle abierto, al día con las demás personas)", () => {
  test("la misma lista que el detalle, en su orden, sin dejar rastro en los registros; sin acceso, nada", async () => {
    const [ana, eva] = [await makeUser(), await makeUser()];
    const f = await makeProject({ members: [ana] });
    const task = await makeTask(f, { title: "En vivo", subtasks: ["uno", "dos", "tres"] });
    await loginAs(ana);
    const [one, , three] = await db.subtask.findMany({ where: { taskId: task.id }, orderBy: { position: "asc" } });
    expectOk(await updateSubtask(one!.id, { done: true }));
    expectOk(await reorderSubtask(three!.id, null, one!.id));
    const list = expectOk(await getSubtasks(task.id));
    assert.deepEqual(list.map((s) => [s.title, s.done]), [["tres", false], ["uno", true], ["dos", false]]);
    assert.deepEqual(list, expectOk(await getTaskDetail(task.id)).subtasks);
    await flushLogs();
    assert.equal(await db.appLog.count({ where: { action: "tasks.getSubtasks" } }), 0);
    await loginAs(eva);
    expectFail(await getSubtasks(task.id), /sin acceso/);
  });
});
