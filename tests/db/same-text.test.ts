// Los emails y los nombres que se parecen (guion bajo, punto, tanto por ciento) son de personas y tipos distintos.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { describe, test } from "node:test";
import { db, expectOk, loginAs, makeProject, makeUser } from "./helpers";
import { createKind } from "../../src/actions/kinds";
import { deleteUser } from "../../src/actions/users";
import { findUserForGoogle } from "../../src/lib/google-login";
import { retargetReportSchedules } from "../../src/lib/report-recipient";
import { createResetLink } from "../../src/lib/reset-link";

/** Dos personas con emails casi iguales: `ana.ruiz…` y `ana_ruiz…`. */
async function lookalikes() {
  const tag = randomUUID().slice(0, 8);
  const [dotEmail, lineEmail] = [`ana.ruiz.${tag}@example.com`, `ana_ruiz.${tag}@example.com`];
  const dot = await makeUser();
  await db.user.update({ where: { id: dot.id }, data: { email: dotEmail } });
  const makeLine = async () => {
    const line = await makeUser();
    return db.user.update({ where: { id: line.id }, data: { email: lineEmail } });
  };
  return { tag, dot, dotEmail, lineEmail, makeLine };
}
const identity = (sub: string, email: string) => ({ sub, email, name: "Alguien" }) as Parameters<typeof findUserForGoogle>[0];

describe("emails parecidos", () => {
  test("cada identidad de Google encuentra solo la cuenta con su email", async () => {
    const { tag, dot, dotEmail, lineEmail } = await lookalikes();
    for (const [i, email] of [lineEmail, `%.${tag}@example.com`, `%${tag}%`, dotEmail.replace("ana", "a%")].entries()) assert.equal(await findUserForGoogle(identity(`${tag}-${i}`, email)), null, email);
    assert.equal((await db.user.findUniqueOrThrow({ where: { id: dot.id } })).googleSub, null, "no queda enlazada");
    // La suya, también con otras mayúsculas.
    const own = await findUserForGoogle(identity(`${tag}-ok`, dotEmail.toUpperCase()));
    assert.equal(own && own !== "relink_blocked" && own.id, dot.id);
  });

  test("reset-link: solo la cuenta con ese email", async () => {
    const { tag, dot, dotEmail, lineEmail, makeLine } = await lookalikes();
    for (const email of [lineEmail, `%.${tag}@example.com`]) assert.equal((await createResetLink(email, { appUrl: "http://localhost:3000" })).ok, false, email);
    assert.equal(await db.authToken.count({ where: { userId: dot.id } }), 0);
    const line = await makeLine();
    for (const [email, name] of [[dotEmail, dot.name], [lineEmail, line.name]] as const) {
      const r = await createResetLink(email, { appUrl: "http://localhost:3000" });
      assert.equal(r.ok && r.name, name);
    }
  });

  test("cambiar un email o borrar a una persona no toca el informe semanal de la otra", async () => {
    const admin = await makeUser({ role: "ADMIN" });
    const { dot, dotEmail, lineEmail, makeLine } = await lookalikes();
    const line = await makeLine();
    const [f, g] = [await makeProject({ members: [dot] }), await makeProject({ members: [line] })];
    await db.reportSchedule.createMany({ data: [{ projectId: f.project.id, recipient: dotEmail, enabled: true }, { projectId: g.project.id, recipient: lineEmail, enabled: true }] });
    const now = async () => (await db.reportSchedule.findMany({ where: { projectId: { in: [f.project.id, g.project.id] } }, select: { projectId: true, recipient: true, enabled: true } })).sort((a) => (a.projectId === f.project.id ? -1 : 1)).map((r) => [r.recipient, r.enabled]);
    assert.equal(await db.$transaction((tx) => retargetReportSchedules(tx, lineEmail, `nueva-${lineEmail}`)), 1);
    assert.deepEqual(await now(), [[dotEmail, true], [`nueva-${lineEmail}`, true]]);
    await db.reportSchedule.update({ where: { projectId: g.project.id }, data: { recipient: lineEmail } });
    await loginAs(admin);
    expectOk(await deleteUser(line.id));
    assert.deepEqual((await now())[0], [dotEmail, true]);
  });

  test("tipos: «Fase A_» y «Fase %» caben aunque ya exista «Fase A1»", async () => {
    const me = await makeUser();
    const f = await makeProject({ members: [me] });
    await loginAs(me);
    for (const name of ["Fase A1", "Fase A_", "Fase %"]) expectOk(await createKind({ name, color: "#22c55e" }, f.project.id));
  });
});
