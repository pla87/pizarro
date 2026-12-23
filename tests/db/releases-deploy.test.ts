// Despliegue de releases: tareas que ya no están y despliegues simultáneos, contra PostgreSQL real.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { afterDone, db, expectFail, expectOk, loginAs, makeProject, makeTask, makeUser, waitForLockWaiter } from "./helpers";
import { countReleasesOn, deleteRelease, deployRelease, getReleaseTaskDetails } from "../../src/actions/releases";
import { RELEASE_CONTENT_MAX, RELEASE_MAX_ATTACHMENT_TASKS, RELEASE_MAX_TASKS } from "../../src/lib/release";
import { redoChecked, undoLast } from "../../src/actions/undo";
import { discardUndo } from "../../src/lib/undo";
import { releaseAttachmentFileSize, saveReleaseAttachmentFile } from "../../src/lib/uploads";

async function setup() {
  const user = await makeUser();
  const f = await makeProject({ members: [user] });
  const prod = await db.column.create({ data: { projectId: f.project.id, name: "En producción", position: 4000, role: "IN_PRODUCTION" } });
  await loginAs(user);
  return { f, prod };
}

describe("deployRelease", () => {
  test("rechaza el despliegue si alguna tarea se archivó o borró mientras tanto (y no crea la release)", async () => {
    const { f } = await setup();
    const ok = await makeTask(f, { columnId: f.columns.done });
    const archived = await makeTask(f, { columnId: f.columns.done });
    const deleted = await makeTask(f, { columnId: f.columns.done });
    await db.task.update({ where: { id: archived.id }, data: { archivedAt: new Date() } });
    await db.task.delete({ where: { id: deleted.id } });
    const input = { projectId: f.project.id, title: "R", content: "Cambios", destination: "IN_PRODUCTION" as const };
    expectFail(await deployRelease({ ...input, taskIds: [ok.id, archived.id] }), /Una de las tareas ya no está en el tablero/);
    expectFail(await deployRelease({ ...input, taskIds: [ok.id, archived.id, deleted.id] }), /2 de las tareas ya no están/);
    assert.equal(await db.release.count({ where: { projectId: f.project.id } }), 0);
    assert.equal((await db.task.findUniqueOrThrow({ where: { id: ok.id } })).columnId, f.columns.done);
    // Una tarea repetida en la lista no cuenta como perdida.
    expectOk(await deployRelease({ ...input, taskIds: [ok.id, ok.id] }));
  });

  test("rechaza una release sin tareas (no gasta un número)", async () => {
    const { f } = await setup();
    expectFail(await deployRelease({ projectId: f.project.id, title: "R", content: "Cambios", destination: "IN_PRODUCTION", taskIds: [] }), /Elige alguna tarea para la release/);
    assert.equal(await db.release.count({ where: { projectId: f.project.id } }), 0);
  });

  test("rechaza el despliegue si otra persona movió alguna tarea de columna desde que se generó el texto", async () => {
    const { f, prod } = await setup();
    const a = await makeTask(f, { title: "A", columnId: f.columns.done });
    const b = await makeTask(f, { title: "B", columnId: f.columns.done });
    // Al generar, las dos estaban en la columna de la release; luego otra persona devuelve «B» a «En curso».
    const columns = [{ taskId: a.id, columnId: f.columns.done }, { taskId: b.id, columnId: f.columns.done }];
    await db.task.update({ where: { id: b.id }, data: { columnId: f.columns.doing } });
    const input = { projectId: f.project.id, title: "R", content: "Cambios", destination: "IN_PRODUCTION" as const, taskIds: [a.id, b.id] };
    expectFail(await deployRelease({ ...input, columns }), /Una de las tareas se ha movido a otra columna mientras tanto: vuelve a generar la release/);
    assert.equal(await db.release.count({ where: { projectId: f.project.id } }), 0);
    // Nada sale a producción ni se renombra.
    const rows = await db.task.findMany({ where: { id: { in: [a.id, b.id] } }, orderBy: { title: "asc" } });
    assert.deepEqual(rows.map((r) => [r.title, r.columnId]), [["A", f.columns.done], ["B", f.columns.doing]]);
    await db.task.update({ where: { id: a.id }, data: { columnId: f.columns.todo } });
    expectFail(await deployRelease({ ...input, columns }), /2 de las tareas se han movido a otra columna/);
    // Con lo que hay ahora (texto generado de nuevo) sí se despliega.
    const fresh = [{ taskId: a.id, columnId: f.columns.todo }, { taskId: b.id, columnId: f.columns.doing }];
    expectOk(await deployRelease({ ...input, columns: fresh }));
    assert.equal((await db.task.findUniqueOrThrow({ where: { id: b.id } })).columnId, prod.id);
  });

  // Antes no se comprobaba: la tarea salía con el código del tipo nuevo (R1C1) y las notas y los adjuntos decían R1F1.
  test("rechaza el despliegue si otra persona cambió el tipo de alguna tarea desde que se generó el texto", async () => {
    const { f, prod } = await setup();
    const fix = await db.taskKind.create({ data: { name: "Corrección", color: "#3b82f6", position: 2, projectId: f.project.id } });
    const a = await makeTask(f, { title: "A", columnId: f.columns.done });
    const b = await makeTask(f, { title: "B", columnId: f.columns.done });
    const kinds = [{ taskId: a.id, kindId: f.kindId }, { taskId: b.id, kindId: f.kindId }];
    const input = { projectId: f.project.id, title: "R", content: "- A\n- B", destination: "IN_PRODUCTION" as const, taskIds: [a.id, b.id] };
    await db.task.update({ where: { id: b.id }, data: { kindId: fix.id } });
    expectFail(await deployRelease({ ...input, kinds }), /Una de las tareas ha cambiado de tipo mientras tanto: vuelve a generar la release/);
    // También si el cambio llega mientras el despliegue espera el candado de la tarea.
    await db.task.update({ where: { id: b.id }, data: { kindId: f.kindId } });
    let pending: ReturnType<typeof deployRelease> | null = null;
    await db.$transaction(async (tx) => {
      await tx.task.update({ where: { id: a.id }, data: { kindId: fix.id }, select: { id: true } });
      pending = deployRelease({ ...input, kinds });
      await waitForLockWaiter();
    }, { timeout: 10_000 });
    expectFail(await pending!, /Una de las tareas ha cambiado de tipo/);
    assert.equal(await db.release.count({ where: { projectId: f.project.id } }), 0);
    const rows = await db.task.findMany({ where: { id: { in: [a.id, b.id] } }, orderBy: { title: "asc" } });
    assert.deepEqual(rows.map((r) => [r.title, r.columnId]), [["A", f.columns.done], ["B", f.columns.done]]);
    // Con el texto generado de nuevo, sí.
    expectOk(await deployRelease({ ...input, kinds: [{ taskId: a.id, kindId: fix.id }, { taskId: b.id, kindId: f.kindId }] }));
    assert.equal((await db.task.findUniqueOrThrow({ where: { id: a.id } })).columnId, prod.id);
  });

  test("rechaza el despliegue si se ha renombrado un tipo desde que se generó el texto (el código de la tarjeta sería otro)", async () => {
    const { f } = await setup();
    const kind = await db.taskKind.create({ data: { name: "Funcionalidad propia", color: "#3b82f6", position: 0, projectId: f.project.id } });
    const a = await makeTask(f, { title: "A", columnId: f.columns.done });
    await db.task.update({ where: { id: a.id }, data: { kindId: kind.id } });
    const input = { projectId: f.project.id, title: "R", content: "- A", destination: "IN_PRODUCTION" as const, taskIds: [a.id], kinds: [{ taskId: a.id, kindId: kind.id }] };
    await db.taskKind.update({ where: { id: kind.id }, data: { name: "Novedad" } });
    expectFail(await deployRelease({ ...input, codes: [{ taskId: a.id, code: "R1F1" }] }), /códigos del texto ya no coinciden/);
    assert.equal((await db.task.findUniqueOrThrow({ where: { id: a.id } })).title, "A");
    expectOk(await deployRelease({ ...input, codes: [{ taskId: a.id, code: "R1N1" }] }));
    assert.equal((await db.task.findUniqueOrThrow({ where: { id: a.id } })).title, "R1N1: A");
  });

  test("rechaza el despliegue si otra persona renombró alguna tarea desde que se generó el texto (título viejo en las notas)", async () => {
    const { f, prod } = await setup();
    const a = await makeTask(f, { title: "A", columnId: f.columns.done });
    const b = await makeTask(f, { title: "B", columnId: f.columns.done });
    const columns = [{ taskId: a.id, columnId: f.columns.done }, { taskId: b.id, columnId: f.columns.done }];
    const titles = [{ taskId: a.id, title: "A" }, { taskId: b.id, title: "B" }];
    // Al generar se llamaba «B»; luego otra persona la renombra.
    await db.task.update({ where: { id: b.id }, data: { title: "B renombrada" } });
    const input = { projectId: f.project.id, title: "R", content: "- A\n- B", destination: "IN_PRODUCTION" as const, taskIds: [a.id, b.id], columns };
    expectFail(await deployRelease({ ...input, titles }), /Una de las tareas ha cambiado de título mientras tanto: vuelve a generar la release/);
    assert.equal(await db.release.count({ where: { projectId: f.project.id } }), 0);
    await db.task.update({ where: { id: a.id }, data: { title: "A renombrada" } });
    expectFail(await deployRelease({ ...input, titles }), /2 de las tareas han cambiado de título/);
    // Nada sale a producción ni se renombra.
    const rows = await db.task.findMany({ where: { id: { in: [a.id, b.id] } }, orderBy: { title: "asc" } });
    assert.deepEqual(rows.map((r) => [r.title, r.columnId]), [["A renombrada", f.columns.done], ["B renombrada", f.columns.done]]);
    // Con el texto generado de nuevo (títulos de ahora) sí se despliega, y el histórico lleva esos títulos.
    const fresh = [{ taskId: a.id, title: "A renombrada" }, { taskId: b.id, title: "B renombrada" }];
    const res = expectOk(await deployRelease({ ...input, titles: fresh }));
    const kept = await db.releaseTask.findMany({ where: { releaseId: res.releaseId }, orderBy: { title: "asc" } });
    assert.deepEqual(kept.map((k) => k.title), ["A renombrada", "B renombrada"]);
    assert.equal((await db.task.findUniqueOrThrow({ where: { id: b.id } })).columnId, prod.id);
  });

  test("los códigos del título no dependen del idioma de quien despliega (nombre guardado del tipo)", async () => {
    const user = await makeUser();
    await db.user.update({ where: { id: user.id }, data: { locale: "EN" } });
    const f = await makeProject({ members: [user] });
    await db.column.create({ data: { projectId: f.project.id, name: "En producción", position: 4000, role: "IN_PRODUCTION" } });
    await loginAs(user);
    const fix = await makeTask(f, { title: "Arreglo", columnId: f.columns.done });
    await db.task.update({ where: { id: fix.id }, data: { kindId: "kind_correccion" } });
    expectOk(await deployRelease({ projectId: f.project.id, title: "R", content: "Cambios", destination: "IN_PRODUCTION", taskIds: [fix.id] }));
    // En inglés el tipo se ve como «Bug fix», pero el código sale de «Corrección» (R1C1, no R1B1), como en español.
    assert.equal((await db.task.findUniqueOrThrow({ where: { id: fix.id } })).title, "R1C1: Arreglo");
  });

  test("dos despliegues a la vez del mismo proyecto salen con números consecutivos", async () => {
    const { f } = await setup();
    const a = await makeTask(f, { columnId: f.columns.done });
    const b = await makeTask(f, { columnId: f.columns.done });
    const input = { projectId: f.project.id, content: "Cambios", destination: "IN_PRODUCTION" as const };
    const results = await Promise.all([
      deployRelease({ ...input, title: "A", taskIds: [a.id] }),
      deployRelease({ ...input, title: "B", taskIds: [b.id] }),
    ]);
    for (const r of results) expectOk(r);
    const numbers = (await db.release.findMany({ where: { projectId: f.project.id }, select: { number: true } })).map((r) => r.number).sort();
    assert.deepEqual(numbers, [1, 2]);
  });

  test("al desplegar, las tareas que salen llevan el código de la release en el título y deshacer lo restaura", async () => {
    const { f, prod } = await setup();
    const a = await makeTask(f, { title: "Uno", columnId: f.columns.done, position: 1000 });
    const b = await makeTask(f, { title: "R1F9: Dos", columnId: f.columns.done, position: 2000 });
    const fija = await makeTask(f, { title: "Fija", columnId: f.columns.done, position: 3000 });
    await db.task.update({ where: { id: fija.id }, data: { evergreen: true } });
    const res = expectOk(await deployRelease({ projectId: f.project.id, title: "R", content: "Cambios", destination: "IN_PRODUCTION", taskIds: [a.id, b.id, fija.id] }));
    const titles = async () => Object.fromEntries((await db.task.findMany({ where: { id: { in: [a.id, b.id, fija.id] } } })).map((t) => [t.id, t.title]));
    let now = await titles();
    assert.match(now[a.id]!, /^R1[A-Z]+1: Uno$/);
    // Un código anterior se conserva detrás del nuevo; la fija no se renombra.
    assert.match(now[b.id]!, /^R1[A-Z]+2: R1F9: Dos$/);
    assert.equal(now[fija.id], "Fija");
    // El texto del histórico conserva el título tal cual lo vio la release.
    const rts = await db.releaseTask.findMany({ where: { releaseId: res.releaseId }, orderBy: { title: "asc" } });
    assert.deepEqual(rts.map((r) => r.title).sort(), ["Fija", "R1F9: Dos", "Uno"]);
    assert.equal((await db.task.findUniqueOrThrow({ where: { id: a.id } })).columnId, prod.id);
    expectOk(await undoLast(f.project.id));
    now = await titles();
    assert.deepEqual(now, { [a.id]: "Uno", [b.id]: "R1F9: Dos", [fija.id]: "Fija" });
    assert.equal((await db.task.findUniqueOrThrow({ where: { id: a.id } })).columnId, f.columns.done);
  });
});

describe("numeración y historial de un despliegue", () => {
  test("borrar la release más reciente no libera su número (sus tareas conservan el código); deshacer un despliegue sí", async () => {
    const { f } = await setup();
    const day = new Date().toISOString().slice(0, 10);
    const next = async () => expectOk(await countReleasesOn({ projectId: f.project.id, dayIso: day })).nextNumber;
    const deploy = async (title: string) => {
      const t = await makeTask(f, { title, columnId: f.columns.done });
      return expectOk(await deployRelease({ projectId: f.project.id, title, content: "x", destination: "IN_PRODUCTION", taskIds: [t.id] }));
    };
    await deploy("Uno");
    const second = await deploy("Dos");
    assert.equal(await next(), 3);
    expectOk(await deleteRelease(second.releaseId));
    assert.equal(await next(), 3, "el 2 ya está en los títulos de sus tareas");
    // Un número con el que se generó el texto antes de borrar (2) ya no vale.
    const t = await makeTask(f, { title: "Tres", columnId: f.columns.done });
    expectFail(await deployRelease({ projectId: f.project.id, title: "Tres", content: "x", destination: "IN_PRODUCTION", taskIds: [t.id], number: 2 }), /vuelve a generar el texto/);
    expectOk(await deployRelease({ projectId: f.project.id, title: "Tres", content: "x", destination: "IN_PRODUCTION", taskIds: [t.id], number: 3 }));
    assert.match((await db.task.findUniqueOrThrow({ where: { id: t.id } })).title, /^R3[A-Z]+1: Tres$/);
    // Deshacer el despliegue quita la release y el código de los títulos: el 3 vuelve a estar libre.
    expectOk(await undoLast(f.project.id));
    assert.equal(await next(), 3);
    // Borrar una release anterior a la última no cambia nada.
    const rows = await db.release.findMany({ where: { projectId: f.project.id }, orderBy: { number: "asc" } });
    assert.deepEqual(rows.map((r) => r.number), [1]);
    expectOk(await deleteRelease(rows[0]!.id));
    assert.equal(await next(), 3);
  });

  test("dos personas borran la misma release a la vez: las dos reciben «borrada» (no «Los datos han cambiado»)", async () => {
    const { f } = await setup();
    const t = await makeTask(f, { title: "Uno", columnId: f.columns.done });
    const { releaseId } = expectOk(await deployRelease({ projectId: f.project.id, title: "Uno", content: "x", destination: "IN_PRODUCTION", taskIds: [t.id] }));
    const [a, b] = await Promise.all([deleteRelease(releaseId), deleteRelease(releaseId)]);
    assert.deepEqual([expectOk(a), expectOk(b)], [{ id: releaseId }, { id: releaseId }]);
    assert.equal(await db.release.count({ where: { id: releaseId } }), 0);
    // Y una pestaña sin refrescar que la borra después, igual.
    assert.deepEqual(expectOk(await deleteRelease(releaseId)), { id: releaseId });
  });

  test("cada tarea que sale apunta en su historial el movimiento a «En producción» o el archivado; deshacer lo quita", async () => {
    const { f, prod } = await setup();
    const a = await makeTask(f, { title: "A", columnId: f.columns.done, position: 1000 });
    const b = await makeTask(f, { title: "B", columnId: f.columns.done, position: 2000 });
    const fija = await makeTask(f, { title: "Fija", columnId: f.columns.done, position: 3000 });
    await db.task.update({ where: { id: fija.id }, data: { evergreen: true } });
    const events = async () => (await db.taskEvent.findMany({ where: { projectId: f.project.id }, orderBy: { taskId: "asc" } })).map((e) => [e.taskId, e.code, JSON.parse(e.label)]);
    expectOk(await deployRelease({ projectId: f.project.id, title: "Semana", content: "x", destination: "IN_PRODUCTION", taskIds: [a.id, b.id, fija.id] }));
    const label = { k: "Movió la tarea a «{to}» al desplegar la release «{title}»", p: { to: "En producción", title: "Semana" } };
    assert.deepEqual(await events(), [[a.id, "move", label], [b.id, "move", label]].sort((x, y) => String(x[0]).localeCompare(String(y[0]))));
    assert.equal((await db.task.findUniqueOrThrow({ where: { id: a.id } })).columnId, prod.id);
    expectOk(await undoLast(f.project.id));
    assert.deepEqual(await events(), []);
    expectOk(await deployRelease({ projectId: f.project.id, title: "Archivo", content: "x", destination: "ARCHIVE", taskIds: [a.id] }));
    assert.deepEqual(await events(), [[a.id, "archive", { k: "Archivó la tarea al desplegar la release «{title}»", p: { title: "Archivo" } }]]);
  });
});

describe("deshacer un despliegue", () => {
  test("rehacer un despliegue deshecho devuelve la release tal como estaba (texto, número, tareas y copias de adjuntos)", async () => {
    const { f, prod } = await setup();
    const a = await makeTask(f, { title: "Arreglar", columnId: f.columns.done, position: 1000 });
    const { releaseId } = expectOk(await deployRelease({ projectId: f.project.id, title: "Semana", content: "Texto que se generó entonces", destination: "IN_PRODUCTION", taskIds: [a.id] }));
    // Una copia de adjunto ya terminada (la copia real en segundo plano no hace falta aquí).
    const att = await db.releaseAttachment.create({ data: { releaseId, fileName: "F1_captura.webp", size: 4, isImage: true, position: 1 } });
    await saveReleaseAttachmentFile(att.id, Buffer.from("webp"));
    const before = await db.release.findUniqueOrThrow({ where: { id: releaseId }, include: { tasks: true, attachments: true } });
    const codedTitle = (await db.task.findUniqueOrThrow({ where: { id: a.id } })).title;
    expectOk(await undoLast(f.project.id));
    assert.equal(await db.release.count({ where: { id: releaseId } }), 0);
    assert.equal(await releaseAttachmentFileSize(att.id), 4, "la copia se queda en el disco mientras se pueda rehacer");
    expectOk(await redoChecked(f.project.id));
    const after = await db.release.findUniqueOrThrow({ where: { id: releaseId }, include: { tasks: true, attachments: true } });
    assert.deepEqual(after, before);
    const task = await db.task.findUniqueOrThrow({ where: { id: a.id } });
    assert.equal(task.title, codedTitle);
    assert.equal(task.columnId, prod.id);
    // Y se puede volver a deshacer y rehacer.
    expectOk(await undoLast(f.project.id));
    expectOk(await redoChecked(f.project.id));
    assert.equal(await db.release.count({ where: { id: releaseId } }), 1);
  });

  test("una release deshecha cuya entrada de rehacer se descarta borra sus copias de adjuntos del disco", async () => {
    const { f } = await setup();
    const a = await makeTask(f, { columnId: f.columns.done });
    const { releaseId } = expectOk(await deployRelease({ projectId: f.project.id, title: "R", content: "x", destination: "IN_PRODUCTION", taskIds: [a.id] }));
    const att = await db.releaseAttachment.create({ data: { releaseId, fileName: "F1_a.webp", size: 4, isImage: true, position: 1 } });
    await saveReleaseAttachmentFile(att.id, Buffer.from("webp"));
    expectOk(await undoLast(f.project.id));
    assert.equal(await releaseAttachmentFileSize(att.id), 4);
    await discardUndo({ projectId: f.project.id, kind: "REDO" });
    assert.equal(await releaseAttachmentFileSize(att.id), null);
  });

  test("si mientras tanto otra release ocupa su número, rehacer no la duplica", async () => {
    const { f } = await setup();
    const a = await makeTask(f, { columnId: f.columns.done });
    const { releaseId } = expectOk(await deployRelease({ projectId: f.project.id, title: "R", content: "x", destination: "IN_PRODUCTION", taskIds: [a.id] }));
    const { number } = await db.release.findUniqueOrThrow({ where: { id: releaseId } });
    expectOk(await undoLast(f.project.id));
    // Otra persona despliega entretanto (directamente en la base: una acción propia vaciaría la pila de rehacer).
    await db.release.create({ data: { projectId: f.project.id, number, title: "Otra", content: "y" } });
    const before = await db.task.findUniqueOrThrow({ where: { id: a.id }, select: { title: true, columnId: true } });
    const res = await redoChecked(f.project.id);
    assert.equal(res.ok, false);
    assert.equal(await db.release.count({ where: { projectId: f.project.id, number } }), 1);
    assert.equal(await db.release.count({ where: { id: releaseId } }), 0);
    // Y las tareas no vuelven a producción con el código de la otra release: no se aplica nada.
    assert.deepEqual(await db.task.findUniqueOrThrow({ where: { id: a.id }, select: { title: true, columnId: true } }), before);
  });

  test("si mientras tanto se desplegó y se borró del histórico otra con su número, rehacer no lo reutiliza", async () => {
    const { f } = await setup();
    const a = await makeTask(f, { columnId: f.columns.done });
    const { releaseId } = expectOk(await deployRelease({ projectId: f.project.id, title: "R", content: "x", destination: "IN_PRODUCTION", taskIds: [a.id] }));
    const { number } = await db.release.findUniqueOrThrow({ where: { id: releaseId } });
    expectOk(await undoLast(f.project.id));
    // Número retirado (como al borrar del histórico una release con ese número).
    await db.appState.upsert({ where: { key: `release-number:${f.project.id}` }, create: { key: `release-number:${f.project.id}`, value: String(number) }, update: { value: String(number) } });
    const res = await redoChecked(f.project.id);
    assert.equal(res.ok, false);
    assert.equal(await db.release.count({ where: { id: releaseId } }), 0);
  });

  test("texto de más de 200.000 caracteres: lo rechaza diciendo cuánto tiene y cuánto cabe (antes «El contenido es demasiado largo.»)", async () => {
    const { f } = await setup();
    const a = await makeTask(f, { columnId: f.columns.done });
    const input = { projectId: f.project.id, title: "R", destination: "IN_PRODUCTION" as const, taskIds: [a.id] };
    expectFail(await deployRelease({ ...input, content: "x".repeat(RELEASE_CONTENT_MAX + 1) }), /^La release tiene 200\.001 caracteres y en el histórico caben como mucho 200\.000: para desplegarla, recorta el texto o genera una con menos tareas\./);
    assert.equal(await db.release.count({ where: { projectId: f.project.id } }), 0);
    // Justo en el tope, sí.
    expectOk(await deployRelease({ ...input, content: "x".repeat(RELEASE_CONTENT_MAX) }));
  });

  test("códigos con el número de 7 cifras que deja la importación (R1000001F1): se aceptan (antes solo hasta R99999)", async () => {
    const { f } = await setup();
    const a = await makeTask(f, { columnId: f.columns.done });
    const input = { projectId: f.project.id, title: "R", content: "x", destination: "IN_PRODUCTION" as const, taskIds: [a.id] };
    // 8 cifras no: más de lo que deja la importación.
    expectFail(await deployRelease({ ...input, attachments: [{ taskId: a.id, code: "R10000000F1" }] }));
    assert.equal(await db.release.count({ where: { projectId: f.project.id } }), 0);
    expectOk(await deployRelease({ ...input, attachments: [{ taskId: a.id, code: "R1000001F1" }] }));
  });

  test("aviso de cuota: el uso que da ya suma las copias de los adjuntos (antes «supera su cuota (0,6 de 1 MB)»)", async () => {
    const { f } = await setup();
    await db.project.update({ where: { id: f.project.id }, data: { storageQuotaMb: 1 } });
    const a = await makeTask(f, { columnId: f.columns.done });
    // 0,6 MB de adjuntos: con su copia en la release, 1,2 MB de una cuota de 1 MB (el fichero no existe: la copia falla, da igual).
    await db.taskAttachment.create({ data: { taskId: a.id, originalName: "grande.pdf", isImage: false, mimeType: "application/pdf", size: Math.round(0.6 * 1024 * 1024) } });
    const res = expectOk(await deployRelease({ projectId: f.project.id, title: "R", content: "x", destination: "IN_PRODUCTION", taskIds: [a.id], attachments: [{ taskId: a.id, code: "F1" }] }));
    await afterDone();
    assert.deepEqual(res.storageWarning, { usedMb: 1.2, limitMb: 1 });
    assert.ok(res.storageWarning!.usedMb > res.storageWarning!.limitMb);
  });

  test("aviso de cuota: solo cuenta los adjuntos que se van a copiar (tareas de la release y de su proyecto)", async () => {
    const { f } = await setup();
    await db.project.update({ where: { id: f.project.id }, data: { storageQuotaMb: 1 } });
    const a = await makeTask(f, { columnId: f.columns.done });
    // El navegador manda la lista de adjuntos: una tarea que no está en la release (aquí, de otro proyecto) no se copia
    // y no debe sumar al aviso (antes salía «supera su cuota (1,5 de 1 MB)»).
    const other = await makeProject();
    const x = await makeTask(other);
    await db.taskAttachment.create({ data: { taskId: x.id, originalName: "ajeno.pdf", isImage: false, mimeType: "application/pdf", size: Math.round(1.5 * 1024 * 1024) } });
    const res = expectOk(await deployRelease({
      projectId: f.project.id, title: "R", content: "x", destination: "IN_PRODUCTION", taskIds: [a.id],
      attachments: [{ taskId: a.id, code: "F1" }, { taskId: x.id, code: "F2" }],
    }));
    await afterDone();
    assert.equal(res.storageWarning, undefined);
  });
});

describe("topes de la release", () => {
  // Sin mensaje propio, con más de 500 tareas (o 200 con adjuntos) llegaba el error de zod en inglés («Too big: expected
  // array to have <=500 items»). Ahora, el del diálogo (RELEASE_MAX_TASKS / RELEASE_MAX_ATTACHMENT_TASKS), traducido.
  test("más de 500 tareas o de 200 con adjuntos: mensaje propio en el idioma de quien despliega, y no se crea nada", async () => {
    const user = await makeUser();
    const english = await makeUser();
    await db.user.update({ where: { id: english.id }, data: { locale: "EN" } });
    const f = await makeProject({ members: [user, english] });
    await db.column.create({ data: { projectId: f.project.id, name: "En producción", position: 4000, role: "IN_PRODUCTION" } });
    await loginAs(user);
    assert.equal(RELEASE_MAX_TASKS, 500);
    assert.equal(RELEASE_MAX_ATTACHMENT_TASKS, 200);
    const ids = Array.from({ length: RELEASE_MAX_TASKS + 1 }, (_, i) => `rel_tope_${i}`);
    const one = await makeTask(f, { columnId: f.columns.done });
    const input = { projectId: f.project.id, title: "R", content: "Cambios", destination: "IN_PRODUCTION" as const };
    const es = /^Una release admite como mucho 500 tareas: quita alguna de la selección\.$/;
    expectFail(await getReleaseTaskDetails({ projectId: f.project.id, taskIds: ids }), es);
    expectFail(await deployRelease({ ...input, taskIds: ids }), es);
    expectFail(await deployRelease({ ...input, taskIds: [one.id], columns: ids.map((taskId) => ({ taskId, columnId: f.columns.done })) }), es);
    expectFail(await deployRelease({ ...input, taskIds: [one.id], titles: ids.map((taskId) => ({ taskId, title: "T" })) }), es);
    const attachments = ids.slice(0, RELEASE_MAX_ATTACHMENT_TASKS + 1).map((taskId, i) => ({ taskId, code: `F${i + 1}` }));
    expectFail(await deployRelease({ ...input, taskIds: [one.id], attachments }), /^Una release admite como mucho 200 tareas con adjuntos: quita alguna de la selección\.$/);
    assert.equal(await db.release.count({ where: { projectId: f.project.id } }), 0);
    assert.equal((await db.task.findUniqueOrThrow({ where: { id: one.id } })).columnId, f.columns.done);
    // Con 500 justas, la lectura pasa (las que no existen no salen).
    assert.deepEqual(expectOk(await getReleaseTaskDetails({ projectId: f.project.id, taskIds: [...ids.slice(0, RELEASE_MAX_TASKS - 1), one.id] })).map((d) => d.id), [one.id]);
    // En inglés, traducido (nada de «Too big»).
    await loginAs(english);
    expectFail(await getReleaseTaskDetails({ projectId: f.project.id, taskIds: ids }), /^A release holds at most 500 tasks: remove some from the selection\.$/);
    expectFail(await deployRelease({ ...input, taskIds: [one.id], attachments }), /^A release holds at most 200 tasks with attachments: remove some from the selection\.$/);
  });
});

describe("tareas repetitivas en una release", () => {
  // Al archivar con la release, la siguiente aparición nacía en la propia columna de la release (no terminada) y
  // entraba en la próxima release sin hacerse. Ahora cuenta como terminada: va a la primera columna no terminada.
  test("destino «Archivar»: la siguiente aparición va a la primera columna no terminada, sin el código en el título", async () => {
    const { f } = await setup();
    const rep = await makeTask(f, { title: "Copia semanal", columnId: f.columns.doing, recurrence: "DAILY" });
    const res = expectOk(await deployRelease({ projectId: f.project.id, title: "R", content: "x", destination: "ARCHIVE", taskIds: [rep.id] }));
    const next = await db.task.findFirstOrThrow({ where: { recurrenceFromId: rep.id } });
    assert.equal(next.columnId, f.columns.todo);
    assert.equal(next.title, "Copia semanal");
    assert.equal(next.archivedAt, null);
    assert.deepEqual(res.spawned.map((t) => [t.id, t.columnId]), [[next.id, f.columns.todo]]);
  });

  test("destino «En producción» terminada: igual, a la primera no terminada; sin terminar, no nace ninguna", async () => {
    const { f, prod } = await setup();
    await db.column.update({ where: { id: prod.id }, data: { isDone: true } });
    const a = await makeTask(f, { title: "A", columnId: f.columns.doing, recurrence: "DAILY" });
    expectOk(await deployRelease({ projectId: f.project.id, title: "R", content: "x", destination: "IN_PRODUCTION", taskIds: [a.id] }));
    assert.equal((await db.task.findFirstOrThrow({ where: { recurrenceFromId: a.id } })).columnId, f.columns.todo);
    await db.column.update({ where: { id: prod.id }, data: { isDone: false } });
    const b = await makeTask(f, { title: "B", columnId: f.columns.doing, recurrence: "DAILY" });
    expectOk(await deployRelease({ projectId: f.project.id, title: "R2", content: "x", destination: "IN_PRODUCTION", taskIds: [b.id] }));
    assert.equal(await db.task.count({ where: { recurrenceFromId: b.id } }), 0);
  });
});
