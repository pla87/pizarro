// Subida a una tarea (o a la documentación de un proyecto) que se borra mientras llega el archivo: 404 «La tarea ya no
// existe» (o «El proyecto ya no existe»), registrado como aviso y sin dejar el fichero en el disco. Antes, el alta de la
// fila fallaba con la clave ajena (P2003 TaskAttachment_taskId_fkey) o con P2025 en la comprobación previa: 500 y error.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, test } from "node:test";
import type { Prisma } from "../../src/generated/prisma/client";
import { db, loginAs, makeProject, makeTask, makeUser, waitForLockWaiter, withBrokenQuery } from "./helpers";
import { POST as attachRoute } from "../../src/app/api/tasks/[taskId]/attachments/route";
import { POST as importProjectRoute } from "../../src/app/api/projects/import/route";
import { POST as importTasksRoute } from "../../src/app/api/projects/[projectId]/import-tasks/route";
import { POST as documentsRoute } from "../../src/app/api/projects/[projectId]/documents/route";
import { as, race } from "./races";
import { removeProjectMember } from "../../src/actions/projects";
import { createAttachmentWithinLimit } from "../../src/lib/attachment-limit";
import { createDocumentWithinLimit } from "../../src/lib/documents";
import { AppError } from "../../src/lib/errors";
import { flushLogs } from "../../src/lib/log";
import { resetRateLimit } from "../../src/lib/rate-limit";
import { createExportJob, runNextTransferJob } from "../../src/lib/transfer-jobs";

const ORIGIN = "http://localhost";

/** Ejecuta `fn` en una transacción que queda abierta (borrado en curso) hasta llamar a `commit`. */
async function pendingTx(fn: (tx: Prisma.TransactionClient) => Promise<unknown>) {
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  let ready!: () => void;
  const started = new Promise<void>((r) => (ready = r));
  const done = db.$transaction(async (tx) => {
    await fn(tx);
    ready();
    await gate;
  }, { timeout: 30_000 });
  await started;
  return { commit: async () => (release(), await done) };
}

/** Ficheros que quedan bajo la carpeta de subidas. */
async function filesIn(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { recursive: true, withFileTypes: true });
  return entries.filter((e) => e.isFile()).map((e) => e.name);
}

/** Petición multipart cuyo cuerpo llega en flujo: `beforeBody` se ejecuta justo antes de enviarlo (la subida «a medias»). */
async function streamedUpload(url: string, name: string, beforeBody?: () => Promise<void>): Promise<Request> {
  const form = new FormData();
  form.append("file", new File([new Uint8Array(20 * 1024).fill(7)], name, { type: "application/octet-stream" }));
  const encoded = new Response(form);
  const contentType = encoded.headers.get("content-type")!;
  const bytes = new Uint8Array(await encoded.arrayBuffer());
  let sent = false;
  const body = new ReadableStream<Uint8Array>({
    async pull(c) {
      if (sent) return c.close();
      sent = true;
      await beforeBody?.();
      c.enqueue(bytes);
    },
  }, { highWaterMark: 0 }); // sin leer por adelantado: el cuerpo empieza a llegar cuando la ruta lo lee
  return new Request(url, { method: "POST", body, headers: { origin: ORIGIN, host: "localhost", "content-type": contentType }, duplex: "half" } as RequestInit);
}

async function setup() {
  const m = await makeUser();
  const f = await makeProject({ members: [m] });
  const task = await makeTask(f);
  await loginAs(m);
  resetRateLimit(`upload:${m.id}`);
  process.env.UPLOAD_DIR = await mkdtemp(path.join(tmpdir(), "pz-gone-"));
  return { m, f, task, dir: process.env.UPLOAD_DIR };
}

const lastLog = async (action: string, key: "taskId" | "projectId", id: string) => {
  await flushLogs();
  const rows = await db.appLog.findMany({ where: { action }, orderBy: { createdAt: "desc" }, select: { level: true, message: true, details: true } });
  return rows.find((r) => (r.details as Record<string, unknown>)[key] === id);
};

const isGone = (code: string) => (err: unknown) => err instanceof AppError && err.status === 404 && err.code === code;
const sel = { id: true } as const;
const attData = (taskId: string) => ({ taskId, originalName: "f.bin", mimeType: "application/octet-stream", isImage: false, size: 10 });

describe("subida a una tarea borrada durante la subida", () => {
  test("alta definitiva mientras se borra la tarea (borrado aún sin confirmar): 404, no el fallo de clave ajena", async () => {
    const { task } = await setup();
    const del = await pendingTx((tx) => tx.task.delete({ where: { id: task.id } }));
    // El rechazo se espera desde ya: puede llegar antes de que termine `commit()` (si no, sale como rechazo sin atender).
    const create = assert.rejects(createAttachmentWithinLimit(attData(task.id), sel), isGone("task_gone"));
    await waitForLockWaiter(); // el alta espera al borrado
    await del.commit();
    await create;
    assert.equal(await db.taskAttachment.count({ where: { taskId: task.id } }), 0);
  });

  test("tarea ya borrada: 404 también en la comprobación previa y en la definitiva", async () => {
    const { task } = await setup();
    await db.task.delete({ where: { id: task.id } });
    await assert.rejects(createAttachmentWithinLimit(attData(task.id), sel), isGone("task_gone"));
  });

  test("borrada mientras llega el archivo: 404 «La tarea ya no existe.», aviso en el registro y nada en el disco", async () => {
    const { task, dir } = await setup();
    const req = await streamedUpload(`${ORIGIN}/api/tasks/${task.id}/attachments`, "datos.bin", async () => {
      await db.task.delete({ where: { id: task.id } });
    });
    const res = await attachRoute(req, { params: Promise.resolve({ taskId: task.id }) });
    const body = await res.json();
    assert.equal(res.status, 404, JSON.stringify(body));
    assert.equal(body.error, "La tarea ya no existe.");
    assert.deepEqual(await filesIn(dir), []);
    const log = await lastLog("attachments.uploadFailed", "taskId", task.id);
    assert.equal(log?.level, "warn");
  });

  test("borrada con el fichero ya escrito (esperando al alta): 404 y se borra el fichero", async () => {
    const { task, dir } = await setup();
    const del = await pendingTx((tx) => tx.task.delete({ where: { id: task.id } }));
    const req = await streamedUpload(`${ORIGIN}/api/tasks/${task.id}/attachments`, "datos.bin");
    const pending = attachRoute(req, { params: Promise.resolve({ taskId: task.id }) });
    // El fichero se escribe antes del alta; el alta espera a que termine el borrado.
    await waitForLockWaiter();
    assert.equal((await filesIn(dir)).length, 1, "el fichero llegó a escribirse");
    await del.commit();
    const res = await pending;
    const body = await res.json();
    assert.equal(res.status, 404, JSON.stringify(body));
    assert.equal(body.error, "La tarea ya no existe.");
    assert.deepEqual(await filesIn(dir), []);
    assert.equal((await lastLog("attachments.uploadFailed", "taskId", task.id))?.level, "warn");
  });
});

describe("documento subido a un proyecto que se borra durante la subida", () => {
  test("alta definitiva mientras se borra el proyecto: 404, no el fallo de clave ajena", async () => {
    const { m, f } = await setup();
    const del = await pendingTx((tx) => tx.project.delete({ where: { id: f.project.id } }));
    const create = assert.rejects(createDocumentWithinLimit({ projectId: f.project.id, name: "notas.txt", mimeType: "text/plain", size: 10, kind: "TEXT", createdById: m.id }), isGone("project_gone"));
    await waitForLockWaiter();
    await del.commit();
    await create;
  });

  test("borrado con el fichero ya escrito: 404 «El proyecto ya no existe.» y se borra el fichero", async () => {
    const { f, dir } = await setup();
    const del = await pendingTx((tx) => tx.project.delete({ where: { id: f.project.id } }));
    const req = await streamedUpload(`${ORIGIN}/api/projects/${f.project.id}/documents`, "notas.txt");
    const pending = documentsRoute(req, { params: Promise.resolve({ projectId: f.project.id }) });
    // Cuando el alta ya espera al borrado, el fichero está escrito (se escribe antes).
    await waitForLockWaiter();
    assert.equal((await filesIn(dir)).length, 1, "el fichero llegó a escribirse");
    await del.commit();
    const res = await pending;
    const body = await res.json();
    assert.equal(res.status, 404, JSON.stringify(body));
    assert.equal(body.error, "El proyecto ya no existe.");
    assert.deepEqual(await filesIn(dir), []);
    assert.equal((await lastLog("documents.uploadFailed", "projectId", f.project.id))?.level, "warn");
  });
});

test("tarea archivada mientras llega el archivo: el adjunto no entra", async () => {
  const { task, dir } = await setup();
  const archive = async () => { await db.task.update({ where: { id: task.id }, data: { archivedAt: new Date() } }); };
  const res = await attachRoute(await streamedUpload(`${ORIGIN}/api/tasks/${task.id}/attachments`, "a.bin", archive), { params: Promise.resolve({ taskId: task.id }) });
  assert.equal(res.status, 400);
  assert.match((await res.json()).error, /está archivada/);
  assert.equal(await db.taskAttachment.count({ where: { taskId: task.id } }), 0);
  assert.deepEqual(await filesIn(dir), []);
});

describe("quien deja de tener acceso mientras llega el archivo", () => {
  const status = { "sale del proyecto": 404, "se desactiva": 401, "le fuerzan el cambio de contraseña": 403 } as const;
  for (const how of Object.keys(status) as (keyof typeof status)[]) {
    test(`${how}: ni adjunto ni documento ni tareas importadas, y nada en el disco`, async () => {
      const { m, dir } = await setup();
      const f = await makeProject({ members: [m], visibility: "PRIVATE", owner: await makeUser() });
      const task = await makeTask(f);
      const leave = async () => {
        if (how === "sale del proyecto") await db.projectMember.deleteMany({ where: { projectId: f.project.id, userId: m.id } });
        else await db.user.update({ where: { id: m.id }, data: how === "se desactiva" ? { active: false } : { mustChangePassword: true } });
      };
      const back = async () => {
        await db.user.update({ where: { id: m.id }, data: { active: true, mustChangePassword: false } });
        await db.projectMember.createMany({ data: [{ projectId: f.project.id, userId: m.id }], skipDuplicates: true });
        await loginAs(m);
      };
      const a = await attachRoute(await streamedUpload(`${ORIGIN}/api/tasks/${task.id}/attachments`, "a.bin", leave), { params: Promise.resolve({ taskId: task.id }) });
      assert.equal(a.status, status[how]);
      await back();
      const d = await documentsRoute(await streamedUpload(`${ORIGIN}/api/projects/${f.project.id}/documents`, "d.txt", leave), { params: Promise.resolve({ projectId: f.project.id }) });
      assert.equal(d.status, status[how]);
      await back();
      const lines = await streamedUpload(`${ORIGIN}/api/projects/${f.project.id}/import-tasks`, "t.txt", leave);
      const i = await importTasksRoute(lines, { params: Promise.resolve({ projectId: f.project.id }) });
      assert.equal(i.status, status[how]);
      assert.equal(((await i.json()) as { ok: boolean }).ok, false);
      assert.deepEqual([await db.taskAttachment.count({ where: { taskId: task.id } }), await db.projectDocument.count({ where: { projectId: f.project.id } }), await db.task.count({ where: { projectId: f.project.id } })], [0, 0, 1]);
      assert.deepEqual(await filesIn(dir), []);
    });
  }
});

test("importar un proyecto: quien deja de ser administrador, o a quien fuerzan el cambio de contraseña, mientras sube el archivo no lo importa", async () => {
  process.env.UPLOAD_DIR = await mkdtemp(path.join(tmpdir(), "pz-gone-"));
  for (const [data, status] of [[{ role: "MEMBER" }, 403], [{ mustChangePassword: true }, 403], [{ active: false }, 401]] as const) {
    const admin = await makeUser({ role: "ADMIN" });
    await loginAs(admin);
    const req = await streamedUpload(`${ORIGIN}/api/projects/import?name=tareas.csv`, "tareas.csv", async () => void (await db.user.update({ where: { id: admin.id }, data })));
    assert.equal((await importProjectRoute(req)).status, status);
    assert.equal(await db.projectTransferJob.count({ where: { userId: admin.id } }), 0);
  }
  assert.deepEqual(await filesIn(process.env.UPLOAD_DIR), []);
});

describe("subida cortada por el cliente", () => {
  /** Petición cuyo cuerpo se corta a mitad: con la señal abortada (`signal`) o solo con el error del flujo. */
  function cutUpload(url: string, signal: boolean): Request {
    const ac = new AbortController();
    const body = new ReadableStream<Uint8Array>({
      pull(c) {
        c.enqueue(new Uint8Array(1024));
        if (signal) ac.abort();
        c.error(new Error("aborted"));
      },
    }, { highWaterMark: 0 });
    return new Request(url, { method: "POST", body, signal: ac.signal, headers: { origin: ORIGIN, host: "localhost", "content-type": "multipart/form-data; boundary=x" }, duplex: "half" } as RequestInit);
  }

  for (const signal of [true, false]) {
    test(`tarea y documento: 499 sin anotar fallo ni error en consola (señal abortada: ${signal})`, async () => {
      const { f, task } = await setup();
      const spy = console.error;
      const errors: unknown[] = [];
      console.error = (...a: unknown[]) => void errors.push(a);
      try {
        const a = await attachRoute(cutUpload(`${ORIGIN}/api/tasks/${task.id}/attachments`, signal), { params: Promise.resolve({ taskId: task.id }) });
        assert.equal(a.status, 499);
        const d = await documentsRoute(cutUpload(`${ORIGIN}/api/projects/${f.project.id}/documents`, signal), { params: Promise.resolve({ projectId: f.project.id }) });
        assert.equal(d.status, 499);
      } finally {
        console.error = spy;
      }
      assert.deepEqual(errors, []);
      assert.equal(await lastLog("attachments.uploadFailed", "taskId", task.id), undefined);
      assert.equal(await lastLog("documents.uploadFailed", "projectId", f.project.id), undefined);
    });
  }
});

test("reintento con la misma clave (la respuesta se perdió): el mismo adjunto, sin otro fichero ni otra entrada de deshacer", async () => {
  const { m, task, dir } = await setup();
  const key = randomUUID();
  const send = async (requestKey: string, target = task.id) => {
    const req = await streamedUpload(`${ORIGIN}/api/tasks/${target}/attachments`, "f.bin");
    req.headers.set("X-Pizarro-Request-Key", requestKey);
    const res = await attachRoute(req, { params: Promise.resolve({ taskId: target }) });
    assert.equal(res.status, 201);
    return (await res.json()) as { id: string };
  };
  const first = await send(key);
  const again = await send(key);
  assert.equal(again.id, first.id);
  // A la vez (el primer envío aún en curso cuando llega el reintento): gana uno y los dos responden con él.
  const both = await Promise.all([send(randomUUID()), send(key)]);
  assert.equal(both[1]!.id, first.id);
  const twice = randomUUID();
  const race = await Promise.all([send(twice), send(twice)]);
  assert.equal(race[0]!.id, race[1]!.id);
  assert.equal(await db.taskAttachment.count({ where: { taskId: task.id } }), 3);
  assert.equal((await filesIn(dir)).length, 3);
  assert.equal(await db.undoEntry.count({ where: { userId: m.id } }), 3);
});

test("el acceso se vuelve a mirar al guardar el archivo, con el turno de las subidas ya tomado", async () => {
  const [admin, m] = [await makeUser({ role: "ADMIN" }), await makeUser()];
  const f = await makeProject({ members: [m] });
  const task = await makeTask(f);
  const quotaTurn = (tx: Prisma.TransactionClient) => tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('pz:attachment-quota'))`;
  const send = {
    attachment: async () => attachRoute(await streamedUpload(`${ORIGIN}/api/tasks/${task.id}/attachments`, "f.bin"), { params: Promise.resolve({ taskId: task.id }) }),
    document: async () => documentsRoute(await streamedUpload(`${ORIGIN}/api/projects/${f.project.id}/documents`, "f.bin"), { params: Promise.resolve({ projectId: f.project.id }) }),
  };
  for (const kind of ["attachment", "document"] as const) {
    await db.projectMember.upsert({ where: { projectId_userId: { projectId: f.project.id, userId: m.id } }, create: { projectId: f.project.id, userId: m.id }, update: {} });
    const [res] = await race(quotaTurn, () => as(m, send[kind]), () => as(admin, () => removeProjectMember(f.project.id, m.id)));
    assert.equal(res.status, 404, kind);
  }
  assert.equal(await db.taskAttachment.count({ where: { taskId: task.id } }), 0);
  assert.equal(await db.projectDocument.count({ where: { projectId: f.project.id } }), 0);
});

test("con la base caída un momento, importar no dice «Sesión caducada» ni exportar «No autorizado»", async () => {
  const { f } = await setup();
  const send = () => importTasksRoute(
    new Request(`${ORIGIN}/api/projects/${f.project.id}/import-tasks`, { method: "POST", body: JSON.stringify([{ title: "Una" }]), headers: { origin: ORIGIN, host: "localhost", "content-type": "text/plain" } }),
    { params: Promise.resolve({ projectId: f.project.id }) },
  );
  for (const query of [`s."expiresAt"`, `"Project"."isPrivate" FROM`]) {
    const res = await withBrokenQuery(query, send);
    assert.deepEqual([res.status >= 401 && res.status <= 404, ((await res.json()) as { error: string }).error], [false, "Error inesperado. Inténtalo de nuevo."], query);
  }
  assert.equal(((await (await send()).json()) as { ok: boolean }).ok, true, "y después funciona");

  await db.projectTransferJob.deleteMany({ where: { status: { in: ["QUEUED", "RUNNING"] } } });
  const admin = await makeUser({ role: "ADMIN" });
  const job = await createExportJob(admin.id, f.project.id, { attachments: false, scope: "all" });
  await withBrokenQuery(`"User"."email", "User"."role"::text, "User"."active" FROM "User"`, () => runNextTransferJob());
  assert.equal((await db.projectTransferJob.findUniqueOrThrow({ where: { id: job.id } })).error, "No se pudo exportar el proyecto.");
});
