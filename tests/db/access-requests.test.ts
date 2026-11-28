// Peticiones de acceso a un proyecto (ronda 77): pedir sin acceso, quién aprueba o rechaza (miembros y, en proyectos de
// equipo, administradores), que aprobar añade al miembro y borra la petición, y que borrar el proyecto la borra.
import assert from "node:assert/strict";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import { approveAccessRequest, rejectAccessRequest, requestProjectAccess } from "../../src/actions/access-requests";
import { approvableRequestsWhere, pendingAccessRequestCount } from "../../src/lib/access-requests";
import { resetRateLimit } from "../../src/lib/rate-limit";
import { afterDone, db, expectFail, expectOk, loginAs, makeProject, makeTask, makeUser, NOT_FOUND } from "./helpers";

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

  test("tope por persona: 10 peticiones por hora", async () => {
    const member = await makeUser();
    const stranger = await makeUser();
    resetRateLimit(`access-request:${stranger.id}`);
    await loginAs(stranger);
    for (let i = 0; i < 10; i++) {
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

  test("rechazar borra la petición, no añade a nadie y no manda ningún email", async () => {
    const { member, requester, f, request } = await pending();
    await loginAs(member);
    expectOk(await rejectAccessRequest(request.id));
    assert.equal(await requestOf(f.project.id, requester.id), null);
    assert.equal(await isMember(f.project.id, requester.id), false);
    assert.equal((await mailsTo(requester.email)).length, 0);
    // Resuelta: otra vez, 404.
    expectFail(await rejectAccessRequest(request.id), NOT_FOUND);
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
