// Nombres de tipos de tarea únicos sin desvelar los privados ajenos (Ronda 80): un tipo general solo choca con los tipos
// de los proyectos que ve quien lo crea; en un privado que no ve y ya tiene uno con ese nombre, el general queda oculto.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { before, describe, test } from "node:test";
import { db, expectFail, expectOk, loginAs, logout, makeProject, makeTask, makeUser, SESSION_EXPIRED } from "./helpers";
import { createKind, deleteKind, updateKind } from "../../src/actions/kinds";
import { setGeneralKindEnabled } from "../../src/actions/project-kinds";

const color = "#6366f1";
const name = (base: string) => `${base} ${randomBytes(3).toString("hex")}`;

describe("tipos generales y tipos de privados ajenos", () => {
  // Hay un tope de 30 tipos generales y cada fichero de pruebas corre solo, en orden, en su base: los generales que dejaron
  // ficheros anteriores (sin tareas y que no son de serie) se quitan para que aquí quepan los que se crean.
  before(async () => {
    await db.taskKind.deleteMany({ where: { projectId: null, id: { notIn: ["kind_funcionalidad", "kind_correccion", "kind_respuesta"] }, tasks: { none: {} } } });
  });

  test("crear un general con el nombre de un tipo de un privado ajeno: se crea y allí queda oculto", async () => {
    const admin = await makeUser({ role: "ADMIN" });
    const owner = await makeUser();
    const secret = await makeProject({ visibility: "PRIVATE", owner });
    const n = name("Secreto");
    await db.taskKind.create({ data: { projectId: secret.project.id, name: n, color, position: 99_000 } });

    await loginAs(admin);
    // Mayúsculas aparte, como siempre: no dice nada del privado.
    const general = expectOk(await createKind({ name: n.toUpperCase(), color }));
    const hidden = await db.projectHiddenKind.count({ where: { projectId: secret.project.id, kindId: general.id } });
    assert.equal(hidden, 1, "oculto en el privado que ya tenía ese nombre");

    // En un proyecto que sí ve, el mismo nombre sigue rechazándose.
    const team = await makeProject({ members: [] });
    const m = name("Visible");
    await db.taskKind.create({ data: { projectId: team.project.id, name: m, color, position: 99_000 } });
    expectFail(await createKind({ name: m, color }), /en algún proyecto/);

    // Quien está en el privado no puede activarlo: tendría dos tipos con el mismo nombre.
    await loginAs(owner);
    expectFail(await setGeneralKindEnabled(secret.project.id, general.id, true, null), /ya tiene un tipo con ese nombre/);
  });

  test("renombrar un general a un nombre de un privado ajeno: se oculta allí salvo si ya tiene tareas en él", async () => {
    const admin = await makeUser({ role: "ADMIN" });
    const owner = await makeUser();
    const unused = await makeProject({ visibility: "PRIVATE", owner });
    const used = await makeProject({ visibility: "PRIVATE", owner });
    const n = name("Renombrado");
    for (const f of [unused, used]) await db.taskKind.create({ data: { projectId: f.project.id, name: n, color, position: 99_000 } });
    await loginAs(admin);
    const general = expectOk(await createKind({ name: name("General"), color }));
    const task = await makeTask(used, { title: "Usa el general" });
    await db.task.update({ where: { id: task.id }, data: { kindId: general.id } });

    expectOk(await updateKind(general.id, { name: n, color }));
    const hiddenIn = (await db.projectHiddenKind.findMany({ where: { kindId: general.id }, select: { projectId: true } })).map((h) => h.projectId);
    assert.deepEqual(hiddenIn, [unused.project.id], "oculto donde no tiene tareas; visible donde las tiene (si no, no se podrían editar)");
    await db.task.deleteMany({ where: { kindId: general.id } });
    await db.taskKind.delete({ where: { id: general.id } });
  });

  test("borrar un tipo de proyecto sin tareas no pide destino; con tareas, sí", async () => {
    const owner = await makeUser();
    const f = await makeProject({ visibility: "PRIVATE", owner });
    await loginAs(owner);
    const empty = await db.taskKind.create({ data: { projectId: f.project.id, name: name("Vacío"), color, position: 99_100 } });
    expectOk(await deleteKind(empty.id, null));
    assert.equal(await db.taskKind.count({ where: { id: empty.id } }), 0);
    const used = await db.taskKind.create({ data: { projectId: f.project.id, name: name("Usado"), color, position: 99_101 } });
    const task = await makeTask(f);
    await db.task.update({ where: { id: task.id }, data: { kindId: used.id } });
    expectFail(await deleteKind(used.id, null), /Elige otro tipo/);
    assert.equal(await db.taskKind.count({ where: { id: used.id } }), 1);
  });

  test("borrar un general que solo usa un privado ajeno: ni se bloquea ni se dice, y allí todo sigue teniendo un tipo visible", async () => {
    const admin = await makeUser({ role: "ADMIN" });
    const secret = await makeProject({ visibility: "PRIVATE", owner: await makeUser() });
    await db.taskKind.deleteMany({ where: { projectId: secret.project.id } });
    await loginAs(admin);
    const used = expectOk(await createKind({ name: name("En uso allí"), color }));
    const target = expectOk(await createKind({ name: name("Destino"), color }));
    const task = await makeTask({ ...secret, kindId: used.id });
    // En el privado, todos los demás generales están desactivados.
    const others = await db.taskKind.findMany({ where: { projectId: null, id: { not: used.id } }, select: { id: true } });
    await db.projectHiddenKind.createMany({ data: others.map((k) => ({ projectId: secret.project.id, kindId: k.id })), skipDuplicates: true });
    const shown = (kindId: string) => db.projectHiddenKind.count({ where: { projectId: secret.project.id, kindId } }).then((n) => n === 0);

    // Con destino elegido: sus tareas pasan a él y allí queda activado.
    expectOk(await deleteKind(used.id, target.id));
    assert.equal((await db.task.findUniqueOrThrow({ where: { id: task.id } })).kindId, target.id);
    assert.ok(await shown(target.id));
    // Sin destino (la pantalla dice «0 tareas»): al primero de la lista.
    expectOk(await deleteKind(target.id, null));
    const now = (await db.task.findUniqueOrThrow({ where: { id: task.id } })).kindId;
    assert.ok(now !== target.id && (await shown(now)));
    assert.equal(await db.taskKind.count({ where: { id: { in: [used.id, target.id] } } }), 0);
  });

  test("sin sesión, tocar un tipo responde lo mismo exista o no", async () => {
    logout();
    const real = await db.taskKind.findFirstOrThrow({ where: { projectId: null } });
    const f = await makeProject({ visibility: "PRIVATE", owner: await makeUser() });
    const own = await db.taskKind.create({ data: { projectId: f.project.id, name: name("Suyo"), color, position: 99_200 } });
    for (const id of [real.id, own.id, "no-existe"]) expectFail(await deleteKind(id, null), SESSION_EXPIRED);
  });
});
