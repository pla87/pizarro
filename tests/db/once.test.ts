// Altas con clave de reintento (runAction `once`): la conexión se corta tras guardar y la persona vuelve a pulsar, o hace
// doble clic. La segunda recibe lo que creó la primera en vez de crear otra.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { describe, test } from "node:test";
import { db, expectFail, expectOk, loginAs, makeProject, makeTask, makeUser } from "./helpers";
import { createColumn } from "../../src/actions/columns";
import { createNote } from "../../src/actions/documents";
import { createReleaseTemplate } from "../../src/actions/profile";
import { createDeliverable, createLabel, createProject } from "../../src/actions/projects";
import { addSubtask, addSubtasks, createTasks, duplicateTask } from "../../src/actions/tasks";
import { createUser } from "../../src/actions/users";
import { once } from "../../src/lib/once";

describe("altas repetidas con la misma clave", () => {
  test("proyecto, columna, entregable, etiqueta, subtarea, copia, plantilla, nota, usuario, varias tareas y varias subtareas: una sola vez", async () => {
    const admin = await makeUser({ role: "ADMIN" });
    await loginAs(admin);
    const f = await makeProject({ members: [admin] });
    const task = await makeTask(f);
    const pid = f.project.id;
    const name = `Alta ${randomUUID().slice(0, 8)}`;
    const cases: [string, (key: string) => Promise<{ ok: true; data: unknown } | { ok: false; error: string }>, () => Promise<number>][] = [
      ["proyecto", (k) => createProject(name, {}, k), () => db.project.count({ where: { name } })],
      ["columna", (k) => createColumn(pid, name, k), () => db.column.count({ where: { projectId: pid, name } })],
      ["entregable", (k) => createDeliverable(pid, { name }, k), () => db.deliverable.count({ where: { projectId: pid } })],
      ["etiqueta", (k) => createLabel(pid, { name, color: "#64748b" }, k), () => db.label.count({ where: { projectId: pid } })],
      ["subtarea", (k) => addSubtask(task.id, name, k), () => db.subtask.count({ where: { taskId: task.id } })],
      ["copia", (k) => duplicateTask(task.id, undefined, k), async () => (await db.task.count({ where: { projectId: pid } })) - 1],
      ["plantilla", (k) => createReleaseTemplate("HEADER", { name, content: "x" }, k), () => db.releaseTemplate.count({ where: { userId: admin.id } })],
      ["nota", (k) => createNote(pid, k), () => db.projectDocument.count({ where: { projectId: pid } })],
      ["usuario", (k) => createUser({ name, email: `${name.replace(" ", "")}@example.com`, role: "MEMBER", locale: "ES" }, k), () => db.user.count({ where: { name } })],
      ["varias tareas", (k) => createTasks({ projectId: pid, columnId: f.columns.todo, tasks: [{ title: `${name} 1`, kindId: f.kindId }, { title: `${name} 2`, kindId: f.kindId }] }, k), () => db.task.count({ where: { projectId: pid, title: `${name} 2` } })],
      ["varias subtareas", (k) => addSubtasks(task.id, [`${name} 1`, `${name} 2`], k), () => db.subtask.count({ where: { taskId: task.id, title: `${name} 2` } })],
    ];
    for (const [what, create, count] of cases) {
      const key = randomUUID();
      // Dos a la vez (doble clic) y otra después (reintento).
      const [a, b] = await Promise.all([create(key), create(key)]);
      const c = await create(key);
      assert.deepEqual([expectOk(b), expectOk(c)], [expectOk(a), expectOk(a)], what);
      assert.equal(await count(), 1, what);
    }
  });

  test("otra clave u otra persona crea la suya, y un fallo no se recuerda", async () => {
    const [a, b] = [await makeUser(), await makeUser()];
    const f = await makeProject({ members: [a, b] });
    const task = await makeTask(f);
    const key = randomUUID();
    await loginAs(a);
    expectFail(await addSubtask(task.id, "", key), /./);
    expectOk(await addSubtask(task.id, "Uno", key));
    expectOk(await addSubtask(task.id, "Uno", randomUUID()));
    await loginAs(b);
    expectOk(await addSubtask(task.id, "Uno", key));
    assert.equal(await db.subtask.count({ where: { taskId: task.id } }), 3);
  });

  test("la clave caduca a los diez minutos", async () => {
    let n = 0;
    const run = (now: number) => once("caduca", async () => ({ ok: true, n: ++n }), now);
    const t0 = Date.now();
    assert.equal((await run(t0)).n, 1);
    assert.equal((await run(t0 + 9 * 60_000)).n, 1);
    assert.equal((await run(t0 + 11 * 60_000)).n, 2);
  });
});
