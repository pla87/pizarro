// Formularios abiertos hace rato y cambios a la vez: guardar solo aplica lo que se ha tocado, y lo que otra persona ha
// cambiado entretanto (otro campo, un acceso, un tipo) se respeta.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { db, expectFail, expectOk, loginAs, makeKind, makeProject, makeTask, makeUser, NOT_FOUND, waitForLockWaiter } from "./helpers";
import { updateEmailPrefs } from "../../src/actions/collab-prefs";
import { setColumnRole } from "../../src/actions/columns";
import { deleteKind, updateKind } from "../../src/actions/kinds";
import { saveLicense, setPersonalUseDeclared } from "../../src/actions/license";
import { updateReleaseTemplate } from "../../src/actions/profile";
import { setGeneralKindEnabled } from "../../src/actions/project-kinds";
import { updateProjectReleaseTemplate } from "../../src/actions/project-release-templates";
import { addProjectMember, createLabel, deleteProject, removeProjectMember, setMyProjectPicks, setProjectVisibility, setTaskFields, updateDeliverable, updateProject } from "../../src/actions/projects";
import { saveInstallationSettings } from "../../src/actions/settings";
import { createTask, updateTask } from "../../src/actions/tasks";
import { createUser, forcePasswordChange, updateUser } from "../../src/actions/users";
import { PALETTE } from "../../src/lib/constants";
import { appStateVersion } from "../../src/lib/edit-conflict";
import { EDIT_CONFLICT_CODE, seenFields } from "../../src/lib/edit-conflict-core";
import { licenseVersion } from "../../src/lib/license-core";
import { getLicense, getPersonalUse } from "../../src/lib/license-registry";
import { textHash } from "../../src/lib/text-version";

const uniq = () => Math.random().toString(36).slice(2, 9);

describe("guardar solo lo que se ha tocado", () => {
  test("proyecto, tipo, entregable y plantillas: un campo no arrastra los demás", async () => {
    const admin = await makeUser({ role: "ADMIN" });
    const f = await makeProject();
    await loginAs(admin);
    const pid = f.project.id;
    expectOk(await updateProject(pid, { name: "Nombre de otra persona" }));
    expectOk(await updateProject(pid, { description: "Descripción mía" }));
    const p = await db.project.findUniqueOrThrow({ where: { id: pid } });
    assert.deepEqual([p.name, p.description], ["Nombre de otra persona", "Descripción mía"]);

    await db.taskKind.update({ where: { id: f.kindId }, data: { descriptionTemplate: "Guion", subtaskTemplate: ["Uno", "Dos"], titleTemplate: "X: " } });
    expectOk(await updateKind(f.kindId, { color: "#112233" }));
    const k = await db.taskKind.findUniqueOrThrow({ where: { id: f.kindId } });
    assert.deepEqual([k.color, k.descriptionTemplate, k.subtaskTemplate, k.titleTemplate], ["#112233", "Guion", ["Uno", "Dos"], "X: "]);
    expectOk(await updateKind(f.kindId, { descriptionTemplate: "", subtaskTemplate: [] }));
    const k2 = await db.taskKind.findUniqueOrThrow({ where: { id: f.kindId } });
    assert.deepEqual([k2.descriptionTemplate, k2.subtaskTemplate], ["", []], "vaciar sí se guarda");

    const d = await db.deliverable.create({ data: { projectId: pid, name: "Beta", position: 1, dueDate: new Date("2027-03-20") } });
    const saved = expectOk(await updateDeliverable(d.id, { description: "Notas" }));
    assert.deepEqual([saved.name, saved.description, saved.dueDate], ["Beta", "Notas", "2027-03-20"]);
    assert.equal(expectOk(await updateDeliverable(d.id, { dueDate: null })).dueDate, null, "quitar la fecha sí se guarda");

    const shared = await db.projectReleaseTemplate.create({ data: { projectId: pid, kind: "HEADER", name: "A", content: "de otra persona", position: 1 } });
    expectOk(await updateProjectReleaseTemplate(shared.id, { name: "B" }));
    assert.equal((await db.projectReleaseTemplate.findUniqueOrThrow({ where: { id: shared.id } })).content, "de otra persona");
    const own = await db.releaseTemplate.create({ data: { userId: admin.id, kind: "HEADER", name: "A", content: "la de la otra ventana", position: 1 } });
    expectOk(await updateReleaseTemplate(own.id, { name: "B" }));
    assert.equal((await db.releaseTemplate.findUniqueOrThrow({ where: { id: own.id } })).content, "la de la otra ventana");
  });

  test("tipo, entregable, plantillas y licencia: si otra persona ha cambiado el mismo campo, no se pisa y se avisa", async () => {
    const admin = await makeUser({ role: "ADMIN" });
    const f = await makeProject();
    await loginAs(admin);
    const conflict = /Otra persona ha cambiado esto mientras lo editabas/;
    /** Con el formulario abierto en `before`, otra persona guarda `theirs` y después se guarda `mine`. */
    const clash = async <T extends object>(name: string, save: (sent: Partial<T>, seen?: Record<string, string>) => Promise<{ ok: boolean }>, before: T, theirs: Partial<T>, mine: Partial<T>, other: Partial<T>, read: () => Promise<Partial<T>>) => {
      expectOk((await save(theirs, seenFields(theirs, before))) as never);
      const res = (await save(mine, seenFields(mine, before))) as { ok: false; error: string; code?: string };
      expectFail(res as never, conflict);
      assert.equal(res.code, EDIT_CONFLICT_CODE, name);
      assert.deepEqual(await read(), theirs, `${name}: se queda lo de la otra persona`);
      // Otro campo, o el mismo valor que ya ha puesto la otra persona: se guarda sin preguntar.
      expectOk((await save(other, seenFields(other, before))) as never);
      expectOk((await save(theirs, seenFields(theirs, before))) as never);
      // Una pestaña de antes de esto no manda huellas: como siempre.
      expectOk((await save(mine)) as never);
      assert.deepEqual(await read(), mine, name);
    };
    const kind = () => db.taskKind.findUniqueOrThrow({ where: { id: f.kindId }, select: { descriptionTemplate: true, subtaskTemplate: true } });
    await clash("tipo", (sent, seen) => updateKind(f.kindId, sent, seen), await db.taskKind.findUniqueOrThrow({ where: { id: f.kindId }, select: { color: true, descriptionTemplate: true, subtaskTemplate: true } }), { descriptionTemplate: "Guion largo de Ada", subtaskTemplate: ["Uno"] }, { descriptionTemplate: "El de Abel", subtaskTemplate: [] }, { color: "#112233" }, kind);

    const d = await db.deliverable.create({ data: { projectId: f.project.id, name: "Beta", position: 1 } });
    const deliverable = async () => ({ dueDate: (await db.deliverable.findUniqueOrThrow({ where: { id: d.id } })).dueDate?.toISOString().slice(0, 10) ?? "" });
    await clash("entregable", (sent, seen) => updateDeliverable(d.id, sent, seen), { name: "Beta", description: "", dueDate: "" } as { name?: string; description?: string; dueDate?: string }, { dueDate: "2027-03-20" }, { dueDate: "2027-04-01" }, { description: "Notas" }, deliverable);

    const shared = await db.projectReleaseTemplate.create({ data: { projectId: f.project.id, kind: "HEADER", name: "A", content: "", position: 1 } });
    await clash("plantilla del proyecto", (sent, seen) => updateProjectReleaseTemplate(shared.id, sent, seen), { name: "A", content: "" }, { content: "de Ada" }, { content: "de Abel" }, { name: "B" }, () => db.projectReleaseTemplate.findUniqueOrThrow({ where: { id: shared.id }, select: { content: true } }));
    const own = await db.releaseTemplate.create({ data: { userId: admin.id, kind: "HEADER", name: "A", content: "", position: 1 } });
    await clash("plantilla propia", (sent, seen) => updateReleaseTemplate(own.id, sent, seen), { name: "A", content: "" }, { content: "de una ventana" }, { content: "de la otra" }, { name: "B" }, () => db.releaseTemplate.findUniqueOrThrow({ where: { id: own.id }, select: { content: true } }));

    const before = { holder: "Empresa Ejemplo", reference: "F-1", email: "", date: "" };
    expectOk(await saveLicense(before));
    expectOk(await saveLicense({ ...before, reference: "F-2" }, licenseVersion(before)));
    expectFail(await saveLicense({ ...before, email: "facturas@example.com" }, licenseVersion(before)), conflict);
    assert.equal((await getLicense())?.reference, "F-2");
  });

  test("nombre y descripción del proyecto: si otra persona ha cambiado lo mismo, no se pisa y se devuelve lo suyo", async () => {
    const admin = await makeUser({ role: "ADMIN" });
    const { project } = await makeProject();
    await loginAs(admin);
    const row = async () => { const p = await db.project.findUniqueOrThrow({ where: { id: project.id } }); return [p.name, p.description]; };
    await db.project.update({ where: { id: project.id }, data: { name: "Web", description: "Al abrir" } });
    const since = { name: textHash("Web"), description: textHash("Al abrir") };
    // Otra persona cambia la descripción: el nombre se guarda, la descripción no, y con los dos no se guarda ninguno.
    await db.project.update({ where: { id: project.id }, data: { description: "La de otra persona" } });
    assert.deepEqual(expectOk(await updateProject(project.id, { name: "Web nueva" }, since)), { conflict: null });
    assert.deepEqual(expectOk(await updateProject(project.id, { description: "La mía" }, since)), { conflict: { description: "La de otra persona" } });
    assert.deepEqual(expectOk(await updateProject(project.id, { name: "Web mía", description: "La mía" }, since)), { conflict: { name: "Web nueva", description: "La de otra persona" } });
    assert.deepEqual(await row(), ["Web nueva", "La de otra persona"]);
    // El mismo texto que ya hay no es un choque; «Quedarme con la mía» guarda sobre lo que se ha visto.
    assert.deepEqual(expectOk(await updateProject(project.id, { description: "La de otra persona" }, since)), { conflict: null });
    assert.deepEqual(expectOk(await updateProject(project.id, { description: "La mía" }, { description: textHash("La de otra persona") })), { conflict: null });
    assert.deepEqual(await row(), ["Web nueva", "La mía"]);

    // A la vez: la otra persona guarda mientras esta espera el candado del proyecto.
    let doing: ReturnType<typeof updateProject>;
    await db.$transaction(async (tx) => {
      await tx.project.update({ where: { id: project.id }, data: { description: "Justo antes" } });
      doing = updateProject(project.id, { description: "Justo después" }, { description: textHash("La mía") });
      await waitForLockWaiter();
    }, { timeout: 15_000 });
    assert.deepEqual(expectOk(await doing!), { conflict: { description: "Justo antes" } });
    assert.deepEqual(await row(), ["Web nueva", "Justo antes"]);
  });

  test("campos opcionales y proyectos en los que trabajo: se aplica la diferencia con lo que se veía", async () => {
    const admin = await makeUser({ role: "ADMIN" });
    const [a, b, c] = [await makeProject(), await makeProject(), await makeProject()];
    await loginAs(admin);
    const fields = async () => (await db.project.findUniqueOrThrow({ where: { id: a.project.id } })).taskFields.slice().sort();
    await db.project.update({ where: { id: a.project.id }, data: { taskFields: ["priority", "client"] } });
    // Se veía solo «priority»; entretanto otra persona ha activado «client». Se añade «startDate» y se quita «priority».
    expectOk(await setTaskFields(a.project.id, ["startDate"], ["priority"]));
    assert.deepEqual(await fields(), ["client", "startDate"]);

    const picks = async () => (await db.adminProjectPick.findMany({ where: { userId: admin.id } })).map((x) => x.projectId).sort();
    await db.adminProjectPick.deleteMany({ where: { userId: admin.id } });
    await db.adminProjectPick.create({ data: { userId: admin.id, projectId: b.project.id } });
    expectOk(await setMyProjectPicks([c.project.id], []));
    assert.deepEqual(await picks(), [b.project.id, c.project.id].sort());
    // Doble clic en «Guardar»: las dos terminan bien.
    const twice = await Promise.all([setMyProjectPicks([a.project.id, c.project.id], [b.project.id, c.project.id]), setMyProjectPicks([a.project.id, c.project.id], [b.project.id, c.project.id])]);
    twice.forEach((r) => expectOk(r));
    assert.deepEqual(await picks(), [a.project.id, c.project.id].sort());
  });

  test("avisos por email: una ventana no vuelve a encender lo que se apagó en la otra", async () => {
    const u = await makeUser();
    await db.user.update({ where: { id: u.id }, data: { notifyEmail: true, notifyAssignedEmail: false } });
    await loginAs(u);
    expectOk(await updateEmailPrefs({ notifyEmail: false }));
    expectOk(await updateEmailPrefs({ notifyAssignedEmail: true }));
    const row = await db.user.findUniqueOrThrow({ where: { id: u.id } });
    assert.deepEqual([row.notifyEmail, row.notifyAssignedEmail], [false, true]);
  });
});

describe("a la vez", () => {
  test("siempre queda algún tipo: dos administradores borran los dos últimos generales, y el propio con los generales desactivados", async (t) => {
    const admin = await makeUser({ role: "ADMIN" });
    await loginAs(admin);
    const builtin = await db.taskKind.findMany({ where: { projectId: null } });
    t.after(() => db.taskKind.createMany({ data: builtin, skipDuplicates: true }));
    await db.task.deleteMany({ where: { kind: { projectId: null } } });
    await db.taskKind.deleteMany({ where: { projectId: null } });
    const [g1, g2] = [await makeKind(), await makeKind()];
    const res = await Promise.all([deleteKind(g1.id, null), deleteKind(g2.id, null)]);
    assert.equal(res.filter((r) => r.ok).length, 1);
    expectFail(res.find((r) => !r.ok)!, "Debe quedar al menos un tipo");
    assert.equal(await db.taskKind.count({ where: { projectId: null } }), 1);

    const f = await makeProject();
    const last = (await db.taskKind.findFirstOrThrow({ where: { projectId: null } })).id;
    expectOk(await setGeneralKindEnabled(f.project.id, last, false, null));
    expectFail(await deleteKind(f.kindId, null), "El proyecto debe tener al menos un tipo de tarea.");
    // Y un general que es el único que le queda a un proyecto (los demás, desactivados allí).
    const g3 = await makeKind();
    expectOk(await deleteKind(f.kindId, null));
    expectFail(await deleteKind(g3.id, null), "Es el único tipo que usa algún proyecto");
    expectOk(await deleteKind(last, null));
  });

  test("borrar o dejar de usar un tipo con la página vieja: si otra persona ha renombrado el de destino, no se mueve ninguna tarea y se dice", async () => {
    const admin = await makeUser({ role: "ADMIN" });
    const f = await makeProject();
    const [from, to] = [await makeKind(), await makeKind()];
    const task = await makeTask(f);
    await db.task.update({ where: { id: task.id }, data: { kindId: from.id } });
    const kindOf = async () => (await db.task.findUniqueOrThrow({ where: { id: task.id } })).kindId;
    await loginAs(admin);
    // En la pantalla, «to» todavía se llama como antes: ahora es otro tipo para quien lo lee.
    const seen = { [from.id]: from.name, [to.id]: to.name };
    const renamed = `Otro ${uniq()}`;
    expectOk(await updateKind(to.id, { name: renamed }));
    expectFail(await deleteKind(from.id, to.id, seen), `ahora se llama «${renamed}»`);
    expectFail(await setGeneralKindEnabled(f.project.id, from.id, false, to.id, seen), `ahora se llama «${renamed}»`);
    assert.equal(await kindOf(), from.id);
    // También si el renombrado es el que se quita.
    const now = { ...seen, [to.id]: renamed };
    expectFail(await deleteKind(from.id, to.id, { ...now, [from.id]: "Otro nombre" }), `ahora se llama «${from.name}»`);
    // Con los nombres de ahora, se hace.
    expectOk(await setGeneralKindEnabled(f.project.id, from.id, false, to.id, now));
    assert.equal(await kindOf(), to.id);
    expectOk(await deleteKind(from.id, null, { [from.id]: from.name }));
  });

  test("quien pierde el acceso justo entonces no se queda con la tarjeta (editar, crear, proyecto que pasa a privado)", async () => {
    const [admin, x] = [await makeUser({ role: "ADMIN" }), await makeUser()];
    const f = await makeProject({ members: [x] });
    const task = await makeTask(f);
    await loginAs(admin);
    const input = { projectId: f.project.id, columnId: f.columns.todo, title: "Nueva", kindId: f.kindId, assigneeId: x.id };
    const during = async <T>(act: () => Promise<T>): Promise<T> => {
      let doing: Promise<T>;
      await db.$transaction(async (tx) => {
        // Como removeProjectMember: la persona sale (su fila queda bloqueada) y después se quitan sus tarjetas.
        await tx.$queryRaw`SELECT "id" FROM "Project" WHERE "id" = ${f.project.id} FOR NO KEY UPDATE`;
        await tx.projectMember.deleteMany({ where: { projectId: f.project.id, userId: x.id } });
        doing = act();
        await waitForLockWaiter();
        await tx.task.updateMany({ where: { projectId: f.project.id, assigneeId: x.id }, data: { assigneeId: null } });
      }, { timeout: 15_000 });
      return doing!;
    };
    expectFail(await during(() => updateTask(task.id, { assigneeId: x.id })), NOT_FOUND);
    expectOk(await addProjectMember(f.project.id, x.id));
    expectFail(await during(() => createTask(input)), NOT_FOUND);
    assert.equal(await db.task.count({ where: { projectId: f.project.id, assigneeId: x.id } }), 0);

    // Sin nadie más, como siempre; y al hacerlo privado, los miembros conservan sus tarjetas y los demás no.
    expectOk(await addProjectMember(f.project.id, x.id));
    expectOk(await updateTask(task.id, { assigneeId: x.id }));
    const other = await makeUser({ role: "ADMIN" });
    const mine = expectOk(await createTask({ ...input, assigneeId: other.id }));
    expectOk(await setProjectVisibility(f.project.id, "PRIVATE"));
    assert.equal((await db.task.findUniqueOrThrow({ where: { id: task.id } })).assigneeId, x.id);
    assert.equal((await db.task.findUniqueOrThrow({ where: { id: mine.id } })).assigneeId, null);
    expectOk(await removeProjectMember(f.project.id, x.id));
  });

  test("fija: si otra persona la saca de la columna de la release, marcarla fija se rechaza", async () => {
    const u = await makeUser();
    const f = await makeProject({ members: [u] });
    await db.column.update({ where: { id: f.columns.doing }, data: { role: "NEXT_RELEASE" } });
    const task = await makeTask(f, { columnId: f.columns.doing });
    await loginAs(u);
    let doing: ReturnType<typeof updateTask>;
    await db.$transaction(async (tx) => {
      await tx.task.update({ where: { id: task.id }, data: { columnId: f.columns.todo } });
      doing = updateTask(task.id, { evergreen: true });
      await waitForLockWaiter();
    }, { timeout: 15_000 });
    expectFail(await doing!, "Solo pueden ser fijas");
    assert.equal((await db.task.findUniqueOrThrow({ where: { id: task.id } })).evergreen, false);
  });

  test("coste: desactivarlo y dar el rol «Presupuesto» a la vez no deja una columna de presupuesto sin coste", async () => {
    const admin = await makeUser({ role: "ADMIN" });
    await loginAs(admin);
    for (let i = 0; i < 6; i++) {
      const f = await makeProject();
      await db.project.update({ where: { id: f.project.id }, data: { taskFields: ["cost"] } });
      const both = [() => setTaskFields(f.project.id, [], ["cost"]), () => setColumnRole(f.columns.todo, "BUDGET")];
      await Promise.all((i % 2 ? both.reverse() : both).map((x) => x()));
      const p = await db.project.findUniqueOrThrow({ where: { id: f.project.id }, select: { taskFields: true, columns: { where: { role: "BUDGET" } } } });
      assert.ok(!p.columns.length || p.taskFields.includes("cost"), `vuelta ${i}`);
    }
  });

  test("dos administradores guardan los ajustes de la instalación: el segundo recibe el aviso; licencia y uso personal se excluyen", async () => {
    const admin = await makeUser({ role: "ADMIN" });
    await loginAs(admin);
    const keep = await db.appState.findMany();
    try {
      const first = expectOk(await saveInstallationSettings({ orgName: "Inicio", locale: "es", timeZone: "Europe/Madrid" }));
      const both = await Promise.all(["Uno", "Dos"].map((orgName) => saveInstallationSettings({ orgName, locale: "es", timeZone: "Europe/Madrid", since: first.version })));
      assert.equal(both.filter((r) => r.ok).length, 1);
      for (let i = 0; i < 5; i++) {
        await Promise.all([saveLicense({ holder: "Empresa", reference: "R1", email: "" }), setPersonalUseDeclared(true)]);
        assert.notEqual(!!(await getLicense()), !!(await getPersonalUse()), "una de las dos");
      }
    } finally {
      await db.appState.deleteMany();
      await db.appState.createMany({ data: keep });
      await appStateVersion([]);
    }
  });

  test("dos altas con el mismo email: la segunda dice que ya existe", async () => {
    const admin = await makeUser({ role: "ADMIN" });
    await loginAs(admin);
    const email = `doble-${uniq()}@example.com`;
    const res = await Promise.all([1, 2].map((i) => createUser({ name: `Persona ${i}`, email, role: "MEMBER" })));
    assert.equal(res.filter((r) => r.ok).length, 1);
    expectFail(res.find((r) => !r.ok)!, "Ya existe un usuario con ese email.");
  });
});

describe("cuentas y nombres", () => {
  test("forzar el cambio en una cuenta desactivada se rechaza; ascender a administrador quita su petición de acceso", async () => {
    const [admin, off, member] = [await makeUser({ role: "ADMIN" }), await makeUser({ active: false }), await makeUser()];
    await loginAs(admin);
    expectFail(await forcePasswordChange(off.id), "La cuenta está desactivada");
    const f = await makeProject({ members: [] });
    await db.projectAccessRequest.create({ data: { projectId: f.project.id, userId: member.id } });
    const seen = { name: member.name, email: member.email, role: "MEMBER" as const, active: true };
    expectOk(await updateUser(member.id, { ...seen, role: "ADMIN", expected: seen }));
    assert.equal(await db.projectAccessRequest.count({ where: { userId: member.id } }), 0);
  });

  test("tildes sueltas (pegado desde un Mac): es el mismo nombre", async () => {
    const admin = await makeUser({ role: "ADMIN" });
    const f = await makeProject();
    await loginAs(admin);
    expectOk(await createLabel(f.project.id, { name: "Café", color: PALETTE[0] }));
    expectFail(await createLabel(f.project.id, { name: "Café".normalize("NFD"), color: PALETTE[0] }));
    expectFail(await createLabel(f.project.id, { name: "Ca\u200Bfé", color: PALETTE[0] }));
    const old = await db.project.create({ data: { name: "Proyección".normalize("NFD"), position: 1 } });
    expectOk(await deleteProject(old.id, "Proyección"));
  });
});
