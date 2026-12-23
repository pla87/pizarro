// Cambios de una misma cuenta que coinciden (contraseña, accesos, enlaces, códigos): van en fila y cada uno se hace solo
// con lo que sigue siendo cierto al llegarle el turno.
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { confirmAccountChange, login, resetPassword, setNewPassword } from "../../src/actions/auth";
import { changePassword, requestEmailChange } from "../../src/actions/profile";
import { finishSetup, verifyLoginCode } from "../../src/actions/two-factor";
import { findUsableToken } from "../../src/lib/auth-token";
import { issueAuthToken } from "../../src/lib/auth-token-issue";
import { encryptSecret } from "../../src/lib/crypto";
import { hashPassword } from "../../src/lib/password";
import { recoveryCodesLeft, replaceRecoveryCodes, startChallenge } from "../../src/lib/two-factor";
import { generateTotpSecret, totpAt } from "../../src/lib/two-factor-core";
import { afterDone, db, expectFail, expectOk, loginAs, logout, makeUser, waitForLockWaiter } from "./helpers";

const OLD = "la-clave-de-antes-1";
const NEW = "la-clave-de-ahora-2";
const LINK = "El enlace no es válido o ha caducado.";
const CHANGED = "Tu contraseña ha cambiado mientras tanto. Vuelve a entrar.";

// Con un buzón de pruebas, el email cuenta como configurado (sin él, la contraseña se cambia en el acto).
const outbox = await mkdtemp(path.join(tmpdir(), "pz-orden-"));
after(() => rm(outbox, { recursive: true, force: true }));
async function withMail<T>(fn: () => Promise<T>): Promise<T> {
  const prev = process.env.MAIL_OUTBOX_DIR;
  process.env.MAIL_OUTBOX_DIR = outbox;
  try {
    return await fn();
  } finally {
    await afterDone();
    if (prev === undefined) delete process.env.MAIL_OUTBOX_DIR;
    else process.env.MAIL_OUTBOX_DIR = prev;
  }
}

const oldHash = await hashPassword(OLD);
const newHash = await hashPassword(NEW);
async function account(data: Record<string, unknown> = {}) {
  const u = await makeUser();
  return db.user.update({ where: { id: u.id }, data: { passwordHash: oldHash, ...data } });
}

/** Otra transacción cambia la contraseña (y corta lo que hubiera a medias) mientras `act` ya ha comprobado la anterior. */
async function whileChanging<T>(userId: string, act: () => Promise<T>): Promise<T> {
  let doing: Promise<T>;
  await db.$transaction(async (tx) => {
    await tx.user.update({ where: { id: userId }, data: { passwordHash: newHash, mustChangePassword: true } });
    doing = act();
    doing.catch(() => {});
    await waitForLockWaiter();
    await tx.session.deleteMany({ where: { userId } });
    await tx.authToken.deleteMany({ where: { userId } });
    await tx.loginChallenge.deleteMany({ where: { userId } });
  }, { timeout: 15_000 });
  return doing!;
}

const formOf = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};
const target = async (fn: () => Promise<unknown>): Promise<string> => {
  try {
    await fn();
  } catch (e) {
    const digest = String((e as { digest?: string }).digest ?? "");
    if (digest.startsWith("NEXT_REDIRECT")) return digest.split(";")[2]!;
    throw e;
  }
  return "(sin redirección)";
};
const sessions = (userId: string) => db.session.count({ where: { userId } });
const hashOf = async (userId: string) => (await db.user.findUniqueOrThrow({ where: { id: userId } })).passwordHash;

test("entrar con la contraseña que cambia en ese momento: no se abre sesión", async () => {
  const u = await account();
  logout();
  const res = await whileChanging(u.id, () => login({}, formOf({ email: u.email, password: OLD })));
  assert.equal(res.error, "Credenciales incorrectas.");
  assert.equal(await sessions(u.id), 0);
});

test("lo mismo con segundo paso: ni queda a medias, ni se termina con el código", async () => {
  const secret = generateTotpSecret();
  const u = await account({ twoFactorMethod: "TOTP", totpSecretEnc: encryptSecret(secret) });
  logout();
  const res = await whileChanging(u.id, () => login({}, formOf({ email: u.email, password: OLD })));
  assert.equal(res.error, "Credenciales incorrectas.");
  assert.equal(await db.loginChallenge.count({ where: { userId: u.id } }), 0);

  logout();
  await startChallenge(u.id, "LOGIN");
  assert.equal(await sessions(u.id), 0);
  // El código es correcto y la contraseña cambia antes de abrir la sesión.
  let to = "";
  await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${u.id} FOR SHARE`;
    const doing = target(() => verifyLoginCode({}, formOf({ code: totpAt(secret, Date.now()) })));
    await waitForLockWaiter();
    await db.loginChallenge.deleteMany({ where: { userId: u.id } });
    void doing.then((x) => { to = x; });
  }, { timeout: 15_000 });
  for (let i = 0; i < 200 && !to; i++) await new Promise((r) => setTimeout(r, 20));
  assert.equal(to, "/login?error=twofactor_expired");
  assert.equal(await sessions(u.id), 0);
});

test("terminar el alta del segundo paso gasta el estado pendiente una sola vez", async () => {
  const u = await account({ role: "ADMIN" });
  logout();
  const ch = await startChallenge(u.id, "SETUP");
  await db.loginChallenge.update({ where: { id: ch.id }, data: { confirmed: true } });
  assert.equal(await target(() => finishSetup()), "/");
  assert.equal(await sessions(u.id), 1);
  assert.equal(await db.loginChallenge.count({ where: { userId: u.id } }), 0);
});

test("cambiar la contraseña desde Mi perfil o elegir la nueva: solo si la comprobada sigue valiendo", async () => {
  const a = await account();
  await loginAs(a);
  expectFail(await whileChanging(a.id, () => changePassword(OLD, "otra-clave-distinta-3")), CHANGED);
  assert.equal(await hashOf(a.id), newHash);
  assert.equal(await sessions(a.id), 0);

  const b = await account({ mustChangePassword: true });
  await loginAs(b);
  expectFail(await whileChanging(b.id, () => setNewPassword("otra-clave-distinta-3")), CHANGED);
  assert.equal(await hashOf(b.id), newHash);
  assert.equal(await sessions(b.id), 0);

  // Sin nadie más, como siempre: se cambia y sigue dentro.
  const c = await account();
  await loginAs(c);
  expectOk(await changePassword(OLD, "otra-clave-distinta-3"));
  assert.equal(await sessions(c.id), 1);
});

test("con email: los enlaces para confirmar contraseña o email no se crean con una contraseña que ya no vale", async () => {
  await withMail(async () => {
    const u = await account();
    await loginAs(u);
    expectFail(await whileChanging(u.id, () => changePassword(OLD, "otra-clave-distinta-3")), CHANGED);
    await db.user.update({ where: { id: u.id }, data: { passwordHash: oldHash, mustChangePassword: false } });
    await loginAs(u);
    expectFail(await whileChanging(u.id, () => requestEmailChange(`nuevo-${u.id}@example.com`, OLD)), CHANGED);
    assert.equal(await db.authToken.count({ where: { userId: u.id } }), 0);
  });
});

test("un enlace anulado mientras se usa no cambia la contraseña", async () => {
  const u = await account();
  logout();
  const token = await issueAuthToken(u.id, "PASSWORD_RESET");
  expectFail(await whileChanging(u.id, () => resetPassword(token, "otra-clave-distinta-3")), LINK);
  assert.equal(await hashOf(u.id), newHash);
});

test("dos enlaces pedidos a la vez: solo vale uno", async () => {
  const u = await account();
  const tokens = await Promise.all(Array.from({ length: 4 }, () => issueAuthToken(u.id, "INVITE")));
  const usable = await Promise.all(tokens.map((x) => findUsableToken(x, ["INVITE"])));
  assert.equal(usable.filter(Boolean).length, 1);
  assert.equal(await db.authToken.count({ where: { userId: u.id } }), 1);
});

test("códigos de recuperación pedidos a la vez: quedan 10, los de uno de los dos", async () => {
  const u = await account({ twoFactorMethod: "EMAIL" });
  await Promise.all([replaceRecoveryCodes(u.id), replaceRecoveryCodes(u.id), replaceRecoveryCodes(u.id)]);
  assert.equal(await recoveryCodesLeft(u.id), 10);
});

test("confirmar el email nuevo a la vez que un administrador pone otro: vale el del administrador", async () => {
  const u = await account();
  logout();
  const token = await issueAuthToken(u.id, "EMAIL_CHANGE", { newEmail: `persona-${u.id}@example.com` });
  let confirming: ReturnType<typeof confirmAccountChange>;
  await db.$transaction(async (tx) => {
    await tx.user.update({ where: { id: u.id }, data: { email: `admin-${u.id}@example.com` } });
    confirming = confirmAccountChange(token);
    await waitForLockWaiter();
    await tx.authToken.deleteMany({ where: { userId: u.id } });
  }, { timeout: 15_000 });
  expectFail(await confirming!, LINK);
  assert.equal((await db.user.findUniqueOrThrow({ where: { id: u.id } })).email, `admin-${u.id}@example.com`);
});

test("dos personas confirman la misma dirección a la vez: la segunda sabe por qué no, y su enlace no queda gastado", async () => {
  const [a, b] = [await account(), await account()];
  logout();
  const newEmail = `compartido-${a.id}@example.com`;
  const [ta, tb] = [await issueAuthToken(a.id, "EMAIL_CHANGE", { newEmail }), await issueAuthToken(b.id, "EMAIL_CHANGE", { newEmail })];
  const results = await Promise.all([confirmAccountChange(ta), confirmAccountChange(tb)]);
  assert.equal(results.filter((r) => r.ok).length, 1);
  expectFail(results.find((r) => !r.ok)!, "Ya existe un usuario con ese email.");
  assert.equal(await db.authToken.count({ where: { userId: { in: [a.id, b.id] }, usedAt: null } }), 1);
});
