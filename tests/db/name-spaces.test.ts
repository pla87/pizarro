// Caza de bugs 48a contra PostgreSQL real: los nombres se guardan con un solo espacio normal (proyectos, columnas,
// etiquetas) y un proyecto cuyo nombre guardado tiene dos espacios o uno duro se borra escribiendo lo que se ve.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { db, expectFail, expectOk, loginAs, makeProject, makeUser } from "./helpers";

const { createLabel, deleteProject, updateLabel, updateProject } = await import("../../src/actions/projects");
const { renameColumn } = await import("../../src/actions/columns");

describe("nombres con espacios dobles o duros", () => {
  test("proyecto, columna y etiqueta se guardan con un solo espacio normal", async () => {
    const owner = await makeUser();
    const f = await makeProject({ visibility: "PRIVATE", owner });
    await loginAs(owner);
    expectOk(await updateProject(f.project.id, { name: "  Mi  proyecto   web ", description: "" }));
    assert.equal((await db.project.findUniqueOrThrow({ where: { id: f.project.id } })).name, "Mi proyecto web");
    expectOk(await renameColumn(f.columns.todo, "Por  hacer"));
    assert.equal((await db.column.findUniqueOrThrow({ where: { id: f.columns.todo } })).name, "Por hacer");
    const label = expectOk(await createLabel(f.project.id, { name: "Muy  urgente", color: "#ef4444" }));
    assert.equal(label.name, "Muy urgente");
  });

  test("borrar: basta con escribir el nombre tal como se ve", async () => {
    const owner = await makeUser();
    const f = await makeProject({ visibility: "PRIVATE", owner });
    await loginAs(owner);
    // Guardado antes del arreglo (o importado) con dos espacios y uno duro.
    await db.project.update({ where: { id: f.project.id }, data: { name: "Borrar  doble espacio" } });
    expectFail(await deleteProject(f.project.id, "Borrar doble"), "El nombre no coincide.");
    expectOk(await deleteProject(f.project.id, "Borrar doble espacio"));
    assert.equal(await db.project.count({ where: { id: f.project.id } }), 0);
  });
});

describe("etiquetas que solo cambian en mayúsculas", () => {
  const red = "#ef4444";

  test("ni al crear ni al renombrar; las tildes, «%», «_» y la barra siguen distinguiendo", async () => {
    const owner = await makeUser();
    const f = await makeProject({ visibility: "PRIVATE", owner });
    await loginAs(owner);
    const add = (name: string) => createLabel(f.project.id, { name, color: red });
    expectOk(await add("Urgente"));
    expectFail(await add("Urgente"), "Ya existe una etiqueta con ese nombre.");
    expectFail(await add("URGENTE"), "Ya existe la etiqueta «Urgente».");
    expectOk(await add("Érase"));
    expectFail(await add("éRASE"), "Ya existe la etiqueta «Érase».");
    for (const name of ["Erase", "a_b", "acb", "a%", "abc", "a\\b", "ab"]) expectOk(await add(name));
    const other = expectOk(await add("Otra"));
    expectFail(await updateLabel(other.id, { name: "urgente" }), "Ya existe la etiqueta «Urgente».");
    // Sus propias mayúsculas sí se pueden cambiar.
    assert.equal(expectOk(await updateLabel(other.id, { name: "OTRA" })).name, "OTRA");
    assert.equal(await db.label.count({ where: { projectId: f.project.id } }), 10);
  });

  test("las que ya existían se conservan y se pueden recolorear", async () => {
    const owner = await makeUser();
    const f = await makeProject({ visibility: "PRIVATE", owner });
    await loginAs(owner);
    const [a, b] = await Promise.all(["Urgente", "urgente"].map((name) => db.label.create({ data: { projectId: f.project.id, name, color: "#3b82f6" } })));
    assert.equal(expectOk(await updateLabel(a!.id, { color: red })).color, red);
    assert.equal(expectOk(await updateLabel(b!.id, { name: "urgente", color: red })).color, red);
    expectOk(await updateLabel(b!.id, { name: "Prisa" }));
  });
});
