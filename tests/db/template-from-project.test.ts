// «Crear desde un proyecto»: el nombre propuesto para la plantilla sale en el idioma de quien la crea, y el tipo por
// defecto de cada columna viaja por nombre hasta el proyecto que se crea con ella.
import assert from "node:assert/strict";
import { test } from "node:test";
import { db, expectOk, loginAs, makeProject, makeUser } from "./helpers";
import { createProject } from "../../src/actions/projects";
import { saveTemplate, templateFromProject } from "../../src/actions/templates";
import { applyTemplateChange, undoTemplateChange } from "../../src/actions/template-apply";

test("el nombre propuesto se traduce al idioma del administrador", async () => {
  const admin = await makeUser({ role: "ADMIN" });
  const f = await makeProject({ members: [] });
  await loginAs(admin);
  assert.equal(expectOk(await templateFromProject(f.project.id)).name, `Plantilla de ${f.project.name}`);
  await db.user.update({ where: { id: admin.id }, data: { locale: "EN" } });
  await loginAs(admin);
  assert.equal(expectOk(await templateFromProject(f.project.id)).name, `${f.project.name} template`);
});

test("tipo por defecto de cada columna: la plantilla lo copia por nombre y el proyecto nuevo lo recibe (si el tipo existe)", async () => {
  const admin = await makeUser({ role: "ADMIN" });
  const f = await makeProject({ members: [] });
  await loginAs(admin);
  const general = await db.taskKind.create({ data: { name: `General ${Math.random().toString(36).slice(2, 7)}`, color: "#3b82f6", position: 99, projectId: null } });
  try {
    const own = await db.taskKind.create({ data: { name: "Cita médica", color: "#3b82f6", position: 2, projectId: f.project.id } });
    await db.column.update({ where: { id: f.columns.todo }, data: { defaultKindId: own.id } });
    await db.column.update({ where: { id: f.columns.doing }, data: { defaultKindId: general.id } });
    const input = expectOk(await templateFromProject(f.project.id));
    assert.deepEqual(input.columns.map((c) => c.defaultKind ?? null), ["Cita médica", general.name, null]);
    // Una columna con un tipo que no existe en el proyecto nuevo se queda sin él.
    input.columns[2]!.defaultKind = "No existe";
    const { id } = expectOk(await saveTemplate(input));
    const project = expectOk(await createProject("Con tipos por defecto", { templateId: id }));
    const cols = await db.column.findMany({ where: { projectId: project.id }, orderBy: { position: "asc" }, select: { defaultKind: { select: { name: true, projectId: true } } } });
    assert.deepEqual(cols.map((c) => c.defaultKind), [{ name: "Cita médica", projectId: project.id }, { name: general.name, projectId: null }, null]);
  } finally {
    await db.taskKind.delete({ where: { id: general.id } });
  }
});

test("un proyecto con dos etiquetas que solo cambian en mayúsculas da una plantilla que se puede guardar y usar", async () => {
  const admin = await makeUser({ role: "ADMIN" });
  const f = await makeProject({ members: [] });
  await loginAs(admin);
  await db.label.createMany({ data: ["Urgente", "urgente", "Érase", "Erase"].map((name) => ({ projectId: f.project.id, name, color: "#ef4444" })) });
  const input = expectOk(await templateFromProject(f.project.id));
  assert.deepEqual(input.labels.map((l) => l.name.toLowerCase()).sort(), ["erase", "urgente", "érase"]);
  const { id } = expectOk(await saveTemplate(input));
  const project = expectOk(await createProject("Desde plantilla", { templateId: id }));
  assert.equal(await db.label.count({ where: { projectId: project.id } }), 3);
});

test("días de espera, destino de las rutinas y cabecera del plan para IA: de un proyecto a la plantilla, a uno nuevo y a uno que ya existe", async () => {
  const admin = await makeUser({ role: "ADMIN" });
  const f = await makeProject({ members: [] });
  await loginAs(admin);
  await db.column.update({ where: { id: f.columns.todo }, data: { name: "Rutinas", role: "ROUTINES", routineTargetColumnId: f.columns.doing } });
  await db.column.update({ where: { id: f.columns.doing }, data: { name: "Esperando", role: "WAITING", waitingDays: 7 } });
  await db.projectReleaseTemplate.createMany({
    data: [{ projectId: f.project.id, kind: "HEADER", name: "De release", content: "a", position: 1 }, { projectId: f.project.id, kind: "PLAN_HEADER", name: "Del plan", content: "Lee **antes**", position: 1 }],
  });
  const input = expectOk(await templateFromProject(f.project.id));
  assert.deepEqual(input.columns.map((c) => [c.name, c.waitingDays ?? null, c.routineTarget ?? null]).slice(0, 2), [["Rutinas", null, "Esperando"], ["Esperando", 7, null]]);
  const { id } = expectOk(await saveTemplate(input));
  const state = async (projectId: string) => {
    const cols = await db.column.findMany({ where: { projectId }, orderBy: { position: "asc" }, select: { name: true, waitingDays: true, routineTarget: { select: { name: true, projectId: true } } } });
    for (const c of cols) if (c.routineTarget) assert.equal(c.routineTarget.projectId, projectId);
    return {
      columns: cols.filter((c) => c.waitingDays || c.routineTarget).map((c) => [c.name, c.waitingDays, c.routineTarget?.name ?? null]),
      plan: (await db.projectReleaseTemplate.findMany({ where: { projectId, kind: "PLAN_HEADER" }, select: { name: true, content: true } })),
    };
  };
  const expected = { columns: [["Rutinas", null, "Esperando"], ["Esperando", 7, null]], plan: [{ name: "Del plan", content: "Lee **antes**" }] };
  const fresh = expectOk(await createProject("Con la plantilla", { templateId: id }));
  assert.deepEqual(await state(fresh.id), expected);
  // «Aplicar plantilla», añadiendo lo que falta y cambiando a ella; deshacerlo lo quita.
  for (const mode of ["ADD", "REPLACE"] as const) {
    const g = await makeProject({ members: [] });
    const before = await state(g.project.id);
    expectOk(await applyTemplateChange(g.project.id, { source: "template", id }, mode));
    assert.deepEqual(await state(g.project.id), expected, mode);
    expectOk(await undoTemplateChange(g.project.id));
    assert.deepEqual(await state(g.project.id), before, mode);
  }
});

test("el destino de las rutinas que no vale (terminada, otra de rutinas o ninguna) se queda en la misma columna", async () => {
  const admin = await makeUser({ role: "ADMIN" });
  await loginAs(admin);
  const column = { role: "NONE" as const, isDone: false };
  for (const [target, over] of [["Hecho", { isDone: true }], ["Hecho", { role: "ROUTINES" as const }], ["No existe", {}]] as const) {
    const { id } = expectOk(await saveTemplate({ name: `Rutinas ${Math.random()}`, description: "", kinds: [], labels: [], hiddenGeneralKinds: [], columns: [{ ...column, name: "Rutinas", role: "ROUTINES", routineTarget: target }, { ...column, name: "Hecho", ...over }] }));
    const p = expectOk(await createProject("Destino que no vale", { templateId: id }));
    assert.equal(await db.column.count({ where: { projectId: p.id, routineTargetColumnId: { not: null } } }), 0);
  }
});
