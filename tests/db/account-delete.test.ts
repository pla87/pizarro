// «Borrar mi cuenta» (Mi perfil) y el borrado común con «Administración → Usuarios», contra PostgreSQL real.
import assert from "node:assert/strict";
import { generateKeyPairSync, randomBytes, sign } from "node:crypto";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, test } from "node:test";
import { db, expectFail, expectOk, loginAs, makeProject, makeTask, makeUser, restoreSession, saveSession, SESSION_EXPIRED } from "./helpers";
import { deleteMyAccount, sendAccountDeleteCode, updateProfileName } from "../../src/actions/profile";
import { deleteUser, updateUser } from "../../src/actions/users";
import { addComment, deleteTask, updateTask } from "../../src/actions/tasks";
import { saveReportSchedule } from "../../src/actions/report-schedule";
import { undoLast } from "../../src/actions/undo";
import { getCurrentUser } from "../../src/lib/session";
import { hashPassword } from "../../src/lib/password";
import { encryptSecret } from "../../src/lib/crypto";
import { accountDeleteChallenge, confirmAccountDeleteWithGoogle, replaceRecoveryCodes } from "../../src/lib/two-factor";
import { currentSessionId } from "../../src/lib/session";
import { GET as googleStart } from "../../src/app/api/auth/google/start/route";
import { GET as googleCallback } from "../../src/app/api/auth/google/callback/route";
import { generateTotpSecret, hashEmailCode, totpAt } from "../../src/lib/two-factor-core";
import { loadTaskHistory } from "../../src/lib/task-events";
import { flushLogs } from "../../src/lib/log";
import { setColumnAssignee } from "../../src/actions/columns";
import { getPersonDuties } from "../../src/actions/projects";
import { GOOGLE_CONTACT_KEY } from "../../src/lib/google-config-core";
import { notifyReportUnsubscribed, notifyShareRevoked } from "../../src/lib/notify";
import { projectNoticeActor, shareRevokedParts } from "../../src/lib/notification-text";
import { dutiesWarning } from "../../src/lib/person-duties-text";
import { subscribeProject } from "../../src/lib/realtime";
import { pendingPurgeKey, purgePendingProjects } from "../../src/lib/project-delete";
import { deletionBlock, eraseUser, exportablePrivateProjects, soloPrivateProjectIdsByUser, soloPrivateProjects } from "../../src/lib/user-delete";
import { ADMINS_LOCK_NAME } from "../../src/lib/advisory-locks";
import { makeT } from "../../src/i18n/core";
import { findManageableProject, visibleProjectsWhere } from "../../src/lib/access";
import type { CurrentUser } from "../../src/lib/session";

const PASSWORD = "una-clave-larga-1";
const hash = await hashPassword(PASSWORD);

/** Miembro con contraseña conocida y sesión abierta. */
async function member(opts: { role?: "ADMIN" | "MEMBER" } = {}) {
  const u = await makeUser(opts);
  await db.user.update({ where: { id: u.id }, data: { passwordHash: hash } });
  await loginAs(u);
  return u;
}

/** Espera a que `n` conexiones estén esperando un candado. */
async function lockWaiters(n: number): Promise<void> {
  for (let i = 0; i < 500; i++) {
    const [row] = await db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'`;
    if (row && row.n >= n) return;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error("los borrados no llegaron a esperar el candado");
}

const gone = async (id: string) => (await db.user.count({ where: { id } })) === 0;

/** Desactiva un rato a los demás administradores activos (las pruebas comparten base) y los reactiva al terminar. */
async function aloneAsAdmin<T>(adminId: string, fn: () => Promise<T>): Promise<T> {
  const others = await db.user.findMany({ where: { role: "ADMIN", active: true, id: { not: adminId } }, select: { id: true } });
  await db.user.updateMany({ where: { id: { in: others.map((o) => o.id) } }, data: { active: false } });
  try {
    return await fn();
  } finally {
    await db.user.updateMany({ where: { id: { in: others.map((o) => o.id) } }, data: { active: true } });
  }
}

describe("borrar mi cuenta", () => {
  test("el último administrador activo no puede borrarse; con otro administrador, sí", async () => {
    const admin = await member({ role: "ADMIN" });
    await makeUser(); // no es la única cuenta (eso lo prueba tests/account-delete.test.ts)
    await aloneAsAdmin(admin.id, async () => {
      expectFail(await deleteMyAccount({ password: PASSWORD }), /único administrador/);
      // Un administrador desactivado no cuenta.
      await makeUser({ role: "ADMIN", active: false });
      expectFail(await deleteMyAccount({ password: PASSWORD }), /único administrador/);
      assert.equal(await gone(admin.id), false);
      await makeUser({ role: "ADMIN" });
      expectOk(await deleteMyAccount({ password: PASSWORD }));
    });
    assert.ok(await gone(admin.id));
  });

  test("dos administradores que se borran a la vez: solo uno lo consigue", async () => {
    const a = await makeUser({ role: "ADMIN" });
    const b = await makeUser({ role: "ADMIN" });
    await aloneAsAdmin(a.id, async () => {
      // aloneAsAdmin también ha desactivado a b: se vuelve a activar para la prueba.
      await db.user.update({ where: { id: b.id }, data: { active: true } });
      // Directamente el borrado común (las acciones comparten el tarro de cookies de las pruebas). La prueba tiene el
      // candado de los administradores mientras los dos borrados llegan a esperarlo: así van a la vez de verdad.
      // Cada uno tiene historial de deshacer y una exportación: quien no consigue borrarse los conserva.
      const f = await makeProject({ members: [a, b] });
      for (const u of [a, b]) {
        await db.undoEntry.create({ data: { userId: u.id, projectId: f.project.id, label: "Algo", ops: [] } });
        // Terminada (no en cola: si no, la recogería el trabajador de las transferencias de otras pruebas).
        await db.projectTransferJob.create({ data: { kind: "EXPORT", status: "DONE", userId: u.id, projectId: f.project.id } });
      }
      let both: Promise<PromiseSettledResult<unknown>[]> | null = null;
      await db.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${ADMINS_LOCK_NAME}))::text`;
        both = Promise.allSettled([eraseUser(a.id, { self: true }), eraseUser(b.id, { self: true })]);
        await lockWaiters(2);
      }, { timeout: 10_000 });
      const results = await both!;
      assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
      const failed = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
      assert.match(String(failed.reason?.message), /único administrador/);
      const stays = (await gone(a.id)) ? b : a;
      assert.equal(await db.undoEntry.count({ where: { userId: stays.id } }), 1, "la baja que no ocurre no le quita el deshacer");
      assert.equal(await db.projectTransferJob.count({ where: { userId: stays.id } }), 1, "ni sus exportaciones");
      await db.projectTransferJob.deleteMany({ where: { userId: stays.id } });
    });
    assert.equal((await gone(a.id)) !== (await gone(b.id)), true);
  });

  test("el último administrador que ha entrado no puede irse dejando solo a otros con la invitación pendiente", async () => {
    const admin = await member({ role: "ADMIN" });
    await makeUser();
    await aloneAsAdmin(admin.id, async () => {
      // Invitada como administradora: debe elegir contraseña y nunca ha entrado (el criterio de «Invitación pendiente»).
      const ana = await makeUser({ role: "ADMIN", mustChangePassword: true, name: `Ana ${randomBytes(3).toString("hex")}` });
      try {
        assert.deepEqual(await deletionBlock(admin.id), { reason: "pending-admin", name: ana.name });
        expectFail(await deleteMyAccount({ password: PASSWORD }), new RegExp(`^Espera a que ${ana.name} entre por primera vez antes de borrar tu cuenta\\.$`));
        // Con dos pendientes, el aviso genérico.
        const bea = await makeUser({ role: "ADMIN", mustChangePassword: true });
        expectFail(await deleteMyAccount({ password: PASSWORD }), /Los demás administradores aún no han entrado nunca/);
        assert.equal(await gone(admin.id), false);
        // En cuanto una entra (una sesión; también valdría un dispositivo conocido o Google enlazado), ya se puede.
        await loginAs(bea);
        assert.equal(await deletionBlock(admin.id), null);
        await loginAs(admin);
        expectOk(await deleteMyAccount({ password: PASSWORD }));
        await db.user.updateMany({ where: { id: { in: [bea.id] } }, data: { active: false } });
      } finally {
        await db.user.update({ where: { id: ana.id }, data: { active: false } });
      }
    });
    assert.ok(await gone(admin.id));
  });

  test("quitar el rol a otro administrador cuenta solo a los que ya han entrado (a la vez que quien lo quita se borra)", async () => {
    const a = await member({ role: "ADMIN" });
    await aloneAsAdmin(a.id, async () => {
      const b = await makeUser({ role: "ADMIN" });
      await loginAs(b);
      const pending = await makeUser({ role: "ADMIN", mustChangePassword: true });
      await loginAs(a);
      try {
        // A se borra (va primero en la cola del candado) y, a la vez, le quita el rol a B: al llegar a quitarlo, el único
        // otro administrador activo nunca ha entrado, así que se rechaza.
        let erase: Promise<unknown> | null = null;
        let demote: ReturnType<typeof updateUser> | null = null;
        await db.$transaction(async (tx) => {
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${ADMINS_LOCK_NAME}))::text`;
          erase = eraseUser(a.id, { self: true });
          await lockWaiters(1);
          demote = updateUser(b.id, { name: b.name, email: b.email, role: "MEMBER", active: true, expected: { name: b.name, email: b.email, role: "ADMIN", active: true } });
          await lockWaiters(2);
        }, { timeout: 10_000 });
        await erase!;
        expectFail(await demote!, /Debe quedar al menos un administrador activo/);
        assert.equal((await db.user.findUniqueOrThrow({ where: { id: b.id } })).role, "ADMIN");
        assert.ok(await gone(a.id));
      } finally {
        await db.user.updateMany({ where: { id: { in: [b.id, pending.id] } }, data: { active: false } });
      }
    });
  });

  test("contraseña incorrecta: no se borra, y a los 5 intentos se corta", async () => {
    const u = await member();
    for (let i = 0; i < 5; i++) expectFail(await deleteMyAccount({ password: "no-es-esta-clave" }), /contraseña actual no es correcta/);
    expectFail(await deleteMyAccount({ password: PASSWORD }), /Demasiados intentos/);
    assert.equal(await gone(u.id), false);
  });

  test("sus proyectos privados sin más miembros pasan a ser de equipo (lo ven los administradores); los compartidos, sin la persona", async () => {
    const u = await member();
    const other = await makeUser();
    const admin = await makeUser({ role: "ADMIN" });
    const solo = await makeProject({ visibility: "PRIVATE", owner: u });
    const shared = await makeProject({ visibility: "PRIVATE", owner: u, members: [other] });
    const task = await makeTask(solo);
    // Antes, el administrador no lo ve.
    assert.equal(await db.project.count({ where: { id: solo.project.id, ...visibleProjectsWhere({ id: admin.id, role: "ADMIN" } as CurrentUser) } }), 0);
    expectOk(await deleteMyAccount({ password: PASSWORD }));
    assert.ok(await gone(u.id));
    const p = await db.project.findUniqueOrThrow({ where: { id: solo.project.id }, select: { isPrivate: true, privateOwnerId: true, _count: { select: { members: true } } } });
    assert.deepEqual([p.isPrivate, p.privateOwnerId, p._count.members], [false, null, 0], "de equipo, sin miembros");
    assert.equal(await db.task.count({ where: { id: task.id } }), 1, "con todo lo que tenía");
    assert.equal(await db.project.count({ where: { id: solo.project.id, ...visibleProjectsWhere({ id: admin.id, role: "ADMIN" } as CurrentUser) } }), 1, "ahora lo ven los administradores");
    // El compartido sigue privado, con el otro miembro.
    assert.equal((await db.project.findUniqueOrThrow({ where: { id: shared.project.id } })).isPrivate, true);
    assert.deepEqual((await db.projectMember.findMany({ where: { projectId: shared.project.id } })).map((m) => m.userId), [other.id]);
    // Y queda en el registro de actividad.
    await flushLogs();
    const log = await db.appLog.findFirstOrThrow({ where: { action: "users.privateProjectToTeam", projectId: solo.project.id } });
    assert.match(log.message, new RegExp(`pasa a ser de equipo al borrarse la cuenta de «${u.name}»`));
    const action = await db.appLog.findFirstOrThrow({ where: { action: "profile.deleteMyAccount", level: "info" }, orderBy: { createdAt: "desc" } });
    assert.match(action.message, /proyecto privado .* pasa a ser de equipo/);
  });

  test("«Borrar también estos proyectos»: se borran los marcados que siguen sin más miembros; el resto, de equipo", async () => {
    const u = await member();
    const other = await makeUser();
    const a = await makeProject({ visibility: "PRIVATE", owner: u });
    const b = await makeProject({ visibility: "PRIVATE", owner: u });
    const joined = await makeProject({ visibility: "PRIVATE", owner: u });
    await makeTask(a);
    // Entre el diálogo y la confirmación alguien se une a uno de los marcados: no se borra.
    await db.projectMember.create({ data: { projectId: joined.project.id, userId: other.id } });
    expectOk(await deleteMyAccount({ password: PASSWORD, deleteProjects: [a.project.id, joined.project.id] }));
    assert.equal(await db.project.count({ where: { id: a.project.id } }), 0);
    assert.equal(await db.task.count({ where: { projectId: a.project.id } }), 0);
    assert.equal((await db.project.findUniqueOrThrow({ where: { id: b.project.id } })).isPrivate, false, "el no marcado pasa a ser de equipo");
    assert.equal((await db.project.findUniqueOrThrow({ where: { id: joined.project.id } })).isPrivate, true, "el que ya tiene otro miembro sigue privado");
  });

  test("antes de borrar la cuenta se ofrecen para exportar justo los privados que la persona puede exportar", async () => {
    const u = await member();
    const someone = await makeUser();
    const [mine, shared, team, other] = [
      await makeProject({ visibility: "PRIVATE", owner: u }), await makeProject({ visibility: "PRIVATE", owner: someone, members: [u] }),
      await makeProject({ members: [u] }), await makeProject({ visibility: "PRIVATE", owner: someone }),
    ].map((p) => p.project.id);
    const offered = (await exportablePrivateProjects(u.id)).map((p) => p.id);
    assert.deepEqual(offered.sort(), [mine, shared].sort());
    const user = { id: u.id, role: "MEMBER" } as CurrentUser;
    for (const id of offered) assert.equal((await findManageableProject(user, id)).id, id);
    for (const id of [team!, other!]) await assert.rejects(findManageableProject(user, id));
  });

  test("un privado cuyos demás miembros están desactivados cuenta como suyo: pasa a ser de equipo, sin miembros ni asignados", async () => {
    const u = await member();
    const inactive = await makeUser({ active: false });
    const active = await makeUser();
    const admin = await makeUser({ role: "ADMIN" });
    const lonely = await makeProject({ visibility: "PRIVATE", owner: u, members: [inactive] });
    const shared = await makeProject({ visibility: "PRIVATE", owner: u, members: [inactive, active] });
    const dropped = await makeProject({ visibility: "PRIVATE", owner: u, members: [inactive] });
    const assigned = await makeTask(lonely);
    await db.task.update({ where: { id: assigned.id }, data: { assigneeId: inactive.id } });
    const sharedTask = await makeTask(shared);
    await db.task.update({ where: { id: sharedTask.id }, data: { assigneeId: inactive.id } });
    // Lo que se enseña al confirmar: los dos con solo miembros desactivados, no el que tiene otro miembro activo.
    assert.deepEqual((await soloPrivateProjects(u.id)).map((p) => p.id).sort(), [lonely.project.id, dropped.project.id].sort());
    const byUser = await soloPrivateProjectIdsByUser();
    assert.deepEqual((byUser.get(u.id) ?? []).sort(), [lonely.project.id, dropped.project.id].sort());
    assert.equal(byUser.get(active.id), undefined);

    expectOk(await deleteMyAccount({ password: PASSWORD, deleteProjects: [dropped.project.id] }));
    const p = await db.project.findUniqueOrThrow({ where: { id: lonely.project.id }, select: { isPrivate: true, privateOwnerId: true, _count: { select: { members: true } } } });
    assert.deepEqual([p.isPrivate, p.privateOwnerId, p._count.members], [false, null, 0], "de equipo, sin miembros");
    assert.equal((await db.task.findUniqueOrThrow({ where: { id: assigned.id } })).assigneeId, null, "la tarjeta del desactivado queda sin asignar");
    assert.equal(await db.project.count({ where: { id: lonely.project.id, ...visibleProjectsWhere({ id: admin.id, role: "ADMIN" } as CurrentUser) } }), 1, "lo ven los administradores");
    // El marcado para borrar se borra aunque tuviera miembros desactivados.
    assert.equal(await db.project.count({ where: { id: dropped.project.id } }), 0);
    // Con otro miembro activo sigue privado y el desactivado sigue en él, con su tarjeta.
    assert.equal((await db.project.findUniqueOrThrow({ where: { id: shared.project.id } })).isPrivate, true);
    assert.deepEqual((await db.projectMember.findMany({ where: { projectId: shared.project.id } })).map((m) => m.userId).sort(), [inactive.id, active.id].sort());
    assert.equal((await db.task.findUniqueOrThrow({ where: { id: sharedTask.id } })).assigneeId, inactive.id);
  });

  test("si la base falla justo al borrar el proyecto marcado, sigue privado y sin nadie, y el mantenimiento lo borra después", async () => {
    const admin = await makeUser({ role: "ADMIN" });
    const u = await member();
    const [first, second] = [await makeProject({ visibility: "PRIVATE", owner: u }), await makeProject({ visibility: "PRIVATE", owner: u })];
    const ids = [first.project.id, second.project.id];
    await makeTask(first);
    await db.$executeRawUnsafe(`CREATE FUNCTION pz_test_no_purge() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'corte' USING ERRCODE = '57P01'; END $$`);
    await db.$executeRawUnsafe(`CREATE TRIGGER pz_test_no_purge BEFORE DELETE ON "Project" FOR EACH ROW EXECUTE FUNCTION pz_test_no_purge()`);
    const marks = () => db.appState.count({ where: { key: { in: ids.map(pendingPurgeKey) } } });
    try {
      expectOk(await deleteMyAccount({ password: PASSWORD, deleteProjects: ids }));
      assert.ok(await gone(u.id));
      assert.equal(await db.project.count({ where: { id: { in: ids }, isPrivate: true } }), 2, "siguen privados: se pidió borrarlos, no enseñarlos");
      assert.equal(await db.project.count({ where: { id: { in: ids }, ...visibleProjectsWhere({ id: admin.id, role: "ADMIN" } as CurrentUser) } }), 0, "nadie los ve");
      assert.equal(await db.notification.count({ where: { userId: admin.id, type: "PROJECT_TO_TEAM" } }), 0);
      await assert.rejects(purgePendingProjects());
      assert.equal(await marks(), 2, "sigue pendiente mientras falle");
    } finally {
      await db.$executeRawUnsafe(`DROP FUNCTION pz_test_no_purge() CASCADE`);
    }
    // Entretanto alguien ha entrado en uno (a mano, en la base): ese ya no se borra.
    await db.projectMember.create({ data: { projectId: second.project.id, userId: admin.id } });
    await purgePendingProjects();
    assert.deepEqual((await db.project.findMany({ where: { id: { in: ids } }, select: { id: true } })).map((p) => p.id), [second.project.id]);
    assert.equal(await marks(), 0);
  });

  test("Administración → Usuarios: la misma regla y la misma casilla", async () => {
    const admin = await makeUser({ role: "ADMIN" });
    const u = await makeUser();
    const keep = await makeProject({ visibility: "PRIVATE", owner: u });
    await loginAs(admin);
    expectOk(await deleteUser(u.id));
    assert.equal((await db.project.findUniqueOrThrow({ where: { id: keep.project.id } })).isPrivate, false);
    const v = await makeUser();
    const drop = await makeProject({ visibility: "PRIVATE", owner: v });
    const stay = await makeProject({ visibility: "PRIVATE", owner: v });
    expectOk(await deleteUser(v.id, [drop.project.id]));
    assert.equal(await db.project.count({ where: { id: drop.project.id } }), 0);
    assert.equal((await db.project.findUniqueOrThrow({ where: { id: stay.project.id } })).isPrivate, false);
    await flushLogs();
    const log = await db.appLog.findFirstOrThrow({ where: { action: "users.privateProjectToTeam", projectId: stay.project.id } });
    assert.equal(log.userId, admin.id, "anotado a nombre de quien borra");
  });

  test("2FA con app: sin código o con uno incorrecto no se borra; con el de la app, sí", async () => {
    const u = await member();
    const secret = generateTotpSecret();
    await db.user.update({ where: { id: u.id }, data: { twoFactorMethod: "TOTP", totpSecretEnc: encryptSecret(secret) } });
    expectFail(await deleteMyAccount({ password: PASSWORD }), /código de verificación/);
    // Contraseña mal, aunque el código esté bien: no se mira el código.
    expectFail(await deleteMyAccount({ password: "no-es-esta-clave", code: totpAt(secret, Date.now()) }), /contraseña actual no es correcta/);
    expectFail(await deleteMyAccount({ password: PASSWORD, code: "000000" === totpAt(secret, Date.now()) ? "111111" : "000000" }), /Código incorrecto/);
    assert.equal(await gone(u.id), false);
    expectOk(await deleteMyAccount({ password: PASSWORD, code: totpAt(secret, Date.now()) }));
    assert.ok(await gone(u.id));
  });

  test("2FA: vale un código de recuperación, y el código por email del propio desafío", async () => {
    const u = await member();
    await db.user.update({ where: { id: u.id }, data: { twoFactorMethod: "TOTP", totpSecretEnc: encryptSecret(generateTotpSecret()) } });
    const [code] = await replaceRecoveryCodes(u.id);
    expectOk(await deleteMyAccount({ password: PASSWORD, code: code! }));
    assert.ok(await gone(u.id));

    const e = await member();
    await db.user.update({ where: { id: e.id }, data: { twoFactorMethod: "EMAIL" } });
    // Sin SMTP no se puede pedir el código...
    expectFail(await sendAccountDeleteCode(), /emails no está configurado/);
    // ...así que se simula el envío: el desafío guarda la huella del código, como sendEmailCode.
    const ch = await accountDeleteChallenge(e.id);
    await db.loginChallenge.update({ where: { id: ch.id }, data: { codeHash: hashEmailCode(ch.id, "123456"), codeExpiresAt: new Date(Date.now() + 60_000) } });
    expectFail(await deleteMyAccount({ password: PASSWORD, code: "654321" }), /Código incorrecto/);
    expectOk(await deleteMyAccount({ password: PASSWORD, code: "123456" }));
    assert.ok(await gone(e.id));
    // El desafío no sirve para el acceso: cae con la cuenta.
    assert.equal(await db.loginChallenge.count({ where: { id: ch.id } }), 0);
  });

  test("2FA: a los 5 códigos incorrectos el desafío se destruye", async () => {
    const u = await member();
    await db.user.update({ where: { id: u.id }, data: { twoFactorMethod: "EMAIL" } });
    const ch = await accountDeleteChallenge(u.id);
    await db.loginChallenge.update({ where: { id: ch.id }, data: { codeHash: hashEmailCode(ch.id, "123456"), codeExpiresAt: new Date(Date.now() + 60_000) } });
    // El límite de contraseñas (5 por 15 min) se alcanza a la vez: se usa una sola ronda de 4 + el bloqueo.
    for (let i = 0; i < 4; i++) expectFail(await deleteMyAccount({ password: PASSWORD, code: "000001" }), /Código incorrecto/);
    expectFail(await deleteMyAccount({ password: PASSWORD, code: "000002" }), /Empieza de nuevo/);
    assert.equal(await db.loginChallenge.count({ where: { id: ch.id } }), 0);
    assert.equal(await gone(u.id), false);
  });

  test("lo que creó se conserva sin autor ni nombre; lo suyo se borra y se cierran todas sus sesiones", async () => {
    const u = await member();
    const other = await makeUser();
    const f = await makeProject({ members: [u, other] });
    const task = await makeTask(f, { createdById: u.id });
    await db.task.update({ where: { id: task.id }, data: { assigneeId: u.id } });
    const comment = await db.taskComment.create({ data: { taskId: task.id, authorId: u.id, body: "Hecho" } });
    await db.taskEvent.create({ data: { taskId: task.id, projectId: f.project.id, userId: u.id, userName: u.name, code: "update", label: "Cambió algo" } });
    await db.taskEvent.create({ data: { taskId: task.id, projectId: f.project.id, userId: other.id, userName: other.name, code: "update", label: "Otro cambio" } });
    await db.notification.create({ data: { userId: other.id, actorId: u.id, taskId: task.id, excerpt: "x" } });
    await db.notification.create({ data: { userId: u.id, actorId: other.id, taskId: task.id, excerpt: "y" } });
    await db.taskFollower.create({ data: { taskId: task.id, userId: u.id } });
    await db.calendarFeed.create({ data: { userId: u.id, tokenHash: `t-${u.id}` } });
    await db.userChannel.create({ data: { userId: u.id, channel: "TELEGRAM", address: "1" } });
    await replaceRecoveryCodes(u.id);
    // Otra sesión abierta en otro dispositivo.
    const thisDevice = saveSession();
    await loginAs(u);
    const otherDevice = saveSession();
    assert.equal(await db.session.count({ where: { userId: u.id } }), 2);

    restoreSession(thisDevice);
    expectOk(await deleteMyAccount({ password: PASSWORD }));
    assert.ok(await gone(u.id));
    // Sesiones: ninguna fila, la cookie de este navegador borrada y la del otro dispositivo ya no vale.
    assert.equal(await db.session.count({ where: { userId: u.id } }), 0);
    assert.equal(await getCurrentUser(), null);
    restoreSession(otherDevice);
    assert.equal(await getCurrentUser(), null);
    expectFail(await deleteMyAccount({ password: PASSWORD }), SESSION_EXPIRED);

    // Se conserva, sin autor.
    const t = await db.task.findUniqueOrThrow({ where: { id: task.id } });
    assert.equal(t.createdById, null);
    assert.equal(t.assigneeId, null);
    assert.equal((await db.taskComment.findUniqueOrThrow({ where: { id: comment.id } })).authorId, null);
    assert.equal((await db.notification.findFirstOrThrow({ where: { userId: other.id, taskId: task.id } })).actorId, null);
    // Su nombre no queda en el historial; el de los demás, sí.
    assert.equal(await db.taskEvent.count({ where: { userName: u.name } }), 0);
    const history = await loadTaskHistory(task.id, makeT("es"));
    assert.deepEqual(history.map((h) => h.userName).sort(), [other.name, "Usuario eliminado"].sort());
    assert.ok((await loadTaskHistory(task.id, makeT("en"))).some((h) => h.userName === "Deleted user"));
    // Lo suyo, fuera.
    assert.equal(await db.notification.count({ where: { userId: u.id } }), 0);
    assert.equal(await db.taskFollower.count({ where: { userId: u.id } }), 0);
    assert.equal(await db.calendarFeed.count({ where: { userId: u.id } }), 0);
    assert.equal(await db.userChannel.count({ where: { userId: u.id } }), 0);
    assert.equal(await db.recoveryCode.count({ where: { userId: u.id } }), 0);
    assert.equal(await db.projectMember.count({ where: { userId: u.id } }), 0);
    // Y queda en el registro quién se fue.
    await flushLogs();
    const log = await db.appLog.findFirstOrThrow({ where: { action: "profile.deleteMyAccount", level: "info" }, orderBy: { createdAt: "desc" } });
    assert.match(log.message, new RegExp(`«${u.name}» borró su cuenta`));
  });

  test("el borrado desde Administración usa el mismo camino: también vacía su nombre del historial", async () => {
    const admin = await makeUser({ role: "ADMIN" });
    const u = await makeUser();
    const f = await makeProject({ members: [u] });
    const task = await makeTask(f, { createdById: u.id });
    await db.taskEvent.create({ data: { taskId: task.id, projectId: f.project.id, userId: u.id, userName: u.name, code: "update", label: "Cambió algo" } });
    await loginAs(admin);
    expectOk(await deleteUser(u.id));
    assert.ok(await gone(u.id));
    assert.equal(await db.taskEvent.count({ where: { userName: u.name } }), 0);
    assert.equal((await db.task.findUniqueOrThrow({ where: { id: task.id } })).createdById, null);
  });
});

// --- Sin contraseña conocida: quien entra con Google -------------------------------------------------------------------

const ENV = ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "MAIL_OUTBOX_DIR", "AUTH_GOOGLE_ONLY", "AUTH_ALLOW_ADMIN_PASSWORD"] as const;
const CLIENT_ID = "pizarro-tests.apps.example.com";

/** Cuenta invitada que entra con Google: su contraseña es la provisional aleatoria, que nadie conoce. */
async function googleMember(opts: { totp?: string } = {}) {
  const u = await makeUser();
  await db.user.update({
    where: { id: u.id },
    data: {
      passwordHash: await hashPassword(randomBytes(32).toString("base64url")),
      googleSub: `sub-${u.id}`,
      ...(opts.totp ? { twoFactorMethod: "TOTP" as const, totpSecretEnc: encryptSecret(opts.totp) } : {}),
    },
  });
  await loginAs(u);
  return u;
}

/** Simula el email del código: el desafío guarda la huella de un código conocido (como sendEmailCode). */
async function knownEmailCode(userId: string, code = "123456") {
  const ch = await accountDeleteChallenge(userId);
  await db.loginChallenge.update({ where: { id: ch.id }, data: { codeHash: hashEmailCode(ch.id, code), codeExpiresAt: new Date(Date.now() + 60_000) } });
  return ch;
}

describe("borrar la cuenta sin contraseña conocida (entra con Google)", () => {
  const saved: Partial<Record<(typeof ENV)[number], string>> = {};
  beforeEach(async () => {
    for (const k of ENV) saved[k] = process.env[k];
    Object.assign(process.env, { GOOGLE_CLIENT_ID: CLIENT_ID, GOOGLE_CLIENT_SECRET: "secreto-de-pruebas", MAIL_OUTBOX_DIR: await mkdtemp(path.join(tmpdir(), "pz-baja-")) });
    delete process.env.AUTH_GOOGLE_ONLY;
    delete process.env.AUTH_ALLOW_ADMIN_PASSWORD;
  });
  afterEach(() => {
    for (const k of ENV) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  });

  test("sin verificación en dos pasos: con el código por email; quien no tiene Google sigue con su contraseña", async () => {
    const g = await googleMember();
    expectFail(await deleteMyAccount({ password: "no-la-conoce-nadie" }), /contraseña actual no es correcta/);
    expectFail(await deleteMyAccount({ method: "code" }), /código de verificación/);
    // «Enviar código» funciona para ella (sin verificación en dos pasos por email).
    expectOk(await sendAccountDeleteCode());
    await knownEmailCode(g.id);
    expectFail(await deleteMyAccount({ method: "code", code: "654321" }), /Código incorrecto/);
    assert.equal(await gone(g.id), false);
    expectOk(await deleteMyAccount({ method: "code", code: "123456" }));
    assert.ok(await gone(g.id));

    // Con contraseña y sin Google: nada cambia (ni código por email ni volver a entrar con Google).
    const p = await member();
    expectFail(await sendAccountDeleteCode(), /no usa códigos por email/);
    await knownEmailCode(p.id);
    expectFail(await deleteMyAccount({ method: "code", code: "123456" }), /Confirma con tu contraseña/);
    await confirmAccountDeleteWithGoogle(p.id, (await currentSessionId())!);
    expectFail(await deleteMyAccount({ method: "google" }), /Confirma con tu contraseña/);
    assert.equal(await gone(p.id), false);
    expectOk(await deleteMyAccount({ password: PASSWORD }));
  });

  test("con la app de verificación (TOTP): su código basta; el email y Google no", async () => {
    const secret = generateTotpSecret();
    const g = await googleMember({ totp: secret });
    expectFail(await sendAccountDeleteCode(), /no usa códigos por email/);
    await confirmAccountDeleteWithGoogle(g.id, (await currentSessionId())!);
    expectFail(await deleteMyAccount({ method: "google" }), /código de tu app/);
    expectFail(await deleteMyAccount({ method: "code", code: "000000" === totpAt(secret, Date.now()) ? "111111" : "000000" }), /Código incorrecto/);
    assert.equal(await gone(g.id), false);
    expectOk(await deleteMyAccount({ method: "code", code: totpAt(secret, Date.now()) }));
    assert.ok(await gone(g.id));
  });

  test("los mismos límites de intentos: 5 códigos mal destruyen el desafío y después se corta", async () => {
    const g = await googleMember();
    await knownEmailCode(g.id);
    for (let i = 0; i < 4; i++) expectFail(await deleteMyAccount({ method: "code", code: "000001" }), /Código incorrecto/);
    expectFail(await deleteMyAccount({ method: "code", code: "000002" }), /Empieza de nuevo/);
    await knownEmailCode(g.id);
    expectFail(await deleteMyAccount({ method: "code", code: "123456" }), /Demasiados intentos/);
    assert.equal(await gone(g.id), false);
  });

  test("volver a entrar con Google: vale para esta sesión y 10 minutos", async () => {
    const g = await googleMember();
    expectFail(await deleteMyAccount({ method: "google" }), /Vuelve a entrar con Google/);
    await confirmAccountDeleteWithGoogle(g.id, "otra-sesion");
    expectFail(await deleteMyAccount({ method: "google" }), /Vuelve a entrar con Google/);
    await confirmAccountDeleteWithGoogle(g.id, (await currentSessionId())!);
    await db.loginChallenge.updateMany({ where: { userId: g.id, kind: "ACCOUNT_DELETE" }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expectFail(await deleteMyAccount({ method: "google" }), /Vuelve a entrar con Google/);
    assert.equal(await gone(g.id), false);
    await confirmAccountDeleteWithGoogle(g.id, (await currentSessionId())!);
    expectOk(await deleteMyAccount({ method: "google" }));
    assert.ok(await gone(g.id));
  });

  test("con «solo Google» la contraseña no sirve para borrar (como para entrar)", async () => {
    process.env.AUTH_GOOGLE_ONLY = "true";
    const g = await googleMember();
    await db.user.update({ where: { id: g.id }, data: { passwordHash: hash } });
    expectFail(await deleteMyAccount({ password: PASSWORD }), /se entra con Google/);
    await knownEmailCode(g.id);
    expectOk(await deleteMyAccount({ method: "code", code: "123456" }));
  });

  test("iniciar sesión con Google no cambia: basta con elegir la cuenta", async () => {
    const target = (fn: () => Promise<unknown>) => fn().then(() => "", (err: { digest?: string }) => String(err.digest ?? err).split(";")[2] ?? "");
    const to = new URL(await target(() => googleStart(new Request("http://localhost:3000/api/auth/google/start"))));
    assert.equal(to.searchParams.get("prompt"), "select_account");
    assert.equal(to.searchParams.get("max_age"), null);
    const jar = (globalThis as unknown as { __pzTestRequest: { jar: Map<string, string> } }).__pzTestRequest.jar;
    assert.equal(jar.get("pz_glogin")!.split(".").length, 4, "sin marca ni hora de inicio");
  });

  test("la vuelta de Google: con la misma cuenta enlazada y la contraseña recién escrita confirma (sin abrir otra sesión); con otra cuenta o sin contraseña, no", async () => {
    const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
    const jwk = { ...publicKey.export({ format: "jwk" }), kid: "k-pruebas", alg: "RS256", use: "sig" };
    /** id_token simulado; `authAgo`: hace cuántos segundos escribió la contraseña en Google (null: sin auth_time). */
    const idToken = (sub: string, nonce: string, authAgo: number | null) => {
      const enc = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
      const now = Math.floor(Date.now() / 1000);
      const auth = authAgo === null ? {} : { auth_time: now - authAgo };
      const body = `${enc({ alg: "RS256", kid: "k-pruebas", typ: "JWT" })}.${enc({ iss: "https://accounts.google.com", aud: CLIENT_ID, sub, email: "persona@example.com", email_verified: true, nonce, iat: now, exp: now + 600, ...auth })}`;
      return `${body}.${sign("RSA-SHA256", Buffer.from(body), privateKey).toString("base64url")}`;
    };
    const jar = (globalThis as unknown as { __pzTestRequest: { jar: Map<string, string> } }).__pzTestRequest.jar;
    const realFetch = globalThis.fetch;
    /** Adónde redirige (Next lanza la redirección como error con `digest`). */
    const target = (fn: () => Promise<unknown>) => fn().then(() => "", (err: { digest?: string }) => String(err.digest ?? err).split(";")[2] ?? "");
    /** Inicia «volver a entrar con Google» y vuelve de Google con la cuenta `sub`: adónde lleva la vuelta. */
    const roundTrip = async (sub: string, authAgo: number | null = 2): Promise<string> => {
      const to = new URL(await target(() => googleStart(new Request("http://localhost:3000/api/auth/google/start?purpose=account-delete"))));
      assert.equal(to.origin, "https://accounts.google.com");
      // Google tiene que volver a pedir la contraseña, aunque haya una sesión abierta.
      assert.equal(to.searchParams.get("prompt"), "login");
      assert.equal(to.searchParams.get("max_age"), "0");
      const cookie = jar.get("pz_glogin")!.split(".");
      assert.equal(cookie[5], "account-delete");
      assert.ok(Math.abs(Number(cookie[4]) - Date.now() / 1000) < 5, "con la hora de inicio");
      globalThis.fetch = (async (url: string | URL) => {
        if (String(url).startsWith("https://oauth2.googleapis.com/token")) return Response.json({ id_token: idToken(sub, cookie[1]!, authAgo) });
        if (String(url).startsWith("https://www.googleapis.com/oauth2/v3/certs")) return Response.json({ keys: [jwk] }, { headers: { "cache-control": "max-age=600" } });
        throw new Error(`fetch inesperado: ${url}`);
      }) as typeof fetch;
      try {
        return await target(() => googleCallback(new Request(`http://localhost:3000/api/auth/google/callback?state=${cookie[0]}&code=codigo`)));
      } finally {
        globalThis.fetch = realFetch;
      }
    };

    const g = await googleMember();
    const sessions = await db.session.count({ where: { userId: g.id } });
    assert.equal(await roundTrip("sub-de-otra-persona"), "http://localhost:3000/settings?tab=cuenta&delete=google_mismatch#delete-account");
    expectFail(await deleteMyAccount({ method: "google" }), /Vuelve a entrar con Google/);
    // Con su cuenta pero sin haber escrito la contraseña ahora: sin auth_time, o de una sesión de Google anterior.
    const stale = "http://localhost:3000/settings?tab=cuenta&delete=google_stale#delete-account";
    assert.equal(await roundTrip(`sub-${g.id}`, null), stale);
    assert.equal(await roundTrip(`sub-${g.id}`, 3600), stale);
    assert.equal(await roundTrip(`sub-${g.id}`, 60), stale, "de antes de empezar (más que el margen de los relojes)");
    expectFail(await deleteMyAccount({ method: "google" }), /Vuelve a entrar con Google/);
    await flushLogs();
    assert.ok(await db.appLog.findFirst({ where: { action: "auth.googleReauthFailed", userId: g.id, message: { contains: "sin escribir la contraseña" } } }));
    assert.equal(await roundTrip(`sub-${g.id}`), "http://localhost:3000/settings?tab=cuenta&delete=google#delete-account");
    assert.equal(await db.session.count({ where: { userId: g.id } }), sessions, "no abre otra sesión");
    expectOk(await deleteMyAccount({ method: "google" }));
    assert.ok(await gone(g.id));
  });
});

test("borrar una cuenta mientras se crea un privado suyo: espera a que termine y no queda un proyecto sin nadie", async () => {
  const u = await makeUser({ role: "ADMIN" });
  await makeUser({ role: "ADMIN" });
  let id = "";
  let erased: Promise<unknown> = Promise.resolve();
  // Como una importación larga: el proyecto (con su dueño) se crea al principio y la membresía, al final.
  await db.$transaction(async (tx) => {
    const f = await tx.project.create({ data: { name: "Traído a la vez", isPrivate: true, privateOwnerId: u.id, position: 1 }, select: { id: true } });
    id = f.id;
    erased = eraseUser(u.id, { self: true });
    await lockWaiters(1);
    await tx.projectMember.create({ data: { projectId: f.id, userId: u.id } });
  }, { timeout: 20_000 });
  await erased;
  assert.equal(await gone(u.id), true);
  const p = await db.project.findUniqueOrThrow({ where: { id }, select: { isPrivate: true, members: true } });
  assert.deepEqual(p, { isPrivate: false, members: [] }, "de equipo: lo ven los administradores");
});

test("lo que dependía de la cuenta: los informes que programó se apagan ya, los tableros abiertos se refrescan y sus avisos no la nombran", async () => {
  const boss = await makeUser({ role: "ADMIN" });
  const u = await makeUser({ role: "ADMIN", name: `Perséfone ${randomBytes(4).toString("hex")}` });
  const f = await makeProject({ members: [boss, u] });
  await loginAs(u);
  expectOk(await saveReportSchedule(f.project.id, { enabled: true, weekday: 1, hour: 8, recipient: { userId: boss.id } }));
  // «Borrar mi cuenta» avisa de lo mismo que Administración: también del email publicado como contacto.
  const { email } = await db.user.findUniqueOrThrow({ where: { id: u.id }, select: { email: true } });
  const contact = await db.appState.findUnique({ where: { key: GOOGLE_CONTACT_KEY } });
  await db.appState.upsert({ where: { key: GOOGLE_CONTACT_KEY }, create: { key: GOOGLE_CONTACT_KEY, value: email.toUpperCase() }, update: { value: email.toUpperCase() } });
  const plain = await makeUser();
  try {
    await loginAs(plain);
    expectFail(await getPersonDuties(u.id));
    assert.equal(dutiesWarning(makeT("es"), expectOk(await getPersonDuties(plain.id)), true), null, "cada persona, lo suyo");
    await loginAs(u);
    const said = dutiesWarning(makeT("es"), expectOk(await getPersonDuties(u.id)), true)!;
    assert.match(said, /^Programaste el informe semanal de «.+»\. .*Tu email es el contacto público/);
  } finally {
    if (contact) await db.appState.update({ where: { key: GOOGLE_CONTACT_KEY }, data: { value: contact.value } });
    else await db.appState.delete({ where: { key: GOOGLE_CONTACT_KEY } });
  }
  const { name } = await db.user.findUniqueOrThrow({ where: { id: u.id }, select: { name: true } });
  await notifyShareRevoked(f.project.id, boss.id, name, "Para Hugo");
  await notifyReportUnsubscribed(f.project.id, boss.id, name);
  await loginAs(boss);
  expectOk(await setColumnAssignee(f.columns.todo, { assigneeId: u.id, dueDays: null }));
  const heard: { action: string; full?: boolean }[] = [];
  const stop = subscribeProject(f.project.id, (c) => heard.push(c));
  try {
    await eraseUser(u.id, { self: false });
  } finally {
    stop();
  }
  assert.ok(heard.some((c) => c.action === "users.eraseUser" && c.full), "los tableros abiertos piden los datos otra vez");
  assert.equal((await db.reportSchedule.findUniqueOrThrow({ where: { projectId: f.project.id } })).enabled, false);
  const notices = await db.notification.findMany({ where: { userId: boss.id, projectId: f.project.id }, orderBy: { type: "asc" }, select: { type: true, excerpt: true } });
  assert.deepEqual(notices.map((n) => [n.type, projectNoticeActor(n.type, n.excerpt), n.type === "SHARE_REVOKED" ? shareRevokedParts(n.excerpt).column : ""]).sort(), [["REPORT_UNSUBSCRIBED", "", ""], ["SHARE_REVOKED", "", "Para Hugo"]]);
  const [undo] = await db.undoEntry.findMany({ where: { userId: boss.id, projectId: f.project.id }, orderBy: { createdAt: "desc" }, take: 1, select: { label: true } });
  assert.match(undo!.label, /Usuario eliminado/);
  assert.ok(!undo!.label.includes("Perséfone"));
});

test("borrar una cuenta quita su nombre de «Asignó la tarea a…», salvo que otra persona se llame igual", async () => {
  const { encodeLabel } = await import("../../src/lib/undo-label");
  const f = await makeProject();
  const task = await makeTask(f);
  const assigned = (name: string) => ({ taskId: task.id, projectId: f.project.id, userId: null, userName: "Otra", code: "update", label: encodeLabel({ k: "Asignó la tarea a {name}", p: { name } }) });
  const only = await makeUser({ name: "Zutano Inconfundible" });
  const twin = await makeUser({ name: "Nombre Repetido" });
  await makeUser({ name: "Nombre Repetido" });
  await db.taskEvent.createMany({ data: [assigned("Zutano Inconfundible"), assigned("Nombre Repetido")] });
  await eraseUser(only.id, { self: true });
  await eraseUser(twin.id, { self: true });
  const labels = (await loadTaskHistory(task.id, makeT("es"))).map((h) => h.text).sort();
  assert.deepEqual(labels, ["Asignó la tarea a Nombre Repetido", "Asignó la tarea a Usuario eliminado"]);
});

test("borrar una cuenta: su nombre tampoco vuelve al deshacer el borrado de una tarea que tenía asignada", async () => {
  const me = await makeUser();
  const gone = await makeUser({ name: "Mengana «Única» \"M\" \\ ñ" });
  const f = await makeProject({ members: [me, gone] });
  const task = await makeTask(f);
  await loginAs(me);
  expectOk(await updateTask(task.id, { assigneeId: gone.id }));
  expectOk(await deleteTask(task.id));
  await eraseUser(gone.id, { self: true });
  expectOk(await undoLast(f.project.id));
  const texts = (await loadTaskHistory(task.id, makeT("es"))).map((h) => h.text);
  assert.ok(texts.includes("Asignó la tarea a Usuario eliminado"), texts.join(" | "));
  assert.ok(!texts.some((x) => x.includes("Mengana")), texts.join(" | "));
});

test("borrar una cuenta: ni su email ni sus nombres (el de ahora y los de antes) quedan en ninguna tabla, salvo lo que otros escribieron", async () => {
  const boss = await makeUser({ role: "ADMIN" });
  const twin = await makeUser({ name: "Zutana \"Vieja\" \\ ñ" });
  const gone = await makeUser({ name: twin.name });
  const f = await makeProject({ members: [gone, twin, boss] });
  const [t1, t2, kept] = [await makeTask(f), await makeTask(f), await makeTask(f)];
  await loginAs(boss);
  for (const t of [t1, t2, kept]) expectOk(await updateTask(t.id, { assigneeId: gone.id }));
  expectOk(await updateTask(kept.id, { assigneeId: twin.id }));
  expectOk(await saveReportSchedule(f.project.id, { enabled: true, weekday: 1, hour: 8, recipient: { userId: gone.id } }));
  await loginAs(gone);
  expectOk(await updateProfileName("Mengano Nuevo"));
  expectOk(await addComment(t1.id, "Un comentario suyo"));
  await loginAs(boss);
  expectOk(await updateTask(t1.id, { assigneeId: null }));
  expectOk(await updateTask(t1.id, { assigneeId: gone.id }));
  // Una tarea borrada se lleva su historial a la entrada de deshacer de otra persona.
  expectOk(await deleteTask(t1.id));
  await eraseUser(gone.id, { self: true });
  const traces: string[] = [];
  const tables = await db.$queryRaw<{ t: string }[]>`SELECT table_name AS t FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE' AND table_name <> 'AppLog'`;
  for (const { t } of tables) {
    for (const term of [gone.email, "Mengano Nuevo"]) {
      const [row] = await db.$queryRawUnsafe<{ n: number }[]>(`SELECT count(*)::int AS n FROM "${t}" x WHERE strpos(x::text, $1) > 0`, term);
      if (row!.n) traces.push(`${t}: ${term}`);
    }
  }
  assert.deepEqual(traces, []);
  expectOk(await undoLast(f.project.id));
  const texts = async (id: string) => (await loadTaskHistory(id, makeT("es"))).map((h) => `${h.userName}: ${h.text}`);
  const b = boss.name;
  assert.deepEqual((await texts(t1.id)).filter((x) => /Asignó|Quitó/.test(x)), [`${b}: Asignó la tarea a Usuario eliminado`, `${b}: Quitó el responsable`, `${b}: Asignó la tarea a Usuario eliminado`]);
  assert.ok((await texts(t1.id)).some((x) => x.startsWith("Usuario eliminado: Comentó")));
  assert.deepEqual(await texts(t2.id), [`${b}: Asignó la tarea a Usuario eliminado`]);
  assert.deepEqual(await texts(kept.id), [`${b}: Asignó la tarea a ${twin.name}`, `${b}: Asignó la tarea a Usuario eliminado`], "la otra persona que se llama igual conserva su nombre");
});
