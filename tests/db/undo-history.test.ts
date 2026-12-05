// Deshacer y rehacer también quitan y recrean las entradas del historial de la tarea.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { db, expectOk, loginAs, makeProject, makeTask, makeUser, expectApplied } from "./helpers";
import { moveTask } from "../../src/actions/tasks";
import { redoChecked, undoLast } from "../../src/actions/undo";
import { loadTaskHistory } from "../../src/lib/task-events";
import { makeT } from "../../src/i18n/core";

async function setup() {
  const user = await makeUser();
  const f = await makeProject();
  await loginAs(user);
  return { user, f };
}

const events = (taskId: string) => db.taskEvent.count({ where: { taskId } });

describe("historial y deshacer", () => {
  test("la fecha límite del historial se lee como las demás fechas («6 dic 2026»), no como «2026-12-06»", async () => {
    const admin = await makeUser({ role: "ADMIN" });
    const f = await makeProject({ members: [admin] });
    const task = await makeTask(f);
    await db.taskEvent.create({ data: { taskId: task.id, projectId: f.project.id, userId: null, userName: "Proveedor (fuera)", code: "update", label: '{"k":"Puso la fecha límite el {date}","p":{"date":"2026-12-06"}}' } });
    const es = (await loadTaskHistory(task.id, makeT("es"), "es-ES"))[0]?.text;
    assert.equal(es, "Puso la fecha límite el 6 dic 2026");
    const en = (await loadTaskHistory(task.id, makeT("en"), "en-US"))[0]?.text ?? "";
    assert.match(en, /Dec 6, 2026/);
  });

  test("mover → 1 evento → deshacer → 0 → rehacer → 1 → deshacer → 0", async () => {
    const { f } = await setup();
    const task = await makeTask(f, { position: 1000 });
    expectOk(await moveTask(task.id, f.columns.doing, null, null));
    assert.equal(await events(task.id), 1);
    const entry = await db.undoEntry.findFirstOrThrow({ where: { projectId: f.project.id, kind: "UNDO" } });
    assert.equal(entry.eventIds.length, 1);

    expectOk(await undoLast(f.project.id));
    assert.equal(await events(task.id), 0);
    expectApplied(await redoChecked(f.project.id));
    assert.equal(await events(task.id), 1);
    const again = await db.undoEntry.findFirstOrThrow({ where: { projectId: f.project.id, kind: "UNDO" } });
    assert.equal(again.eventIds.length, 1);
    assert.notEqual(again.eventIds[0], entry.eventIds[0]);

    expectOk(await undoLast(f.project.id));
    assert.equal(await events(task.id), 0);
  });

  test("solo se borran los eventos de la acción deshecha", async () => {
    const { f } = await setup();
    const task = await makeTask(f, { position: 1000 });
    expectOk(await moveTask(task.id, f.columns.doing, null, null));
    expectOk(await moveTask(task.id, f.columns.todo, null, null));
    assert.equal(await events(task.id), 2);
    expectOk(await undoLast(f.project.id));
    assert.equal(await events(task.id), 1);
  });
});
