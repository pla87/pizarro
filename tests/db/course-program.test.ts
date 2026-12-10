// Plantilla «Curso o charla» y columna «Programa» contra PostgreSQL real: crear el proyecto desde la plantilla (español e
// inglés), rol PROGRAM, PDF del programa por la ruta (orden, fechas, responsable, acceso) y copia en la Documentación
// con sus límites (cuota y tamaño máximo).
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, describe, test } from "node:test";
import { db, expectOk, loginAs, logout, makeProject, makeUser, waitForLockWaiter } from "./helpers";
import { pdfRuns } from "../pdf-runs";
import { createProject } from "../../src/actions/projects";
import { setColumnRole } from "../../src/actions/columns";
import { createDocumentWithinLimit, saveGeneratedDocument } from "../../src/lib/documents";
import { lockProject } from "../../src/lib/caps";
import { nextProgramVersion } from "../../src/lib/report-build";
import { todayIso } from "../../src/lib/dates";
import { appTimeZone } from "../../src/lib/format";
import { flushLogs } from "../../src/lib/log";
import { resetRateLimit } from "../../src/lib/rate-limit";
import { stopPdfWorker } from "../../src/lib/report-render";
import { documentPath } from "../../src/lib/uploads";
import { listStartTemplates, listTemplatesSorted, seedBuiltinTemplates } from "../../src/lib/template-store";
import { GET as programGet, POST as programPost } from "../../src/app/api/projects/[projectId]/columns/[columnId]/program/route";

process.env.UPLOAD_DIR = await mkdtemp(path.join(tmpdir(), "pz-program-"));
const MB = 1024 * 1024;

after(() => stopPdfWorker());

const params = (projectId: string, columnId: string) => ({ params: Promise.resolve({ projectId, columnId }) });
const url = (projectId: string, columnId: string, query: string) => `http://localhost/api/projects/${projectId}/columns/${columnId}/program?${query}`;
const getReq = (p: string, c: string, q = "") => new Request(url(p, c, q));
const postReq = (p: string, c: string, q = "save=1", origin = true, key?: string) =>
  new Request(url(p, c, q), { method: "POST", headers: { ...(origin ? { origin: "http://localhost" } : {}), host: "localhost", ...(key ? { "x-pizarro-request-key": key } : {}) } });
const text = async (res: Response) => pdfRuns(new Uint8Array(await res.arrayBuffer())).join("");

/** Proyecto creado desde la plantilla de serie «Curso o charla», con tres sesiones en «Programa». */
async function courseProject(user: { id: string }) {
  await db.projectTemplate.deleteMany({ where: { builtinKey: "curso-master" } });
  await db.builtinTemplateSeeded.deleteMany({ where: { key: "curso-master" } });
  await seedBuiltinTemplates(db);
  const tpl = (await listTemplatesSorted(db)).find((t) => t.builtinKey === "curso-master")!;
  const created = expectOk(await createProject(`Máster ${Date.now()}`, { templateId: tpl.id }));
  const program = await db.column.findFirstOrThrow({ where: { projectId: created.id, role: "PROGRAM" } });
  const session = await db.taskKind.findFirstOrThrow({ where: { projectId: created.id, name: "Sesión" } });
  const mk = (title: string, position: number, data: Record<string, unknown> = {}) =>
    db.task.create({ data: { projectId: created.id, columnId: program.id, kindId: session.id, title, position, ...data } });
  // Posiciones desordenadas respecto a la creación: el PDF sigue el orden de la columna.
  await mk("Sesión: Cierre", 3000);
  await mk("Sesión: Presentación", 1000, { dueDate: new Date("2027-01-12"), description: "**Objetivos:** conocer el curso.\n\n- Calendario\n- Evaluación", assigneeId: user.id });
  await mk("Sesión: Taller", 2000, { startDate: new Date("2027-01-18"), dueDate: new Date("2027-01-22") });
  await mk("Sesión archivada", 1500, { archivedAt: new Date() });
  return { projectId: created.id, programId: program.id };
}

describe("plantilla «Curso o charla»", () => {
  test("crea el proyecto con la columna Programa (rol PROGRAM), sus tipos, etiquetas y la fecha de inicio; en inglés, en inglés", async () => {
    await db.projectTemplate.deleteMany();
    await db.builtinTemplateSeeded.deleteMany();
    await seedBuiltinTemplates(db);
    const admin = await makeUser({ role: "ADMIN" });
    await loginAs(admin);
    const tpl = (await listTemplatesSorted(db)).find((t) => t.builtinKey === "curso-master")!;
    assert.equal(tpl.name, "Curso o charla");
    assert.equal(tpl.builtinModified, false);
    const p = expectOk(await createProject("Máster de prueba", { templateId: tpl.id }));
    const cols = await db.column.findMany({ where: { projectId: p.id }, orderBy: { position: "asc" } });
    assert.deepEqual(cols.map((c) => [c.name, c.role, c.isDone]), [
      ["Ideas", "NONE", false], ["Materiales", "NONE", false], ["Ejercicios y exámenes", "NONE", false],
      ["Plan de trabajo para IA", "AI_PLAN", false], ["Programa", "PROGRAM", false], ["Seguimiento de alumnos", "NONE", false],
      ["Publicado", "NONE", true],
    ]);
    const kinds = await db.taskKind.findMany({ where: { projectId: p.id }, orderBy: { position: "asc" } });
    assert.deepEqual(kinds.map((k) => k.name), ["Sesión", "Preparar material", "Preparar ejercicio", "Preparar examen", "Revisar perfil de alumno", "Corregir", "Tutoría"]);
    assert.equal(kinds[1]!.titleTemplate, "Material:");
    assert.match(kinds[1]!.descriptionTemplate, /\*\*Notas para el agente:\*\*/);
    assert.deepEqual((await db.project.findUniqueOrThrow({ where: { id: p.id } })).taskFields, ["startDate"]);
    assert.ok((await db.label.findMany({ where: { projectId: p.id } })).some((l) => l.name === "Para el agente"));

    await db.user.update({ where: { id: admin.id }, data: { locale: "EN" } });
    await loginAs(admin);
    const en = (await listStartTemplates(db, "en")).find((t) => t.id === tpl.id)!;
    assert.equal(en.name, "Course or talk");
    const pe = expectOk(await createProject("Test master", { templateId: en.id }));
    const colsEn = await db.column.findMany({ where: { projectId: pe.id }, orderBy: { position: "asc" } });
    assert.equal(colsEn.find((c) => c.role === "PROGRAM")!.name, "Program");
    assert.equal(colsEn.find((c) => c.role === "AI_PLAN")!.name, "AI work plan");
    assert.deepEqual((await db.project.findUniqueOrThrow({ where: { id: pe.id } })).taskFields, ["startDate"]);
  });

  test("los campos de tarea cuentan en la huella: cambiarlos la marca como modificada", async () => {
    await db.projectTemplate.deleteMany();
    await db.builtinTemplateSeeded.deleteMany();
    await seedBuiltinTemplates(db);
    await loginAs(await makeUser({ role: "ADMIN" }));
    await db.projectTemplate.update({ where: { builtinKey: "curso-master" }, data: { taskFields: [] } });
    assert.equal((await listTemplatesSorted(db)).find((t) => t.builtinKey === "curso-master")!.builtinModified, true);
    // Las que no tienen campos siguen sin modificar (su huella no cambia).
    assert.equal((await listTemplatesSorted(db)).find((t) => t.builtinKey === "vibecoding")!.builtinModified, false);
  });
});

describe("Publicar programa (PDF)", () => {
  test("el PDF trae las sesiones no archivadas en el orden de la columna, con fecha, descripción y, si se pide, responsable", async () => {
    const admin = await makeUser({ role: "ADMIN", name: "Profesora Uno" });
    await loginAs(admin);
    resetRateLimit(`column-program:${admin.id}`);
    const { projectId, programId } = await courseProject(admin);
    const res = await programGet(getReq(projectId, programId), params(projectId, programId));
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("Content-Type"), "application/pdf");
    assert.match(res.headers.get("Content-Disposition") ?? "", /^inline; filename="programa-master-/);
    const pdf = await text(res);
    const order = ["Sesión 1: Presentación", "Sesión 2: Taller", "Sesión 3: Cierre"].map((s) => pdf.indexOf(s));
    assert.ok(order.every((i) => i >= 0) && order[0]! < order[1]! && order[1]! < order[2]!, pdf.slice(0, 500));
    assert.ok(pdf.includes("martes, 12 de enero de 2027"));
    assert.ok(pdf.includes("18 de enero de 2027 – 22 de enero de 2027"));
    assert.ok(pdf.includes("Objetivos:") && pdf.includes("Calendario"));
    assert.ok(pdf.includes("Fecha por determinar"));
    assert.ok(!pdf.includes("archivada"));
    assert.ok(!pdf.includes("Profesora Uno"), "sin ?assignee=1 no sale el responsable");
    const withAssignee = await text(await programGet(getReq(projectId, programId, "assignee=1"), params(projectId, programId)));
    assert.ok(withAssignee.includes("Responsable: Profesora Uno"));
    // GET nunca guarda en la Documentación.
    assert.equal(await db.projectDocument.count({ where: { projectId } }), 0);
  });

  test("POST con save=1 lo devuelve para descargar y guarda «Programa – fecha_v1.pdf» en la Documentación", async () => {
    const admin = await makeUser({ role: "ADMIN" });
    await loginAs(admin);
    resetRateLimit(`column-program:${admin.id}`);
    const { projectId, programId } = await courseProject(admin);
    const res = await programPost(postReq(projectId, programId), params(projectId, programId));
    assert.equal(res.status, 200);
    assert.match(res.headers.get("Content-Disposition") ?? "", /^attachment;/);
    const name = `Programa – ${todayIso(appTimeZone())}_v1.pdf`;
    assert.equal(decodeURIComponent(res.headers.get("X-Pizarro-Document-Name") ?? ""), name);
    assert.equal(res.headers.get("X-Pizarro-Document-Version"), "1");
    assert.equal(res.headers.get("X-Pizarro-Document-Error"), null);
    const body = new Uint8Array(await res.arrayBuffer());
    const doc = await db.projectDocument.findUniqueOrThrow({ where: { id: res.headers.get("X-Pizarro-Document-Id")! } });
    assert.deepEqual([doc.projectId, doc.name, doc.kind, doc.mimeType, doc.size, doc.createdById], [projectId, name, "PDF", "application/pdf", body.length, admin.id]);
    assert.equal((await stat(documentPath(doc.id))).size, body.length);
    // Sin save=1, solo la descarga.
    const plain = await programPost(postReq(projectId, programId, "save=0"), params(projectId, programId));
    assert.equal(plain.status, 200);
    assert.equal(plain.headers.get("X-Pizarro-Document-Id"), null);
    assert.equal(await db.projectDocument.count({ where: { projectId } }), 1);
    assert.equal((await db.project.findUniqueOrThrow({ where: { id: projectId } })).programVersion, 1);
  });

  test("versiones: cada publicación guardada es un documento nuevo _vN; sigue subiendo aunque se borre uno, no se repite a la vez y no se gasta si no se guarda", async () => {
    const admin = await makeUser({ role: "ADMIN" });
    await loginAs(admin);
    resetRateLimit(`column-program:${admin.id}`);
    const { projectId, programId } = await courseProject(admin);
    const today = todayIso(appTimeZone());
    const publish = async () => {
      resetRateLimit(`column-program:${admin.id}`);
      const res = await programPost(postReq(projectId, programId), params(projectId, programId));
      assert.equal(res.status, 200);
      await res.arrayBuffer();
      return { id: res.headers.get("X-Pizarro-Document-Id"), version: res.headers.get("X-Pizarro-Document-Version"), name: decodeURIComponent(res.headers.get("X-Pizarro-Document-Name") ?? "") };
    };
    const v1 = await publish();
    const v2 = await publish();
    assert.deepEqual([v1.version, v1.name, v2.version, v2.name], ["1", `Programa – ${today}_v1.pdf`, "2", `Programa – ${today}_v2.pdf`]);
    // No sustituye al anterior: los dos siguen en la Documentación.
    assert.deepEqual((await db.projectDocument.findMany({ where: { projectId }, orderBy: { name: "asc" } })).map((d) => d.name), [v1.name, v2.name]);
    // Borrado para siempre el último: la siguiente es la 3, no otra vez la 2.
    await db.projectDocument.delete({ where: { id: v2.id! } });
    assert.equal((await publish()).version, "3");
    // Dos a la vez: números distintos y seguidos.
    const both = await Promise.all([publish(), publish()]);
    assert.deepEqual(both.map((b) => Number(b.version)).sort(), [4, 5]);
    assert.equal(new Set(both.map((b) => b.name)).size, 2);
    // Si no cabe en la Documentación, se descarga pero no gasta número.
    const prev = process.env.MAX_UPLOAD_MB;
    process.env.MAX_UPLOAD_MB = "0.001";
    try {
      const failed = await publish();
      assert.deepEqual([failed.id, failed.version], [null, null]);
    } finally {
      if (prev === undefined) delete process.env.MAX_UPLOAD_MB;
      else process.env.MAX_UPLOAD_MB = prev;
    }
    assert.equal((await publish()).version, "6");
    // La versión es del proyecto: otra columna «Programa» sigue la misma cuenta (sin dos documentos con el mismo nombre).
    const second = await db.column.findFirstOrThrow({ where: { projectId, name: "Ideas" } });
    await db.column.update({ where: { id: second.id }, data: { role: "PROGRAM" } });
    resetRateLimit(`column-program:${admin.id}`);
    const other = await programPost(postReq(projectId, second.id), params(projectId, second.id));
    assert.equal(other.headers.get("X-Pizarro-Document-Version"), "7");
  });

  // rv7#2: si la respuesta se pierde (corte de red) y se vuelve a pulsar «Publicar», el mismo envío no guarda otra versión.
  test("clave de reintento (X-Pizarro-Request-Key): el mismo envío dos veces, o varios a la vez, guarda un solo documento", async () => {
    const admin = await makeUser({ role: "ADMIN" });
    await loginAs(admin);
    const { projectId, programId } = await courseProject(admin);
    const today = todayIso(appTimeZone());
    const publish = async (key?: string, pid = projectId, cid = programId) => {
      resetRateLimit(`column-program:${admin.id}`);
      const res = await programPost(postReq(pid, cid, "save=1", true, key), params(pid, cid));
      const body = await res.arrayBuffer();
      return { status: res.status, bytes: body.byteLength, id: res.headers.get("X-Pizarro-Document-Id"), version: res.headers.get("X-Pizarro-Document-Version"), name: decodeURIComponent(res.headers.get("X-Pizarro-Document-Name") ?? "") };
    };
    const state = async () => ({ docs: await db.projectDocument.count({ where: { projectId } }), version: (await db.project.findUniqueOrThrow({ where: { id: projectId } })).programVersion });
    const KEY = randomUUID();
    const first = await publish(KEY);
    assert.deepEqual([first.status, first.version, first.name], [200, "1", `Programa – ${today}_v1.pdf`]);
    // El reintento devuelve el PDF y las cabeceras del documento de la primera vez, sin guardar otro ni gastar versión.
    const again = await publish(KEY);
    assert.deepEqual([again.status, again.id, again.version, again.name], [200, first.id, "1", first.name]);
    assert.ok(again.bytes > 0);
    assert.deepEqual(await state(), { docs: 1, version: 1 });
    // Dos a la vez con otra clave (más, la cola de PDF de una persona responde 503): un solo documento más; el que pierde
    // devuelve el del que ganó.
    const K2 = randomUUID();
    const race = await Promise.all([publish(K2), publish(K2)]);
    assert.equal(new Set(race.map((r) => r.id)).size, 1, JSON.stringify(race));
    assert.deepEqual(race.map((r) => [r.status, r.version]), [[200, "2"], [200, "2"]]);
    assert.deepEqual(await state(), { docs: 2, version: 2 });
    // En Logs: dos documentos guardados y dos envíos repetidos (ninguno como un guardado más).
    await flushLogs();
    const logs = await db.appLog.findMany({ where: { projectId, action: { in: ["documents.upload", "documents.uploadRepeated"] } }, select: { action: true, message: true } });
    assert.equal(logs.filter((l) => l.action === "documents.upload").length, 2);
    assert.deepEqual(logs.filter((l) => l.action === "documents.uploadRepeated").map((l) => l.message).sort(), [
      `Envío repetido al guardar el programa «${first.name}»: ya estaba guardado`,
      `Envío repetido al guardar el programa «Programa – ${today}_v2.pdf»: ya estaba guardado`,
    ].sort());
    // Renombrado entretanto: el mismo documento con su nombre nuevo, sin versión (no se puede saber).
    await db.projectDocument.update({ where: { id: first.id! }, data: { name: "Mi programa.pdf" } });
    const renamed = await publish(KEY);
    assert.deepEqual([renamed.id, renamed.version, renamed.name], [first.id, null, "Mi programa.pdf"]);
    // Sin clave, o con una nueva, otra versión; una que no es uuid, error sin guardar nada.
    assert.equal((await publish()).version, "3");
    assert.equal((await publish(randomUUID())).version, "4");
    assert.equal((await publish("no-es-uuid")).status, 400);
    assert.deepEqual(await state(), { docs: 4, version: 4 });
    // La clave de otra persona o de otro proyecto: error genérico, sin guardar nada.
    const other = await courseProject(admin);
    assert.equal((await publish(KEY, other.projectId, other.programId)).status, 400);
    assert.equal(await db.projectDocument.count({ where: { projectId: other.projectId } }), 0);
    const someone = await makeUser({ role: "ADMIN" });
    await loginAs(someone);
    await db.projectMember.create({ data: { projectId, userId: someone.id } }).catch(() => undefined);
    resetRateLimit(`column-program:${someone.id}`);
    const foreign = await programPost(postReq(projectId, programId, "save=1", true, KEY), params(projectId, programId));
    assert.equal(foreign.status, 400);
    assert.deepEqual(await state(), { docs: 4, version: 4 });
  });

  test("como mucho 100 sesiones en el PDF: con más (datos antiguos), las primeras 100 y aviso de cuántas faltan", async () => {
    const admin = await makeUser({ role: "ADMIN" });
    await loginAs(admin);
    resetRateLimit(`column-program:${admin.id}`);
    const { projectId, programId } = await courseProject(admin);
    const session = await db.taskKind.findFirstOrThrow({ where: { projectId, name: "Sesión" } });
    // 3 de courseProject + 102 = 105 activas.
    await db.task.createMany({ data: Array.from({ length: 102 }, (_, i) => ({ projectId, columnId: programId, kindId: session.id, title: `Extra ${i + 1}`, position: 10_000 + i })) });
    const res = await programGet(getReq(projectId, programId), params(projectId, programId));
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("X-Pizarro-Program-Omitted"), "5");
    const pdf = await text(res);
    assert.ok(pdf.includes("Sesión 100:") && !pdf.includes("Sesión 101:"), "solo las 100 primeras");
    assert.ok(pdf.includes("Extra 97") && !pdf.includes("Extra 98"));
    // Con 100 justas, sin aviso.
    await db.task.deleteMany({ where: { projectId, columnId: programId, title: { in: ["Extra 98", "Extra 99", "Extra 100", "Extra 101", "Extra 102"] } } });
    const exact = await programGet(getReq(projectId, programId), params(projectId, programId));
    assert.equal(exact.headers.get("X-Pizarro-Program-Omitted"), null);
    await exact.arrayBuffer();
  });

  test("si no cabe en la cuota o pasa del tamaño máximo, se descarga igual y dice por qué no se guardó", async () => {
    const admin = await makeUser({ role: "ADMIN" });
    await loginAs(admin);
    resetRateLimit(`column-program:${admin.id}`);
    const { projectId, programId } = await courseProject(admin);
    const prev = process.env.UPLOAD_QUOTA_MB_PER_PROJECT;
    process.env.UPLOAD_QUOTA_MB_PER_PROJECT = "1";
    try {
      assert.equal((await createDocumentWithinLimit({ projectId, name: "lleno.bin", mimeType: "application/octet-stream", size: MB - 10, kind: "OTHER", createdById: admin.id })).ok, true);
      const res = await programPost(postReq(projectId, programId), params(projectId, programId));
      assert.equal(res.status, 200);
      assert.ok(pdfRuns(new Uint8Array(await res.arrayBuffer())).join("").includes("Sesión 1:"));
      assert.equal(res.headers.get("X-Pizarro-Document-Id"), null);
      assert.match(decodeURIComponent(res.headers.get("X-Pizarro-Document-Error") ?? ""), /Cuota de almacenamiento|cuota/i);
      assert.equal(await db.projectDocument.count({ where: { projectId } }), 1);
    } finally {
      if (prev === undefined) delete process.env.UPLOAD_QUOTA_MB_PER_PROJECT;
      else process.env.UPLOAD_QUOTA_MB_PER_PROJECT = prev;
    }
    const prevMax = process.env.MAX_UPLOAD_MB;
    process.env.MAX_UPLOAD_MB = "0.001";
    try {
      const res = await programPost(postReq(projectId, programId), params(projectId, programId));
      assert.equal(res.status, 200);
      assert.match(decodeURIComponent(res.headers.get("X-Pizarro-Document-Error") ?? ""), /tamaño máximo/);
    } finally {
      if (prevMax === undefined) delete process.env.MAX_UPLOAD_MB;
      else process.env.MAX_UPLOAD_MB = prevMax;
    }
  });

  test("guardar con versión espera a la fila del proyecto sin tener el candado común de las subidas: las de otros proyectos siguen", async () => {
    const user = await makeUser();
    const a = await makeProject({ members: [user] });
    const b = await makeProject({ members: [user] });
    // Otra transacción larga tiene la fila del proyecto A (como «Aplicar plantilla», hasta 2 minutos).
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    const holder = db.$transaction(async (tx) => {
      await lockProject(tx, a.project.id);
      await held;
    }, { timeout: 30_000 });
    try {
      await new Promise((r) => setTimeout(r, 50));
      const saving = saveGeneratedDocument({
        projectId: a.project.id, name: async (tx) => `Programa_v${await nextProgramVersion(tx, a.project.id)}.pdf`,
        content: new Uint8Array([1, 2, 3]), mimeType: "application/pdf", kind: "PDF", createdById: user.id,
      });
      await waitForLockWaiter();
      // Una subida a otro proyecto no espera a que termine la transacción del proyecto A.
      const other = createDocumentWithinLimit({ projectId: b.project.id, name: "otro.txt", mimeType: "text/plain", size: 3, kind: "OTHER", createdById: user.id });
      const first = await Promise.race([other.then(() => "upload"), new Promise((r) => setTimeout(() => r("timeout"), 3000))]);
      release();
      assert.equal(first, "upload");
      const saved = await saving;
      assert.equal(saved.ok && saved.document.name, "Programa_v1.pdf");
      assert.equal((await other).ok, true);
    } finally {
      release();
      await holder;
    }
  });

  test("acceso: sin sesión 401, ajeno 404, columna sin el rol 404 y POST de otro origen 403; el rol se asigna desde el menú", async () => {
    const admin = await makeUser({ role: "ADMIN" });
    await loginAs(admin);
    resetRateLimit(`column-program:${admin.id}`);
    const { projectId, programId } = await courseProject(admin);
    const outsider = await makeUser();
    await loginAs(outsider);
    assert.equal((await programGet(getReq(projectId, programId), params(projectId, programId))).status, 404);
    assert.equal((await programPost(postReq(projectId, programId), params(projectId, programId))).status, 404);
    logout();
    assert.equal((await programGet(getReq(projectId, programId), params(projectId, programId))).status, 401);
    await loginAs(admin);
    assert.equal((await programPost(postReq(projectId, programId, "save=1", false), params(projectId, programId))).status, 403);
    const other = await db.column.findFirstOrThrow({ where: { projectId, name: "Ideas" } });
    assert.equal((await programGet(getReq(projectId, other.id), params(projectId, other.id))).status, 404);
    assert.equal(await db.projectDocument.count({ where: { projectId } }), 0);

    // Cualquier columna puede tener el rol (se repite) y entonces publica su programa.
    const f = await makeProject({ members: [admin] });
    expectOk(await setColumnRole(f.columns.todo, "PROGRAM"));
    expectOk(await setColumnRole(f.columns.doing, "PROGRAM"));
    assert.equal(await db.column.count({ where: { projectId: f.project.id, role: "PROGRAM" } }), 2);
    resetRateLimit(`column-program:${admin.id}`);
    const empty = await programGet(getReq(f.project.id, f.columns.todo), params(f.project.id, f.columns.todo));
    assert.equal(empty.status, 200);
    assert.ok((await text(empty)).includes("Aún no hay sesiones en esta columna."));
  });
});
