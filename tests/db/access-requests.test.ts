// Peticiones de acceso a un proyecto (ronda 77): pedir sin acceso, quién aprueba o rechaza (miembros y, en proyectos de
// equipo, administradores), que aprobar añade al miembro y borra la petición, y que borrar el proyecto la borra.
import assert from "node:assert/strict";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, afterEach, before, beforeEach, describe, test } from "node:test";
import { subscribePush } from "../../src/actions/push";
import { addProjectMember } from "../../src/actions/projects";
import { ACCESS_REQUEST_MAX_RECIPIENTS } from "../../src/lib/notify";
import { fakeBrowser, fakePushServer, type FakeBrowser, type PushHit } from "../web-push-fake";
import { approveAccessRequest, rejectAccessRequest, requestProjectAccess } from "../../src/actions/access-requests";
import { approvableRequestsWhere, pendingAccessRequestCount } from "../../src/lib/access-requests";
import { resetRateLimit } from "../../src/lib/rate-limit";
import { flushLogs } from "../../src/lib/log";
import { presenceSnapshot } from "../../src/lib/presence";
import { as } from "./races";
import { afterDone, asUser, db, expectFail, expectOk, loginAs, makeProject, makeTask, makeUser, NOT_FOUND } from "./helpers";

process.env.APP_URL = "https://pizarro.example.com";

let outbox = "";
const prevOutbox = process.env.MAIL_OUTBOX_DIR;
before(async () => {
  outbox = await mkdtemp(path.join(tmpdir(), "pz-access-"));
  process.env.MAIL_OUTBOX_DIR = outbox;
});
after(async () => {
  if (prevOutbox === undefined) delete process.env.MAIL_OUTBOX_DIR;
  else process.env.MAIL_OUTBOX_DIR = prevOutbox;
  await rm(outbox, { recursive: true, force: true });
});

type Mail = { to: string; subject: string; text: string };
async function mailsTo(to: string): Promise<Mail[]> {
  await afterDone();
  const files = (await readdir(outbox)).filter((f) => f.endsWith(".json")).sort();
  const all = await Promise.all(files.map(async (f) => JSON.parse(await readFile(path.join(outbox, f), "utf8")) as Mail));
  return all.filter((m) => m.to === to);
}
const isMember = async (projectId: string, userId: string) => !!(await db.projectMember.findUnique({ where: { projectId_userId: { projectId, userId } } }));
const requestOf = (projectId: string, userId: string) => db.projectAccessRequest.findUnique({ where: { projectId_userId: { projectId, userId } } });

describe("pedir acceso", () => {
  test("sin acceso crea la petición (con la tarea del enlace) y pedir otra vez la renueva sin duplicarla", async () => {
    const member = await makeUser();
    const stranger = await makeUser();
    const f = await makeProject({ members: [member] });
    const task = await makeTask(f);
    await loginAs(stranger);
    expectOk(await requestProjectAccess(f.project.id, task.id));
    const first = await requestOf(f.project.id, stranger.id);
    assert.ok(first);
    assert.equal(first.taskId, task.id);
    await new Promise((r) => setTimeout(r, 15));
    expectOk(await requestProjectAccess(f.project.id));
    assert.equal(await db.projectAccessRequest.count({ where: { projectId: f.project.id, userId: stranger.id } }), 1);
    const again = await requestOf(f.project.id, stranger.id);
    assert.ok(again!.createdAt > first.createdAt, "fecha renovada");
    assert.equal(again!.taskId, null);
  });

  test("pedir acceso a un privado: en Logs va marcado como privado (no lo ve un admin ajeno) y no da presencia en el tablero", async () => {
    const owner = await makeUser();
    const stranger = await makeUser();
    const f = await makeProject({ visibility: "PRIVATE", owner });
    await loginAs(stranger);
    expectOk(await requestProjectAccess(f.project.id));
    await flushLogs();
    const row = await db.appLog.findFirst({ where: { action: "accessRequests.requestProjectAccess", userId: stranger.id }, orderBy: { createdAt: "desc" }, select: { privateProjectId: true, projectId: true } });
    assert.equal(row?.privateProjectId, f.project.id);
    assert.ok(!presenceSnapshot(f.project.id).users.some((p) => p.id === stranger.id), "quien pide no sale como presente");
  });

  test("con acceso no se pide; un proyecto que no existe o un id mal formado es 404", async () => {
    const member = await makeUser();
    const f = await makeProject({ members: [member] });
    await loginAs(member);
    expectFail(await requestProjectAccess(f.project.id), /Ya tienes acceso/);
    assert.equal(await requestOf(f.project.id, member.id), null);
    expectFail(await requestProjectAccess("cmxxxxxxxxxxxxxxxxxxxxxxx"), NOT_FOUND);
    expectFail(await requestProjectAccess("no-es-un-id'; --"), NOT_FOUND);
  });

  test("un administrador sin acceso a un privado ajeno sí puede pedirlo; a uno de equipo ya lo ve", async () => {
    const owner = await makeUser();
    const admin = await makeUser({ role: "ADMIN" });
    const priv = await makeProject({ visibility: "PRIVATE", owner });
    const team = await makeProject({ members: [owner] });
    await loginAs(admin);
    expectOk(await requestProjectAccess(priv.project.id));
    expectFail(await requestProjectAccess(team.project.id), /Ya tienes acceso/);
  });

  test("tope por persona: 3 peticiones por hora", async () => {
    const member = await makeUser();
    const stranger = await makeUser();
    resetRateLimit(`access-request:${stranger.id}`);
    await loginAs(stranger);
    for (let i = 0; i < 3; i++) {
      const f = await makeProject({ members: [member] });
      expectOk(await requestProjectAccess(f.project.id));
    }
    const extra = await makeProject({ members: [member] });
    expectFail(await requestProjectAccess(extra.project.id), /Demasiadas peticiones/);
    assert.equal(await requestOf(extra.project.id, stranger.id), null);
  });
});

describe("aprobar y rechazar", () => {
  async function pending(opts: { visibility?: "TEAM" | "PRIVATE"; withTask?: boolean } = {}) {
    const member = await makeUser();
    const requester = await makeUser();
    const f = await makeProject(opts.visibility === "PRIVATE" ? { visibility: "PRIVATE", owner: member } : { members: [member] });
    const task = opts.withTask ? await makeTask(f) : null;
    const request = await db.projectAccessRequest.create({ data: { projectId: f.project.id, userId: requester.id, taskId: task?.id ?? null } });
    return { member, requester, f, task, request };
  }

  test("un miembro aprueba: la persona pasa a ser miembro, la petición desaparece y recibe el email con el enlace de la tarea", async () => {
    const { member, requester, f, task, request } = await pending({ withTask: true });
    await loginAs(member);
    const res = expectOk(await approveAccessRequest(request.id));
    assert.equal(res.userName, requester.name);
    assert.ok(await isMember(f.project.id, requester.id));
    assert.equal(await requestOf(f.project.id, requester.id), null);
    const mails = await mailsTo(requester.email);
    assert.ok(mails.some((m) => m.text.includes(`/p/${f.project.id}?task=${task!.id}`)), "el email lleva a la tarea");
  });

  test("un administrador aprueba en un proyecto de equipo aunque no sea miembro; no en un privado ajeno", async () => {
    const admin = await makeUser({ role: "ADMIN" });
    const team = await pending();
    await loginAs(admin);
    expectOk(await approveAccessRequest(team.request.id));
    assert.ok(await isMember(team.f.project.id, team.requester.id));

    const priv = await pending({ visibility: "PRIVATE" });
    expectFail(await approveAccessRequest(priv.request.id), NOT_FOUND);
    expectFail(await rejectAccessRequest(priv.request.id), NOT_FOUND);
    assert.equal(await isMember(priv.f.project.id, priv.requester.id), false);
    assert.ok(await requestOf(priv.f.project.id, priv.requester.id), "sigue pendiente");
  });

  test("alguien sin relación con el proyecto (ni miembro ni administrador) no puede aprobar ni rechazar", async () => {
    const { requester, f, request } = await pending();
    const other = await makeUser();
    await loginAs(other);
    expectFail(await approveAccessRequest(request.id), NOT_FOUND);
    expectFail(await rejectAccessRequest(request.id), NOT_FOUND);
    // Ni la propia persona que pidió acceso.
    await loginAs(requester);
    expectFail(await approveAccessRequest(request.id), NOT_FOUND);
    assert.equal(await isMember(f.project.id, requester.id), false);
    assert.ok(await requestOf(f.project.id, requester.id));
  });

  test("rechazar conserva la petición como rechazada (no pendiente), no añade a nadie y no manda ningún email", async () => {
    const { member, requester, f, request } = await pending();
    await loginAs(member);
    expectOk(await rejectAccessRequest(request.id));
    assert.ok((await requestOf(f.project.id, requester.id))?.rejectedAt, "rechazada, con fecha");
    assert.equal(await db.projectAccessRequest.count({ where: { id: request.id, ...approvableRequestsWhere(member) } }), 0, "no sale como pendiente");
    expectFail(await approveAccessRequest(request.id), NOT_FOUND);
    assert.equal(await isMember(f.project.id, requester.id), false);
    assert.equal((await mailsTo(requester.email)).length, 0);
    // Resuelta: otra vez, 404.
    expectFail(await rejectAccessRequest(request.id), NOT_FOUND);
  });

  test("una persona aprueba y otra rechaza a la vez: solo gana una y a la otra se le dice", async () => {
    for (let i = 0; i < 4; i++) {
      const { member, requester, f, request } = await pending();
      const other = await makeUser();
      await db.projectMember.create({ data: { projectId: f.project.id, userId: other.id } });
      await loginAs(member);
      const approve = approveAccessRequest(request.id);
      await new Promise((r) => setTimeout(r, 0));
      await loginAs(other);
      const [a, r] = await Promise.all([approve, rejectAccessRequest(request.id)]);
      assert.equal([a, r].filter((x) => x.ok).length, 1, JSON.stringify([a, r]));
      assert.equal(await isMember(f.project.id, requester.id), a.ok, "dentro solo si se aprobó");
      if (!r.ok) assert.match(r.error, /ya ha resuelto esta petición|No encontrado/);
      if (!a.ok) assert.match(a.error, /ya ha resuelto esta petición|No encontrado/);
    }
  });

  test("si la persona ya no está activa, la petición se descarta con un mensaje y no se la añade", async () => {
    const { member, requester, f, request } = await pending();
    await db.user.update({ where: { id: requester.id }, data: { active: false } });
    await loginAs(member);
    expectFail(await approveAccessRequest(request.id), /ya no está activa/);
    assert.equal(await isMember(f.project.id, requester.id), false);
    assert.equal(await requestOf(f.project.id, requester.id), null);
  });

  test("aprobar a un administrador en un privado lo hace miembro (sin elección de proyectos de equipo)", async () => {
    const member = await makeUser();
    const adminRequester = await makeUser({ role: "ADMIN" });
    const priv = await makeProject({ visibility: "PRIVATE", owner: member });
    const request = await db.projectAccessRequest.create({ data: { projectId: priv.project.id, userId: adminRequester.id } });
    await loginAs(member);
    expectOk(await approveAccessRequest(request.id));
    assert.ok(await isMember(priv.project.id, adminRequester.id));
    // En un privado no hay «elegidos» de administrador.
    assert.equal(await db.adminProjectPick.count({ where: { projectId: priv.project.id, userId: adminRequester.id } }), 0);
  });
});

describe("recuento y borrado", () => {
  test("el recuento y la lista solo incluyen lo que la persona puede resolver", async () => {
    const member = await makeUser();
    const admin = await makeUser({ role: "ADMIN" });
    const requester = await makeUser();
    const team = await makeProject({ members: [member] });
    const priv = await makeProject({ visibility: "PRIVATE", owner: member });
    await db.projectAccessRequest.createMany({ data: [{ projectId: team.project.id, userId: requester.id }, { projectId: priv.project.id, userId: requester.id }] });
    const ids = async (u: { id: string; role: "ADMIN" | "MEMBER" }) => (await db.projectAccessRequest.findMany({ where: { ...approvableRequestsWhere(u), userId: { not: u.id } }, select: { projectId: true } })).map((r) => r.projectId).filter((id) => id === team.project.id || id === priv.project.id).sort();
    assert.deepEqual(await ids(member), [team.project.id, priv.project.id].sort());
    assert.deepEqual(await ids(admin), [team.project.id]);
    assert.deepEqual(await ids({ id: requester.id, role: "MEMBER" }), []);
    assert.ok((await pendingAccessRequestCount(member.id, "MEMBER")) >= 2);
  });

  test("borrar el proyecto o la cuenta borra la petición", async () => {
    const member = await makeUser();
    const a = await makeUser();
    const b = await makeUser();
    const f = await makeProject({ members: [member] });
    const g = await makeProject({ members: [member] });
    await db.projectAccessRequest.create({ data: { projectId: f.project.id, userId: a.id } });
    await db.projectAccessRequest.create({ data: { projectId: g.project.id, userId: b.id } });
    await db.project.delete({ where: { id: f.project.id } });
    assert.equal(await requestOf(f.project.id, a.id), null);
    await db.user.delete({ where: { id: b.id } });
    assert.equal(await requestOf(g.project.id, b.id), null);
  });
});

// --- Avisos de las peticiones de acceso (v1.81) -----------------------------------------------------------------------

describe("avisos de las peticiones de acceso", () => {
  let server: Awaited<ReturnType<typeof fakePushServer>>;
  const realFetch = globalThis.fetch;
  let seq = 0;
  before(async () => {
    server = await fakePushServer(() => 201);
  });
  after(async () => {
    await server.close();
  });
  beforeEach(() => {
    server.hits.length = 0;
    // Los servicios push de verdad se desvían al servidor falso: nunca sale nada a la red.
    globalThis.fetch = (async (input: string | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      if (url.hostname !== "fcm.googleapis.com") throw new Error(`fetch inesperado: ${String(input)}`);
      return realFetch(`${server.url}/${url.hostname}${url.pathname}${url.search}`, { method: init?.method, headers: init?.headers, body: init?.body, signal: init?.signal });
    }) as typeof fetch;
  });
  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  /** Un dispositivo push de esta persona; devuelve cómo leer lo que le llega. */
  async function device(user: { id: string }) {
    const b: FakeBrowser = fakeBrowser();
    const path = `/fcm/send/acc-${process.pid}-${++seq}`;
    expectOk(await asUser(user, () => subscribePush({ endpoint: `https://fcm.googleapis.com${path}`, keys: b.keys })));
    return (): { title: string; body: string; url: string }[] => server.hits.filter((h: PushHit) => h.path === `/fcm.googleapis.com${path}`).map((h) => JSON.parse(b.decrypt(h.body).toString()));
  }
  const notices = (userId: string, projectId: string) => db.notification.findMany({ where: { userId, projectId, type: "ACCESS_REQUEST" }, orderBy: { createdAt: "asc" } });
  const ask = async (requester: { id: string }, projectId: string, taskId?: string) => {
    await loginAs(requester);
    expectOk(await requestProjectAccess(projectId, taskId));
    await afterDone();
  };

  test("avisa a los miembros y a los administradores que lo tienen elegido; no a otros administradores ni a quien pide", async () => {
    const m1 = await makeUser();
    const m2 = await makeUser();
    const picked = await makeUser({ role: "ADMIN" });
    const other = await makeUser({ role: "ADMIN" });
    const requester = await makeUser();
    const f = await makeProject({ members: [m1, m2] });
    const task = await makeTask(f);
    await db.adminProjectPick.create({ data: { projectId: f.project.id, userId: picked.id } });
    await ask(requester, f.project.id, task.id);
    for (const u of [m1, m2, picked]) {
      const [n, ...rest] = await notices(u.id, f.project.id);
      assert.ok(n && rest.length === 0, "un aviso");
      assert.equal(n.actorId, requester.id);
      assert.equal(n.taskId, task.id);
      assert.equal(n.excerpt, "");
      assert.equal(n.readAt, null);
    }
    assert.equal((await notices(other.id, f.project.id)).length, 0);
    assert.equal((await notices(requester.id, f.project.id)).length, 0);
  });

  test("en un proyecto privado solo los miembros; la tarea de otro proyecto no se enlaza", async () => {
    const owner = await makeUser();
    const admin = await makeUser({ role: "ADMIN" });
    const requester = await makeUser();
    const priv = await makeProject({ visibility: "PRIVATE", owner });
    await db.adminProjectPick.create({ data: { projectId: priv.project.id, userId: admin.id } });
    const elsewhere = await makeTask(await makeProject({ members: [owner] }));
    await ask(requester, priv.project.id, elsewhere.id);
    const [n] = await notices(owner.id, priv.project.id);
    assert.ok(n);
    assert.equal(n.taskId, null);
    assert.equal((await notices(admin.id, priv.project.id)).length, 0);
  });

  test("renovar la petición antes de 24 h no vuelve a avisar; pasadas 24 h, sí (sustituye al aviso anterior, sin duplicarlo)", async () => {
    const member = await makeUser();
    const requester = await makeUser();
    const f = await makeProject({ members: [member] });
    await ask(requester, f.project.id);
    await ask(requester, f.project.id);
    assert.equal((await notices(member.id, f.project.id)).length, 1);
    await db.projectAccessRequest.update({ where: { projectId_userId: { projectId: f.project.id, userId: requester.id } }, data: { createdAt: new Date(Date.now() - 25 * 3600_000) } });
    const before = (await notices(member.id, f.project.id)).map((n) => n.id);
    await ask(requester, f.project.id);
    const after = (await notices(member.id, f.project.id)).map((n) => n.id);
    assert.equal(after.length, 1);
    assert.notDeepEqual(after, before, "el aviso es nuevo (avisa otra vez)");
  });

  test("dos peticiones a la vez (doble clic, dos pestañas): un solo aviso y un solo email por persona", async () => {
    const member = await makeUser();
    const requester = await makeUser();
    const f = await makeProject({ members: [member] });
    const before = (await mailsTo(member.email)).length;
    const both = await Promise.all([as(requester, () => requestProjectAccess(f.project.id)), as(requester, () => requestProjectAccess(f.project.id))]);
    both.forEach((r) => expectOk(r));
    assert.equal((await notices(member.id, f.project.id)).length, 1);
    assert.equal((await mailsTo(member.email)).length - before, 1);
  });

  test("rechazada hace menos de 24 h: pedir otra vez no avisa (la petición queda pendiente); pasadas 24 h, avisa", async () => {
    const member = await makeUser();
    const requester = await makeUser();
    const f = await makeProject({ members: [member] });
    await ask(requester, f.project.id);
    const req = await requestOf(f.project.id, requester.id);
    await loginAs(member);
    expectOk(await rejectAccessRequest(req!.id));
    assert.equal((await notices(member.id, f.project.id)).length, 0);
    await ask(requester, f.project.id);
    assert.equal((await notices(member.id, f.project.id)).length, 0, "sin aviso");
    const again = await requestOf(f.project.id, requester.id);
    assert.equal(again!.rejectedAt, null);
    assert.equal(await db.projectAccessRequest.count({ where: { id: again!.id, ...approvableRequestsWhere(member) } }), 1, "pendiente");
    // Otra vez rechazada, pero hace más de 24 h: avisa.
    await db.projectAccessRequest.update({ where: { id: again!.id }, data: { rejectedAt: new Date(Date.now() - 25 * 3600_000), createdAt: new Date(Date.now() - 26 * 3600_000) } });
    await ask(requester, f.project.id);
    assert.equal((await notices(member.id, f.project.id)).length, 1, "avisa");
    assert.equal((await requestOf(f.project.id, requester.id))!.rejectedAt, null);
  });

  test("tras un rechazo reciente y volver a pedir, aprobar sigue funcionando", async () => {
    const member = await makeUser();
    const requester = await makeUser();
    const f = await makeProject({ members: [member] });
    await ask(requester, f.project.id);
    await loginAs(member);
    expectOk(await rejectAccessRequest((await requestOf(f.project.id, requester.id))!.id));
    await ask(requester, f.project.id);
    await loginAs(member);
    expectOk(await approveAccessRequest((await requestOf(f.project.id, requester.id))!.id));
    assert.ok(await isMember(f.project.id, requester.id));
    assert.equal(await requestOf(f.project.id, requester.id), null);
  });

  test("como mucho 20 destinatarios: primero los miembros, luego los administradores", async () => {
    const members = await Promise.all(Array.from({ length: ACCESS_REQUEST_MAX_RECIPIENTS + 3 }, () => makeUser()));
    const admin = await makeUser({ role: "ADMIN" });
    const requester = await makeUser();
    const f = await makeProject({ members });
    await db.adminProjectPick.create({ data: { projectId: f.project.id, userId: admin.id } });
    await ask(requester, f.project.id);
    assert.equal(await db.notification.count({ where: { projectId: f.project.id, type: "ACCESS_REQUEST" } }), ACCESS_REQUEST_MAX_RECIPIENTS);
    assert.equal((await notices(admin.id, f.project.id)).length, 0, "los miembros van antes");
  });

  test("email al momento (avisos de administración) y push según preferencias; el email en el idioma de quien recibe", async () => {
    const withMail = await makeUser({ name: "Con Correo" });
    const english = await makeUser({ name: "English Reader" });
    await db.user.update({ where: { id: english.id }, data: { locale: "EN" } });
    const noAdminMail = await makeUser();
    await db.user.update({ where: { id: noAdminMail.id }, data: { notifyAdminEmail: false } });
    const noMail = await makeUser();
    await db.user.update({ where: { id: noMail.id }, data: { emailNotices: false } });
    const pushOn = await makeUser();
    const pushOff = await makeUser();
    await db.user.update({ where: { id: pushOff.id }, data: { pushNotifyMention: false } });
    const requester = await makeUser({ name: "Rita Pide" });
    const f = await makeProject({ members: [withMail, english, noAdminMail, noMail, pushOn, pushOff] });
    const pushedOn = await device(pushOn);
    const pushedOff = await device(pushOff);
    await ask(requester, f.project.id);
    const es = await mailsTo(withMail.email);
    assert.equal(es.length, 1);
    assert.match(es[0]!.subject, /^Rita Pide pide acceso a «/);
    assert.match(es[0]!.text, /https:\/\/pizarro\.example\.com\/notifications/);
    const en = await mailsTo(english.email);
    assert.match(en[0]!.subject, /^Rita Pide is asking for access to “/);
    assert.equal((await mailsTo(noAdminMail.email)).length, 0);
    assert.equal((await mailsTo(noMail.email)).length, 0);
    // En la campana, siempre.
    for (const u of [noAdminMail, noMail, pushOff]) assert.equal((await notices(u.id, f.project.id)).length, 1);
    const [msg, ...rest] = pushedOn();
    assert.equal(rest.length, 0);
    assert.match(msg!.title, /^Rita Pide pide acceso a «/);
    assert.equal(msg!.body, f.project.name);
    assert.equal(msg!.url, "/notifications");
    assert.equal(pushedOff().length, 0);
    assert.ok((await notices(pushOn.id, f.project.id))[0]!.pushSentAt);
    assert.ok((await notices(withMail.id, f.project.id))[0]!.emailSentAt);
  });

  test("aprobar avisa en la app y por push a quien pidió (a la tarea del enlace), sin otro email; los avisos de los aprobadores desaparecen", async () => {
    const approver = await makeUser({ name: "Alba Aprueba" });
    const colleague = await makeUser();
    const requester = await makeUser();
    const f = await makeProject({ members: [approver, colleague] });
    const task = await makeTask(f);
    const pushed = await device(requester);
    await ask(requester, f.project.id, task.id);
    assert.equal((await notices(colleague.id, f.project.id)).length, 1);
    const request = await requestOf(f.project.id, requester.id);
    await loginAs(approver);
    expectOk(await approveAccessRequest(request!.id));
    await afterDone();
    assert.equal((await notices(approver.id, f.project.id)).length, 0);
    assert.equal((await notices(colleague.id, f.project.id)).length, 0);
    const [n, ...rest] = await notices(requester.id, f.project.id);
    assert.ok(n && rest.length === 0);
    assert.equal(n.actorId, approver.id);
    assert.equal(n.excerpt, "approved");
    assert.equal(n.taskId, task.id);
    assert.ok(n.pushSentAt);
    assert.equal(n.emailSentAt, null);
    const [msg] = pushed();
    assert.match(msg!.title, /^Alba Aprueba te ha dado acceso a «/);
    assert.equal(msg!.url, `/p/${f.project.id}?task=${task.id}`);
    // Solo el email de «te han añadido»: ningún segundo email por este aviso.
    assert.equal((await mailsTo(requester.email)).length, 1);
  });

  test("rechazar, o añadir a la persona por otra vía, retira los avisos a todos los aprobadores", async () => {
    const a = await makeUser();
    const b = await makeUser();
    const r1 = await makeUser();
    const r2 = await makeUser();
    const f = await makeProject({ members: [a, b] });
    await ask(r1, f.project.id);
    await ask(r2, f.project.id);
    assert.equal(await db.notification.count({ where: { projectId: f.project.id, type: "ACCESS_REQUEST" } }), 4);
    await loginAs(a);
    expectOk(await rejectAccessRequest((await requestOf(f.project.id, r1.id))!.id));
    // Solo los de esa petición: los de la otra persona siguen.
    assert.equal(await db.notification.count({ where: { projectId: f.project.id, type: "ACCESS_REQUEST", actorId: r1.id } }), 0);
    assert.equal(await db.notification.count({ where: { projectId: f.project.id, type: "ACCESS_REQUEST", actorId: r2.id } }), 2);
    await loginAs(await makeUser({ role: "ADMIN" }));
    expectOk(await addProjectMember(f.project.id, r2.id));
    assert.equal(await db.notification.count({ where: { projectId: f.project.id, type: "ACCESS_REQUEST" } }), 0);
    // Añadir por otra vía no crea el «te han dado acceso»: es solo de aprobar.
    assert.equal((await notices(r2.id, f.project.id)).length, 0);
  });
});
