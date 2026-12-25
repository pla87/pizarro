// Deshacer/rehacer avisa si otra persona cambió lo mismo después (undoChecked/redoChecked), contra PostgreSQL real.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { db, expectFail, expectOk, loginAs, makeProject, makeTask, makeUser } from "./helpers";
import { addComment, addSubtask, addSubtasks, archiveTasks, createTask, deleteAttachment, deleteSubtask, deleteTasks, deleteTaskLink, editComment, moveTask, moveTasks, restoreTask, updateSubtask, updateTask } from "../../src/actions/tasks";
import { createColumn, deleteColumn, placeColumn, renameColumn, setColumnRole, setColumnShareOut, setColumnWipLimit } from "../../src/actions/columns";
import { generateShareWeb, setProjectShareOut } from "../../src/actions/share-out";
import { deleteLabel, moveDeliverable } from "../../src/actions/projects";
import { setGeneralKindEnabled } from "../../src/actions/project-kinds";
import { redoChecked, undoChecked, undoEntry, undoLast } from "../../src/actions/undo";
import { undoneText } from "../../src/components/undo-text";
import { makeT } from "../../src/i18n/core";
import { fingerprintOps, isObsoleteFingerprint } from "../../src/lib/undo";

async function team() {
  const me = await makeUser({ name: "Yo Mismo" });
  const ana = await makeUser({ name: "Ana Pruebas" });
  const luis = await makeUser({ name: "Luis Pruebas" });
  const f = await makeProject({ members: [me, ana, luis] });
  return { me, ana, luis, f };
}

describe("deshacer con cambios ajenos posteriores", () => {
  test("sin cambios ajenos se aplica a la primera, como undoLast", async () => {
    const { me, ana, f } = await team();
    const task = await makeTask(f, { title: "Uno" });
    // Ana tocó la tarea ANTES de mi acción: no cuenta.
    await loginAs(ana);
    expectOk(await updateTask(task.id, { title: "Uno (Ana)" }));
    await loginAs(me);
    expectOk(await updateTask(task.id, { title: "Uno (yo)" }));
    const res = expectOk(await undoChecked(f.project.id));
    assert.equal(res.conflict, undefined);
    assert.equal(res.applied?.skipped, 0);
    assert.equal((await db.task.findUniqueOrThrow({ where: { id: task.id } })).title, "Uno (Ana)");
  });

  test("un cambio hecho desde la web de «Compartir fuera» (sin usuario) también avisa, con el nombre de la columna", async () => {
    const { me, f } = await team();
    const task = await makeTask(f, { title: "Fuera" });
    await loginAs(me);
    expectOk(await updateTask(task.id, { title: "Fuera (yo)" }));
    await db.taskEvent.create({ data: { taskId: task.id, projectId: f.project.id, userId: null, userName: "Cliente (fuera)", code: "title", label: "" } });
    const res = expectOk(await undoChecked(f.project.id));
    assert.ok(res.conflict, "debe pedir confirmación");
    assert.ok(res.conflict.message.startsWith("Cliente (fuera) cambió esta tarea después"));
  });

  test("mis propios cambios posteriores no cuentan", async () => {
    const { me, f } = await team();
    const task = await makeTask(f, { title: "Propia" });
    await loginAs(me);
    expectOk(await updateTask(task.id, { title: "Propia 2" }));
    expectOk(await moveTask(task.id, f.columns.doing, null, null));
    assert.equal(expectOk(await undoChecked(f.project.id)).conflict, undefined); // deshace el movimiento
    assert.equal(expectOk(await undoChecked(f.project.id)).conflict, undefined); // y la edición
    assert.equal((await db.task.findUniqueOrThrow({ where: { id: task.id } })).title, "Propia");
  });

  test("si otra persona ha deshecho lo suyo después, también se pregunta: no vuelve lo que acaba de quitar", async () => {
    const { ana, luis, f } = await team();
    const pid = f.project.id;
    const task = await makeTask(f, { title: "Con fecha" });
    const row = () => db.task.findUniqueOrThrow({ where: { id: task.id } });
    const force = async () => expectOk(await undoChecked(pid, null, expectOk(await undoChecked(pid)).conflict!.entryId));
    await loginAs(luis);
    expectOk(await updateTask(task.id, { dueDate: "2027-01-01" }));
    await loginAs(ana);
    expectOk(await updateTask(task.id, { dueDate: "2027-01-10" }));
    await loginAs(luis);
    await force();
    assert.equal((await row()).dueDate, null);
    await loginAs(ana);
    const res = expectOk(await undoChecked(pid));
    assert.match(res.conflict?.message ?? "", /Esto ha cambiado después/);
    assert.equal((await row()).dueDate, null, "no vuelve la fecha que Luis acaba de quitar");
    // Si Luis rehace lo suyo, todo está como lo dejó Ana: ya no hay nada que preguntar.
    await loginAs(luis);
    expectOk(await redoChecked(pid));
    await loginAs(ana);
    assert.equal(expectOk(await undoChecked(pid)).conflict, undefined);

    // Mover y reordenar: la tarjeta no salta de columna sin preguntar.
    const [a, b] = [await makeTask(f, { title: "A" }), await makeTask(f, { title: "B" })];
    await loginAs(luis);
    expectOk(await moveTask(b.id, f.columns.doing, null, null));
    await loginAs(ana);
    expectOk(await moveTask(b.id, f.columns.doing, null, null));
    expectOk(await updateTask(b.id, { title: "B (Ana)" }));
    expectOk(await updateTask(a.id, { title: "A (Ana)" }));
    await loginAs(luis);
    await force();
    await loginAs(ana);
    assert.equal(expectOk(await undoChecked(pid)).conflict, undefined, "otra tarea: sin preguntar");
    assert.ok(expectOk(await undoChecked(pid)).conflict, "la que ha movido Luis: se pregunta");
  });

  test("deshacer la creación: avisa con su nombre y con lo que añadió (que se borraría); aceptar la borra", async () => {
    const { me, ana, f } = await team();
    await loginAs(me);
    const created = expectOk(await createTask({ projectId: f.project.id, columnId: f.columns.todo, title: "Nueva", kindId: f.kindId }));
    await loginAs(ana);
    expectOk(await addComment(created.id, "Un comentario de Ana"));
    await db.taskAttachment.create({ data: { taskId: created.id, originalName: "ana.png", size: 10, createdById: ana.id } });

    await loginAs(me);
    const res = expectOk(await undoChecked(f.project.id));
    assert.ok(res.conflict, "debe pedir confirmación");
    assert.equal(res.applied, undefined);
    assert.match(res.conflict.message, /^Ana Pruebas cambió esta tarea después\. También se borrará lo que añadieron: 1 comentario, 1 adjunto\. ¿Deshacer igualmente\?$/);
    assert.equal(res.conflict.danger, true);
    assert.equal(res.conflict.confirmLabel, "Deshacer igualmente");
    // Sin confirmar no se ha tocado nada y la entrada sigue ahí.
    assert.equal(await db.task.count({ where: { id: created.id } }), 1);
    assert.equal(await db.undoEntry.count({ where: { id: res.conflict.entryId } }), 1);

    const done = expectOk(await undoChecked(f.project.id, null, res.conflict.entryId));
    assert.ok(done.applied);
    assert.equal(await db.task.count({ where: { id: created.id } }), 0);
  });

  test("deshacer la creación: cuenta también las subtareas de otras personas, no las propias ni las que ya no están", async () => {
    const { me, ana, f } = await team();
    await loginAs(me);
    const created = expectOk(await createTask({ projectId: f.project.id, columnId: f.columns.todo, title: "Mudanza", kindId: f.kindId, subtasks: ["Cajas"] }));
    await loginAs(ana);
    const largo = "x".repeat(190);
    for (const title of ["Furgoneta", largo, "Me la quitan"]) expectOk(await addSubtask(created.id, title));
    expectOk(await addSubtasks(created.id, ["Luz", "Agua", "Gas"]));
    const rows = await db.subtask.findMany({ where: { taskId: created.id }, select: { id: true, title: true } });
    await loginAs(me);
    expectOk(await deleteSubtask(rows.find((s) => s.title === "Me la quitan")!.id));
    await db.undoEntry.deleteMany({ where: { projectId: f.project.id, taskId: created.id, label: { contains: "Borró" } } });
    const res = expectOk(await undoChecked(f.project.id));
    assert.ok(res.conflict, "debe pedir confirmación");
    assert.match(res.conflict.message, /También se borrará lo que añadieron: 5 subtareas\. ¿Deshacer igualmente\?$/);
    assert.equal(res.conflict.danger, true);
  });

  test("deshacer la creación: avisa si otra persona la puso como «Bloqueada por» de la suya; los bloqueos propios no cuentan", async () => {
    const { me, ana, luis, f } = await team();
    const [paint, move, mine] = [await makeTask(f, { title: "Pintar" }), await makeTask(f, { title: "Mudanza" }), await makeTask(f, { title: "Mía" })];
    await loginAs(me);
    const created = expectOk(await createTask({ projectId: f.project.id, columnId: f.columns.todo, title: "Lijar", kindId: f.kindId }));
    expectOk(await updateTask(mine.id, { blockedById: created.id }));
    await db.undoEntry.deleteMany({ where: { projectId: f.project.id, taskId: mine.id } });
    const [entry] = await db.undoEntry.findMany({ where: { projectId: f.project.id, userId: me.id } });
    const ask = async () => {
      await loginAs(me);
      return expectOk(await undoEntry(entry!.id)).conflict;
    };
    await loginAs(ana);
    expectOk(await updateTask(paint.id, { blockedById: created.id }));
    const one = await ask();
    assert.equal(one?.message, "Ana Pruebas puso después «Pintar» como bloqueada por lo que se va a quitar: perderá ese bloqueo. ¿Deshacer igualmente?");
    assert.equal(one?.danger, true);
    assert.equal((await db.task.findUniqueOrThrow({ where: { id: paint.id } })).blockedById, created.id, "no se ha tocado nada");
    await loginAs(luis);
    expectOk(await updateTask(move.id, { blockedById: created.id }));
    assert.match((await ask())?.message ?? "", /^Hay 2 tareas que otras personas pusieron después .* \((Ana Pruebas, Luis Pruebas|Luis Pruebas, Ana Pruebas)\)/);
    // Al aceptar se quita, y rehacer se lo devuelve.
    expectOk(await undoEntry(entry!.id, true));
    assert.equal((await db.task.findUniqueOrThrow({ where: { id: paint.id } })).blockedById, null);
    expectOk(await redoChecked(f.project.id));
    assert.equal((await db.task.findUniqueOrThrow({ where: { id: paint.id } })).blockedById, created.id);
    // Solo quedan bloqueos míos: se deshace sin preguntar.
    await loginAs(ana);
    expectOk(await updateTask(paint.id, { blockedById: null }));
    await loginAs(luis);
    expectOk(await updateTask(move.id, { blockedById: null }));
    await loginAs(me);
    assert.equal(expectOk(await undoChecked(f.project.id)).conflict, undefined);
    assert.equal(await db.task.count({ where: { id: created.id } }), 0);
  });

  test("un comentario de «Compartir fuera» (sin usuario) en una tarea que se borraría también avisa, con su nombre", async () => {
    const { me, f } = await team();
    await loginAs(me);
    const created = expectOk(await createTask({ projectId: f.project.id, columnId: f.columns.todo, title: "Nueva fuera", kindId: f.kindId }));
    await db.taskComment.create({ data: { taskId: created.id, authorId: null, authorName: "Cliente (fuera)", body: "hola" } });
    const res = expectOk(await undoChecked(f.project.id));
    assert.ok(res.conflict, "debe pedir confirmación");
    assert.match(res.conflict.message, /^Cliente \(fuera\) cambió esta tarea después\. También se borrará lo que añadieron: 1 comentario/);
  });

  test("varias personas en varias tareas (archivado masivo): «Otras personas (…) cambiaron N de estas tareas»", async () => {
    const { me, ana, luis, f } = await team();
    const tasks = await Promise.all([1, 2, 3, 4].map((i) => makeTask(f, { title: `A${i}`, position: i * 1000 })));
    await loginAs(me);
    expectOk(await archiveTasks(tasks.map((t) => t.id)));
    await loginAs(ana);
    expectOk(await restoreTask(tasks[0]!.id));
    await loginAs(luis);
    expectOk(await restoreTask(tasks[1]!.id));
    await loginAs(me);
    const res = expectOk(await undoChecked(f.project.id));
    assert.equal(res.conflict?.message, "Otras personas (Ana Pruebas, Luis Pruebas) cambiaron 2 de estas tareas después. Lo último: Restauró «A2» en «Por hacer». ¿Deshacer igualmente?");
    assert.equal(res.conflict?.danger, false);
    // undoLast no pregunta: aplica directamente.
    expectOk(await undoLast(f.project.id));
    assert.equal(await db.task.count({ where: { id: { in: tasks.map((t) => t.id) }, archivedAt: null } }), 4);
  });

  test("una sola persona en una de varias tareas", async () => {
    const { me, ana, f } = await team();
    const tasks = await Promise.all([1, 2, 3].map((i) => makeTask(f, { title: `B${i}`, position: i * 1000 })));
    await loginAs(me);
    expectOk(await archiveTasks(tasks.map((t) => t.id)));
    await loginAs(ana);
    expectOk(await restoreTask(tasks[2]!.id));
    await loginAs(me);
    assert.equal(expectOk(await undoChecked(f.project.id)).conflict?.message, "Ana Pruebas cambió 1 de estas tareas después. Lo último: Restauró «B3» en «Por hacer». ¿Deshacer igualmente?");
  });

  test("deshacer (y rehacer) el movimiento de una tarea que otra persona archivó: al restaurarla vuelve a la columna que dice el aviso", async () => {
    const { me, ana, f } = await team();
    const one = await makeTask(f, { title: "M1", position: 1000 });
    const two = await makeTask(f, { title: "M2", position: 2000 });
    const restored = async (id: string) => (await db.column.findUniqueOrThrow({ where: { id: (await db.task.findUniqueOrThrow({ where: { id } })).columnId } })).id;
    await loginAs(me);
    expectOk(await moveTasks([one.id, two.id], f.columns.doing));
    await loginAs(ana);
    expectOk(await archiveTasks([one.id, two.id]));
    await loginAs(me);
    const ask = expectOk(await undoChecked(f.project.id)).conflict!;
    expectOk(await undoChecked(f.project.id, null, ask.entryId));
    assert.equal((await db.task.findUniqueOrThrow({ where: { id: one.id } })).archivedFromColumnId, f.columns.todo);
    await loginAs(ana);
    expectOk(await restoreTask(one.id));
    assert.equal(await restored(one.id), f.columns.todo);
    // La que sigue archivada, al rehacer, vuelve a salir de «En curso».
    await loginAs(me);
    const again = expectOk(await redoChecked(f.project.id));
    if (again.conflict) expectOk(await redoChecked(f.project.id, null, again.conflict.entryId));
    expectOk(await restoreTask(two.id));
    assert.equal(await restored(two.id), f.columns.doing);
  });

  test("deshacer mover varias cuando otra persona borró alguna: el aviso cuenta las que vuelven, y la pregunta dice las que no", async () => {
    const { me, ana, f } = await team();
    const ids = (await Promise.all([1, 2, 3, 4, 5].map((i) => makeTask(f, { title: `G${i}`, position: i * 1000 })))).map((t) => t.id);
    await loginAs(me);
    expectOk(await moveTasks(ids, f.columns.doing));
    await loginAs(ana);
    expectOk(await deleteTasks(ids.slice(0, 2)));
    await loginAs(me);
    // Borrarlas no se pregunta: no hay nada que pisar.
    const { applied } = expectOk(await undoChecked(f.project.id));
    assert.equal(undoneText(makeT("es"), applied!), "Deshecho: 3 tareas vuelven a su columna (2 ya no existían)");
    const redone = expectOk(await redoChecked(f.project.id)).applied!;
    assert.equal(undoneText(makeT("es"), redone, true), "Rehecho: 3 tareas movidas a «En curso»");
    // Con otro cambio suyo sí se pregunta, y entonces se dice cuántas ya no están.
    await loginAs(ana);
    expectOk(await deleteTasks([ids[2]!]));
    expectOk(await updateTask(ids[3]!, { title: "G4 (Ana)" }));
    await loginAs(me);
    const ask = expectOk(await undoChecked(f.project.id)).conflict!;
    assert.match(ask.message, /^Ana Pruebas cambió 1 de estas tareas después\..* 1 de ellas ya no existe y no volverá\. ¿Deshacer igualmente\?$/);
    assert.equal(undoneText(makeT("es"), expectOk(await undoChecked(f.project.id, null, ask.entryId)).applied!), "Deshecho: 2 tareas vuelven a su columna (1 ya no existía)");
  });

  test("un comentario ajeno no cuenta como conflicto al devolver campos (no se pisa nada)", async () => {
    const { me, ana, f } = await team();
    const task = await makeTask(f, { title: "Campos" });
    await loginAs(me);
    expectOk(await updateTask(task.id, { title: "Campos 2" }));
    await loginAs(ana);
    expectOk(await addComment(task.id, "solo comento"));
    await loginAs(me);
    assert.equal(expectOk(await undoChecked(f.project.id)).conflict, undefined);
  });

  test("si entretanto cambia la última entrada, la confirmación antigua no aplica otra cosa", async () => {
    const { me, ana, f } = await team();
    const task = await makeTask(f, { title: "C" });
    await loginAs(me);
    expectOk(await updateTask(task.id, { title: "C1" }));
    await loginAs(ana);
    expectOk(await updateTask(task.id, { color: "#ef4444" }));
    await loginAs(me);
    const res = expectOk(await undoChecked(f.project.id));
    assert.ok(res.conflict);
    const other = await makeTask(f, { title: "Otra" });
    expectOk(await updateTask(other.id, { title: "Otra 2" }));
    expectFail(await undoChecked(f.project.id, null, res.conflict.entryId), /Ha cambiado entretanto/);
    assert.equal((await db.task.findUniqueOrThrow({ where: { id: other.id } })).title, "Otra 2");
  });
});

describe("rehacer con cambios ajenos posteriores", () => {
  test("con historial: pregunta con su nombre y, aceptado, rehace (antes se rechazaba sin más)", async () => {
    const { me, ana, f } = await team();
    const task = await makeTask(f, { title: "R" });
    await loginAs(me);
    expectOk(await updateTask(task.id, { title: "R mío" }));
    expectOk(await undoChecked(f.project.id));
    await loginAs(ana);
    expectOk(await updateTask(task.id, { title: "R de Ana" }));
    await loginAs(me);
    const res = expectOk(await redoChecked(f.project.id));
    assert.equal(res.conflict?.message, "Ana Pruebas cambió esta tarea después. Lo último: Cambió el título de «R» a «R de Ana». ¿Rehacer igualmente?");
    assert.equal(res.conflict?.confirmLabel, "Rehacer igualmente");
    expectOk(await redoChecked(f.project.id, null, res.conflict!.entryId));
    assert.equal((await db.task.findUniqueOrThrow({ where: { id: task.id } })).title, "R mío");
  });

  test("sin historial (reordenar en la misma columna): la huella lo delata y el aviso es genérico", async () => {
    const { me, ana, f } = await team();
    const a = await makeTask(f, { title: "a", position: 1000 });
    const b = await makeTask(f, { title: "b", position: 2000 });
    await loginAs(me);
    expectOk(await moveTask(a.id, f.columns.doing, null, null));
    expectOk(await undoChecked(f.project.id));
    await loginAs(ana);
    expectOk(await moveTask(a.id, f.columns.todo, b.id, null)); // misma columna: no deja historial
    await loginAs(me);
    const res = expectOk(await redoChecked(f.project.id));
    assert.equal(res.conflict?.message, "Esto ha cambiado después. ¿Rehacer igualmente?");
  });
});

// La huella cuenta la descripción por su sha256 (calculado en PostgreSQL) y lee las filas de varias entradas a la vez:
// tiene que seguir delatando lo mismo que cuando llevaba el texto entero. Los cambios se hacen directamente en la BD,
// sin historial, para que solo la huella pueda verlos.
describe("la huella delata cambios ajenos sin historial", () => {
  const GENERIC_REDO = "Esto ha cambiado después. ¿Rehacer igualmente?";
  const GENERIC_UNDO = "Esto ha cambiado después. ¿Deshacer igualmente?";

  async function rich() {
    const me = await makeUser({ name: "Yo Huella" });
    const f = await makeProject({ members: [me] });
    const task = await makeTask(f, { title: "Con todo", subtasks: ["s1", "s2"] });
    await db.task.update({ where: { id: task.id }, data: { description: "a".repeat(15_000) } });
    const comment = await db.taskComment.create({ data: { taskId: task.id, authorId: me.id, body: "c" } });
    const attachment = await db.taskAttachment.create({ data: { taskId: task.id, originalName: "a.png", size: 10, createdById: me.id } });
    const link = await db.taskLink.create({ data: { taskId: task.id, kind: "GOOGLE_DOC", title: "Doc", url: "https://docs.example.com/d/1", createdById: me.id } });
    await loginAs(me);
    return { me, f, task, comment, attachment, link };
  }

  /** Cambios de «otra persona» en la tarea y sus hijos. `kept`: no se pierde al rehacer un cambio de sus campos, y no se pregunta. */
  const foreign: [string, (taskId: string) => Promise<unknown>, kept?: boolean][] = [
    ["un carácter en medio de la descripción (15 KB)", (id) => db.task.update({ where: { id }, data: { description: `${"a".repeat(7_500)}b${"a".repeat(7_499)}` } })],
    ["el título de una subtarea", (id) => db.subtask.updateMany({ where: { taskId: id, title: "s1" }, data: { title: "s1 de otra" } }), true],
    ["marcar una subtarea", (id) => db.subtask.updateMany({ where: { taskId: id, title: "s2" }, data: { done: true } }), true],
    ["hacer que dependa de otra tarea", async (id) => {
      const t = await db.task.findUniqueOrThrow({ where: { id } });
      const other = await db.task.create({ data: { projectId: t.projectId, columnId: t.columnId, kindId: t.kindId, title: "Otra", position: 1 } });
      await db.task.update({ where: { id }, data: { blockedById: other.id } });
    }],
    ["una subtarea nueva", (id) => db.subtask.create({ data: { taskId: id, title: "s3", position: 9000 } }), true],
    ["un comentario nuevo", (id) => db.taskComment.create({ data: { taskId: id, authorId: null, body: "ajeno" } }), true],
    ["editar un comentario", (id) => db.taskComment.updateMany({ where: { taskId: id }, data: { body: "editado", editedAt: new Date() } }), true],
    ["borrar un comentario", (id) => db.taskComment.updateMany({ where: { taskId: id }, data: { body: "", deletedAt: new Date() } }), true],
    ["un adjunto nuevo", (id) => db.taskAttachment.create({ data: { taskId: id, originalName: "b.png", size: 10 } }), true],
    ["quitar un adjunto", (id) => db.taskAttachment.deleteMany({ where: { taskId: id } }), true],
    ["un enlace nuevo", (id) => db.taskLink.create({ data: { taskId: id, kind: "GOOGLE_SHEET", title: "Hoja", url: "https://docs.example.com/s/2" } }), true],
    ["renombrar un enlace", (id) => db.taskLink.updateMany({ where: { taskId: id }, data: { title: "Doc de otra" } }), true],
  ];

  test("sin cambios ajenos rehace y vuelve a deshacer sin preguntar", async () => {
    const { f, task } = await rich();
    expectOk(await updateTask(task.id, { title: "Mío" }));
    expectOk(await undoChecked(f.project.id));
    assert.ok((await db.undoEntry.findFirstOrThrow({ where: { kind: "REDO", projectId: f.project.id } })).fingerprint?.startsWith("v3:"));
    assert.equal(expectOk(await redoChecked(f.project.id)).conflict, undefined);
    assert.equal(expectOk(await undoChecked(f.project.id)).conflict, undefined);
    assert.equal((await db.task.findUniqueOrThrow({ where: { id: task.id } })).title, "Con todo");
  });

  test("una huella v2 (de cuando cubría siempre la tarea entera) ya no se compara: se descarta como las del formato v1", async () => {
    const { f, task } = await rich();
    expectOk(await updateTask(task.id, { title: "Mío" }));
    expectOk(await undoChecked(f.project.id));
    const redo = await db.undoEntry.findFirstOrThrow({ where: { kind: "REDO", projectId: f.project.id } });
    assert.ok(redo.fingerprint?.startsWith("v3:"));
    // Como la guardaba la versión anterior.
    const legacy = redo.fingerprint!.replace(/^v3:/, "v2:b:");
    assert.match(legacy, /^v2:b:[0-9a-f]{64}$/);
    assert.equal(isObsoleteFingerprint(legacy), true);
    await db.undoEntry.update({ where: { id: redo.id }, data: { fingerprint: legacy } });
    expectFail(await redoChecked(f.project.id), /versión anterior de Pizarro: ya no se puede rehacer/);
    assert.equal((await db.task.findUniqueOrThrow({ where: { id: task.id } })).title, "Con todo");
    assert.equal(await db.undoEntry.count({ where: { projectId: f.project.id, fingerprint: { not: null } } }), 0, "se descarta y no deja entrada contraria");
  });

  for (const [what, change, kept] of foreign) {
    test(`rehacer tras deshacer un cambio de título: ${what} ${kept ? "no se pierde, así que no pregunta" : "se pregunta"}`, async () => {
      const { f, task } = await rich();
      expectOk(await updateTask(task.id, { title: "Mío" }));
      expectOk(await undoChecked(f.project.id));
      await change(task.id);
      const res = expectOk(await redoChecked(f.project.id));
      assert.equal(res.conflict?.message, kept ? undefined : GENERIC_REDO);
      assert.equal((await db.task.findUniqueOrThrow({ where: { id: task.id } })).title, kept ? "Mío" : "Con todo");
    });
    test(`rehacer un borrado se lleva la tarea entera: ${what} se pregunta siempre`, async () => {
      const { f, task } = await rich();
      expectOk(await deleteTasks([task.id]));
      expectOk(await undoChecked(f.project.id));
      await change(task.id);
      assert.ok(expectOk(await redoChecked(f.project.id)).conflict, "debe preguntar");
      assert.equal(await db.task.count({ where: { id: task.id } }), 1);
    });
  }

  test("rehacer con un comentario ajeno de por medio, y volver a deshacer con otro: no se pierde nada, así que no pregunta", async () => {
    const { me, ana, f } = await team();
    const task = await makeTask(f, { title: "Con charla" });
    await loginAs(me);
    expectOk(await updateTask(task.id, { color: "#ef4444" }));
    expectOk(await undoChecked(f.project.id));
    await loginAs(ana);
    expectOk(await addComment(task.id, "uno"));
    await loginAs(me);
    assert.ok(expectOk(await redoChecked(f.project.id)).applied);
    await loginAs(ana);
    expectOk(await addComment(task.id, "dos"));
    await loginAs(me);
    assert.ok(expectOk(await undoChecked(f.project.id)).applied);
    assert.equal(await db.taskComment.count({ where: { taskId: task.id } }), 2);
  });

  test("deshacer tras rehacer: un cambio ajeno en la descripción se pregunta (undoChecked) y bloquea undoLast", async () => {
    const { f, task } = await rich();
    expectOk(await updateTask(task.id, { title: "Mío" }));
    expectOk(await undoChecked(f.project.id));
    expectOk(await redoChecked(f.project.id));
    await db.task.update({ where: { id: task.id }, data: { description: `${"a".repeat(14_999)}!` } });
    assert.equal(expectOk(await undoChecked(f.project.id)).conflict?.message, GENERIC_UNDO);
    expectFail(await undoLast(f.project.id), /Esto ha cambiado después de rehacerlo/);
    assert.equal((await db.task.findUniqueOrThrow({ where: { id: task.id } })).title, "Mío");
  });

  test("rehacer de una subtarea, un comentario, un adjunto o un enlace (huella por la fila hija): delata lo ajeno en ella, no en el resto", async () => {
    // Cada acción deja, al deshacerla, una entrada de rehacer que nombra la fila hija (no la tarea): la huella busca su tarea.
    // El último dato: qué le hace otra persona a esa misma fila.
    type X = Awaited<ReturnType<typeof rich>>;
    const cases: [string, (x: X) => Promise<unknown>, (x: X) => Promise<unknown>][] = [
      ["subtask.set", async (x) => expectOk(await updateSubtask((await db.subtask.findFirstOrThrow({ where: { taskId: x.task.id } })).id, { title: "otra" })), (x) => db.subtask.updateMany({ where: { taskId: x.task.id }, data: { done: true } })],
      ["subtask.remove", async (x) => expectOk(await deleteSubtask((await db.subtask.findFirstOrThrow({ where: { taskId: x.task.id } })).id)), (x) => db.subtask.updateMany({ where: { taskId: x.task.id }, data: { title: "ajena" } })],
      ["comment.set", async (x) => expectOk(await editComment(x.comment.id, "editado por mí")), (x) => db.taskComment.update({ where: { id: x.comment.id }, data: { body: "ajeno", editedAt: new Date() } })],
      ["attachment.remove", async (x) => expectOk(await deleteAttachment(x.attachment.id)), (x) => db.taskAttachment.delete({ where: { id: x.attachment.id } })],
      ["link.remove", async (x) => expectOk(await deleteTaskLink(x.link.id)), (x) => db.taskLink.update({ where: { id: x.link.id }, data: { title: "ajeno" } })],
    ];
    for (const [op, act, touch] of cases) {
      for (const meddle of [null, "otra parte", "la fila"]) {
        const x = await rich();
        await act(x);
        expectOk(await undoChecked(x.f.project.id));
        const redo = await db.undoEntry.findFirstOrThrow({ where: { kind: "REDO", projectId: x.f.project.id } });
        assert.ok((redo.ops as { t: string }[]).some((o) => o.t === op), `${op}: ${JSON.stringify(redo.ops)}`);
        if (meddle === "la fila") await touch(x);
        else if (meddle) await db.task.update({ where: { id: x.task.id }, data: { description: "cambiada por otra persona" } });
        const res = expectOk(await redoChecked(x.f.project.id));
        assert.equal(res.conflict?.message, meddle === "la fila" ? GENERIC_REDO : undefined, `${op} (cambio ajeno: ${meddle ?? "ninguno"})`);
      }
    }
  });

  test("una huella del formato antiguo (sin prefijo) ya no se compara: la entrada se descarta sin aplicar nada, ni confirmando", async () => {
    const OBSOLETE_REDO = /versión anterior de Pizarro: ya no se puede rehacer/;
    const OBSOLETE_UNDO = /versión anterior de Pizarro: ya no se puede deshacer/;
    /** Como la guardaba la versión anterior: un sha256 en hexadecimal, sin prefijo. */
    const makeObsolete = async (id: string) => {
      const e = await db.undoEntry.findUniqueOrThrow({ where: { id } });
      assert.ok(e.fingerprint?.startsWith("v3:"));
      const old = e.fingerprint!.replace(/^v3:/, "");
      assert.match(old, /^[0-9a-f]{64}$/);
      assert.equal(isObsoleteFingerprint(old), true);
      await db.undoEntry.update({ where: { id }, data: { fingerprint: old } });
    };
    const title = async (id: string) => (await db.task.findUniqueOrThrow({ where: { id } })).title;
    assert.equal(isObsoleteFingerprint(null), false);
    assert.equal(isObsoleteFingerprint(await fingerprintOps("p", [])), false);
    assert.equal(isObsoleteFingerprint(`v2:b:${"0".repeat(64)}`), true, "v2");

    // Rehacer (botón y Ctrl+Y, redoChecked): sin cambios de nadie, la entrada antigua no se aplica ni se pregunta.
    const { f, task } = await rich();
    const other = await makeTask(f, { title: "Otra" });
    expectOk(await updateTask(task.id, { title: "Mío" }));
    expectOk(await updateTask(other.id, { title: "Otra mía" }));
    expectOk(await undoChecked(f.project.id));
    expectOk(await undoChecked(f.project.id));
    const before = await title(task.id);
    const redos = await db.undoEntry.findMany({ where: { kind: "REDO", projectId: f.project.id }, orderBy: { createdAt: "desc" } });
    assert.equal(redos.length, 2);
    for (const e of redos) await makeObsolete(e.id);
    const top = (await db.undoEntry.findFirstOrThrow({ where: { kind: "REDO", projectId: f.project.id, taskId: task.id } })).id;
    // Confirmar («Rehacer igualmente») tampoco la aplica.
    expectFail(await redoChecked(f.project.id, null, top), OBSOLETE_REDO);
    assert.equal(await title(task.id), before);
    assert.equal(await db.undoEntry.count({ where: { id: top } }), 0, "se descarta para no bloquear la pila");
    // La otra (también antigua) sigue en la pila sin tocar y falla igual cuando le llega el turno.
    assert.equal(await db.undoEntry.count({ where: { kind: "REDO", projectId: f.project.id } }), 1);
    expectFail(await redoChecked(f.project.id), OBSOLETE_REDO);
    assert.equal(await title(other.id), "Otra");
    assert.equal(await db.undoEntry.count({ where: { kind: "REDO", projectId: f.project.id } }), 0);
    // No ha quedado ninguna entrada contraria (no se aplicó nada que deshacer).
    assert.equal(await db.undoEntry.count({ where: { projectId: f.project.id, fingerprint: { not: null } } }), 0);

    // Deshacer una entrada que dejó un rehacer (lleva huella): igual.
    const x = await rich();
    expectOk(await updateTask(x.task.id, { title: "Mío" }));
    expectOk(await undoChecked(x.f.project.id));
    expectOk(await redoChecked(x.f.project.id));
    const undoEntry = await db.undoEntry.findFirstOrThrow({ where: { kind: "UNDO", projectId: x.f.project.id, fingerprint: { not: null } } });
    await makeObsolete(undoEntry.id);
    expectFail(await undoChecked(x.f.project.id), OBSOLETE_UNDO);
    assert.equal(await title(x.task.id), "Mío");
    assert.equal(await db.undoEntry.count({ where: { id: undoEntry.id } }), 0);

    // Una entrada actual junto a una antigua: la actual se aplica con normalidad y la antigua no se «pone al día».
    const y = await rich();
    const second = await makeTask(y.f, { title: "Segunda" });
    expectOk(await updateTask(second.id, { title: "Segunda mía" }));
    expectOk(await updateTask(y.task.id, { title: "Mío" }));
    expectOk(await undoChecked(y.f.project.id));
    expectOk(await undoChecked(y.f.project.id));
    const oldOne = await db.undoEntry.findFirstOrThrow({ where: { kind: "REDO", projectId: y.f.project.id, taskId: y.task.id } });
    await makeObsolete(oldOne.id);
    // Con la tarea abierta el contexto es esa tarea: se rehace la de «second» (actual).
    assert.equal(expectOk(await redoChecked(y.f.project.id, second.id)).conflict, undefined);
    assert.equal(await title(second.id), "Segunda mía");
    assert.equal(isObsoleteFingerprint((await db.undoEntry.findUniqueOrThrow({ where: { id: oldOne.id } })).fingerprint), true);
    expectFail(await redoChecked(y.f.project.id, y.task.id), OBSOLETE_REDO);
    assert.notEqual(await title(y.task.id), "Mío");
  });
});

describe("columnas: otra persona las cambió después", () => {
  test("nombre, límite y rol: se pregunta antes de pisar su cambio, y al aceptar se aplica", async () => {
    const { me, ana, f } = await team();
    const id = f.columns.doing;
    const steps = [
      { mine: () => renameColumn(id, "Mío"), theirs: () => renameColumn(id, "De Ana") },
      { mine: () => setColumnWipLimit(id, 3), theirs: () => setColumnWipLimit(id, 20) },
      { mine: () => setColumnRole(id, "WAITING"), theirs: () => setColumnRole(id, "ROUTINES") },
    ];
    for (const s of steps) {
      await loginAs(me);
      const before = await db.column.findUniqueOrThrow({ where: { id } });
      expectOk(await s.mine() as never);
      await loginAs(ana);
      expectOk(await s.theirs() as never);
      const theirs = await db.column.findUniqueOrThrow({ where: { id } });
      await loginAs(me);
      const res = expectOk(await undoChecked(f.project.id));
      assert.match(res.conflict?.message ?? "", /Esto ha cambiado después/);
      assert.deepEqual(await db.column.findUniqueOrThrow({ where: { id } }), theirs, "sin confirmar no se toca");
      expectOk(await undoChecked(f.project.id, null, res.conflict!.entryId));
      const after = await db.column.findUniqueOrThrow({ where: { id } });
      assert.deepEqual([after.name, after.wipLimit, after.role], [before.name, before.wipLimit, before.role]);
    }
  });

  test("mis propios cambios seguidos en la misma columna se deshacen y rehacen sin preguntar", async () => {
    const { me, f } = await team();
    await loginAs(me);
    const id = f.columns.doing;
    expectOk(await renameColumn(id, "Uno"));
    expectOk(await setColumnWipLimit(id, 4));
    expectOk(await renameColumn(id, "Dos"));
    for (let i = 0; i < 3; i++) assert.ok(expectOk(await undoChecked(f.project.id)).applied);
    for (let i = 0; i < 3; i++) assert.ok(expectOk(await redoChecked(f.project.id)).applied);
    for (let i = 0; i < 3; i++) assert.ok(expectOk(await undoChecked(f.project.id)).applied);
    assert.equal((await db.column.findUniqueOrThrow({ where: { id } })).wipLimit, null);
  });

  test("columna que creé y otra persona renombró: se pregunta", async () => {
    const { me, ana, f } = await team();
    await loginAs(me);
    const c = expectOk(await createColumn(f.project.id, "Borrador"));
    await loginAs(ana);
    expectOk(await renameColumn(c.id, "De Ana"));
    await loginAs(me);
    assert.ok(expectOk(await undoChecked(f.project.id)).conflict);
    assert.equal(await db.column.count({ where: { id: c.id } }), 1);
  });

  test("web de «Compartir fuera» generada después por otra persona: se avisa de que su enlace se perdería", async () => {
    const { me, ana, f } = await team();
    await loginAs(await makeUser({ role: "ADMIN" }));
    expectOk(await setProjectShareOut(f.project.id, true));
    const id = f.columns.doing;
    await makeTask(f, { columnId: id });
    await loginAs(me);
    expectOk(await setColumnRole(id, "WAITING"));
    expectOk(await setColumnRole(id, "NONE"));
    await loginAs(ana);
    expectOk(await setColumnShareOut(id));
    expectOk(await generateShareWeb(id, {}));
    await loginAs(me);
    const res = expectOk(await undoChecked(f.project.id));
    assert.match(res.conflict?.message ?? "", /enlace de «Compartir fuera» que se generó dejará de funcionar/);
    assert.equal(res.conflict!.danger, true);
    assert.equal((await db.columnShare.findFirstOrThrow({ where: { columnId: id } })).revokedAt, null);
  });
});

describe("deshacer sin perder lo que ha pasado entretanto", () => {
  test("terminar una repetida cuya copia ya terminó otra persona: la copia se queda y la serie no se duplica", async () => {
    const { me, ana, f } = await team();
    const t = await makeTask(f, { title: "Diaria", recurrence: "DAILY", dueDate: new Date("2026-12-20") });
    await loginAs(me);
    expectOk(await moveTask(t.id, f.columns.done, null, null));
    const copy = await db.task.findFirstOrThrow({ where: { recurrenceFromId: t.id } });
    await loginAs(ana);
    expectOk(await moveTask(copy.id, f.columns.done, null, null));
    await loginAs(me);
    const ask = expectOk(await undoChecked(f.project.id));
    const res = expectOk(await undoChecked(f.project.id, null, ask.conflict!.entryId));
    assert.equal(res.applied?.skipped, 1);
    assert.equal((await db.task.findUniqueOrThrow({ where: { id: copy.id } })).columnId, f.columns.done);
    expectOk(await moveTask(t.id, f.columns.done, null, null));
    assert.equal(await db.task.count({ where: { projectId: f.project.id } }), 3, "la original, la copia terminada y la siguiente");
  });

  test("rehacer el borrado de una repetida intermedia (con origen y siguiente) la vuelve a borrar, sola y en bloque", async () => {
    const { me, f } = await team();
    const t = await makeTask(f, { title: "Diaria", recurrence: "DAILY", dueDate: new Date("2026-12-20") });
    const other = await makeTask(f, { title: "Otra" });
    await loginAs(me);
    expectOk(await moveTask(t.id, f.columns.done, null, null));
    const mid = await db.task.findFirstOrThrow({ where: { recurrenceFromId: t.id } });
    expectOk(await moveTask(mid.id, f.columns.done, null, null));
    for (const ids of [[mid.id], [mid.id, other.id]]) {
      expectOk(await deleteTasks(ids));
      assert.equal(expectOk(await undoChecked(f.project.id)).applied?.skipped, 0);
      assert.equal(await db.task.count({ where: { id: { in: ids } } }), ids.length);
      assert.equal(expectOk(await redoChecked(f.project.id)).applied?.skipped, 0);
      assert.equal(await db.task.count({ where: { id: { in: ids } } }), 0);
      expectOk(await undoChecked(f.project.id));
    }
  });

  test("rehacer terminar una repetida que entretanto terminó otra persona no crea una segunda siguiente", async () => {
    const { me, ana, f } = await team();
    const t = await makeTask(f, { title: "Diaria", recurrence: "DAILY", dueDate: new Date("2026-12-20") });
    await loginAs(me);
    expectOk(await moveTask(t.id, f.columns.done, null, null));
    expectOk(await undoChecked(f.project.id));
    assert.equal(await db.task.count({ where: { projectId: f.project.id } }), 1);
    await loginAs(ana);
    expectOk(await moveTask(t.id, f.columns.done, null, null));
    const next = await db.task.findFirstOrThrow({ where: { recurrenceFromId: t.id } });
    await loginAs(me);
    const ask = expectOk(await redoChecked(f.project.id));
    if (ask.conflict) expectOk(await redoChecked(f.project.id, null, ask.conflict.entryId));
    assert.deepEqual((await db.task.findMany({ where: { projectId: f.project.id, id: { not: t.id } }, select: { id: true } })).map((r) => r.id), [next.id]);
  });

  test("columna de origen borrada: la tarea va a la primera y se dice que no se ha podido del todo", async () => {
    const { me, ana, f } = await team();
    const t = await makeTask(f, { columnId: f.columns.doing, title: "Informe" });
    await loginAs(me);
    expectOk(await moveTask(t.id, f.columns.done, null, null));
    await loginAs(ana);
    expectOk(await deleteColumn(f.columns.doing));
    await loginAs(me);
    const res = expectOk(await undoChecked(f.project.id));
    assert.equal(res.applied?.skipped, 1);
    assert.equal((await db.task.findUniqueOrThrow({ where: { id: t.id } })).columnId, f.columns.todo);
  });

  test("«Deshacer» de un aviso o del calendario (undoEntry) pregunta igual que Ctrl+Z", async () => {
    const { me, ana, f } = await team();
    const t = await makeTask(f, { title: "Cita", dueDate: new Date("2026-12-10") });
    await loginAs(me);
    const entry = expectOk(await updateTask(t.id, { dueDate: "2026-12-15" })).undo.id!;
    await loginAs(ana);
    expectOk(await updateTask(t.id, { dueDate: "2026-12-20" }));
    await loginAs(me);
    const due = async () => (await db.task.findUniqueOrThrow({ where: { id: t.id } })).dueDate?.toISOString().slice(0, 10);
    const ask = expectOk(await undoEntry(entry));
    assert.match(ask.conflict?.message ?? "", /^Ana Pruebas cambió esta tarea después/);
    assert.equal(await due(), "2026-12-20", "no se ha tocado nada");
    assert.ok(expectOk(await undoEntry(entry, true)).applied);
    assert.equal(await due(), "2026-12-10");
  });

  test("deshacer mover un entregable en el calendario: si otra persona le puso otra fecha, no se pisa sin preguntar", async () => {
    const { me, ana, f } = await team();
    const d = await db.deliverable.create({ data: { projectId: f.project.id, name: "Entrega", position: 1000, dueDate: new Date("2026-12-10") } });
    const due = async () => (await db.deliverable.findUniqueOrThrow({ where: { id: d.id } })).dueDate!.toISOString().slice(0, 10);
    await loginAs(me);
    expectOk(await moveDeliverable(d.id, "2026-12-15"));
    await loginAs(ana);
    expectOk(await moveDeliverable(d.id, "2026-12-20"));
    await loginAs(me);
    assert.equal(expectOk(await moveDeliverable(d.id, "2026-12-10", "2026-12-15")).changed, true);
    assert.equal(await due(), "2026-12-20");
    assert.equal(expectOk(await moveDeliverable(d.id, "2026-12-10", "2026-12-20")).changed, undefined);
    assert.equal(await due(), "2026-12-10");
    // Sin fecha (se la acababan de quitar) al moverlo: deshacer lo deja otra vez sin ella.
    await db.deliverable.update({ where: { id: d.id }, data: { dueDate: null } });
    assert.equal(expectOk(await moveDeliverable(d.id, "2026-12-22")).from, null);
    assert.deepEqual(expectOk(await moveDeliverable(d.id, null, "2026-12-22")), { from: "2026-12-22" });
    assert.equal((await db.deliverable.findUniqueOrThrow({ where: { id: d.id } })).dueDate, null);
  });

  test("deshacer el rol «Presupuesto» que activó el campo Coste: pregunta si ya hay tareas con coste en cualquier columna", async () => {
    const { me, ana, f } = await team();
    const on = async () => (await db.project.findUniqueOrThrow({ where: { id: f.project.id } })).taskFields.includes("cost");
    const old = await makeTask(f, { title: "Con un coste de antes" });
    await db.task.update({ where: { id: old.id }, data: { cost: 5 } });
    const t = await makeTask(f, { title: "En otra columna" });
    await loginAs(me);
    // Sin que nadie lo haya usado, se apaga sin preguntar: el proyecto queda como estaba.
    expectOk(await setColumnRole(f.columns.done, "BUDGET"));
    assert.equal(await on(), true);
    assert.equal(expectOk(await undoChecked(f.project.id)).conflict, undefined);
    assert.equal(await on(), false);
    expectOk(await setColumnRole(f.columns.done, "BUDGET"));
    await loginAs(ana);
    expectOk(await updateTask(t.id, { cost: 120 }));
    await loginAs(me);
    const ask = expectOk(await undoChecked(f.project.id));
    assert.equal(ask.conflict?.message, "Esto ha cambiado después. El campo Coste se apagará en todo el proyecto, y 1 tarea ya lo usa. ¿Deshacer igualmente?");
    assert.equal(await on(), true, "no se ha tocado nada");
    // Con otra columna de presupuesto el campo no se apaga: no hay nada que preguntar.
    await db.column.update({ where: { id: f.columns.todo }, data: { role: "BUDGET" } });
    assert.equal(expectOk(await undoChecked(f.project.id)).conflict, undefined);
    assert.equal(await on(), true);
  });

  test("deshacer un rol único que ahora tiene otra columna pregunta, dice cuál lo pierde, y rehacer se lo devuelve", async () => {
    const { me, ana, f } = await team();
    const role = async (id: string) => (await db.column.findUniqueOrThrow({ where: { id } })).role;
    await loginAs(me);
    expectOk(await setColumnRole(f.columns.todo, "NEXT_RELEASE"));
    expectOk(await setColumnRole(f.columns.todo, "NONE"));
    await loginAs(ana);
    expectOk(await setColumnRole(f.columns.doing, "NEXT_RELEASE"));
    await loginAs(me);
    const ask = expectOk(await undoChecked(f.project.id));
    assert.match(ask.conflict?.message ?? "", /La columna «En curso» dejará de ser «/);
    assert.equal(await role(f.columns.doing), "NEXT_RELEASE");
    expectOk(await undoChecked(f.project.id, null, ask.conflict!.entryId));
    assert.deepEqual([await role(f.columns.todo), await role(f.columns.doing)], ["NEXT_RELEASE", "NONE"]);
    expectOk(await redoChecked(f.project.id));
    assert.deepEqual([await role(f.columns.todo), await role(f.columns.doing)], ["NONE", "NEXT_RELEASE"]);
  });

  test("deshacer mover una columna pregunta si otra persona las ha vuelto a ordenar; con mis propios cambios no", async () => {
    const { me, ana, f } = await team();
    const order = async () => (await db.column.findMany({ where: { projectId: f.project.id }, orderBy: { position: "asc" } })).map((c) => c.name);
    await loginAs(me);
    expectOk(await placeColumn(f.columns.done, f.columns.todo));
    expectOk(await createColumn(f.project.id, "Mía"));
    assert.equal(expectOk(await undoChecked(f.project.id)).conflict, undefined);
    await loginAs(ana);
    expectOk(await placeColumn(f.columns.doing, f.columns.done));
    const before = await order();
    await loginAs(me);
    const ask = expectOk(await undoChecked(f.project.id));
    assert.equal(ask.conflict?.title, "Ha cambiado después");
    assert.deepEqual(await order(), before);
  });

  test("con la tarea abierta, Ctrl+Z no se salta un cambio en bloque posterior de esa tarea", async () => {
    const { me, f } = await team();
    const [t, other] = [await makeTask(f, { title: "Una" }), await makeTask(f, { title: "Otra", position: 2000 })];
    await loginAs(me);
    expectOk(await updateTask(t.id, { title: "Una (editada)" }));
    expectOk(await moveTasks([t.id, other.id], f.columns.done));
    expectFail(await undoChecked(f.project.id, t.id), /fue a varias a la vez .*deshazlo desde el tablero/);
    expectOk(await undoChecked(f.project.id));
    assert.ok(expectOk(await undoChecked(f.project.id, t.id)).applied, "deshecho el bloque, lo de la tarea");
    assert.equal((await db.task.findUniqueOrThrow({ where: { id: t.id } })).title, "Una");
  });

  test("lo que no vuelve se dice: responsable sin acceso, tipo o entregable borrados y columna con tarjetas", async () => {
    const { me, ana, f } = await team();
    const carla = await makeUser({ name: "Carla" });
    await db.projectMember.create({ data: { projectId: f.project.id, userId: carla.id } });
    const t = await makeTask(f, { title: "Quién" });
    await db.task.update({ where: { id: t.id }, data: { assigneeId: carla.id } });
    await loginAs(me);
    expectOk(await updateTask(t.id, { assigneeId: ana.id }));
    await db.projectMember.deleteMany({ where: { userId: carla.id } });
    const gone = expectOk(await undoChecked(f.project.id)).applied!;
    assert.equal(gone.skipped, 1);
    assert.match(gone.note ?? "", /^sin el responsable de antes/);

    const [d1, d2] = await Promise.all(["E1", "E2"].map((name) => db.deliverable.create({ data: { projectId: f.project.id, name, position: 1000, dueDate: new Date("2026-12-10") } })));
    await db.task.update({ where: { id: t.id }, data: { deliverableId: d1!.id } });
    expectOk(await updateTask(t.id, { deliverableId: d2!.id }));
    await db.deliverable.delete({ where: { id: d1!.id } });
    assert.equal(expectOk(await undoChecked(f.project.id)).applied!.skipped, 1);

    const col = expectOk(await createColumn(f.project.id, "Nueva"));
    await db.task.update({ where: { id: t.id }, data: { columnId: col.id } });
    expectFail(await undoChecked(f.project.id), /No se ha podido deshacer: la columna se queda: ya tiene tarjetas\./);
    assert.equal(await db.column.count({ where: { id: col.id } }), 1);
  });

  test("un tipo general desactivado entretanto en el proyecto no vuelve: las tareas quedan con uno que el proyecto tiene", async () => {
    const { me, f } = await team();
    const general = await db.taskKind.create({ data: { name: `General ${f.project.id}`, color: "#123456", position: 1 } });
    const other = await db.taskKind.create({ data: { name: "Propio", color: "#654321", position: 2, projectId: f.project.id } });
    const tasks = await Promise.all([1, 2, 3, 4].map((n) => makeTask(f, { title: `T${n}` })));
    await db.task.updateMany({ where: { projectId: f.project.id }, data: { kindId: general.id } });
    await loginAs(me);
    const kindOf = async (id: string) => (await db.task.findUniqueOrThrow({ where: { id } })).kindId;
    const has = async (id: string) => (await db.taskKind.count({ where: { id: await kindOf(id), OR: [{ projectId: f.project.id }, { projectId: null, hiddenIn: { none: { projectId: f.project.id } } }] } })) === 1;
    // Cambiar el tipo (de una y de varias) y deshacerlo con el de antes ya desactivado.
    expectOk(await updateTask(tasks[0]!.id, { kindId: other.id }));
    expectOk(await deleteTasks([tasks[1]!.id]));
    expectOk(await deleteTasks([tasks[2]!.id, tasks[3]!.id]));
    expectOk(await setGeneralKindEnabled(f.project.id, general.id, false, other.id));
    expectOk(await undoChecked(f.project.id));
    expectOk(await undoChecked(f.project.id));
    for (const t of tasks.slice(1)) assert.ok(await has(t.id), t.title);
    expectFail(await undoChecked(f.project.id), /No se ha podido deshacer/);
    assert.equal(await kindOf(tasks[0]!.id), other.id);
  });

  test("si no se sabe quién cambió (p. ej. fui yo desde Ajustes), no se le echa la culpa a otra persona", async () => {
    const { me, f } = await team();
    const label = await db.label.create({ data: { projectId: f.project.id, name: "Urgente", color: "#ef4444" } });
    const t = await makeTask(f, { title: "Etiquetada" });
    await db.taskLabel.create({ data: { taskId: t.id, labelId: label.id } });
    await loginAs(me);
    expectOk(await updateTask(t.id, { title: "Etiquetada 2" }));
    expectOk(await undoChecked(f.project.id));
    expectOk(await deleteLabel(label.id));
    const ask = expectOk(await redoChecked(f.project.id));
    assert.doesNotMatch(`${ask.conflict?.title} ${ask.conflict?.message}`, /[Oo]tra(s)? persona/);
  });
});
