// «Aplicar plantilla» a un proyecto existente (Ajustes del proyecto → Tablero): añadir lo que falte, cambiar de plantilla
// con emparejamiento, nada se borra si tiene tareas, todo o nada (transacción), deshacer, permisos y aviso en vivo.
import assert from "node:assert/strict";
import { test } from "node:test";
import pg from "pg";
import { db, waitForLockWaiter, expectFail, expectOk, FORBIDDEN, loginAs, makeProject, makeTask, makeUser } from "./helpers";
import { getArchivedTasks, restoreTask } from "../../src/actions/tasks";
import { placeColumn, renameColumn, setColumnRole, setColumnWipLimit } from "../../src/actions/columns";
import { deleteLabel, setTaskFields } from "../../src/actions/projects";
import { applyTemplateChange, listApplicableTemplates, previewTemplateChange, undoTemplateChange } from "../../src/actions/template-apply";
import { subscribeProject } from "../../src/lib/realtime";
import { EDIT_CONFLICT_CODE } from "../../src/lib/edit-conflict-core";
import { undoableTemplateChange, undoTemplateChange as undoInLib } from "../../src/lib/template-apply";
import { shapeVersion } from "../../src/lib/template-apply-core";
import { planReplace, summarizePlan } from "../../src/lib/template-apply-core";
import type { TemplateInput } from "../../src/lib/project-templates";
import { seedBuiltinTemplates } from "../../src/lib/template-store";

const TEMPLATE: TemplateInput = {
  name: "Plantilla de prueba",
  description: "",
  columns: [
    { name: "Por hacer", role: "NONE", isDone: false },
    { name: "Haciendo", role: "NONE", isDone: false, wipLimit: 4 },
    { name: "Revisión", role: "REVIEW", isDone: false },
    { name: "Listo", role: "NONE", isDone: true },
  ],
  kinds: [
    { name: "Mejora", color: "#0ea5e9", titleTemplate: "", descriptionTemplate: "", subtaskTemplate: ["Probar"] },
    { name: "Trámite", color: "#64748b", titleTemplate: "", descriptionTemplate: "", subtaskTemplate: [] },
  ],
  hiddenGeneralKinds: [],
  hideAllGeneralKinds: true,
  labels: [{ name: "Urgente", color: "#ef4444" }, { name: "Frontend", color: "#0ea5e9" }],
  taskFields: ["priority"],
  releaseTemplates: [{ kind: "FOOTER", name: "Checklist", content: "- [ ] ok" }],
};

async function makeTemplate(data: TemplateInput = TEMPLATE) {
  return db.projectTemplate.create({
    data: {
      name: `${data.name} ${Math.random().toString(36).slice(2, 7)}`, description: data.description ?? "", columns: data.columns, kinds: data.kinds ?? [], hiddenGeneralKinds: data.hiddenGeneralKinds ?? [],
      hideAllGeneralKinds: data.hideAllGeneralKinds ?? false, labels: data.labels ?? [], taskFields: data.taskFields ?? [], releaseTemplates: data.releaseTemplates ?? [], position: 1,
    },
  });
}

/** Referencia a la plantilla de serie `key` de la instalación (la siembra si otra prueba la borró). */
async function builtinRef(key: string) {
  let row = await db.projectTemplate.findUnique({ where: { builtinKey: key } });
  if (!row) {
    await db.builtinTemplateSeeded.deleteMany({ where: { key } });
    await seedBuiltinTemplates(db);
    row = await db.projectTemplate.findUniqueOrThrow({ where: { builtinKey: key } });
  }
  return { source: "template", id: row.id } as const;
}

/** Proyecto privado de `owner` (lo gestiona sin ser administrador) con tareas en sus tres columnas. */
async function setup() {
  const owner = await makeUser();
  const f = await makeProject({ visibility: "PRIVATE", owner });
  const [a, b] = [await makeTask(f, { title: "A", columnId: f.columns.todo, position: 1000 }), await makeTask(f, { title: "B", columnId: f.columns.todo, position: 2000 })];
  const c = await makeTask(f, { title: "C", columnId: f.columns.doing, position: 1000 });
  const d = await makeTask(f, { title: "D (archivada)", columnId: f.columns.doing, position: 2000 });
  await db.task.update({ where: { id: d.id }, data: { archivedAt: new Date(), archivedFromColumnId: f.columns.doing } });
  const e = await makeTask(f, { title: "E", columnId: f.columns.done });
  return { owner, f, tasks: { a, b, c, d, e } };
}

async function state(projectId: string) {
  const columns = await db.column.findMany({ where: { projectId }, orderBy: { position: "asc" }, select: { id: true, name: true, role: true, isDone: true, wipLimit: true } });
  const tasks = await db.task.findMany({ where: { projectId }, orderBy: { title: "asc" }, select: { title: true, columnId: true, position: true, kindId: true, evergreen: true } });
  const kinds = await db.taskKind.findMany({ where: { projectId }, orderBy: { position: "asc" }, select: { id: true, name: true } });
  const hidden = (await db.projectHiddenKind.findMany({ where: { projectId }, select: { kindId: true } })).map((h) => h.kindId).sort();
  const labels = (await db.label.findMany({ where: { projectId }, orderBy: { name: "asc" }, select: { name: true } })).map((l) => l.name);
  const releaseTemplates = (await db.projectReleaseTemplate.findMany({ where: { projectId }, select: { name: true } })).map((r) => r.name);
  const { taskFields } = await db.project.findUniqueOrThrow({ where: { id: projectId }, select: { taskFields: true } });
  return { columns, tasks, kinds, hidden, labels, releaseTemplates, taskFields };
}

test("añadir lo que falte: crea solo lo que no hay y no toca nada; se puede deshacer", async () => {
  const admin = await makeUser({ role: "ADMIN" });
  const { f } = await setup();
  await db.column.update({ where: { id: f.columns.done }, data: { name: "listo" } });
  await db.label.create({ data: { projectId: f.project.id, name: "urgente", color: "#64748b" } });
  await db.projectMember.create({ data: { projectId: f.project.id, userId: admin.id } });
  const tpl = await makeTemplate();
  const before = await state(f.project.id);
  await loginAs(admin);
  const preview = expectOk(await previewTemplateChange(f.project.id, { source: "template", id: tpl.id }));
  assert.equal(preview.project.columns.length, 3);
  const res = expectOk(await applyTemplateChange(f.project.id, { source: "template", id: tpl.id }, "ADD"));
  assert.equal(res.addedColumns, 2);
  const after = await state(f.project.id);
  // Las de antes siguen igual y en su sitio; las nuevas van al final («Por hacer» ya está y «listo» cuenta como «Listo»).
  assert.deepEqual(after.columns.slice(0, 3), before.columns);
  assert.deepEqual(after.columns.slice(3).map((c) => [c.name, c.role, c.wipLimit]), [["Haciendo", "NONE", 4], ["Revisión", "REVIEW", null]]);
  assert.deepEqual(after.tasks, before.tasks);
  assert.deepEqual(after.kinds.map((k) => k.name), [...before.kinds.map((k) => k.name), "Mejora", "Trámite"]);
  assert.deepEqual(after.hidden, before.hidden, "añadir no oculta tipos generales");
  assert.deepEqual(after.labels, ["Frontend", "urgente"]);
  assert.deepEqual(after.releaseTemplates, ["Checklist"]);
  assert.deepEqual(after.taskFields, ["priority"]);

  // Deshacer quita lo creado y deja el proyecto como estaba.
  expectOk(await undoTemplateChange(f.project.id));
  assert.deepEqual(await state(f.project.id), before);
  expectFail(await undoTemplateChange(f.project.id), /No hay ningún cambio de plantilla/);
});

test("dos administradores: no se aplica un resumen que ya no vale ni se deshace el cambio que ha hecho el otro", async () => {
  const admin = await makeUser({ role: "ADMIN" });
  const { f } = await setup();
  await db.projectMember.create({ data: { projectId: f.project.id, userId: admin.id } });
  await loginAs(admin);
  const ref = { source: "template" as const, id: (await makeTemplate()).id };
  const seen = shapeVersion(expectOk(await previewTemplateChange(f.project.id, ref)).project);
  await db.task.create({ data: { projectId: f.project.id, columnId: f.columns.todo, kindId: f.kindId, title: "Otra", position: 99 } });
  // Una tarea más no cambia el resumen; otra columna, sí.
  await db.column.create({ data: { projectId: f.project.id, name: "La que ha puesto Ada", position: 99 } });
  const res = await applyTemplateChange(f.project.id, ref, "REPLACE", undefined, seen);
  expectFail(res, /Otra persona ha cambiado las columnas/);
  assert.equal(res.ok || res.code, EDIT_CONFLICT_CODE);
  expectOk(await applyTemplateChange(f.project.id, ref, "ADD", undefined, shapeVersion(expectOk(await previewTemplateChange(f.project.id, ref)).project)));
  const first = (await undoableTemplateChange(f.project.id))!.createdAt.toISOString();
  expectOk(await applyTemplateChange(f.project.id, ref, "REPLACE"));
  const now = await state(f.project.id);
  expectFail(await undoTemplateChange(f.project.id, first), /Los datos han cambiado mientras tanto/);
  assert.deepEqual(await state(f.project.id), now, "el cambio del otro se queda");
  expectOk(await undoTemplateChange(f.project.id, (await undoableTemplateChange(f.project.id))!.createdAt.toISOString()));
});

test("cambiar de plantilla: empareja, mueve las tareas (archivadas incluidas), conserva y quita columnas vacías; y se deshace", async () => {
  const { owner, f, tasks } = await setup();
  const extra = await db.column.create({ data: { projectId: f.project.id, name: "Vacía", position: 4000 } });
  const next = await db.column.create({ data: { projectId: f.project.id, name: "Salto", position: 5000, role: "NEXT_RELEASE" } });
  const fixed = await makeTask(f, { title: "F (fija)", columnId: next.id });
  await db.task.update({ where: { id: fixed.id }, data: { evergreen: true, evergreenEvery: 2 } });
  const used = await db.label.create({ data: { projectId: f.project.id, name: "Cliente", color: "#64748b" } });
  await db.taskLabel.create({ data: { taskId: tasks.a.id, labelId: used.id } });
  await db.label.create({ data: { projectId: f.project.id, name: "Sin uso", color: "#64748b" } });
  const ownKind = await db.taskKind.findUniqueOrThrow({ where: { id: f.kindId } });
  const before = await state(f.project.id);
  const tpl = await makeTemplate();
  // Un proyecto privado lo gestiona su miembro, que también puede usar las plantillas propias.
  await loginAs(owner);
  assert.equal(expectOk(await previewTemplateChange(f.project.id, { source: "template", id: tpl.id })).template.columns.length, TEMPLATE.columns.length);
  const admin = await makeUser({ role: "ADMIN" });
  await db.projectMember.create({ data: { projectId: f.project.id, userId: admin.id } });
  await loginAs(admin);
  const ref = { source: "template", id: tpl.id } as const;

  const seen: string[] = [];
  const off = subscribeProject(f.project.id, (ch) => seen.push(ch.action));
  let res;
  try {
    res = expectOk(await applyTemplateChange(f.project.id, ref, "REPLACE", {
      // «Por hacer» y «En curso» pasan a «Por hacer»; «Hecho» → «Listo»; «Vacía» se quita; «Salto» se conserva.
      columns: { [f.columns.todo]: "t:0", [f.columns.doing]: "t:0", [f.columns.done]: "t:3", [extra.id]: "drop", [next.id]: "keep" },
      kinds: { [f.kindId]: "t:0" },
    }));
  } finally {
    off();
  }
  assert.deepEqual(seen, ["templateApply.applyTemplateChange"], "los demás lo ven en vivo");
  assert.equal(res.movedTasks, 1, "solo la activa de «En curso» cuenta como movida");
  assert.equal(res.retypedTasks, 6);

  const after = await state(f.project.id);
  assert.deepEqual(after.columns.map((c) => [c.name, c.role]), [["Por hacer", "NONE"], ["Haciendo", "NONE"], ["Revisión", "REVIEW"], ["Listo", "NONE"], ["Salto", "NEXT_RELEASE"]]);
  // «Por hacer» es la columna de antes (mismo id), con sus tareas y detrás las de «En curso», archivada incluida, en orden.
  assert.equal(after.columns[0]!.id, f.columns.todo);
  assert.equal(after.columns[3]!.id, f.columns.done);
  const inTodo = (await db.task.findMany({ where: { columnId: f.columns.todo }, orderBy: { position: "asc" }, select: { title: true } })).map((t) => t.title);
  assert.deepEqual(inTodo, ["A", "B", "C", "D (archivada)"]);
  assert.equal(await db.column.count({ where: { id: { in: [f.columns.doing, extra.id] } } }), 0);
  // El tipo propio pasa a «Mejora» y se quita (sin tareas); los generales se ocultan (sin tareas aquí).
  assert.deepEqual(after.kinds.map((k) => k.name), ["Mejora", "Trámite"]);
  assert.ok(after.tasks.every((t) => t.kindId === after.kinds[0]!.id));
  const generals = (await db.taskKind.findMany({ where: { projectId: null }, select: { id: true } })).map((k) => k.id).sort();
  assert.deepEqual(after.hidden, generals);
  // La tarea fija sigue en la columna de release conservada.
  assert.equal(after.tasks.find((t) => t.title === "F (fija)")!.evergreen, true);
  // Etiquetas: la usada se queda, la que no se usa se quita, las de la plantilla se añaden.
  assert.deepEqual(after.labels, ["Cliente", "Frontend", "Urgente"]);
  assert.deepEqual(after.taskFields, ["priority"]);

  // Mientras tanto alguien crea una tarea en una columna nueva: al deshacer, esa columna se conserva.
  const review = after.columns[2]!.id;
  await makeTask({ ...f, columns: { ...f.columns, todo: review }, kindId: after.kinds[1]!.id }, { title: "G (nueva)", columnId: review });

  const undone = expectOk(await undoTemplateChange(f.project.id));
  assert.equal(undone.keptColumns, 1);
  assert.equal(undone.keptKinds, 1);
  const restored = await state(f.project.id);
  assert.deepEqual(restored.columns.slice(0, before.columns.length), before.columns);
  assert.deepEqual(restored.columns.slice(before.columns.length).map((c) => c.name), ["Revisión"]);
  assert.deepEqual(restored.tasks.filter((t) => t.title !== "G (nueva)"), before.tasks);
  assert.equal(restored.kinds[0]!.id, ownKind.id);
  assert.deepEqual(restored.kinds.map((k) => k.name), [ownKind.name, "Trámite"]);
  assert.deepEqual(restored.hidden, before.hidden);
  assert.deepEqual(restored.labels, before.labels);
  assert.deepEqual(restored.releaseTemplates, before.releaseTemplates);
  assert.deepEqual(restored.taskFields, before.taskFields);
});

test("nada que tenga tareas se borra: una columna o un tipo con tareas que se pide quitar se conserva", async () => {
  const { owner, f } = await setup();
  await loginAs(owner);
  const ref = await builtinRef("casa-familia");
  const preview = expectOk(await previewTemplateChange(f.project.id, ref));
  expectOk(await applyTemplateChange(f.project.id, ref, "REPLACE", {
    columns: Object.fromEntries(preview.project.columns.map((c) => [c.id, "drop"])),
    kinds: { [f.kindId]: "drop" },
  }));
  const after = await state(f.project.id);
  for (const id of Object.values(f.columns)) assert.ok(after.columns.some((c) => c.id === id), "la columna con tareas sigue");
  assert.ok(after.kinds.some((k) => k.id === f.kindId), "el tipo con tareas sigue");
  assert.equal(after.tasks.length, 5);
});

test("es todo o nada: si algo falla a mitad, el proyecto queda como estaba y no hay nada que deshacer", async () => {
  const { owner, f } = await setup();
  const before = await state(f.project.id);
  // Un fallo provocado al final (al crear la plantilla de release), cuando ya se han movido tareas y cambiado columnas.
  await db.$executeRawUnsafe(`CREATE OR REPLACE FUNCTION pz_test_fail() RETURNS trigger AS $$ BEGIN IF NEW."name" = 'Checklist' THEN RAISE EXCEPTION 'fallo de prueba'; END IF; RETURN NEW; END; $$ LANGUAGE plpgsql`);
  await db.$executeRawUnsafe(`CREATE TRIGGER pz_test_fail BEFORE INSERT ON "ProjectReleaseTemplate" FOR EACH ROW EXECUTE FUNCTION pz_test_fail()`);
  try {
    const admin = await makeUser({ role: "ADMIN" });
    await db.projectMember.create({ data: { projectId: f.project.id, userId: admin.id } });
    const tpl = await makeTemplate();
    await loginAs(admin);
    const res = await applyTemplateChange(f.project.id, { source: "template", id: tpl.id }, "REPLACE", { columns: { [f.columns.doing]: "t:0" } });
    assert.equal(res.ok, false);
  } finally {
    await db.$executeRawUnsafe(`DROP TRIGGER pz_test_fail ON "ProjectReleaseTemplate"`);
    await db.$executeRawUnsafe(`DROP FUNCTION pz_test_fail()`);
  }
  assert.deepEqual(await state(f.project.id), before);
  assert.equal(await db.projectTemplateChange.count({ where: { projectId: f.project.id } }), 0);
  void owner;
});

test("permisos: solo quien gestiona el proyecto; los miembros de un proyecto de equipo, no", async () => {
  const member = await makeUser();
  const f = await makeProject({ members: [member] });
  await loginAs(member);
  expectFail(await listApplicableTemplates(f.project.id), FORBIDDEN);
  expectFail(await applyTemplateChange(f.project.id, await builtinRef("casa-familia"), "ADD"), FORBIDDEN);
  expectFail(await undoTemplateChange(f.project.id), FORBIDDEN);
  // Un administrador ve las de serie y las propias.
  const admin = await makeUser({ role: "ADMIN" });
  const tpl = await makeTemplate();
  const home = await builtinRef("casa-familia");
  await loginAs(admin);
  const list = expectOk(await listApplicableTemplates(f.project.id));
  assert.ok(list.some((x) => x.group === "general" && x.ref.id === home.id));
  assert.ok(list.some((x) => x.group === "installation" && x.ref.source === "template" && x.ref.id === tpl.id));
  // Quien gestiona su proyecto privado sin ser administrador ve y aplica las de serie y también las propias.
  const { owner, f: own } = await setup();
  await loginAs(owner);
  const mine = expectOk(await listApplicableTemplates(own.project.id));
  assert.ok(mine.some((x) => x.group === "general" && x.ref.id === home.id));
  assert.ok(mine.some((x) => x.group === "installation" && x.ref.id === tpl.id));
  expectOk(await applyTemplateChange(own.project.id, { source: "template", id: tpl.id }, "ADD"));
});

test("el deshacer caduca a las 24 horas", async () => {
  const { owner, f } = await setup();
  await loginAs(owner);
  expectOk(await applyTemplateChange(f.project.id, await builtinRef("casa-familia"), "ADD"));
  await assert.rejects(undoInLib(f.project.id, new Date(Date.now() + 25 * 3_600_000)), /han pasado más de 24 horas/);
  expectOk(await undoTemplateChange(f.project.id));
});

test("deshacer no devuelve una etiqueta que ya hay, aunque cambie en mayúsculas", async () => {
  const { owner, f } = await setup();
  await db.label.create({ data: { projectId: f.project.id, name: "Vieja", color: "#64748b" } });
  await loginAs(owner);
  expectOk(await applyTemplateChange(f.project.id, await builtinRef("eventos-viajes"), "REPLACE"));
  assert.ok(!(await state(f.project.id)).labels.includes("Vieja"), "sin usar: el cambio la quita");
  // Una de las que añadió la plantilla pasa a llamarse igual (salvo mayúsculas) y se usa: se queda.
  const added = await db.label.findFirstOrThrow({ where: { projectId: f.project.id, tasks: { none: {} } } });
  await db.label.update({ where: { id: added.id }, data: { name: "VIEJA" } });
  await db.taskLabel.create({ data: { taskId: (await db.task.findFirstOrThrow({ where: { projectId: f.project.id } })).id, labelId: added.id } });
  expectOk(await undoTemplateChange(f.project.id));
  assert.deepEqual((await state(f.project.id)).labels.filter((l) => l.toLowerCase() === "vieja"), ["VIEJA"]);
});

test("una columna de presupuesto de la plantilla activa el coste; al deshacer vuelven los campos de antes", async () => {
  const { owner, f } = await setup();
  await loginAs(owner);
  const ref = await builtinRef("eventos-viajes");
  const preview = expectOk(await previewTemplateChange(f.project.id, ref));
  assert.ok(preview.template.columns.some((c) => c.role === "BUDGET"));
  expectOk(await applyTemplateChange(f.project.id, ref, "REPLACE"));
  const after = await state(f.project.id);
  assert.ok(after.taskFields.includes("cost"));
  assert.equal(after.tasks.length, 5);
  expectOk(await undoTemplateChange(f.project.id));
  assert.deepEqual((await state(f.project.id)).taskFields, []);
});

test("una archivada de una columna que se une a otra vuelve a esa al recuperarla; al deshacer, a la suya", async () => {
  const admin = await makeUser({ role: "ADMIN" });
  const { f, tasks } = await setup();
  await db.projectMember.create({ data: { projectId: f.project.id, userId: admin.id } });
  await loginAs(admin);
  const ref = { source: "template", id: (await makeTemplate()).id } as const;
  // «Por hacer» y «En curso» pasan a «Haciendo» (la 2.ª de la plantilla): «En curso», con la archivada D, se une a «Por
  // hacer» (que pasa a llamarse «Haciendo») y se quita. La primera columna pasa a ser «Por hacer», nueva.
  expectOk(await applyTemplateChange(f.project.id, ref, "REPLACE", { columns: { [f.columns.todo]: "t:1", [f.columns.doing]: "t:1", [f.columns.done]: "t:3" } }));
  assert.equal(await db.column.count({ where: { id: f.columns.doing } }), 0);
  const archived = expectOk(await getArchivedTasks(f.project.id)).items.find((x) => x.id === tasks.d.id)!;
  assert.equal(archived.columnName, "Haciendo", "«Archivadas» dice de qué columna es (no «columna borrada»)");
  const back = expectOk(await restoreTask(tasks.d.id));
  assert.equal(back.columnName, "Haciendo", "vuelve a la columna a la que se unió la suya, no a la primera");
  assert.equal((await db.task.findUniqueOrThrow({ where: { id: tasks.d.id } })).columnId, f.columns.todo);
  // Otra vez archivada, se deshace el cambio: vuelve a «En curso» (recreada con su id) y recuerda esa como origen.
  await db.task.update({ where: { id: tasks.d.id }, data: { archivedAt: new Date(), archivedFromColumnId: f.columns.todo } });
  expectOk(await undoTemplateChange(f.project.id));
  const d = await db.task.findUniqueOrThrow({ where: { id: tasks.d.id }, select: { columnId: true, archivedFromColumnId: true } });
  assert.deepEqual(d, { columnId: f.columns.doing, archivedFromColumnId: f.columns.doing });
});

test("cambiar de plantilla bloquea al principio todas las columnas que se unen (sin filas de tareas tomadas mientras espera)", async () => {
  const admin = await makeUser({ role: "ADMIN" });
  const { f, tasks } = await setup();
  await db.projectMember.create({ data: { projectId: f.project.id, userId: admin.id } });
  // Dos uniones: «En curso» → «Por hacer» y «Extra 2» → «Extra 1».
  const e1 = await db.column.create({ data: { projectId: f.project.id, name: "Extra 1", position: 4000 } });
  const e2 = await db.column.create({ data: { projectId: f.project.id, name: "Extra 2", position: 5000 } });
  await makeTask(f, { title: "X1", columnId: e1.id, position: 1000 });
  await makeTask(f, { title: "X2", columnId: e2.id, position: 1000 });
  await loginAs(admin);
  const ref = { source: "template", id: (await makeTemplate()).id } as const;
  const holder = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await holder.connect();
  try {
    // Otra persona (p. ej. «Mover a…») tiene la columna que se absorbe en segundo lugar.
    await holder.query("BEGIN");
    await holder.query(`SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`, [`task-position:${e2.id}`]);
    const applying = applyTemplateChange(f.project.id, ref, "REPLACE", { columns: { [f.columns.todo]: "t:0", [f.columns.doing]: "t:0", [e1.id]: "t:1", [e2.id]: "t:1", [f.columns.done]: "t:3" } });
    await waitForLockWaiter();
    // Espera sin haber tomado ninguna fila de tarea: otra acción puede bloquear las de «En curso» sin esperarla.
    await db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 FROM "Task" WHERE "id" = ${tasks.c.id} FOR UPDATE NOWAIT`;
    });
    await holder.query("COMMIT");
    expectOk(await applying);
  } finally {
    await holder.end();
  }
});

test("añadir lo que falte vuelve a mostrar los tipos generales ocultos que usa la plantilla; deshacer los vuelve a ocultar", async () => {
  const admin = await makeUser({ role: "ADMIN" });
  const { f } = await setup();
  await db.projectMember.create({ data: { projectId: f.project.id, userId: admin.id } });
  await db.projectHiddenKind.createMany({ data: ["kind_correccion", "kind_respuesta", "kind_funcionalidad"].map((kindId) => ({ projectId: f.project.id, kindId })) });
  // La plantilla oculta «Funcionalidad» y usa los demás generales.
  const tpl = await makeTemplate({ ...TEMPLATE, hideAllGeneralKinds: false, hiddenGeneralKinds: ["Funcionalidad"] });
  const before = await state(f.project.id);
  await loginAs(admin);
  const res = expectOk(await applyTemplateChange(f.project.id, { source: "template", id: tpl.id }, "ADD"));
  assert.equal(res.shownGenerals, 2);
  assert.deepEqual((await state(f.project.id)).hidden, ["kind_funcionalidad"]);
  expectOk(await undoTemplateChange(f.project.id));
  assert.deepEqual(await state(f.project.id), before);
});

test("cambiar de plantilla: la vista previa trae las tareas fijas y las que pierden la columna de release pasan a normales (el deshacer las devuelve)", async () => {
  const admin = await makeUser({ role: "ADMIN" });
  const { f } = await setup();
  await db.projectMember.create({ data: { projectId: f.project.id, userId: admin.id } });
  await db.column.update({ where: { id: f.columns.doing }, data: { role: "NEXT_RELEASE" } });
  const pinned = [await makeTask(f, { title: "Fija 1", columnId: f.columns.doing, position: 5000 }), await makeTask(f, { title: "Fija 2", columnId: f.columns.doing, position: 6000 })];
  await db.task.updateMany({ where: { id: { in: pinned.map((t) => t.id) } }, data: { evergreen: true, evergreenEvery: 2 } });
  const tpl = await makeTemplate();
  const before = await state(f.project.id);
  await loginAs(admin);
  const ref = { source: "template", id: tpl.id } as const;
  const preview = expectOk(await previewTemplateChange(f.project.id, ref));
  assert.deepEqual(preview.project.evergreen?.map((t) => t.title), ["Fija 1", "Fija 2"]);
  // «En curso» (la de release) pasa a «Haciendo», sin rol: el resumen lo avisa con sus nombres.
  const choices = { columns: { [f.columns.todo]: "t:0", [f.columns.doing]: "t:1", [f.columns.done]: "t:3" }, kinds: {} };
  const plan = planReplace(preview.project, preview.template, choices);
  const line = summarizePlan(plan, preview.project, preview.template).find((l) => l.text.startsWith("{n} tareas fijas"));
  assert.deepEqual([line?.n, line?.names], [2, ["Fija 1", "Fija 2"]]);
  const res = expectOk(await applyTemplateChange(f.project.id, ref, "REPLACE", choices));
  assert.equal(res.unpinnedTasks, 2);
  assert.equal(await db.task.count({ where: { id: { in: pinned.map((t) => t.id) }, evergreen: true } }), 0);
  expectOk(await undoTemplateChange(f.project.id));
  assert.deepEqual(await state(f.project.id), before);
});

test("límite: como mucho 5 cambios de plantilla (aplicar o deshacer) por proyecto cada 10 minutos; los avisos no cuentan", async () => {
  const { owner, f } = await setup();
  await loginAs(owner);
  const ref = await builtinRef("vibecoding");
  // Deshacer sin nada que deshacer es un aviso: no gasta el límite.
  for (let i = 0; i < 6; i++) expectFail(await undoTemplateChange(f.project.id), /No hay ningún cambio de plantilla/);
  for (let i = 0; i < 5; i++) {
    if (i % 2) expectOk(await undoTemplateChange(f.project.id));
    else expectOk(await applyTemplateChange(f.project.id, ref, "ADD"));
  }
  expectFail(await undoTemplateChange(f.project.id), /ya ha cambiado de plantilla 5 veces en los últimos 10 minutos/);
  expectFail(await applyTemplateChange(f.project.id, ref, "ADD"), /Vuelve a intentarlo dentro de 10 min/);
});

test("tipo por defecto de las columnas: añadir lo pone en las nuevas, cambiar de plantilla en las suyas, y se deshace", async () => {
  const admin = await makeUser({ role: "ADMIN" });
  const { f } = await setup();
  await db.projectMember.create({ data: { projectId: f.project.id, userId: admin.id } });
  await db.column.update({ where: { id: f.columns.todo }, data: { defaultKindId: f.kindId } });
  const pick: Record<string, string> = { "Por hacer": "Trámite", Haciendo: "mejora", Revisión: "No existe" };
  const tpl = await makeTemplate({ ...TEMPLATE, columns: TEMPLATE.columns.map((c) => ({ ...c, defaultKind: pick[c.name] ?? null })) });
  const ref = { source: "template", id: tpl.id } as const;
  const defaults = async () => {
    const rows = await db.column.findMany({ where: { projectId: f.project.id }, orderBy: { position: "asc" }, select: { name: true, defaultKind: { select: { name: true } } } });
    return Object.fromEntries(rows.map((c) => [c.name, c.defaultKind?.name ?? null]));
  };
  const own = (await db.taskKind.findUniqueOrThrow({ where: { id: f.kindId } })).name;
  await loginAs(admin);

  // Añadir: solo las columnas nuevas, con el tipo de la plantilla recién creado (por nombre, sin mayúsculas).
  expectOk(await applyTemplateChange(f.project.id, ref, "ADD"));
  assert.deepEqual(await defaults(), { "Por hacer": own, "En curso": null, Hecho: null, Haciendo: "Mejora", Revisión: null, Listo: null });
  expectOk(await undoTemplateChange(f.project.id));

  // Cambiar: la columna reutilizada recibe el de la plantilla; al deshacer vuelve el suyo.
  expectOk(await applyTemplateChange(f.project.id, ref, "REPLACE", { columns: { [f.columns.todo]: "t:0", [f.columns.doing]: "t:1", [f.columns.done]: "t:3" } }));
  assert.deepEqual(await defaults(), { "Por hacer": "Trámite", Haciendo: "Mejora", Revisión: null, Listo: null });
  expectOk(await undoTemplateChange(f.project.id));
  assert.deepEqual(await defaults(), { "Por hacer": own, "En curso": null, Hecho: null });
});

// Una instantánea guardada con la v1.67 puede traer un rol retirado (AGENDA, DELIVERY): deshacer la lee como «Sin rol»
// en vez de fallar entero con un valor que ya no está en el enum.
test("deshacer un cambio de plantilla cuya instantánea trae un rol retirado: la columna vuelve sin rol", async () => {
  const admin = await makeUser({ role: "ADMIN" });
  const f = await makeProject();
  await loginAs(admin);
  const tpl = await makeTemplate();
  expectOk(await applyTemplateChange(f.project.id, { source: "template", id: tpl.id }, "ADD"));
  const row = await db.projectTemplateChange.findUniqueOrThrow({ where: { projectId: f.project.id } });
  const snap = row.snapshot as { columns: { id: string; role: string }[] };
  for (const c of snap.columns) {
    if (c.id === f.columns.todo) c.role = "AGENDA";
    if (c.id === f.columns.doing) c.role = "DELIVERY";
  }
  await db.projectTemplateChange.update({ where: { projectId: f.project.id }, data: { snapshot: snap } });

  expectOk(await undoTemplateChange(f.project.id));
  const cols = await db.column.findMany({ where: { projectId: f.project.id }, select: { role: true } });
  assert.deepEqual(cols.map((c) => c.role), ["NONE", "NONE", "NONE"]);
});

test("la plantilla queda apuntada en el proyecto (Project.templateKey): cambiarla la pone, añadir solo si no había, deshacer la devuelve", async () => {
  const admin = await makeUser({ role: "ADMIN" });
  const { f } = await setup();
  await db.projectMember.create({ data: { projectId: f.project.id, userId: admin.id } });
  await loginAs(admin);
  const key = async () => (await db.project.findUniqueOrThrow({ where: { id: f.project.id }, select: { templateKey: true } })).templateKey;
  assert.equal(await key(), null);
  // Añadir lo que falte de una propia: no tenía ninguna, queda «custom».
  const tpl = await makeTemplate();
  expectOk(await applyTemplateChange(f.project.id, { source: "template", id: tpl.id }, "ADD"));
  assert.equal(await key(), "custom");
  expectOk(await undoTemplateChange(f.project.id));
  assert.equal(await key(), null);
  // Cambiar a una de serie: su clave; añadir después lo de otra no la cambia. La de serie, recién sembrada: otro fichero
  // que pasa antes en la misma base (con --shuffle) puede haberla cambiado (p. ej. con más etiquetas de las que caben).
  await db.projectTemplate.deleteMany({ where: { builtinKey: "casa-familia" } });
  expectOk(await applyTemplateChange(f.project.id, await builtinRef("casa-familia"), "REPLACE"));
  assert.equal(await key(), "casa-familia");
  expectOk(await applyTemplateChange(f.project.id, { source: "template", id: tpl.id }, "ADD"));
  assert.equal(await key(), "casa-familia");
});

test("deshacer el cambio de plantilla respeta lo que otra persona cambió después (nombre, límite, rol, orden, campos, etiqueta borrada)", async () => {
  const [ana, berto] = [await makeUser({ role: "ADMIN" }), await makeUser({ role: "ADMIN" })];
  const f = await makeProject({ members: [ana, berto] });
  const old = await db.label.create({ data: { projectId: f.project.id, name: "Vieja", color: "#ef4444" } });
  const used = await makeTask(f, { title: "Con etiqueta", columnId: f.columns.todo });
  await db.taskLabel.create({ data: { taskId: used.id, labelId: old.id } });
  const ref = { source: "template", id: (await makeTemplate()).id } as const;
  await loginAs(ana);
  expectOk(await applyTemplateChange(f.project.id, ref, "REPLACE", { columns: { [f.columns.todo]: "t:0", [f.columns.doing]: "t:1", [f.columns.done]: "t:3" } }));
  await loginAs(berto);
  expectOk(await renameColumn(f.columns.todo, "Pendientes (Berto)"));
  expectOk(await setColumnWipLimit(f.columns.todo, 7));
  expectOk(await setColumnRole(f.columns.doing, "WAITING"));
  expectOk(await deleteLabel(old.id));
  const fields = (await db.project.findUniqueOrThrow({ where: { id: f.project.id } })).taskFields;
  expectOk(await setTaskFields(f.project.id, [...fields, "client"]));
  await loginAs(ana);
  expectOk(await undoTemplateChange(f.project.id));
  const cols = Object.fromEntries((await db.column.findMany({ where: { projectId: f.project.id } })).map((c) => [c.id, c]));
  assert.equal(cols[f.columns.todo]!.name, "Pendientes (Berto)");
  assert.equal(cols[f.columns.todo]!.wipLimit, 7);
  assert.equal(cols[f.columns.doing]!.name, "En curso", "el nombre no lo tocó nadie: vuelve");
  assert.equal(cols[f.columns.doing]!.role, "WAITING");
  assert.equal(cols[f.columns.done]!.name, "Hecho");
  assert.equal(await db.label.count({ where: { projectId: f.project.id, name: "Vieja" } }), 0, "la borró otra persona: no reaparece");
  assert.ok((await db.project.findUniqueOrThrow({ where: { id: f.project.id } })).taskFields.includes("client"));
});

test("deshacer el cambio de plantilla: con las columnas reordenadas después, se queda ese orden y las posiciones no se repiten", async () => {
  const admin = await makeUser({ role: "ADMIN" });
  const f = await makeProject();
  const ref = { source: "template", id: (await makeTemplate()).id } as const;
  await loginAs(admin);
  expectOk(await applyTemplateChange(f.project.id, ref, "REPLACE", { columns: { [f.columns.todo]: "t:0", [f.columns.doing]: "t:1", [f.columns.done]: "t:3" } }));
  expectOk(await placeColumn(f.columns.done, f.columns.todo));
  expectOk(await undoTemplateChange(f.project.id));
  const cols = await db.column.findMany({ where: { projectId: f.project.id }, orderBy: { position: "asc" } });
  assert.deepEqual(cols.map((c) => c.id), [f.columns.done, f.columns.todo, f.columns.doing]);
  assert.equal(new Set(cols.map((c) => c.position)).size, 3);
});
