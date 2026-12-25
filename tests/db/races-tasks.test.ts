// Tarjetas y columnas que cambian dos personas a la vez: lo que se decide al escribir (rol de la columna, tarea archivada,
// etiqueta o tipo borrados, fechas) sale de lo que hay con la fila bloqueada, no de lo leído al empezar.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { db, expectFail, expectOk, makeKind, makeProject, makeTask, makeUser } from "./helpers";
import { as, columnOrder, kindScope, race, row } from "./races";
import { setColumnAssignee, setColumnDefaultKind, setColumnDone, setColumnRole, setColumnRoutineTarget, setColumnShareOut } from "../../src/actions/columns";
import { createNote, deleteDocument, renameDocument } from "../../src/actions/documents";
import { deleteKind, moveKind } from "../../src/actions/kinds";
import { createLabel, deleteLabel, setTaskFields } from "../../src/actions/projects";
import { setGeneralKindEnabled } from "../../src/actions/project-kinds";
import { deployRelease } from "../../src/actions/releases";
import { generateShareWeb } from "../../src/actions/share-out";
import {
  addComment, addSubtask, addSubtasks, archiveTask, archiveTasks, createTask, createTasks, deleteAttachment, deleteTaskLink, deleteTasks, duplicateTask, editComment, makeEvergreen, moveTask, moveTasks, pasteTaskJson,
  reorderSubtask, updateSubtask, updateTask,
} from "../../src/actions/tasks";
import { undoLast } from "../../src/actions/undo";
import { retryDeadlock } from "../../src/lib/deadlock";
import { purgeProject } from "../../src/lib/project-delete";
import { applyShareChange, resolveShareToken } from "../../src/lib/share-out";
import { spawnRecurrences } from "../../src/lib/recurrence";
import { importTasks } from "../../src/lib/task-import";
import type { Prisma } from "../../src/generated/prisma/client";

const get = (id: string) => db.task.findUniqueOrThrow({ where: { id } });
const setRole = (id: string, role: "NEXT_RELEASE" | "IN_PRODUCTION") => db.column.update({ where: { id }, data: { role } });

async function pair() {
  const [ana, beto] = [await makeUser(), await makeUser()];
  return { ana, beto, f: await makeProject({ members: [ana, beto] }) };
}
type Pair = Awaited<ReturnType<typeof pair>>;
const deploy = ({ f }: Pair, taskId: string, destination: "ARCHIVE" | "IN_PRODUCTION") =>
  deployRelease({ projectId: f.project.id, title: "R", content: "c", taskIds: [taskId], destination });

describe("la siguiente de una serie", () => {
  test("terminarla mientras se borra una de sus etiquetas: nace igual, sin ella", async () => {
    const { ana, beto, f } = await pair();
    const label = await db.label.create({ data: { projectId: f.project.id, name: "E", color: "#3b82f6" } });
    const t = await makeTask(f, { recurrence: "DAILY" });
    await db.taskLabel.create({ data: { taskId: t.id, labelId: label.id } });
    const [moved] = await race(columnOrder(f.columns.todo), () => as(ana, () => moveTask(t.id, f.columns.done, null, null)), () => as(beto, () => deleteLabel(label.id)));
    expectOk(moved);
    const next = await db.task.findFirstOrThrow({ where: { recurrenceFromId: t.id }, include: { labels: true } });
    assert.equal(next.labels.length, 0);
  });

  test("terminarla mientras se borra su tipo: nace con el tipo al que pasó", async () => {
    const { ana, beto, f } = await pair();
    const kind = await makeKind(f.project.id);
    const t = await makeTask(f, { recurrence: "DAILY" });
    await db.task.update({ where: { id: t.id }, data: { kindId: kind.id } });
    const [moved, gone] = await race(columnOrder(f.columns.todo), () => as(ana, () => moveTask(t.id, f.columns.done, null, null)), () => as(beto, () => deleteKind(kind.id, f.kindId)));
    expectOk(gone);
    expectOk(moved);
    assert.equal((await db.task.findFirstOrThrow({ where: { recurrenceFromId: t.id } })).kindId, f.kindId);
  });

  test("terminarla después de desplegarla: la siguiente no lleva el código de la release", async () => {
    const p = await pair();
    const { ana, f } = p;
    await setRole(f.columns.doing, "IN_PRODUCTION");
    const t = await makeTask(f, { recurrence: "DAILY", title: "R2 copia" });
    expectOk(await as(ana, () => deploy(p, t.id, "IN_PRODUCTION")));
    assert.match((await get(t.id)).title, /^R1\w+: R2 copia$/);
    expectOk(await as(ana, () => moveTask(t.id, f.columns.done, null, null)));
    assert.equal((await db.task.findFirstOrThrow({ where: { recurrenceFromId: t.id } })).title, "R2 copia");
  });

  test("un título que empieza como un código, sin haber salido en ninguna release, se conserva", async () => {
    const { ana, f } = await pair();
    const t = await makeTask(f, { recurrence: "DAILY", title: "R3F1: calibrar" });
    expectOk(await as(ana, () => moveTask(t.id, f.columns.done, null, null)));
    assert.equal((await db.task.findFirstOrThrow({ where: { recurrenceFromId: t.id } })).title, "R3F1: calibrar");
  });
});

describe("desplegar una release", () => {
  test("la que se acaba de fijar se queda en su columna", async () => {
    const p = await pair();
    const { ana, beto, f } = p;
    await setRole(f.columns.doing, "NEXT_RELEASE");
    const t = await makeTask(f, { columnId: f.columns.doing });
    const [deployed, fixed] = await race(row("Project", f.project.id), () => as(ana, () => deploy(p, t.id, "ARCHIVE")), () => as(beto, () => makeEvergreen(t.id)));
    expectOk(deployed);
    expectOk(fixed);
    const now = await get(t.id);
    assert.deepEqual([now.archivedAt, now.evergreen], [null, true]);
  });

  test("si la columna deja de ser «En producción», no se despliega en ella", async () => {
    const p = await pair();
    const { ana, beto, f } = p;
    await setRole(f.columns.doing, "NEXT_RELEASE");
    await setRole(f.columns.done, "IN_PRODUCTION");
    const t = await makeTask(f, { columnId: f.columns.doing });
    const [role, deployed] = await race(row("Column", f.columns.done), () => as(beto, () => setColumnRole(f.columns.done, "NONE")), () => as(ana, () => deploy(p, t.id, "IN_PRODUCTION")));
    expectOk(role);
    assert.ok(!deployed.ok);
    assert.equal((await get(t.id)).columnId, f.columns.doing);
  });
});

describe("una tarea que se archiva a la vez es de solo lectura", () => {
  test("subtareas, comentarios, adjuntos y enlaces no cambian", async () => {
    const { ana, beto, f } = await pair();
    const t = await makeTask(f);
    const [s1, s2] = [
      await db.subtask.create({ data: { taskId: t.id, title: "una", position: 1000 } }),
      await db.subtask.create({ data: { taskId: t.id, title: "dos", position: 2000 } }),
    ];
    const comment = await db.taskComment.create({ data: { taskId: t.id, authorId: ana.id, body: "hola" } });
    const file = await db.taskAttachment.create({ data: { taskId: t.id, originalName: "a.txt", mimeType: "text/plain", isImage: false, size: 1, createdById: ana.id } });
    const link = await db.taskLink.create({ data: { taskId: t.id, kind: "GOOGLE_DOC", title: "d", url: "https://docs.google.com/document/d/x" } });
    const changes: [string, () => Promise<{ ok: boolean }>][] = [
      ["añadir subtarea", () => addSubtask(t.id, "tres")],
      ["añadir varias", () => addSubtasks(t.id, ["tres", "cuatro"])],
      ["marcar subtarea", () => updateSubtask(s1.id, { done: true })],
      ["ordenar subtareas", () => reorderSubtask(s2.id, null, s1.id)],
      ["comentar", () => addComment(t.id, "otro")],
      ["editar comentario", () => editComment(comment.id, "cambiado")],
      ["borrar adjunto", () => deleteAttachment(file.id)],
      ["quitar enlace", () => deleteTaskLink(link.id)],
    ];
    for (const [name, change] of changes) {
      await db.task.update({ where: { id: t.id }, data: { archivedAt: null } });
      const [archived, changed] = await race(row("Task", t.id), () => as(beto, () => archiveTask(t.id)), () => as(ana, change));
      assert.ok(archived.ok, name);
      expectFail(changed as Parameters<typeof expectFail>[0], /está archivada/);
    }
    // Pegar un JSON encima: lo que se escribe aparte tampoco entra, y sale en los avisos.
    for (const json of [{ subtasks: ["pegada"] }, { googleDocs: [{ kind: "doc", title: "p", url: "https://docs.google.com/document/d/pegado/edit" }] }]) {
      await db.task.update({ where: { id: t.id }, data: { archivedAt: null } });
      const [archived, pasted] = await race(row("Task", t.id), () => as(beto, () => archiveTask(t.id)), () => as(ana, () => pasteTaskJson(t.id, JSON.stringify({ format: "pizarro.task", ...json }))));
      assert.ok(archived.ok);
      assert.match(expectOk(pasted).skipped.join(), /archivada/);
    }
    const after = await db.task.findUniqueOrThrow({ where: { id: t.id }, include: { subtasks: { orderBy: { position: "asc" } }, comments: true, attachments: true, links: true } });
    assert.deepEqual([after.subtasks.map((s) => [s.title, s.done]), after.comments.map((c) => c.body), after.attachments.length, after.links.length], [[["una", false], ["dos", false]], ["hola"], 1, 1]);
  });
});

describe("dos cambios a la vez en lo mismo", () => {
  test("fecha de inicio y fecha límite: nunca queda el inicio después del límite", async () => {
    const { ana, beto, f } = await pair();
    await db.project.update({ where: { id: f.project.id }, data: { taskFields: ["startDate"] } });
    const t = await makeTask(f);
    await db.task.update({ where: { id: t.id }, data: { startDate: new Date("2027-01-01"), dueDate: new Date("2027-01-31") } });
    const [start, due] = await race(row("Task", t.id), () => as(ana, () => updateTask(t.id, { startDate: "2027-01-25" })), () => as(beto, () => updateTask(t.id, { dueDate: "2027-01-10" })));
    expectOk(start);
    expectFail(due, /fecha de inicio/);
    assert.equal((await get(t.id)).dueDate?.toISOString().slice(0, 10), "2027-01-31");
  });

  test("rol de una columna y «Asignación a persona» o «Compartir fuera»: gana uno, sin mezclas", async () => {
    const { ana, beto, f } = await pair();
    await db.project.update({ where: { id: f.project.id }, data: { shareOutEnabled: true } });
    const others = [() => setColumnAssignee(f.columns.todo, { assigneeId: beto.id, dueDays: 3 }), () => setColumnShareOut(f.columns.todo)];
    for (const other of others) {
      const [a, b] = await race(row("Project", f.project.id), () => as<{ ok: boolean }>(ana, other), () => as(beto, () => setColumnRole(f.columns.todo, "WAITING")));
      assert.ok(a.ok);
      expectFail(b, /han cambiado/);
      const c = await db.column.findUniqueOrThrow({ where: { id: f.columns.todo }, include: { share: true } });
      assert.equal(c.role, "NONE");
      assert.ok(!(c.assigneeId && c.share));
    }
  });

  test("«Compartir fuera» mientras se apaga en el proyecto: no nace el enlace", async () => {
    const { ana, f } = await pair();
    await db.project.update({ where: { id: f.project.id }, data: { shareOutEnabled: true } });
    const [shared] = await race(row("Project", f.project.id), () => as(ana, () => setColumnShareOut(f.columns.todo)), undefined, (tx) => tx.project.update({ where: { id: f.project.id }, data: { shareOutEnabled: false } }));
    expectFail(shared, /no está activado/);
    assert.equal(await db.columnShare.count({ where: { projectId: f.project.id } }), 0);
  });

  test("crear o marcar una fija mientras su columna deja de tenerlas", async () => {
    const { ana, beto, f } = await pair();
    await setRole(f.columns.doing, "NEXT_RELEASE");
    const [, created] = await race(row("Project", f.project.id), () => as(beto, () => setColumnRole(f.columns.doing, "NONE")), () =>
      as(ana, () => createTask({ projectId: f.project.id, columnId: f.columns.doing, title: "Fija", kindId: f.kindId, evergreen: true })));
    assert.equal((await get(expectOk(created).id)).evergreen, false);
    await setRole(f.columns.doing, "NEXT_RELEASE");
    const t = await makeTask(f);
    const [, fixed] = await race(row("Project", f.project.id), () => as(beto, () => setColumnRole(f.columns.doing, "NONE")), () => as(ana, () => makeEvergreen(t.id)));
    // Gana una u otra, pero nunca una fija en una columna que no las tiene.
    const now = await db.task.findUniqueOrThrow({ where: { id: t.id }, include: { column: true } });
    assert.ok(!now.evergreen || now.column.role === "NEXT_RELEASE", fixed.ok ? "marcada" : fixed.error);
  });

  test("«Esperando» a la vez que se archivan sus tarjetas en bloque: ninguna de las dos falla", async () => {
    const { ana, beto, f } = await pair();
    const ids: string[] = [];
    for (let i = 0; i < 40; i++) ids.push((await makeTask(f)).id);
    for (let round = 0; round < 4; round++) {
      const [a, b] = await Promise.all([as(ana, () => setColumnRole(f.columns.todo, round % 2 ? "NONE" : "WAITING")), as(beto, () => archiveTasks([...ids].reverse()))]);
      assert.ok(a.ok && b.ok);
      await db.task.updateMany({ where: { id: { in: ids } }, data: { archivedAt: null } });
    }
  });

  test("mover dos tipos, o mover uno y borrar otro: el orden es el de los dos cambios", async () => {
    const { ana, beto, f } = await pair();
    const ids: string[] = [];
    for (let i = 0; i < 6; i++) {
      const k = await makeKind(f.project.id);
      await db.taskKind.update({ where: { id: k.id }, data: { position: (i + 100) * 1000 } });
      ids.push(k.id);
    }
    const order = async () => (await db.taskKind.findMany({ where: { projectId: f.project.id, id: { in: ids } }, orderBy: { position: "asc" } })).map((k) => ids.indexOf(k.id)).join("");
    const both = await Promise.all([as(ana, () => moveKind(ids[1]!, -1)), as(beto, () => moveKind(ids[4]!, 1))]);
    both.forEach(expectOk);
    assert.equal(await order(), "102354");
    (await Promise.all([as(ana, () => moveKind(ids[0]!, 1)), as(beto, () => deleteKind(ids[5]!, null))])).forEach((r) => expectOk<unknown>(r));
    assert.equal(await order(), "12034");
  });

  test("dos etiquetas con el mismo nombre: la segunda lo dice", async () => {
    const { ana, beto, f } = await pair();
    const label = { name: "Urgente", color: "#64748b" };
    const [a, b] = await race(row("Project", f.project.id), () => as(ana, () => createLabel(f.project.id, label)), () => as(beto, () => createLabel(f.project.id, label)));
    expectOk(a);
    expectFail(b, /Ya existe una etiqueta/);
  });

  test("dos etiquetas que solo cambian en mayúsculas: la segunda lo dice", async () => {
    const { ana, beto, f } = await pair();
    const make = (name: string) => () => createLabel(f.project.id, { name, color: "#64748b" });
    const [a, b] = await race(row("Project", f.project.id), () => as(ana, make("Écija")), () => as(beto, make("écija")));
    expectOk(a);
    expectFail(b, "Ya existe la etiqueta «Écija».");
    assert.equal(await db.label.count({ where: { projectId: f.project.id } }), 1);
  });

  test("renombrar un documento que otra persona manda a la papelera", async () => {
    const { ana, beto, f } = await pair();
    const { id } = expectOk(await as(ana, () => createNote(f.project.id)));
    const [, renamed] = await race(row("ProjectDocument", id), () => as(beto, () => deleteDocument(id)), () => as(ana, () => renameDocument(id, "Acta")));
    expectFail(renamed);
    assert.notEqual((await db.projectDocument.findUniqueOrThrow({ where: { id } })).name, "Acta");
  });

  test("deshacer «Presupuesto» no quita el campo que otra persona acaba de activar", async () => {
    const { beto, f } = await pair();
    const admin = await makeUser({ role: "ADMIN" });
    expectOk(await as(beto, () => setColumnRole(f.columns.doing, "BUDGET")));
    const [fields, undone] = await race(row("Project", f.project.id), () => as(admin, () => setTaskFields(f.project.id, ["cost", "client"], ["cost"])), () => as(beto, () => undoLast(f.project.id)));
    expectOk(fields);
    expectOk(undone);
    assert.deepEqual((await db.project.findUniqueOrThrow({ where: { id: f.project.id } })).taskFields, ["client"]);
  });
});

describe("la misma acción, dos veces a la vez", () => {
  test("mover en bloque y borrar en bloque tareas unidas por «bloqueada por»: salen las dos", async () => {
    const { ana, beto, f } = await pair();
    const ids: string[] = [];
    for (let i = 0; i < 4; i++) ids.push((await makeTask(f)).id);
    ids.sort();
    // La 4.ª bloquea a la 1.ª y la 3.ª a la 2.ª: borrarlas les quita el enlace.
    await db.task.update({ where: { id: ids[0]! }, data: { blockedById: ids[3]! } });
    await db.task.update({ where: { id: ids[1]! }, data: { blockedById: ids[2]! } });
    const [moved, deleted] = await race(row("Task", ids[0]!), () => as(ana, () => moveTasks([ids[0]!, ids[3]!], f.columns.doing)), () => as(beto, () => deleteTasks([ids[2]!, ids[3]!])));
    expectOk(moved);
    expectOk(deleted);
    const left = await db.task.findMany({ where: { id: { in: ids } }, orderBy: { id: "asc" }, select: { id: true, blockedById: true } });
    assert.deepEqual(left, [{ id: ids[0]!, blockedById: null }, { id: ids[1]!, blockedById: null }]);
  });

  test("archivar la misma selección dos personas: historial y deshacer, una vez", async () => {
    const { ana, beto, f } = await pair();
    const [t1, t2] = [await makeTask(f), await makeTask(f)];
    const [a, b] = await race(row("Task", t1.id), () => as(beto, () => archiveTasks([t1.id, t2.id])), () => as(ana, () => archiveTasks([t1.id, t2.id])));
    assert.deepEqual([expectOk(a).archived, expectOk(b).archived], [2, 0]);
    assert.equal(await db.taskEvent.count({ where: { taskId: t1.id, code: "archive" } }), 1);
    assert.equal(await db.undoEntry.count({ where: { projectId: f.project.id } }), 1);
  });

  test("«Hecho» pulsado tres veces en la web de «Compartir fuera»: una línea en el historial, un aviso y una siguiente", async () => {
    const { ana, f } = await pair();
    await db.project.update({ where: { id: f.project.id }, data: { shareOutEnabled: true } });
    const t = await makeTask(f, { recurrence: "DAILY" });
    expectOk(await as(ana, () => setColumnShareOut(f.columns.todo)));
    const { url } = expectOk(await as(ana, () => generateShareWeb(f.columns.todo)));
    const resolved = await resolveShareToken(url!.split("/").pop()!);
    assert.ok(resolved?.kind === "active");
    const done = () => applyShareChange(resolved.share, t.id, { op: "done" }, "198.51.100.9");
    assert.deepEqual(await Promise.all([done(), done(), done()]), ["done", "done", "done"]);
    assert.equal(await db.taskEvent.count({ where: { taskId: t.id, code: "done" } }), 1);
    assert.equal(await db.notification.count({ where: { taskId: t.id, type: "COMMENT" } }), 1);
    assert.equal(await db.task.count({ where: { recurrenceFromId: t.id } }), 1);
  });
});

describe("el alta espera a la columna sin tener ya bloqueada a la persona", () => {
  // Con la persona bloqueada mientras espera a la columna, se cruzaba con quien mueve tarjetas y quien le quita el acceso.
  const personFree = (userId: string) => (tx: Prisma.TransactionClient) => tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${userId} FOR NO KEY UPDATE NOWAIT`;

  test("crear una tarea y crear varias", async () => {
    const { ana, beto, f } = await pair();
    const base = { projectId: f.project.id, columnId: f.columns.todo, assigneeId: beto.id };
    const creates: (() => Promise<{ ok: boolean }>)[] = [
      () => createTask({ ...base, title: "Una", kindId: f.kindId }),
      () => createTasks({ ...base, tasks: [{ title: "Dos", kindId: f.kindId }] }),
    ];
    for (const create of creates) assert.ok((await race(columnOrder(f.columns.todo), () => as(ana, create), undefined, personFree(beto.id)))[0].ok);
  });

  test("la siguiente de una repetida, que además nace de la persona que la columna tenga entonces", async () => {
    const { ana, beto, f } = await pair();
    await db.column.update({ where: { id: f.columns.todo }, data: { assigneeId: ana.id } });
    const t = await makeTask(f, { recurrence: "DAILY" });
    await race(columnOrder(f.columns.todo), () => spawnRecurrences([t.id], ana.id), undefined, async (tx) => {
      await personFree(ana.id)(tx);
      await tx.column.update({ where: { id: f.columns.todo }, data: { assigneeId: beto.id } });
    });
    assert.equal((await db.task.findFirstOrThrow({ where: { recurrenceFromId: t.id } })).assigneeId, beto.id);
  });
});

describe("destinos que dejan de valer a la vez", () => {
  test("el tipo por defecto de una columna que otra persona oculta mientras se elige", async () => {
    const { ana, beto, f } = await pair();
    const general = await makeKind(null);
    const [hidden, chosen] = await race(kindScope(f.project.id), () => as(beto, () => setGeneralKindEnabled(f.project.id, general.id, false, null)), () => as(ana, () => setColumnDefaultKind(f.columns.todo, general.id)));
    expectOk(hidden);
    expectFail(chosen);
    assert.equal((await db.column.findUniqueOrThrow({ where: { id: f.columns.todo } })).defaultKindId, null);
    await db.projectHiddenKind.deleteMany({ where: { kindId: general.id } });
    await db.taskKind.delete({ where: { id: general.id } });
  });

  test("un tipo que otra persona oculta mientras se crea, duplica o cambia una tarea con él: ninguna se queda con él", async () => {
    const { ana, beto, f } = await pair();
    const general = await makeKind(null);
    const old = await makeTask(f);
    // Ocultar ya ha contado sus tareas y espera para terminar (la fila oculta apunta al proyecto).
    const projectRow = (tx: Prisma.TransactionClient) => tx.$queryRaw`SELECT "id" FROM "Project" WHERE "id" = ${f.project.id} FOR UPDATE`;
    const base = { projectId: f.project.id, columnId: f.columns.todo };
    const mine = async () => { const t = await makeTask(f); await db.task.update({ where: { id: t.id }, data: { kindId: general.id } }); return t; };
    const cases: [string, (id: string) => Promise<{ ok: boolean }>, boolean][] = [
      ["crear", () => createTask({ ...base, title: "Nueva", kindId: general.id }), false],
      ["crear varias", () => createTasks({ ...base, tasks: [{ title: "Una", kindId: general.id }] }), false],
      ["cambiar", () => updateTask(old.id, { kindId: general.id }), false],
      ["importar", () => importTasks(f.project.id, JSON.stringify({ format: "pizarro.task", title: "Pegada", type: general.name })), false],
      ["duplicar", (id) => duplicateTask(id), true],
    ];
    for (const [name, change, works] of cases) {
      await db.projectHiddenKind.deleteMany({ where: { kindId: general.id } });
      const t = await mine();
      const [hidden, changed] = await race(projectRow, () => as(beto, () => setGeneralKindEnabled(f.project.id, general.id, false, f.kindId)), () => as(ana, () => change(t.id)));
      expectOk(hidden);
      assert.equal(changed.ok, works, name);
      assert.equal(await db.task.count({ where: { projectId: f.project.id, kindId: general.id } }), 0, name);
    }
    await db.projectHiddenKind.deleteMany({ where: { kindId: general.id } });
    await db.taskKind.delete({ where: { id: general.id } });
  });

  test("ocultar un tipo bloquea sus tareas en orden de id: no se cruza con una acción en bloque", async () => {
    const { ana, beto, f } = await pair();
    const general = await makeKind(null);
    // La de id mayor, antes en la tabla: un UPDATE a secas la bloquearía primero.
    const ids = ["a", "b"].map((x) => `${x}-${f.project.id}`);
    for (const id of [...ids].reverse()) await db.task.create({ data: { id, projectId: f.project.id, columnId: f.columns.todo, kindId: general.id, title: id, position: 1000 } });
    const [hidden] = await race(row("Task", ids[0]!), () => as(beto, () => setGeneralKindEnabled(f.project.id, general.id, false, f.kindId)), undefined, async (tx) => {
      // Esperando a la primera, todavía no tiene la segunda.
      await tx.$queryRaw`SELECT "id" FROM "Task" WHERE "id" = ${ids[1]!} FOR NO KEY UPDATE NOWAIT`;
    });
    expectOk(hidden);
    expectOk(await as(ana, () => updateTask(ids[0]!, { title: "Sigue" })));
    assert.deepEqual((await db.task.findMany({ where: { id: { in: ids } } })).map((x) => x.kindId), [f.kindId, f.kindId]);
    await db.projectHiddenKind.deleteMany({ where: { kindId: general.id } });
    await db.taskKind.delete({ where: { id: general.id } });
  });

  test("la columna de destino de una rutina pasa a terminada mientras se elige", async () => {
    const { ana, beto, f } = await pair();
    await db.column.update({ where: { id: f.columns.todo }, data: { role: "ROUTINES" } });
    await race(row("Project", f.project.id), () => as(beto, () => setColumnDone(f.columns.doing, true)), () => as(ana, () => setColumnRoutineTarget(f.columns.todo, f.columns.doing)));
    const [todo, doing] = [await db.column.findUniqueOrThrow({ where: { id: f.columns.todo } }), await db.column.findUniqueOrThrow({ where: { id: f.columns.doing } })];
    assert.ok(!(doing.isDone && todo.routineTargetColumnId === doing.id));
    // Y al revés: elegida justo antes, quien la marca como terminada tiene que volver a mirarla.
    await db.column.updateMany({ where: { projectId: f.project.id }, data: { isDone: false, routineTargetColumnId: null } });
    const [, second] = await race(row("Project", f.project.id), () => as(ana, () => setColumnRoutineTarget(f.columns.todo, f.columns.doing)), () => as(beto, () => setColumnDone(f.columns.doing, true)));
    expectFail(second, /han cambiado/);
  });

  test("borrar un tipo pasando sus tareas a uno general que otra persona oculta a la vez", async () => {
    const { ana, beto, f } = await pair();
    const [general, own] = [await makeKind(null), await makeKind(f.project.id)];
    const t = await makeTask(f);
    await db.task.update({ where: { id: t.id }, data: { kindId: own.id } });
    const [hidden, removed] = await race(kindScope(f.project.id), () => as(beto, () => setGeneralKindEnabled(f.project.id, general.id, false, null)), () => as(ana, () => deleteKind(own.id, general.id)));
    expectOk(hidden);
    expectFail(removed, /oculto/);
    assert.equal((await get(t.id)).kindId, own.id);
    await db.projectHiddenKind.deleteMany({ where: { kindId: general.id } });
    await db.taskKind.delete({ where: { id: general.id } });
  });
});

test("desplegar mientras otra persona borra el tipo de la tarea: el histórico lleva el tipo al que ha pasado", async () => {
  const p = await pair();
  const [old, now] = [await makeKind(p.f.project.id), await makeKind(p.f.project.id)];
  const t = await makeTask(p.f);
  await db.task.update({ where: { id: t.id }, data: { kindId: old.id } });
  const [deployed] = await race(row("Project", p.f.project.id), () => as(p.ana, () => deploy(p, t.id, "ARCHIVE")), () => as(p.beto, () => deleteKind(old.id, now.id)));
  expectOk(deployed);
  assert.equal((await db.releaseTask.findFirstOrThrow({ where: { taskId: t.id } })).kindName, now.name);
});

describe("un interbloqueo al borrar algo entero", () => {
  /** Otra transacción que ya toca el proyecto y luego pide la tarea que `remove` tiene cogida: Postgres aborta a quien borra. */
  async function crossed<T>(projectId: string, taskId: string, remove: () => Promise<T>): Promise<T> {
    let removing!: Promise<T>;
    const other = db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "Project" WHERE "id" = ${projectId} FOR KEY SHARE`;
      removing = remove();
      removing.catch(() => undefined);
      for (let i = 0; i < 200; i++) {
        const [r] = await db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'`;
        if (r!.n) break;
        await new Promise((done) => setTimeout(done, 5));
      }
      await tx.$queryRaw`SELECT "id" FROM "Task" WHERE "id" = ${taskId} FOR NO KEY UPDATE`;
    }, { timeout: 20_000 });
    await other;
    return removing;
  }

  test("borrar un proyecto mientras alguien termina una de sus tareas: se borra, sin pedir que se repita", async () => {
    const { f } = await pair();
    const t = await makeTask(f);
    await crossed(f.project.id, t.id, () => purgeProject(f.project.id));
    assert.equal(await db.project.count({ where: { id: f.project.id } }), 0);
  });

  test("solo se repite lo que Postgres abortó, y como mucho tres veces", async () => {
    let n = 0;
    const abort = () => (n++, Promise.reject(Object.assign(new Error("x"), { code: "40P01" })));
    await assert.rejects(retryDeadlock(abort));
    assert.equal(n, 3);
    n = 0;
    await assert.rejects(retryDeadlock(() => (n++, Promise.reject(new Error("otra cosa")))));
    assert.equal(n, 1);
  });
});
