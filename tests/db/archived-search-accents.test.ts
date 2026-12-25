// Búsqueda de Archivadas: sin distinguir mayúsculas ni tildes, por título de la tarea o título/número de su release.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { db, expectOk, loginAs, makeProject, makeUser } from "./helpers";
import { getArchivedTasks } from "../../src/actions/tasks";

describe("búsqueda de archivadas", () => {
  test("ignora tildes y mayúsculas en los dos sentidos, y busca también por la release", async () => {
    const user = await makeUser();
    const f = await makeProject({ members: [user] });
    await loginAs(user);
    const base = { projectId: f.project.id, columnId: f.columns.todo, kindId: f.kindId };
    const at = (i: number) => new Date(Date.now() - i * 1000);
    const camion = await db.task.create({ data: { ...base, title: "Revisar el CAMIÓN de reparto", position: 10, archivedAt: at(1) } });
    const pinguino = await db.task.create({ data: { ...base, title: "Pingüino 50% listo_ya", position: 20, archivedAt: at(2) } });
    const viaRelease = await db.task.create({ data: { ...base, title: "Otra", position: 30, archivedAt: at(3) } });
    await db.task.create({ data: { ...base, title: "Camión sin archivar", position: 40 } });
    await db.release.create({ data: { projectId: f.project.id, number: 7, title: "Edición de otoño", content: "", tasks: { create: [{ taskId: viaRelease.id, title: "Otra", kindName: "X" }] } } });
    const titles = async (query: string) => expectOk(await getArchivedTasks(f.project.id, { query })).items.map((i) => i.id);

    assert.deepEqual(await titles("camion"), [camion.id]);
    assert.deepEqual(await titles("Camión"), [camion.id]);
    assert.deepEqual(await titles("PINGUINO"), [pinguino.id]);
    assert.deepEqual(await titles("edicion de OTOÑO"), [viaRelease.id]);
    assert.deepEqual(await titles("R7"), [viaRelease.id]);
    // % y _ se buscan como texto, no como comodines de LIKE.
    assert.deepEqual(await titles("50%"), [pinguino.id]);
    assert.deepEqual(await titles("ping_ino"), []);
    assert.deepEqual(await titles("listo_ya"), [pinguino.id]);
    // Las palabras, en cualquier orden y sin ir seguidas, como en el tablero; tienen que estar todas.
    assert.deepEqual(await titles("reparto  camion"), [camion.id]);
    assert.deepEqual(await titles("otoño edicion"), [viaRelease.id]);
    assert.deepEqual(await titles("reparto pinguino"), []);
  });

  test("las letras de otras lenguas se encuentran sin su signo (y con él), también más allá de las recientes", async () => {
    const user = await makeUser();
    const f = await makeProject({ members: [user] });
    await loginAs(user);
    const base = { projectId: f.project.id, columnId: f.columns.todo, kindId: f.kindId };
    const now = Date.now();
    const near = await db.task.create({ data: { ...base, title: "Llamar a Søren Łukasz de Åre", position: 1, archivedAt: new Date(now) } });
    const ids = async (query: string) => expectOk(await getArchivedTasks(f.project.id, { query })).items.map((i) => i.id);
    for (const q of ["soren", "SØREN", "lukasz soren", "łukasz", "are"]) assert.deepEqual(await ids(q), [near.id], q);
    await db.task.createMany({ data: Array.from({ length: 600 }, (_, i) => ({ ...base, title: `Relleno ${i}`, position: 10 + i, archivedAt: new Date(now - 2000 - i * 1000) })) });
    const far = await db.task.create({ data: { ...base, title: "Škoda en la Hauptstraße de Søren", position: 9000, archivedAt: new Date(now - 900_000) } });
    assert.deepEqual(await ids("soren"), [near.id, far.id]);
    for (const q of ["skoda", "hauptstrasse", "hauptstraße", "skoda soren", "stras"]) assert.deepEqual(await ids(q), [far.id], q);
  });

  test("con búsqueda pagina igual por claves", async () => {
    const user = await makeUser();
    const f = await makeProject({ members: [user] });
    await loginAs(user);
    const rows = Array.from({ length: 103 }, (_, i) => ({ projectId: f.project.id, columnId: f.columns.todo, kindId: f.kindId, title: i % 2 ? `Acción ${i}` : `Otra ${i}`, position: (i + 1) * 10, archivedAt: new Date(Date.now() - i * 1000) }));
    await db.task.createMany({ data: rows });
    const p1 = expectOk(await getArchivedTasks(f.project.id, { query: "accion" }));
    assert.equal(p1.items.length, 51);
    assert.equal(p1.nextCursor, null);
    const many = Array.from({ length: 150 }, (_, i) => ({ projectId: f.project.id, columnId: f.columns.todo, kindId: f.kindId, title: `Reunión ${i}`, position: 5000 + i, archivedAt: new Date(Date.now() - 200_000 - i * 1000) }));
    await db.task.createMany({ data: many });
    const r1 = expectOk(await getArchivedTasks(f.project.id, { query: "reunion" }));
    assert.equal(r1.items.length, 100);
    assert.ok(r1.nextCursor);
    const r2 = expectOk(await getArchivedTasks(f.project.id, { query: "reunion", cursor: r1.nextCursor }));
    assert.equal(r2.items.length, 50);
    assert.equal(r2.nextCursor, null);
    assert.equal(new Set([...r1.items, ...r2.items].map((i) => i.id)).size, 150);
  });

  test("más allá de las 500 más recientes: busca con el índice trigram (también por release y paginando)", async () => {
    const user = await makeUser();
    const f = await makeProject({ members: [user] });
    await loginAs(user);
    const base = { projectId: f.project.id, columnId: f.columns.todo, kindId: f.kindId };
    const now = Date.now();
    // 600 recientes que no coinciden y, detrás, 130 «Zéfiro» (más de una página) y una que solo coincide por su release.
    await db.task.createMany({ data: Array.from({ length: 600 }, (_, i) => ({ ...base, title: `Reciente ${i}`, position: i, archivedAt: new Date(now - i * 1000) })) });
    await db.task.createMany({ data: Array.from({ length: 130 }, (_, i) => ({ ...base, title: `Revisar ZÉFIRO ${i}`, position: 1000 + i, archivedAt: new Date(now - 700_000 - i * 1000) })) });
    const old = await db.task.create({ data: { ...base, title: "Vieja", position: 5000, archivedAt: new Date(now - 900_000) } });
    await db.release.create({ data: { projectId: f.project.id, number: 42, title: "Lanzamiento de invierno", content: "", tasks: { create: [{ taskId: old.id, title: "Vieja", kindName: "X" }] } } });
    // Otra activa del mismo título no sale.
    await db.task.create({ data: { ...base, title: "Zefiro activa", position: 6000 } });

    const p1 = expectOk(await getArchivedTasks(f.project.id, { query: "zefiro" }));
    assert.equal(p1.items.length, 100);
    assert.ok(p1.nextCursor);
    const p2 = expectOk(await getArchivedTasks(f.project.id, { query: "zefiro", cursor: p1.nextCursor }));
    assert.equal(p2.items.length, 30);
    assert.equal(p2.nextCursor, null);
    assert.equal(new Set([...p1.items, ...p2.items].map((i) => i.id)).size, 130);
    assert.deepEqual(expectOk(await getArchivedTasks(f.project.id, { query: "INVIERNO" })).items.map((i) => i.id), [old.id]);
    assert.deepEqual(expectOk(await getArchivedTasks(f.project.id, { query: "R42" })).items.map((i) => i.id), [old.id]);
    // Y una página llena desde las recientes (paso 1), en orden.
    const rec = expectOk(await getArchivedTasks(f.project.id, { query: "reciente" }));
    assert.equal(rec.items.length, 100);
    assert.equal(rec.items[0]!.title, "Reciente 0");

    // El índice parcial de la migración 20261213100000 indexa la misma expresión que la consulta (con tan pocas filas el
    // planificador elige otros caminos, así que se comprueba la definición; el plan con 20.000 archivadas está medido en
    // el comentario de archivedMatchIds).
    const [idx] = await db.$queryRaw<{ def: string }[]>`SELECT indexdef AS "def" FROM pg_indexes WHERE indexname = 'Task_title_fold_idx'`;
    assert.ok(idx, "la migración crea Task_title_fold_idx (pg_trgm disponible en las pruebas)");
    assert.match(idx.def, /USING gin \(translate\(lower\(title\), 'áàäâãéèëêíìïîóòöôõúùüûñçÁÀÄÂÃÉÈËÊÍÌÏÎÓÒÖÔÕÚÙÜÛÑÇ'::text, 'aaaaaeeeeiiiiooooouuuuncaaaaaeeeeiiiiooooouuuunc'::text\) gin_trgm_ops\) WHERE \("archivedAt" IS NOT NULL\)/);
  });

  test("con menciones: busca en lo que se lee y por el nombre actual, no en el marcado que las guarda", async () => {
    const user = await makeUser();
    const ana = await makeUser({ name: "Ana Pérez" });
    const f = await makeProject({ members: [user, ana] });
    await loginAs(user);
    const base = { projectId: f.project.id, columnId: f.columns.todo, kindId: f.kindId };
    const now = Date.now();
    const title = `Llamar a @[Ana Pérez](user:${ana.id}) mañana`;
    const recent = await db.task.create({ data: { ...base, title, position: 1, archivedAt: new Date(now) } });
    await db.task.create({ data: { ...base, title: "El user de pruebas", position: 2, archivedAt: new Date(now - 1000) } });
    const ids = async (query: string) => expectOk(await getArchivedTasks(f.project.id, { query })).items.map((i) => i.id);
    const check = async (all: string[], label: string) => {
      for (const q of ["ana perez", "a @ana perez mañana", "llamar a @", "@ANA"]) assert.deepEqual(await ids(q), all, `${label}: ${q}`);
      for (const q of ["](", "@[", "(user:", ana.id]) assert.deepEqual(await ids(q), [], `${label}: ${q}`);
      assert.equal((await ids("user")).length, 1, `${label}: «user» solo donde se lee`);
      // Cambia de nombre: el título conserva el antiguo (es lo que se lee) y se encuentra por los dos.
      await db.user.update({ where: { id: ana.id }, data: { name: "Lucía Gómez" } });
      for (const q of ["lucia gomez", "a @lucia gomez manana", "ana perez"]) assert.deepEqual(await ids(q), all, `${label}: ${q}`);
      await db.user.update({ where: { id: ana.id }, data: { name: "Ana Pérez" } });
    };
    await check([recent.id], "entre las recientes");
    // Y más allá de las 500 más recientes, que se buscan con el índice.
    await db.task.createMany({ data: Array.from({ length: 600 }, (_, i) => ({ ...base, title: `Relleno ${i}`, position: 10 + i, archivedAt: new Date(now - 2000 - i * 1000) })) });
    const old = await db.task.create({ data: { ...base, title, position: 9000, archivedAt: new Date(now - 900_000) } });
    await check([recent.id, old.id], "más atrás");
  });

  test("las conexiones de la app usan random_page_cost=1.1 (disco SSD)", async () => {
    const [row] = await db.$queryRawUnsafe<{ random_page_cost: string }[]>("SHOW random_page_cost");
    assert.equal(row!.random_page_cost, "1.1");
  });
});
