// Cambios de miembros, visibilidad, rol y responsable a la vez: se decide con lo que hay al escribir (lockProjectFor y
// lockAssignable), no con lo leído al empezar. Nadie que ya no usa el proyecto se queda con una tarjeta.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { db, expectOk, makeProject, makeTask, makeUser } from "./helpers";
import { as, columnOrder, membership, race, row } from "./races";
import { addProjectMember, deleteProject, removeProjectMember, setProjectVisibility } from "../../src/actions/projects";
import { approveAccessRequest, requestProjectAccess } from "../../src/actions/access-requests";
import { createPersonColumns, setColumnAssignee, setColumnRole } from "../../src/actions/columns";
import { deployRelease } from "../../src/actions/releases";
import { duplicateTask, getTaskDetail, moveTask, restoreTaskSnapshot, updateTask } from "../../src/actions/tasks";
import { undoLast } from "../../src/actions/undo";
import { deleteUser, updateUser } from "../../src/actions/users";

const give = (id: string, assigneeId: string) => db.task.update({ where: { id }, data: { assigneeId } });
const owner = async (id: string) => (await db.task.findUniqueOrThrow({ where: { id } })).assigneeId;
const project = (id: string) => db.project.findUnique({ where: { id }, include: { members: true } });

async function team() {
  const admin = await makeUser({ role: "ADMIN" });
  const ana = await makeUser();
  const xoan = await makeUser({ name: "Xoan" });
  const f = await makeProject({ members: [ana, xoan] });
  const remove = () => as(admin, () => removeProjectMember(f.project.id, xoan.id));
  return { admin, ana, xoan, f, remove };
}

describe("miembros y visibilidad a la vez", () => {
  test("hacerlo privado y quitar a quien lo hace: nunca queda un privado sin miembros", async () => {
    const ana = await makeUser({ role: "ADMIN" });
    const beto = await makeUser({ role: "ADMIN" });
    const f = await makeProject({ members: [ana] });
    await race(row("Project", f.project.id), () => as(ana, () => setProjectVisibility(f.project.id, "PRIVATE")), () => as(beto, () => removeProjectMember(f.project.id, ana.id)));
    const p = await project(f.project.id);
    assert.ok(!p!.isPrivate || p!.members.length > 0);
  });

  test("borrar una cuenta mientras la otra persona sale del privado: tampoco", async () => {
    const admin = await makeUser({ role: "ADMIN" });
    const [ana, beto] = [await makeUser(), await makeUser()];
    const f = await makeProject({ visibility: "PRIVATE", owner: ana, members: [ana, beto] });
    await race(row("Project", f.project.id), () => as(admin, () => deleteUser(ana.id)), () => as(beto, () => removeProjectMember(f.project.id, beto.id)));
    const p = await project(f.project.id);
    assert.ok(!p?.isPrivate || p.members.length > 0);
  });

  test("borrar una cuenta mientras añade a alguien a su privado: se cuenta con quien está", async () => {
    const admin = await makeUser({ role: "ADMIN" });
    const [ana, caro] = [await makeUser(), await makeUser()];
    const f = await makeProject({ visibility: "PRIVATE", owner: ana, members: [ana] });
    const [, added] = await race(row("Project", f.project.id), () => as(admin, () => deleteUser(ana.id)), () => as(ana, () => addProjectMember(f.project.id, caro.id)));
    const p = await project(f.project.id);
    assert.ok(!added.ok || p!.isPrivate);
  });

  test("añadir a alguien mientras el proyecto pasa a privado: vale el permiso de ahora", async () => {
    const ana = await makeUser({ role: "ADMIN" });
    const beto = await makeUser({ role: "ADMIN" });
    const m = await makeUser();
    const f = await makeProject({ members: [ana] });
    const [priv, added] = await race(row("Project", f.project.id), () => as(ana, () => setProjectVisibility(f.project.id, "PRIVATE")), () => as(beto, () => addProjectMember(f.project.id, m.id)));
    assert.ok(priv.ok);
    assert.equal(added.ok, false);
    assert.deepEqual((await project(f.project.id))!.members.map((x) => x.userId), [ana.id]);
  });

  test("aprobar una petición a la vez que se cambia quién está: vale el permiso de ahora", async () => {
    const { ana, xoan, f, remove } = await team();
    const z = await makeUser();
    const request = await db.projectAccessRequest.create({ data: { projectId: f.project.id, userId: z.id } });
    const [removed, approved] = await race(row("Project", f.project.id), remove, () => as(xoan, () => approveAccessRequest(request.id)));
    assert.ok(removed.ok);
    assert.equal(approved.ok, false);
    assert.deepEqual((await project(f.project.id))!.members.map((x) => x.userId), [ana.id]);
  });

  test("pedir acceso mientras lo añaden: no queda una petición pendiente", async () => {
    const { admin, f } = await team();
    const z = await makeUser();
    await race(row("Project", f.project.id), () => as(admin, () => addProjectMember(f.project.id, z.id)), () => as(z, () => requestProjectAccess(f.project.id)));
    assert.equal(await db.projectAccessRequest.count({ where: { projectId: f.project.id, userId: z.id } }), 0);
  });
});

describe("quitar el acceso mientras otra persona cambia esas tarjetas", () => {
  const setup = async () => {
    const [admin, member, leaving] = [await makeUser({ role: "ADMIN" }), await makeUser(), await makeUser()];
    const f = await makeProject({ members: [admin, member, leaving] });
    await db.adminProjectPick.createMany({ data: [{ userId: admin.id, projectId: f.project.id }], skipDuplicates: true });
    const task = await makeTask(f, { columnId: f.columns.doing });
    await db.task.update({ where: { id: task.id }, data: { assigneeId: leaving.id } });
    return { f, admin, member, leaving, task };
  };

  test("quitar a una persona mientras otra despliega una release con su tarjeta: salen las dos", async () => {
    const { f, admin, member, leaving, task } = await setup();
    await db.column.update({ where: { id: f.columns.done }, data: { role: "IN_PRODUCTION" } });
    const deploy = () => deployRelease({ projectId: f.project.id, title: "R", content: "x", taskIds: [task.id], destination: "IN_PRODUCTION" });
    const [released, removed] = await race(columnOrder(f.columns.done), () => as(member, deploy), () => as(admin, () => removeProjectMember(f.project.id, leaving.id)));
    expectOk(released);
    expectOk(removed);
    assert.equal((await db.task.findUniqueOrThrow({ where: { id: task.id } })).assigneeId, null);
  });

  test("quitar a una persona, o hacerlo privado, mientras otra cambia el rol de la columna: salen las dos", async () => {
    for (const how of ["quitar", "privado"] as const) {
      const { f, admin, member, leaving, task } = await setup();
      const first = await makeTask(f, { columnId: f.columns.doing });
      const [lo, hi] = [task.id, first.id].sort();
      // La que espera es la primera de la columna; la de la persona, la última.
      await db.task.update({ where: { id: lo! }, data: { assigneeId: null } });
      await db.task.update({ where: { id: hi! }, data: { assigneeId: leaving.id } });
      if (how === "privado") await db.projectMember.deleteMany({ where: { projectId: f.project.id, userId: leaving.id } });
      const [role, out] = await race(row("Task", lo!), () => as(member, () => setColumnRole(f.columns.doing, "WAITING")), () => as(admin, () => (how === "quitar" ? removeProjectMember(f.project.id, leaving.id) : setProjectVisibility(f.project.id, "PRIVATE"))));
      expectOk(role);
      expectOk(out);
      assert.equal((await db.task.findUniqueOrThrow({ where: { id: hi! } })).assigneeId, null, how);
    }
  });

  test("borrar el proyecto mientras otra despliega: ninguna de las dos da un error de choque", async () => {
    const { f, admin, member, task } = await setup();
    await db.column.update({ where: { id: f.columns.done }, data: { role: "IN_PRODUCTION" } });
    const deploy = () => deployRelease({ projectId: f.project.id, title: "R", content: "x", taskIds: [task.id], destination: "IN_PRODUCTION" });
    const [released, deleted] = await race(columnOrder(f.columns.done), () => as(member, deploy), () => as(admin, () => deleteProject(f.project.id, f.project.name)));
    expectOk(released);
    expectOk(deleted);
    assert.equal(await db.project.count({ where: { id: f.project.id } }), 0);
  });
});

describe("asignar a quien acaba de perder el acceso", () => {
  test("duplicar: la copia nace sin asignar", async () => {
    const { ana, xoan, f, remove } = await team();
    const t = await makeTask(f);
    await give(t.id, xoan.id);
    const [, copy] = await race(row("Project", f.project.id), remove, () => as(ana, () => duplicateTask(t.id)));
    assert.equal(await owner(expectOk(copy).id), null);
  });

  test("«Asignación a persona»: no se le dan las tarjetas de la columna", async () => {
    const { ana, xoan, f, remove } = await team();
    const t = await makeTask(f);
    await race(row("Project", f.project.id), remove, () => as(ana, () => setColumnAssignee(f.columns.todo, { assigneeId: xoan.id, dueDays: null })));
    assert.equal(await owner(t.id), null);
  });

  test("«Organizar por personas»: no se le crea columna", async () => {
    const { ana, xoan, f, remove } = await team();
    await race(membership(f.project.id, xoan.id), remove, () => as(ana, () => createPersonColumns(f.project.id)));
    assert.equal(await db.column.count({ where: { projectId: f.project.id, assigneeId: xoan.id } }), 0);
  });

  test("deshacer y «Cancelar»: no se le devuelve la tarjeta", async () => {
    const { ana, xoan, f, remove } = await team();
    const [t, u] = [await makeTask(f), await makeTask(f)];
    await give(t.id, xoan.id);
    await give(u.id, xoan.id);
    const detail = expectOk(await as(ana, () => getTaskDetail(u.id)));
    const before = await db.task.findUniqueOrThrow({ where: { id: u.id } });
    await new Promise((r) => setTimeout(r, 5));
    expectOk(await as(ana, () => updateTask(u.id, { assigneeId: ana.id })));
    expectOk(await as(ana, () => updateTask(t.id, { assigneeId: ana.id })));
    await race(row("Project", f.project.id), remove, () => as(ana, () => undoLast(f.project.id)));
    assert.notEqual(await owner(t.id), xoan.id);
    // La persona vuelve, y se le quita otra vez mientras se cancela.
    await db.projectMember.create({ data: { projectId: f.project.id, userId: xoan.id } });
    const snapshot = {
      title: before.title, kindId: before.kindId, color: before.color, linkUrl: before.linkUrl, assigneeId: xoan.id, labelIds: [], dueDate: null, deliverableId: null,
      evergreen: false, recurrence: "NONE", recurrenceDay: null, columnId: before.columnId, position: before.position, openedAt: detail.loadedAt,
    } as unknown as Parameters<typeof restoreTaskSnapshot>[1];
    await race(row("Project", f.project.id), remove, () => as(ana, () => restoreTaskSnapshot(u.id, snapshot, null)));
    assert.notEqual(await owner(u.id), xoan.id);
  });

  test("la siguiente de una serie nace sin asignar", async () => {
    const { ana, xoan, f, remove } = await team();
    const t = await makeTask(f, { recurrence: "DAILY" });
    await give(t.id, xoan.id);
    const [moved] = await race(columnOrder(f.columns.todo), () => as(ana, () => moveTask(t.id, f.columns.done, null, null)), remove);
    expectOk(moved);
    const next = await db.task.findFirstOrThrow({ where: { recurrenceFromId: t.id } });
    assert.equal(next.assigneeId, null);
  });

  test("quitar el rol de administrador mientras se le asigna una tarjeta", async () => {
    const { admin, ana, f } = await team();
    const beto = await makeUser({ role: "ADMIN" });
    const [other, t] = [await makeTask(f), await makeTask(f)];
    await give(other.id, beto.id);
    const expected = { name: beto.name, email: beto.email, role: beto.role, active: beto.active };
    const [demoted] = await race(
      row("User", beto.id),
      () => as(admin, () => updateUser(beto.id, { ...expected, role: "MEMBER", expected })),
      () => as(ana, () => updateTask(t.id, { assigneeId: beto.id })),
    );
    assert.ok(demoted.ok);
    assert.equal(await owner(other.id), null);
    assert.equal(await owner(t.id), null);
  });
});
