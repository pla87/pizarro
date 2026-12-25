// Notas de Documentación («Nueva nota») contra PostgreSQL real: crear, guardar con su versión, cambio simultáneo de dos
// personas, tope de caracteres, cuota y máximo de documentos, papelera, descarga como .md, búsqueda en el texto (sin
// mayúsculas ni tildes) y fijar arriba.
import assert from "node:assert/strict";
import { mkdtemp, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, test } from "node:test";
import { asUser, db, expectFail, expectOk, loginAs, makeProject, makeUser, NOT_FOUND } from "./helpers";
import { createNote, deleteDocument, discardEmptyNote, deleteDocumentForever, getNote, renameDocument, restoreDocument, saveNote, searchNotes, setDocumentPinned } from "../../src/actions/documents";
import { DOCUMENTS_MAX_PER_PROJECT, NOTE_MAX_CHARS } from "../../src/lib/document-kind";
import { listProjectDocumentsOf, noteGrowthNeedsQuotaCheck, NOTE_QUOTA_STEP_BYTES, listTrashedDocumentsOf, purgeTrashedDocuments } from "../../src/lib/documents";
import { storageUsage } from "../../src/lib/storage-usage";
import { saveDocumentFile } from "../../src/lib/uploads";
import { flushLogs } from "../../src/lib/log";
import { GET as fileRoute, HEAD as fileHead } from "../../src/app/api/documents/[documentId]/route";

process.env.UPLOAD_DIR = await mkdtemp(path.join(tmpdir(), "pz-docs-notes-"));
const MB = 1024 * 1024;
const DAY = 24 * 60 * 60 * 1000;

const doc = (id: string) => db.projectDocument.findUniqueOrThrow({ where: { id } });
const fetchDoc = (id: string, query = "", headers: Record<string, string> = {}) =>
  fileRoute(new Request(`http://localhost/api/documents/${id}${query}`, { headers }), { params: Promise.resolve({ documentId: id }) });

async function withQuota<T>(mb: number, fn: () => Promise<T>): Promise<T> {
  const prev = process.env.UPLOAD_QUOTA_MB_PER_PROJECT;
  process.env.UPLOAD_QUOTA_MB_PER_PROJECT = String(mb);
  try {
    return await fn();
  } finally {
    if (prev === undefined) delete process.env.UPLOAD_QUOTA_MB_PER_PROJECT;
    else process.env.UPLOAD_QUOTA_MB_PER_PROJECT = prev;
  }
}

describe("notas: crear y guardar", () => {
  test("«Nueva nota» crea un Markdown sin fichero que sale en la lista como nota; guardar sube la versión y el tamaño", async () => {
    const m = await makeUser();
    const f = await makeProject({ members: [m] });
    await loginAs(m);
    const created = expectOk(await createNote(f.project.id));
    assert.equal(created.name, "Nota sin título");
    assert.equal(created.note, true);
    assert.equal(created.kind, "MARKDOWN");
    const row = await doc(created.id);
    assert.deepEqual([row.noteContent, row.noteVersion, row.size, row.mimeType], ["", 0, 0, "text/markdown"]);
    // Sin fichero en el disco.
    assert.deepEqual(await readdir(process.env.UPLOAD_DIR!).catch(() => []), []);

    const text = "# Acta\n\nAcordado: **sí** — ñandú";
    const saved = expectOk(await saveNote(created.id, text, 0));
    // El primer guardado le pone de nombre su primera línea (título automático, v1.77).
    assert.deepEqual(saved, { status: "saved", version: 1, size: Buffer.byteLength(text), name: "Acta" });
    assert.deepEqual(expectOk(await getNote(created.id)), { content: text, version: 1, trashed: false });
    // El mismo texto otra vez (el guardado al cerrar) no cambia nada.
    assert.deepEqual(expectOk(await saveNote(created.id, text, 1)), { status: "saved", version: 1, size: Buffer.byteLength(text) });
    assert.equal((await doc(created.id)).noteVersion, 1);

    const listed = (await listProjectDocumentsOf(f.project.id)).find((d) => d.id === created.id)!;
    assert.equal(listed.note, true);
    assert.equal(listed.size, Buffer.byteLength(text));
    assert.equal((await storageUsage(f.project.id)).project, Buffer.byteLength(text));
    // Renombrar como cualquier documento.
    expectOk(await renameDocument(created.id, "Acta de la reunión"));
    assert.equal((await doc(created.id)).name, "Acta de la reunión");
    // Los Logs: crear con plantilla; los guardados automáticos no dejan rastro.
    await flushLogs();
    const logs = await db.appLog.findMany({ where: { action: { startsWith: "documents." }, projectId: f.project.id }, select: { action: true } });
    assert.ok(logs.some((l) => l.action === "documents.createNote"));
    assert.ok(!logs.some((l) => l.action === "documents.saveNote"));
  });

  test("la fecha de cambio de una nota es la de su texto: fijar, renombrar o pasar por la papelera no la mueven", async () => {
    const m = await makeUser();
    const f = await makeProject({ members: [m] });
    await loginAs(m);
    const note = expectOk(await createNote(f.project.id));
    const changed = async () => (await listProjectDocumentsOf(f.project.id)).find((d) => d.id === note.id)!.changedAt;
    assert.equal(await changed(), null, "sin editar");
    expectOk(await saveNote(note.id, "Hola", 0));
    assert.ok(Date.now() - new Date((await changed())!).getTime() < 60_000);
    // Editada hace un mes.
    const old = new Date(Date.now() - 30 * DAY);
    await db.projectDocument.update({ where: { id: note.id }, data: { updatedAt: old } });
    expectOk(await setDocumentPinned(note.id, true));
    assert.equal(await changed(), old.toISOString(), "fijar");
    expectOk(await setDocumentPinned(note.id, false));
    expectOk(await renameDocument(note.id, "Otro nombre"));
    assert.equal(await changed(), old.toISOString(), "desfijar y renombrar");
    expectOk(await deleteDocument(note.id));
    expectOk(await restoreDocument(note.id));
    assert.equal(await changed(), old.toISOString(), "papelera y restaurar");
    // Fijada antes de esta versión: la fecha era la de fijarla, así que no se da.
    await db.projectDocument.update({ where: { id: note.id }, data: { pinnedAt: new Date(old.getTime() - 20), updatedAt: old } });
    assert.equal(await changed(), null);
    expectOk(await saveNote(note.id, "Hola otra vez", 1));
    assert.ok(Date.now() - new Date((await changed())!).getTime() < 60_000, "guardar sí la mueve");
  });

  test("dos personas a la vez: el guardado con una versión vieja no pisa nada y devuelve el texto de la otra", async () => {
    const a = await makeUser();
    const b = await makeUser();
    const f = await makeProject({ members: [a, b] });
    const note = await asUser(a, async () => expectOk(await createNote(f.project.id)));
    // Las dos abren la nota en la versión 0.
    await asUser(a, async () => assert.equal(expectOk(await saveNote(note.id, "Texto de A", 0)).status, "saved"));
    const conflict = await asUser(b, async () => expectOk(await saveNote(note.id, "Texto de B", 0)));
    assert.deepEqual(conflict, { status: "conflict", version: 1, content: "Texto de A" });
    assert.equal((await doc(note.id)).noteContent, "Texto de A");
    // «Quedarme con la mía»: B guarda sobre la versión que acaba de ver.
    await asUser(b, async () => assert.deepEqual(expectOk(await saveNote(note.id, "Texto de B", 1)), { status: "saved", version: 2, size: 10, name: "Texto de B" }));
    // A, que seguía en la versión 1, ahora es quien recibe el aviso.
    await asUser(a, async () => assert.equal(expectOk(await saveNote(note.id, "Texto de A, segunda", 1)).status, "conflict"));
  });

  test("un guardado que se hizo pero cuya respuesta se perdió: el reintento con la versión vieja es un éxito, no un conflicto", async () => {
    const m = await makeUser();
    const f = await makeProject({ members: [m] });
    await loginAs(m);
    const note = expectOk(await createNote(f.project.id));
    expectOk(await saveNote(note.id, "uno", 0));
    // El navegador no recibió la respuesta y reintenta lo mismo sobre la versión 0.
    assert.deepEqual(expectOk(await saveNote(note.id, "uno", 0)), { status: "saved", version: 1, size: 3 });
    assert.equal((await doc(note.id)).noteVersion, 1);
    // Con otro texto, sí es un conflicto.
    assert.equal(expectOk(await saveNote(note.id, "dos", 0)).status, "conflict");
  });

  test("guardados simultáneos sobre la misma versión: solo uno entra", async () => {
    const m = await makeUser();
    const f = await makeProject({ members: [m] });
    await loginAs(m);
    const note = expectOk(await createNote(f.project.id));
    const results = await Promise.all(Array.from({ length: 5 }, (_, i) => saveNote(note.id, `versión ${i}`, 0)));
    const out = results.map(expectOk);
    assert.equal(out.filter((r) => r.status === "saved").length, 1);
    assert.equal(out.filter((r) => r.status === "conflict").length, 4);
    assert.equal((await doc(note.id)).noteVersion, 1);
  });

  test("tope de caracteres, cuota y máximo de documentos", async () => {
    const m = await makeUser();
    const f = await makeProject({ members: [m] });
    await loginAs(m);
    const note = expectOk(await createNote(f.project.id));
    expectFail(await saveNote(note.id, "x".repeat(NOTE_MAX_CHARS + 1), 0), /200\.000 caracteres/);
    assert.equal((await doc(note.id)).noteVersion, 0);
    assert.equal(expectOk(await saveNote(note.id, "x".repeat(NOTE_MAX_CHARS), 0)).status, "saved");

    // Cuota: con el proyecto casi lleno la nota no puede crecer más de lo que queda, pero sí acortarse. La cuota se
    // comprueba al cruzar cada 64 KB (no en cada autoguardado: noteGrowthNeedsQuotaCheck).
    const q = await makeProject({ members: [m] });
    const small = expectOk(await createNote(q.project.id));
    const KB = 1024;
    // Quedan solo 10 KB libres: un crecimiento de 30 KB que no cruza ningún múltiplo de 64 KB se guarda SIN comprobar la
    // cuota (pasaría igual de cabida; con la comprobación activa fallaría), y al cruzar sí se comprueba.
    const big = await db.projectDocument.create({ data: { projectId: q.project.id, name: "grande.bin", mimeType: "application/octet-stream", size: 1 * MB - 10 * KB, kind: "OTHER", createdById: m.id } });
    await withQuota(1, async () => {
      assert.equal(expectOk(await saveNote(small.id, "a".repeat(30 * KB), 0)).status, "saved");
      assert.equal((await doc(small.id)).noteContent, "a".repeat(30 * KB));
      // Cruza los 64 KB: se comprueba y no cabe. Queda el texto anterior.
      expectFail(await saveNote(small.id, "a".repeat(100 * KB), 1), /[Cc]uota/);
      assert.equal((await doc(small.id)).noteContent, "a".repeat(30 * KB));
      // Acortar siempre se guarda, aunque el proyecto esté pasado de cuota.
      assert.equal(expectOk(await saveNote(small.id, "corta", 1)).status, "saved");
      // Con hueco suficiente, crecer cruzando los 64 KB sí cabe.
      await db.projectDocument.update({ where: { id: big.id }, data: { size: 1 * MB - 80 * KB } });
      assert.equal(expectOk(await saveNote(small.id, "a".repeat(70 * KB), 2)).status, "saved");
      // «Nueva nota» con la cuota llena: se crea vacía (0 bytes), como cabe.
      expectOk(await createNote(q.project.id));
    });

    // Máximo de documentos: «Nueva nota» da el mismo error que una subida.
    const g = await makeProject({ members: [m] });
    await db.projectDocument.createMany({ data: Array.from({ length: DOCUMENTS_MAX_PER_PROJECT }, () => ({ projectId: g.project.id, name: "n.txt", mimeType: "text/plain", size: 1, kind: "TEXT" as const, createdById: m.id })) });
    expectFail(await createNote(g.project.id), /máximo de 200 archivos/);
  });

  test("noteGrowthNeedsQuotaCheck: solo al cruzar un múltiplo de 64 KB o con un salto grande; acortar nunca", () => {
    assert.equal(noteGrowthNeedsQuotaCheck(0, 100), false);
    assert.equal(noteGrowthNeedsQuotaCheck(1000, 1100), false);
    assert.equal(noteGrowthNeedsQuotaCheck(65500, 65600), true);
    assert.equal(noteGrowthNeedsQuotaCheck(65536, 65600), false);
    assert.equal(noteGrowthNeedsQuotaCheck(10, 10 + NOTE_QUOTA_STEP_BYTES), true);
    assert.equal(noteGrowthNeedsQuotaCheck(100000, 5), false);
    assert.equal(noteGrowthNeedsQuotaCheck(5, 5), false);
  });

  test("cerrar «Nueva nota» sin escribir: se descarta la vacía; una con texto, renombrada, fijada o de otra persona no", async () => {
    const m = await makeUser();
    const other = await makeUser();
    const f = await makeProject({ members: [m, other] });
    await loginAs(m);
    const empty = expectOk(await createNote(f.project.id));
    // Otra persona del proyecto no la descarta (la creó yo).
    await loginAs(other);
    assert.deepEqual(expectOk(await discardEmptyNote(empty.id)), { discarded: false });
    await loginAs(m);
    assert.deepEqual(expectOk(await discardEmptyNote(empty.id)), { discarded: true });
    assert.equal(await db.projectDocument.count({ where: { id: empty.id } }), 0);
    // Ya no existe: error de no encontrado, sin más.
    expectFail(await discardEmptyNote(empty.id), NOT_FOUND);

    const written = expectOk(await createNote(f.project.id));
    expectOk(await saveNote(written.id, "algo", 0));
    assert.deepEqual(expectOk(await discardEmptyNote(written.id)), { discarded: false });
    const renamed = expectOk(await createNote(f.project.id));
    expectOk(await renameDocument(renamed.id, "Mi nota"));
    assert.deepEqual(expectOk(await discardEmptyNote(renamed.id)), { discarded: false });
    const pinned = expectOk(await createNote(f.project.id));
    expectOk(await setDocumentPinned(pinned.id, true));
    assert.deepEqual(expectOk(await discardEmptyNote(pinned.id)), { discarded: false });
    // Un documento subido (no es nota) tampoco.
    const file = await db.projectDocument.create({ data: { projectId: f.project.id, name: "a.txt", mimeType: "text/plain", size: 1, kind: "TEXT", createdById: m.id } });
    expectFail(await discardEmptyNote(file.id), NOT_FOUND);
    for (const id of [written.id, renamed.id, pinned.id, file.id]) assert.equal(await db.projectDocument.count({ where: { id } }), 1);
  });

  test("un ajeno no puede crear, leer, guardar, fijar ni buscar", async () => {
    const m = await makeUser();
    const outsider = await makeUser();
    const f = await makeProject({ visibility: "PRIVATE", owner: m });
    const note = await asUser(m, async () => {
      const n = expectOk(await createNote(f.project.id));
      expectOk(await saveNote(n.id, "secreto", 0));
      return n;
    });
    await loginAs(outsider);
    expectFail(await createNote(f.project.id), NOT_FOUND);
    expectFail(await getNote(note.id), NOT_FOUND);
    expectFail(await saveNote(note.id, "pisado", 1), NOT_FOUND);
    expectFail(await setDocumentPinned(note.id, true), NOT_FOUND);
    expectFail(await searchNotes(f.project.id, "secreto"), NOT_FOUND);
    assert.equal((await fetchDoc(note.id)).status, 404);
    assert.equal((await doc(note.id)).noteContent, "secreto");
  });
});

describe("notas: descarga, papelera y búsqueda", () => {
  test("la ruta del documento sirve el texto (descarga .md) con un ETag que cambia con cada guardado", async () => {
    const m = await makeUser();
    const f = await makeProject({ members: [m] });
    await loginAs(m);
    const note = expectOk(await createNote(f.project.id));
    expectOk(await saveNote(note.id, "Hola ñ", 0));
    const res = await fetchDoc(note.id);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("content-type"), "text/plain; charset=utf-8");
    assert.equal(await res.text(), "Hola ñ");
    const etag = res.headers.get("etag")!;
    assert.equal((await fetchDoc(note.id, "", { "if-none-match": etag })).status, 304);
    const dl = await fetchDoc(note.id, "?download=1");
    // Con el nombre que tomó de su primera línea.
    assert.match(dl.headers.get("content-disposition")!, /^attachment; filename\*=UTF-8''Hola%20%C3%B1\.md$/);
    assert.equal(dl.headers.get("content-length"), String(Buffer.byteLength("Hola ñ")));
    const head = await fileHead(new Request(`http://localhost/api/documents/${note.id}`, { method: "HEAD" }), { params: Promise.resolve({ documentId: note.id }) });
    assert.equal(head.status, 200);
    assert.equal(await head.text(), "");
    // HEAD (que no lee el texto) da el mismo ETag y el mismo tamaño que GET, también con caracteres de varios bytes.
    assert.equal(head.headers.get("etag"), etag);
    assert.equal(head.headers.get("content-length"), String(Buffer.byteLength("Hola ñ")));
    expectOk(await saveNote(note.id, "Hola ñ y más", 1));
    assert.equal((await fetchDoc(note.id, "", { "if-none-match": etag })).status, 200);
  });

  test("pedido por un <img>: solo se sirve una imagen y nunca cuenta como descarga", async () => {
    const m = await makeUser();
    const f = await makeProject({ members: [m] });
    await loginAs(m);
    const zip = await db.projectDocument.create({ data: { projectId: f.project.id, name: "datos.zip", mimeType: "application/zip", size: 3, kind: "OTHER", createdById: m.id } });
    const png = await db.projectDocument.create({ data: { projectId: f.project.id, name: "foto.webp", mimeType: "image/webp", size: 3, kind: "IMAGE", createdById: m.id } });
    await saveDocumentFile(zip.id, Buffer.from("zip"));
    await saveDocumentFile(png.id, Buffer.from("img"));
    const img = { "sec-fetch-dest": "image" };
    assert.equal((await fetchDoc(zip.id, "", img)).status, 404);
    const ok = await fetchDoc(png.id, "?download=1", img);
    assert.equal(ok.status, 200);
    assert.match(ok.headers.get("content-disposition")!, /^inline;/);
    await flushLogs();
    assert.equal(await db.appLog.count({ where: { action: "documents.download", projectId: f.project.id } }), 0);
    // Sin la cabecera, el .zip sigue siendo una descarga registrada.
    assert.equal((await fetchDoc(zip.id)).status, 200);
    await flushLogs();
    assert.equal(await db.appLog.count({ where: { action: "documents.download", projectId: f.project.id } }), 1);
  });

  test("papelera: no se guarda mientras está ahí; se ve, se restaura y se borra para siempre como las demás", async () => {
    const m = await makeUser();
    const f = await makeProject({ members: [m] });
    await loginAs(m);
    const note = expectOk(await createNote(f.project.id));
    expectOk(await saveNote(note.id, "texto", 0));
    expectOk(await deleteDocument(note.id));
    const inTrash = await saveNote(note.id, "texto nuevo", 1);
    expectFail(inTrash, /en la papelera/);
    // Con su código: el editor deja de guardar solo (no reintenta en cada pausa).
    assert.equal(!inTrash.ok && "code" in inTrash ? inTrash.code : null, "note_trashed");
    assert.deepEqual(expectOk(await getNote(note.id)), { content: "texto", version: 1, trashed: true });
    assert.equal((await listTrashedDocumentsOf(f.project.id)).find((d) => d.id === note.id)?.note, true);
    assert.equal((await fetchDoc(note.id)).status, 200); // vista previa desde la papelera
    expectOk(await restoreDocument(note.id));
    assert.equal(expectOk(await saveNote(note.id, "texto nuevo", 1)).status, "saved");
    expectOk(await deleteDocument(note.id));
    expectOk(await deleteDocumentForever(note.id));
    assert.equal(await db.projectDocument.count({ where: { id: note.id } }), 0);
  });

  test("la purga de la papelera borra también las notas (sin fichero que borrar)", async () => {
    const m = await makeUser();
    const f = await makeProject({ members: [m] });
    await loginAs(m);
    const note = expectOk(await createNote(f.project.id));
    expectOk(await deleteDocument(note.id));
    await db.projectDocument.update({ where: { id: note.id }, data: { deletedAt: new Date(Date.now() - 8 * DAY) } });
    assert.ok((await purgeTrashedDocuments()) >= 1);
    assert.equal(await db.projectDocument.count({ where: { id: note.id } }), 0);
  });

  test("buscar en el texto: sin distinguir mayúsculas ni tildes, solo notas vivas del proyecto", async () => {
    const m = await makeUser();
    const f = await makeProject({ members: [m] });
    const other = await makeProject({ members: [m] });
    await loginAs(m);
    const a = expectOk(await createNote(f.project.id));
    expectOk(await saveNote(a.id, "Reunión con el CLIENTE sobre la canción", 0));
    const b = expectOk(await createNote(f.project.id));
    expectOk(await saveNote(b.id, "Lista de la compra", 0));
    const trashed = expectOk(await createNote(f.project.id));
    expectOk(await saveNote(trashed.id, "cancion borrada", 0));
    expectOk(await deleteDocument(trashed.id));
    const elsewhere = expectOk(await createNote(other.project.id));
    expectOk(await saveNote(elsewhere.id, "cancion de otro proyecto", 0));
    // Un .md subido no es una nota: su texto no se busca (está en el disco).
    await db.projectDocument.create({ data: { projectId: f.project.id, name: "cancion.md", mimeType: "text/markdown", size: 3, kind: "MARKDOWN", createdById: m.id } });

    assert.deepEqual(expectOk(await searchNotes(f.project.id, "CANCIÓN")), [a.id]);
    assert.deepEqual(expectOk(await searchNotes(f.project.id, "cliente reunion")), [a.id], "las palabras, en cualquier orden");
    assert.deepEqual(expectOk(await searchNotes(f.project.id, "reunion compra")), [], "…y todas en la misma nota");
    // Texto con las tildes descompuestas (pegado desde un Mac): se encuentra igual, y lo buscado también puede venir así.
    const nfd = expectOk(await createNote(f.project.id));
    expectOk(await saveNote(nfd.id, "Acta de la reunio\u0301n con Mun\u0303oz", 0));
    for (const q of ["acta de la reunión", "acta reunion", "muñoz", "munoz", "ACTA de la REUNIÓN", "reunio\u0301n acta"]) assert.deepEqual(expectOk(await searchNotes(f.project.id, q)), [nfd.id], q);
    assert.deepEqual(expectOk(await searchNotes(f.project.id, "cliente")), [a.id]);
    assert.deepEqual(expectOk(await searchNotes(f.project.id, "  ")), []);
    // Con una sola letra no se busca en el texto (casi todo coincidiría).
    assert.deepEqual(expectOk(await searchNotes(f.project.id, "c")), []);
    assert.deepEqual(expectOk(await searchNotes(f.project.id, "cl")), [a.id]);
    // «%» y «_» son letras, no comodines.
    assert.deepEqual(expectOk(await searchNotes(f.project.id, "%")), []);
  });

  test("fijar y desfijar: solo documentos vivos; fijarlo dos veces no cambia su sitio", async () => {
    const m = await makeUser();
    const f = await makeProject({ members: [m] });
    await loginAs(m);
    const note = expectOk(await createNote(f.project.id));
    const upload = await db.projectDocument.create({ data: { projectId: f.project.id, name: "guia.pdf", mimeType: "application/pdf", size: 3, kind: "PDF", createdById: m.id } });
    expectOk(await setDocumentPinned(note.id, true));
    const first = (await doc(note.id)).pinnedAt!;
    expectOk(await setDocumentPinned(note.id, true));
    assert.equal((await doc(note.id)).pinnedAt!.getTime(), first.getTime());
    // También un documento subido.
    expectOk(await setDocumentPinned(upload.id, true));
    const listed = await listProjectDocumentsOf(f.project.id);
    assert.deepEqual(listed.filter((d) => d.pinnedAt).map((d) => d.id).sort(), [note.id, upload.id].sort());
    expectOk(await setDocumentPinned(note.id, false));
    assert.equal((await doc(note.id)).pinnedAt, null);
    expectOk(await deleteDocument(upload.id));
    expectFail(await setDocumentPinned(upload.id, false), /ya está en la papelera/);
    await flushLogs();
    const logs = await db.appLog.findMany({ where: { action: "documents.setDocumentPinned", projectId: f.project.id } });
    assert.ok(logs.length >= 3);
  });
});

/** Nombre que devuelve un guardado (solo si se lo cambió); «conflicto» si no se guardó. */
const nameOf = (res: Awaited<ReturnType<typeof saveNote>>) => {
  const out = expectOk(res);
  return out.status === "saved" ? out.name : "conflicto";
};

describe("notas: título automático (v1.77)", () => {
  test("«Nota sin título» toma su primera línea al guardarse y la sigue mientras nadie la renombre", async () => {
    const m = await makeUser();
    const f = await makeProject({ members: [m] });
    await loginAs(m);
    const note = expectOk(await createNote(f.project.id));
    assert.equal((await doc(note.id)).noteAutoName, true);
    assert.equal(nameOf(await saveNote(note.id, "Ac", 0)), "Ac");
    assert.equal(nameOf(await saveNote(note.id, "## Acta **semanal**\n\nTexto", 1)), "Acta semanal");
    // Si el guardado no cambia la primera línea, no devuelve nombre.
    assert.equal(nameOf(await saveNote(note.id, "## Acta **semanal**\n\nTexto y más", 2)), undefined);
    // Sin texto vuelve al nombre por defecto (y lo sigue tomando después).
    assert.equal(nameOf(await saveNote(note.id, "  \n\n", 3)), "Nota sin título");
    assert.equal(nameOf(await saveNote(note.id, "Otra cosa", 4)), "Otra cosa");
    assert.equal((await listProjectDocumentsOf(f.project.id)).find((d) => d.id === note.id)?.name, "Otra cosa");
    // Renombrada a mano: ya no cambia sola.
    expectOk(await renameDocument(note.id, "Mi nombre"));
    assert.equal((await doc(note.id)).noteAutoName, false);
    assert.equal(nameOf(await saveNote(note.id, "Primera línea distinta", 5)), undefined);
    assert.equal((await doc(note.id)).name, "Mi nombre");
  });

  test("renombrada desde una versión que no conoce la columna (la v1.76) o que no es «Nueva nota»: no cambia sola", async () => {
    const m = await makeUser();
    const f = await makeProject({ members: [m] });
    await loginAs(m);
    const note = expectOk(await createNote(f.project.id));
    expectOk(await saveNote(note.id, "Primera", 0));
    // La v1.76 renombra sin tocar noteAutoName: el nombre ya no es ni el por defecto ni el de su texto.
    await db.projectDocument.update({ where: { id: note.id }, data: { name: "Puesto en la v1.76" } });
    assert.equal(nameOf(await saveNote(note.id, "Segunda", 1)), undefined);
    assert.equal((await doc(note.id)).name, "Puesto en la v1.76");
    // Una nota que no se creó con «Nueva nota» (importada, de la v1.76) se queda con su nombre.
    const other = expectOk(await createNote(f.project.id));
    await db.projectDocument.update({ where: { id: other.id }, data: { noteAutoName: false } });
    assert.equal(nameOf(await saveNote(other.id, "Texto", 0)), undefined);
    assert.equal((await doc(other.id)).name, "Nota sin título");
  });

  test("en inglés: «Untitled note» también toma su primera línea, y sin texto vuelve a «Untitled note»", async () => {
    const m = await makeUser();
    await db.user.update({ where: { id: m.id }, data: { locale: "EN" } });
    const f = await makeProject({ members: [m] });
    await loginAs(m);
    const note = expectOk(await createNote(f.project.id));
    assert.equal(note.name, "Untitled note");
    assert.equal(nameOf(await saveNote(note.id, "Weekly sync", 0)), "Weekly sync");
    assert.equal(nameOf(await saveNote(note.id, "", 1)), "Untitled note");
  });

  test("topes de ritmo por persona: 60 búsquedas, 30 notas nuevas y 240 guardados por minuto, con el código rate_limited", async () => {
    const m = await makeUser();
    const other = await makeUser();
    const f = await makeProject({ members: [m, other] });
    await asUser(m, async () => {
      for (let i = 0; i < 60; i++) expectOk(await searchNotes(f.project.id, "algo"));
      const blocked = await searchNotes(f.project.id, "algo");
      expectFail(blocked, /Demasiadas búsquedas/);
      assert.equal((blocked as { code?: string }).code, "rate_limited");
      const note = expectOk(await createNote(f.project.id));
      // Los guardados tienen su propio contador (sin cuota que moleste: nota corta, versión que avanza).
      let version = 0;
      for (let i = 0; i < 240; i++) {
        const out = expectOk(await saveNote(note.id, `texto ${i}`, version));
        if (out.status === "saved") version = out.version;
      }
      const over = await saveNote(note.id, "uno más", version);
      expectFail(over, /Demasiados guardados/);
      assert.equal((over as { code?: string }).code, "rate_limited");
      // El texto del guardado frenado no se escribió.
      assert.equal((await doc(note.id)).noteContent, "texto 239");
    });
    // Otra persona no se ve afectada.
    await asUser(other, async () => {
      expectOk(await searchNotes(f.project.id, "algo"));
      expectOk(await createNote(f.project.id));
    });
    // Notas nuevas: 29 más (ya creó una) y la siguiente se frena.
    await asUser(m, async () => {
      for (let i = 0; i < 29; i++) expectOk(await createNote(f.project.id));
      expectFail(await createNote(f.project.id), /Demasiadas notas/);
    });
  });

  test("mandar a la papelera una nota que otra persona edita no cambia su versión: el borrador local sigue valiendo al restaurarla", async () => {
    const a = await makeUser();
    const b = await makeUser();
    const f = await makeProject({ members: [a, b] });
    const note = await asUser(a, async () => expectOk(await createNote(f.project.id)));
    const saved = await asUser(a, async () => expectOk(await saveNote(note.id, "uno", 0)));
    assert.equal(saved.status, "saved");
    const version = (await doc(note.id)).noteVersion;
    await asUser(b, async () => expectOk(await deleteDocument(note.id)));
    await asUser(a, async () => {
      const res = await saveNote(note.id, "uno y lo que escribía", version);
      expectFail(res);
      assert.equal((res as { code?: string }).code, "note_trashed");
      expectOk(await restoreDocument(note.id));
    });
    assert.equal((await doc(note.id)).noteVersion, version);
    assert.equal((await doc(note.id)).noteContent, "uno");
  });
});
