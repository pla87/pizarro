import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { createGoogleFile } from "../../src/actions/tasks";
import { encryptSecret } from "../../src/lib/crypto";
import { db, expectFail, expectOk, loginAs, makeProject, makeTask, makeUser } from "./helpers";

// Google retira un permiso (o anula un token) antes de que caduque: Drive responde 401 con un token que aquí aún parece
// bueno. Crear el documento fallaba siempre con el mismo error, sin renovar el token ni pedir volver a conectar.

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

/** Google simulado: solo vale el token «nuevo»; `token` es la respuesta a la renovación. */
function google(token: () => Response | Promise<Response>): string[] {
  const calls: string[] = [];
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    if (url.includes("/token")) {
      calls.push("renovar");
      return token();
    }
    if (url.includes("/permissions")) return Response.json({});
    const bearer = String((init?.headers as Record<string, string>).Authorization).replace("Bearer ", "");
    calls.push(`crear:${bearer}`);
    return bearer === "nuevo"
      ? Response.json({ id: "f1", name: "Guion", webViewLink: "https://docs.google.com/document/d/f1/edit" })
      : Response.json({ error: { message: "Invalid Credentials" } }, { status: 401 });
  }) as typeof fetch;
  return calls;
}

async function connected() {
  const user = await makeUser();
  const f = await makeProject({ members: [user] });
  const task = await makeTask(f);
  await db.googleAccount.create({
    data: { userId: user.id, email: "persona@example.com", refreshTokenEnc: encryptSecret("r"), accessTokenEnc: encryptSecret("viejo"), accessTokenExpiry: new Date(Date.now() + 3_600_000), scope: "drive.file" },
  });
  await loginAs(user);
  return { user, task };
}

test("un 401 con el token aún vigente lo renueva una vez y crea el documento", async () => {
  const { task } = await connected();
  const calls = google(() => Response.json({ access_token: "nuevo", expires_in: 3600, scope: "drive.file" }));
  expectOk(await createGoogleFile(task.id, "GOOGLE_DOC", "Guion"));
  assert.deepEqual(calls, ["crear:viejo", "renovar", "crear:nuevo"]);
  // El nuevo queda guardado: la siguiente vez va directo.
  expectOk(await createGoogleFile(task.id, "GOOGLE_DOC", "Otro"));
  assert.deepEqual(calls.slice(3), ["crear:nuevo"]);
});

test("si el permiso está retirado, quita la conexión y pide reconectar", async () => {
  const { user, task } = await connected();
  google(() => Response.json({ error: "invalid_grant" }, { status: 400 }));
  expectFail(await createGoogleFile(task.id, "GOOGLE_DOC", "Guion"), /Vuelve a conectarla/);
  assert.equal(await db.googleAccount.count({ where: { userId: user.id } }), 0);
});

test("un token que Google rechaza también recién renovado no se reintenta sin fin", async () => {
  const { task } = await connected();
  const calls = google(() => Response.json({ access_token: "otro", expires_in: 3600, scope: "drive.file" }));
  expectFail(await createGoogleFile(task.id, "GOOGLE_DOC", "Guion"), /No se pudo crear el archivo/);
  assert.deepEqual(calls, ["crear:viejo", "renovar", "crear:otro"]);
});

test("si se reconecta en otra pestaña mientras se renueva el permiso viejo, la conexión nueva se queda y se usa", async () => {
  const { user, task } = await connected();
  let first = true;
  const calls = google(async () => {
    if (!first) return Response.json({ access_token: "nuevo", expires_in: 3600, scope: "drive.file" });
    first = false;
    // La otra pestaña termina de conectar (y con eso Google retira el permiso de antes).
    await db.googleAccount.update({ where: { userId: user.id }, data: { refreshTokenEnc: encryptSecret("r2"), accessTokenEnc: null, accessTokenExpiry: null } });
    return Response.json({ error: "invalid_grant" }, { status: 400 });
  });
  expectOk(await createGoogleFile(task.id, "GOOGLE_DOC", "Guion"));
  assert.deepEqual(calls, ["crear:viejo", "renovar", "renovar", "crear:nuevo"]);
  assert.equal(await db.googleAccount.count({ where: { userId: user.id } }), 1);
});
