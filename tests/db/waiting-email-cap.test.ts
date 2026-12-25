// Emails de los recordatorios de «Esperando»: uno por persona con todas sus tareas. Y el tope de envíos externos por hora: los
// avisos del sistema cuentan por destinatario, así que muchos a una persona no dejan sin email a las demás; los avisos de una
// persona siguen con tope por autor.
import assert from "node:assert/strict";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, test } from "node:test";
import { db, makeProject, makeTask, makeUser } from "./helpers";
import { flushLogs } from "../../src/lib/log";
import { mailRetry } from "../../src/lib/mail";
import { notifyNoteMentions, notifyTask, retryNoticeEmails } from "../../src/lib/notify";
import { deliverWaitingReminders } from "../../src/lib/waiting";

const DAY = 86_400_000;

interface Mail { to: string; subject: string; text: string; html: string }

/** Ejecuta `fn` con el buzón de pruebas; en `mails`, si se pasa, deja los emails que han salido. */
async function withOutbox<T>(fn: () => Promise<T>, mails: Mail[] = []): Promise<T> {
  const dir = await mkdtemp(join(tmpdir(), "pz-outbox-"));
  const prev = process.env.MAIL_OUTBOX_DIR;
  process.env.MAIL_OUTBOX_DIR = dir;
  try {
    const out = await fn();
    for (const f of await readdir(dir)) mails.push(JSON.parse(await readFile(join(dir, f), "utf8")) as Mail);
    return out;
  } finally {
    process.env.MAIL_OUTBOX_DIR = prev ?? "";
    await rm(dir, { recursive: true, force: true });
  }
}

const emailed = async (userId: string, type: "WAITING" | "MENTION") => {
  const rows = await db.notification.findMany({ where: { userId, type }, select: { emailSentAt: true } });
  return { total: rows.length, sent: rows.filter((r) => r.emailSentAt).length };
};

const capped = async (userId: string) => {
  await flushLogs();
  return (await db.appLog.findMany({ where: { userId, action: "notify.externalRateLimited" }, select: { message: true } })).map((l) => l.message);
};

/** Dos personas que quieren el email de los recordatorios, en un proyecto con una columna «Esperando». */
async function setup() {
  // deliverWaitingReminders reparte las de todas las tareas: se descartan los restos de otros tests.
  await db.task.updateMany({ where: { waitingNotifiedAt: null }, data: { waitingNotifiedAt: new Date() } });
  const busy = await makeUser();
  const other = await makeUser();
  // El email de los recordatorios lo decide «fechas límite y recordatorios de “Esperando”» (no viene marcada).
  await db.user.updateMany({ where: { id: { in: [busy.id, other.id] } }, data: { notifyDueEmail: true } });
  const f = await makeProject({ members: [busy, other] });
  await db.column.update({ where: { id: f.columns.doing }, data: { role: "WAITING" } });
  return { busy, other, f };
}

type Fixture = Awaited<ReturnType<typeof setup>>["f"];
async function waitingTask(f: Fixture, title: string, assigneeId: string, days: number) {
  const t = await makeTask(f, { columnId: f.columns.doing, title });
  await db.task.update({ where: { id: t.id }, data: { assigneeId, columnEnteredAt: new Date(Date.now() - days * DAY) } });
  return t.id;
}

describe("un solo email con todas las tareas en espera", () => {
  test("uno por persona, con las de todos sus proyectos; en la campana, un aviso por tarea", async () => {
    const { busy, other, f } = await setup();
    const g = await makeProject({ members: [busy, other] });
    await db.column.update({ where: { id: g.columns.doing }, data: { role: "WAITING" } });
    const ids = [await waitingTask(f, "Presupuesto <b>cocina</b>", busy.id, 5), await waitingTask(f, "Permiso", busy.id, 9), await waitingTask(g, "Factura", busy.id, 7)];
    const alone = await waitingTask(f, "Llaves", other.id, 6);
    const mails: Mail[] = [];
    assert.equal(await withOutbox(() => deliverWaitingReminders(new Date()), mails), 4);
    assert.equal(mails.length, 2, JSON.stringify(mails.map((m) => [m.to, m.subject])));
    const mail = mails.find((m) => m.to === busy.email)!;
    assert.equal(mail.subject, "3 tareas siguen esperando respuesta");
    for (const id of ids) for (const body of [mail.text, mail.html]) assert.ok(body.includes(`?task=${id}`), body);
    assert.match(mail.text, /«Permiso» · Lleva 9 d en espera/);
    assert.ok(mail.html.includes("&lt;b&gt;cocina") && !mail.html.includes("<b>cocina"));
    assert.ok(!mail.text.includes(alone));
    assert.deepEqual(await emailed(busy.id, "WAITING"), { total: 3, sent: 3 });
    // Quien solo tiene una, el email de siempre.
    assert.equal(mails.find((m) => m.to === other.email)!.subject, "«Llaves» sigue esperando respuesta");
  });

  test("si el servidor de correo falla un momento, el reintento también es uno solo con todas", async () => {
    const { busy, f } = await setup();
    for (let i = 0; i < 12; i++) await waitingTask(f, `Espera ${i}`, busy.id, 5);
    assert.equal(await withOutbox(() => deliverWaitingReminders(new Date())), 12);
    // Como los deja un fallo pasajero: todos con el mismo reintento pendiente (más de los que se reintentan de una vez).
    const at = new Date(Date.now() - mailRetry.delayMs);
    await db.notification.updateMany({ where: { userId: busy.id }, data: { emailSentAt: null, emailRetryAt: at } });
    const mails: Mail[] = [];
    assert.equal(await withOutbox(() => retryNoticeEmails(), mails), 12);
    assert.deepEqual(mails.map((m) => m.subject), ["12 tareas siguen esperando respuesta"]);
    assert.equal(await db.notification.count({ where: { userId: busy.id, emailSentAt: { not: null }, emailRetryAt: null } }), 12);
  });
});

describe("tope de emails por hora", () => {
  test("recordatorios de «Esperando»: con más de 40 para una persona van en su email, que gasta uno del tope", async () => {
    const { busy, other, f } = await setup();
    // 42 tareas de la persona ocupada, más antiguas (se procesan antes) que las 2 de la otra.
    const old = new Date(Date.now() - 20 * DAY);
    await db.task.createMany({
      data: Array.from({ length: 42 }, (_, i) => ({ projectId: f.project.id, columnId: f.columns.doing, title: `Espera ${i}`, kindId: f.kindId, position: 1000 + i, assigneeId: busy.id, columnEnteredAt: old })),
    });
    for (let i = 0; i < 2; i++) {
      const t = await makeTask(f, { columnId: f.columns.doing, position: 5000 + i });
      await db.task.update({ where: { id: t.id }, data: { assigneeId: other.id, columnEnteredAt: new Date(Date.now() - 10 * DAY) } });
    }
    const mails: Mail[] = [];
    const sent = await withOutbox(() => deliverWaitingReminders(new Date()), mails);
    assert.equal(sent, 44, "en la app se avisa siempre");
    assert.equal(mails.length, 2);
    assert.match(mails.find((m) => m.to === busy.email)!.text, /^42 tareas siguen esperando respuesta:[\s\S]*… y 17 más/);
    assert.deepEqual(await emailed(busy.id, "WAITING"), { total: 42, sent: 42 });
    assert.deepEqual(await emailed(other.id, "WAITING"), { total: 2, sent: 2 });
    assert.deepEqual(await capped(busy.id), []);
  });

  test("avisos del sistema: con más de 40 para una persona, las demás siguen recibiendo el suyo", async () => {
    const { busy, other, f } = await setup();
    const tasks = await Promise.all(Array.from({ length: 42 }, () => makeTask(f)));
    const remind = (taskId: string, userId: string) => notifyTask({ type: "WAITING", actorId: null, taskId, projectId: f.project.id, recipientIds: [userId], excerpt: "5", immediate: true });
    await withOutbox(async () => {
      for (const t of tasks) await remind(t.id, busy.id);
      for (const t of tasks.slice(0, 2)) await remind(t.id, other.id);
    });
    assert.deepEqual(await emailed(busy.id, "WAITING"), { total: 42, sent: 40 });
    assert.deepEqual(await emailed(other.id, "WAITING"), { total: 2, sent: 2 });
    assert.deepEqual(await capped(busy.id), [`Tope de 40 avisos por hora con envío externo alcanzado para ${busy.name}: los siguientes de esta hora solo quedan en la app`], "una sola línea en Logs, con el motivo");
    assert.deepEqual(await capped(other.id), []);
  });

  test("avisos de una persona: el tope sigue siendo por autor", async () => {
    const author = await makeUser();
    const people = await Promise.all(Array.from({ length: 42 }, () => makeUser()));
    const f = await makeProject({ members: [author, ...people] });
    const task = await makeTask(f, { createdById: author.id });
    await withOutbox(() => notifyTask({ type: "MENTION", actorId: author.id, taskId: task.id, projectId: f.project.id, recipientIds: people.map((p) => p.id), excerpt: "x", immediate: true }));
    const counts = await Promise.all(people.map((p) => emailed(p.id, "MENTION")));
    assert.equal(counts.reduce((n, c) => n + c.total, 0), 42);
    assert.equal(counts.reduce((n, c) => n + c.sent, 0), 40);
    // Una mención en una nota, ya sin cupo: queda en la app y no se repite la línea de Logs.
    const doc = await db.projectDocument.create({ data: { projectId: f.project.id, name: "Nota", mimeType: "text/markdown", size: 1, kind: "MARKDOWN", createdById: author.id, noteContent: "" } });
    assert.deepEqual(await notifyNoteMentions({ actorId: author.id, documentId: doc.id, projectId: f.project.id, before: "", after: `Hola @[Ana](user:${people[0]!.id})` }), [people[0]!.id]);
    assert.deepEqual(await emailed(people[0]!.id, "MENTION"), { total: 2, sent: 1 });
    assert.deepEqual(await capped(author.id), [`Tope de 40 avisos por hora con envío externo provocados por ${author.name}: los siguientes de esta hora solo quedan en la app`]);
  });
});
