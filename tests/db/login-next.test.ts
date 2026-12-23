// La página que se iba a ver no se pierde al tener que entrar: sesión caducada y Google que falla o se cancela.
import assert from "node:assert/strict";
import { afterEach, describe, test } from "node:test";
import { db, loginAs, logout, makeUser } from "./helpers";
import { GET as googleCallback } from "../../src/app/api/auth/google/callback/route";
import { GET as googleStart } from "../../src/app/api/auth/google/start/route";
import { requireUserPage } from "../../src/lib/session";

const request = (globalThis as unknown as { __pzTestRequest: { jar: Map<string, string>; headers?: Record<string, string> } }).__pzTestRequest;
/** Adónde redirige (Next lanza la redirección como error con `digest`). */
const target = (fn: () => Promise<unknown>) => fn().then(() => "", (err: { digest?: string }) => String(err.digest ?? err).split(";")[2] ?? "");
const TASK = "/p/abc123?task=t_1";

const keys = ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "APP_URL"] as const;
const saved = keys.map((k) => [k, process.env[k]] as const);
afterEach(() => {
  delete request.headers;
  logout();
  for (const [k, v] of saved) if (v === undefined) delete process.env[k]; else process.env[k] = v;
});

describe("volver a la página que se iba a ver", () => {
  test("con la sesión cerrada desde otro sitio (la cookie sigue), el acceso recuerda la página; para la portada, no hace falta", async () => {
    const user = await makeUser();
    await loginAs(user);
    await db.session.deleteMany({ where: { userId: user.id } });
    request.headers = { "x-pz-path": TASK };
    assert.equal(await target(requireUserPage), `/login?next=${encodeURIComponent(TASK)}`);
    request.headers = { "x-pz-path": "/" };
    assert.equal(await target(requireUserPage), "/login");
    // Sin la cabecera del proxy (una precarga, una acción), como siempre: la página del Referer podría ser otra.
    request.headers = { referer: "http://localhost:3000/settings" };
    assert.equal(await target(requireUserPage), "/login");
  });

  test("si Google falla o se cancela, el acceso conserva la página", async () => {
    process.env.GOOGLE_CLIENT_ID = "pizarro-tests.apps.example.com";
    process.env.GOOGLE_CLIENT_SECRET = "secreto-de-pruebas";
    process.env.APP_URL = "http://localhost:3000";
    const attempt = async (next: string, query: (state: string) => string) => {
      await target(() => googleStart(new Request(`http://localhost:3000/api/auth/google/start?next=${encodeURIComponent(next)}`)));
      const state = request.jar.get("pz_glogin")!.split(".")[0]!;
      const to = new URL(await target(() => googleCallback(new Request(`http://localhost:3000/api/auth/google/callback?${query(state)}`))));
      return [to.pathname, to.searchParams.get("error"), to.searchParams.get("next")];
    };
    assert.deepEqual(await attempt(TASK, (s) => `state=${s}&error=access_denied`), ["/login", "google_cancelled", TASK]);
    assert.deepEqual(await attempt(TASK, () => "state=otro&code=x"), ["/login", "google_state", TASK]);
    assert.deepEqual(await attempt("https://example.com/x", (s) => `state=${s}&error=access_denied`), ["/login", "google_cancelled", null]);
    // Sin la cookie del intento no se sabe adónde se iba.
    request.jar.delete("pz_glogin");
    assert.equal(await target(() => googleCallback(new Request("http://localhost:3000/api/auth/google/callback?state=x&code=y"))), "http://localhost:3000/login?error=google_state");
  });
});
