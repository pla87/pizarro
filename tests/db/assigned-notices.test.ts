// Aviso «te han asignado»: espera unos segundos y dice quién tiene la tarea entonces, así una asignación por error que se
// corrige no avisa a nadie; deshacerla después lo retira si no se ha leído.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { assignedDone, db, expectOk, loginAs, makeProject, makeTask, makeUser } from "./helpers";
import { setColumnAssignee } from "../../src/actions/columns";
import { archiveTask, createTask, createTasks, deleteTask, moveTask, updateTask } from "../../src/actions/tasks";
import { redoChecked, undoLast } from "../../src/actions/undo";
import { ASSIGN_NOTICE_DELAY_MS, deliverAssignedNotices } from "../../src/lib/assigned-notices";
import { notifyTask } from "../../src/lib/notify";
import { publishUnread, subscribeUnread } from "../../src/lib/realtime";

const later = (ms: number) => new Date(Date.now() + ms);
const pending = (projectId: string) => db.pendingAssignedNotice.count({ where: { task: { projectId } } });
const noticesOf = (projectId: string) =>
  db.notification.findMany({ where: { type: "ASSIGNED", task: { projectId } }, orderBy: { createdAt: "asc" }, select: { id: true, userId: true, actorId: true, taskId: true, excerpt: true, readAt: true } });

async function setup() {
  await db.pendingAssignedNotice.deleteMany(); // restos de otros ficheros: deliverAssignedNotices reparte los de todas las tareas
  const [me, ana, luis] = [await makeUser(), await makeUser(), await makeUser()];
  const f = await makeProject({ members: [me, ana, luis] });
  const task = await makeTask(f, { title: "Pedir presupuesto" });
  await loginAs(me);
  return { me, ana, luis, f, task };
}

describe("el aviso de asignación espera unos segundos", () => {
  test("no hay aviso hasta que pasan; entonces, uno, y la espera se borra", async () => {
    const { me, ana, f, task } = await setup();
    expectOk(await updateTask(task.id, { assigneeId: ana.id }));
    assert.equal(ASSIGN_NOTICE_DELAY_MS, 20_000);
    assert.equal(await deliverAssignedNotices(later(ASSIGN_NOTICE_DELAY_MS - 5_000)), 0);
    assert.deepEqual(await noticesOf(f.project.id), []);
    assert.equal(await deliverAssignedNotices(later(ASSIGN_NOTICE_DELAY_MS + 1_000)), 1);
    const [n, ...rest] = await noticesOf(f.project.id);
    assert.equal(rest.length, 0);
    assert.deepEqual([n!.userId, n!.actorId, n!.taskId, n!.excerpt], [ana.id, me.id, task.id, "Pedir presupuesto"]);
    assert.equal(await pending(f.project.id), 0);
    assert.equal(await deliverAssignedNotices(later(2 * ASSIGN_NOTICE_DELAY_MS)), 0);
  });

  test("a la persona equivocada, corregida enseguida: solo se entera la buena", async () => {
    const { ana, luis, f, task } = await setup();
    expectOk(await updateTask(task.id, { assigneeId: ana.id }));
    expectOk(await updateTask(task.id, { assigneeId: luis.id }));
    await assignedDone();
    assert.deepEqual((await noticesOf(f.project.id)).map((n) => n.userId), [luis.id]);
  });

  test("deshacer o quitar a la persona antes de que pasen: no se entera nadie", async () => {
    const { ana, f, task } = await setup();
    expectOk(await updateTask(task.id, { assigneeId: ana.id }));
    expectOk(await undoLast(f.project.id));
    await assignedDone();
    expectOk(await updateTask(task.id, { assigneeId: ana.id }));
    expectOk(await updateTask(task.id, { assigneeId: null }));
    await assignedDone();
    assert.deepEqual(await noticesOf(f.project.id), []);
    assert.equal(await pending(f.project.id), 0);
  });

  test("quien ya la tenía no recibe aviso si vuelve a ella enseguida, ni quien se la pone a sí mismo", async () => {
    const { me, ana, luis, f, task } = await setup();
    await db.task.update({ where: { id: task.id }, data: { assigneeId: ana.id } });
    for (const who of [luis.id, null, me.id]) {
      expectOk(await updateTask(task.id, { assigneeId: who }));
      expectOk(await updateTask(task.id, { assigneeId: ana.id }));
      await assignedDone();
    }
    expectOk(await updateTask(task.id, { assigneeId: me.id }));
    await assignedDone();
    assert.deepEqual(await noticesOf(f.project.id), []);
  });

  test("archivada o borrada mientras espera: sin aviso", async () => {
    const { ana, f, task } = await setup();
    const other = await makeTask(f, { title: "Otra" });
    expectOk(await updateTask(task.id, { assigneeId: ana.id }));
    expectOk(await archiveTask(task.id));
    expectOk(await updateTask(other.id, { assigneeId: ana.id }));
    expectOk(await archiveTask(other.id));
    expectOk(await deleteTask(other.id));
    await assignedDone();
    assert.deepEqual(await noticesOf(f.project.id), []);
  });

  test("un lote: un aviso por acción, sin contar las que ya no son de esa persona", async () => {
    const { ana, luis, f } = await setup();
    const made = expectOk(await createTasks({ projectId: f.project.id, columnId: f.columns.todo, assigneeId: ana.id, tasks: ["a", "b", "c"].map((title) => ({ title, kindId: f.kindId })) }));
    expectOk(await updateTask(made[0]!.id, { assigneeId: luis.id }));
    await assignedDone();
    const got = await noticesOf(f.project.id);
    assert.deepEqual(got.map((n) => [n.userId, n.taskId]).sort(), [[ana.id, made[1]!.id], [luis.id, made[0]!.id]].sort());
    assert.match(got.find((n) => n.userId === ana.id)!.excerpt, /2/);
  });

  test("dos pasadas a la vez no avisan dos veces, y si falla el envío queda para reintentarlo", async () => {
    const { ana, f, task } = await setup();
    expectOk(await updateTask(task.id, { assigneeId: ana.id }));
    const now = later(ASSIGN_NOTICE_DELAY_MS + 1_000);
    assert.equal(await deliverAssignedNotices(now, () => Promise.reject(new Error("sin red"))), 0);
    assert.equal(await pending(f.project.id), 1);
    const retry = new Date(now.getTime() + 11 * 60_000);
    const sent = await Promise.all([deliverAssignedNotices(retry), deliverAssignedNotices(retry), deliverAssignedNotices(retry)]);
    assert.equal(sent.reduce((a, b) => a + b), 1);
    assert.equal((await noticesOf(f.project.id)).length, 1);
  });

  test("si falla el aviso de una persona del lote, las demás lo reciben, y al reintentarlo solo le llega a quien faltaba", async () => {
    const { me, ana, luis, f, task } = await setup();
    const third = await makeUser();
    await db.projectMember.create({ data: { projectId: f.project.id, userId: third.id } });
    for (const [i, who] of [ana, luis, third].entries()) {
      const t = i ? await makeTask(f, { title: `Tarea ${i}` }) : task;
      await db.task.update({ where: { id: t.id }, data: { assigneeId: who.id } });
      await db.pendingAssignedNotice.create({ data: { taskId: t.id, batchId: "a-medias", position: i, actorId: me.id, sendAfter: later(-1000) } });
    }
    const failing = (o: Parameters<typeof notifyTask>[0]) => (o.recipientIds[0] === luis.id ? Promise.reject(new Error("corte")) : notifyTask(o));
    assert.equal(await deliverAssignedNotices(new Date(), failing), 2);
    assert.deepEqual((await noticesOf(f.project.id)).map((n) => n.userId).sort(), [ana.id, third.id].sort());
    assert.equal(await pending(f.project.id), 1);
    assert.equal(await deliverAssignedNotices(later(11 * 60_000)), 1);
    assert.deepEqual((await noticesOf(f.project.id)).map((n) => n.userId).sort(), [ana.id, luis.id, third.id].sort());
    assert.equal(await pending(f.project.id), 0);
  });

  test("si se corta con el aviso ya en la campana, el reintento no crea otro", async () => {
    const { me, ana, f, task } = await setup();
    await db.task.update({ where: { id: task.id }, data: { assigneeId: ana.id } });
    await db.pendingAssignedNotice.create({ data: { taskId: task.id, batchId: "cortado", actorId: me.id, sendAfter: later(-1000) } });
    await deliverAssignedNotices(new Date(), async (o) => { await notifyTask(o); throw new Error("corte"); });
    assert.equal(await pending(f.project.id), 1);
    assert.equal(await deliverAssignedNotices(later(11 * 60_000)), 0);
    assert.equal((await noticesOf(f.project.id)).length, 1);
    assert.equal(await pending(f.project.id), 0);
  });

  test("lo que un reinicio dejó a medias sale con la primera pasada; lo que lleva un día fallando, no", async () => {
    const { me, ana, f, task } = await setup();
    await db.task.update({ where: { id: task.id }, data: { assigneeId: ana.id } });
    const old = later(-3 * 60 * 60_000);
    await db.pendingAssignedNotice.create({ data: { taskId: task.id, batchId: "antes", actorId: me.id, sendAfter: old, createdAt: old } });
    assert.equal(await deliverAssignedNotices(), 1);
    const day = later(-25 * 60 * 60_000);
    await db.pendingAssignedNotice.create({ data: { taskId: task.id, batchId: "imposible", actorId: me.id, sendAfter: old, claimedAt: day, createdAt: day } });
    assert.equal(await deliverAssignedNotices(), 0);
    assert.equal(await pending(f.project.id), 0);
  });

  test("lo hecho desde «Compartir fuera» conserva el tope de su enlace", async () => {
    const { ana, task } = await setup();
    await db.task.update({ where: { id: task.id }, data: { assigneeId: ana.id } });
    await db.pendingAssignedNotice.create({ data: { taskId: task.id, batchId: "fuera", bucketKey: "share:x", bucketLimit: 7, sendAfter: later(-1) } });
    const seen: unknown[] = [];
    await deliverAssignedNotices(new Date(), (o) => { seen.push(o.bucket, o.actorId); return notifyTask(o); });
    assert.deepEqual(seen, [{ key: "share:x", limit: 7 }, null]);
  });
});

describe("deshacer una asignación ya avisada", () => {
  test("retira el aviso sin leer, y rehacer avisa otra vez", async () => {
    const { ana, f, task } = await setup();
    expectOk(await updateTask(task.id, { assigneeId: ana.id }));
    await assignedDone();
    assert.equal((await noticesOf(f.project.id)).length, 1);
    expectOk(await undoLast(f.project.id));
    assert.deepEqual(await noticesOf(f.project.id), []);
    await assignedDone();
    assert.deepEqual(await noticesOf(f.project.id), []);
    expectOk(await redoChecked(f.project.id));
    assert.deepEqual(await noticesOf(f.project.id), [], "también con su espera");
    await assignedDone();
    assert.deepEqual((await noticesOf(f.project.id)).map((n) => n.userId), [ana.id]);
  });

  test("el que ya ha leído se queda, y los de otra asignación también", async () => {
    const { me, ana, luis, f, task } = await setup();
    const before = await db.notification.create({ data: { userId: ana.id, actorId: me.id, taskId: task.id, type: "ASSIGNED", excerpt: "de la semana pasada", createdAt: later(-7 * 86_400_000) } });
    const byLuis = await db.notification.create({ data: { userId: ana.id, actorId: luis.id, taskId: task.id, type: "ASSIGNED", excerpt: "de Luis", createdAt: later(60_000) } });
    expectOk(await updateTask(task.id, { assigneeId: ana.id }));
    await assignedDone();
    await db.notification.updateMany({ where: { actorId: me.id, userId: ana.id, id: { not: before.id } }, data: { readAt: new Date() } });
    expectOk(await undoLast(f.project.id));
    const left = await noticesOf(f.project.id);
    assert.equal(left.length, 3);
    assert.ok(left.some((n) => n.id === before.id) && left.some((n) => n.id === byLuis.id) && left.some((n) => n.readAt));
  });

  test("deshacer que se le quitara a alguien no le avisa de lo que ya tenía", async () => {
    const { ana, f, task } = await setup();
    await db.task.update({ where: { id: task.id }, data: { assigneeId: ana.id } });
    expectOk(await updateTask(task.id, { assigneeId: null }));
    await assignedDone();
    expectOk(await undoLast(f.project.id));
    await assignedDone();
    assert.equal((await db.task.findUniqueOrThrow({ where: { id: task.id } })).assigneeId, ana.id);
    assert.deepEqual(await noticesOf(f.project.id), []);
  });

  test("mover a una columna que asigna y deshacerlo: también se retira", async () => {
    const { ana, f, task } = await setup();
    expectOk(await setColumnAssignee(f.columns.doing, { assigneeId: ana.id, dueDays: null }));
    expectOk(await moveTask(task.id, f.columns.doing, null, null));
    await assignedDone();
    assert.equal((await noticesOf(f.project.id)).length, 1);
    expectOk(await undoLast(f.project.id));
    assert.deepEqual(await noticesOf(f.project.id), []);
  });

  test("crear asignada, deshacer y rehacer dentro de la espera: el aviso sale una vez", async () => {
    const { ana, f } = await setup();
    const made = expectOk(await createTask({ projectId: f.project.id, columnId: f.columns.todo, title: "Nueva", kindId: f.kindId, assigneeId: ana.id }));
    expectOk(await undoLast(f.project.id));
    expectOk(await redoChecked(f.project.id));
    await assignedDone();
    assert.deepEqual((await noticesOf(f.project.id)).map((n) => [n.userId, n.taskId]), [[ana.id, made.id]]);
  });

  test("el contador de sin leer de la persona se pone al día al llegar y al retirarse", async () => {
    const { ana, luis, f, task } = await setup();
    let pings = 0;
    const stop = subscribeUnread(ana.id, () => pings++);
    expectOk(await updateTask(task.id, { assigneeId: ana.id }));
    assert.equal(pings, 0);
    await assignedDone();
    assert.equal(pings, 1);
    expectOk(await undoLast(f.project.id));
    assert.equal(pings, 2);
    publishUnread([luis.id]);
    stop();
    publishUnread([ana.id]);
    assert.equal(pings, 2);
  });
});
