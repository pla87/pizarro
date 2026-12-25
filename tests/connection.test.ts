// Sin red o con el servidor caído: no se pide la página (Next la cambiaría por la de error del navegador), el refresco
// queda pendiente y se hace al volver; mensajes de las acciones que no llegan al servidor (src/lib/connection.ts).
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, mock, test } from "node:test";
import {
  doubtServer, fetchErrorMessage, importWhenOnline, installPageRetry, isNetworkError, isOffline, isOfflineMessage, loadWhenOnline, OFFLINE_MESSAGE, probeServer, refreshWhenOnline, reportOffline,
  reportReachable, reportServerHeard, resetConnectionForTests, safeRefresh, saveDataOn, SESSION_LOST_EVENT, subscribeConnection,
} from "../src/lib/connection";
import { pollJob, type TransferPollState } from "../src/components/transfer/pollJob";
import { actionThrowMessage, NEW_VERSION_EVENT } from "../src/lib/stale-action";

type Health = "ok" | "down" | "shutting_down" | "database" | "disk" | "proxy502";
let health: Health = "ok";
let probes = 0;
const listeners = new Map<string, Set<() => void>>();
let online = true;

function installBrowser() {
  const g = globalThis as Record<string, unknown>;
  g.window = {
    location: { href: "http://x/otra" },
    addEventListener: (type: string, fn: () => void) => {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)!.add(fn);
    },
  };
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: { get onLine() { return online; } } });
  g.fetch = async (url: string) => {
    assert.equal(url, "/api/health");
    probes++;
    if (health === "down") throw new TypeError("Failed to fetch");
    if (health === "ok") return new Response(JSON.stringify({ status: "ok" }), { status: 200 });
    if (health === "proxy502") return new Response("Bad gateway", { status: 502 });
    return new Response(JSON.stringify({ status: "error", reason: health === "disk" ? "low_disk_space" : health }), { status: 503 });
  };
}
const fire = (type: string) => listeners.get(type)?.forEach((fn) => fn());
const tick = () => new Promise((r) => setTimeout(r, 0));

describe("la red cae con la página ya pedida (installPageRetry)", () => {
  const RSC = { headers: { rsc: "1", "next-router-state-tree": "x" } };
  let asked = 0;
  /** Lo que hace la petición de la página cada vez que se pide. */
  let answer: (n: number) => Response | Error = () => new Response("ok");
  let remove = () => {};
  const page = (init: RequestInit = RSC) => (globalThis as { fetch: typeof fetch }).fetch("/p/1?_rsc=a", init);
  beforeEach(() => {
    installBrowser();
    resetConnectionForTests();
    health = "ok";
    online = true;
    asked = 0;
    const probe = globalThis.fetch;
    globalThis.fetch = (async (url: string, init?: RequestInit) => {
      if (url === "/api/health") return probe(url, init);
      const out = answer(++asked);
      if (out instanceof Error) throw out;
      return out;
    }) as typeof fetch;
    remove = installPageRetry(globalThis);
  });
  afterEach(() => {
    remove();
    resetConnectionForTests();
  });

  test("espera a que vuelva el servidor y la pide otra vez, con el aviso puesto mientras", async () => {
    for (const lost of [new TypeError("Failed to fetch"), new Response("Bad gateway", { status: 502 })]) {
      asked = 0;
      health = "down";
      answer = (n) => (n === 1 ? lost : new Response("la página"));
      const got = page();
      await tick();
      await tick();
      assert.deepEqual([asked, isOffline()], [1, true]);
      health = "ok";
      fire("online");
      assert.equal(await (await got).text(), "la página");
      assert.deepEqual([asked, isOffline()], [2, false]);
    }
  });

  test("con el servidor respondiendo se repite dos veces y luego falla, como antes", async () => {
    answer = () => new TypeError("Failed to fetch");
    await assert.rejects(page(), /Failed to fetch/);
    assert.equal(asked, 3);
    asked = 0;
    answer = () => new Response("", { status: 503 });
    assert.equal((await page()).status, 503);
    assert.equal(asked, 3);
  });

  test("lo demás no se repite: precargas, acciones, otros errores y lo cancelado", async () => {
    answer = () => new TypeError("Failed to fetch");
    await assert.rejects(page({ headers: { rsc: "1", "next-router-prefetch": "1" } }));
    await assert.rejects(page({ method: "POST", headers: { "next-action": "x" } }));
    await assert.rejects(page({}));
    assert.equal(asked, 3);
    const stop = new AbortController();
    stop.abort();
    await assert.rejects(page({ ...RSC, signal: stop.signal }));
    answer = () => new Error("otra cosa");
    await assert.rejects(page(), /otra cosa/);
    assert.equal(asked, 5);
    answer = () => new Response("no está", { status: 404 });
    assert.equal((await page()).status, 404);
    assert.equal(asked, 6);
  });

  test("un refresco que ya sirve otra compilación espera a que no haya nada a medias; abrir otra página, no", async () => {
    remove();
    const events: string[] = [];
    Object.assign((globalThis as { window?: object }).window!, { location: { href: "http://x/p/1" }, dispatchEvent: (e: Event) => events.push(e.type) });
    let busy = true;
    remove = installPageRetry(globalThis, { build: "1-0-0-a", busy: () => busy });
    const from = (build: string) => new Response("la página", { headers: { "x-nextjs-deployment-id": build } });
    answer = () => from("1-0-0-a");
    await page();
    assert.deepEqual([asked, events], [1, []], "la misma compilación, al momento");
    answer = () => from("1-0-0-b");
    let served = 0;
    const waiting = [page(), page()].map((p) => p.then(() => served++));
    await new Promise((r) => setTimeout(r, 30));
    assert.deepEqual([asked, served, events], [3, 0, [NEW_VERSION_EVENT]], "con un diálogo abierto se avisa y no se recarga");
    // Otra página (un enlace que se pulsa) no espera: se va a ella igual.
    await (globalThis as { fetch: typeof fetch }).fetch("/p/2?_rsc=a", RSC);
    assert.equal(asked, 4);
    busy = false;
    await Promise.all(waiting);
    assert.deepEqual([asked, served], [6, 2], "cerrado, la página se pide otra vez (y Next la recarga)");
    // Sin nada a medias, al momento.
    await page();
    assert.equal(asked, 7);
  });

  test("la página llega con un fallo del servidor y hay algo a medias: se vuelve a pedir en vez de cambiarlo por «Algo ha fallado»", async () => {
    remove();
    Object.assign((globalThis as { window?: object }).window!, { location: { href: "http://x/p/1" }, dispatchEvent: () => {} });
    let busy = true;
    remove = installPageRetry(globalThis, { build: "", busy: () => busy, failedWaitMs: 5 });
    const failed = () => new Response('0:{"P":null}\n1c:E{"digest":"2794301"}\n');
    // La base de datos se cae: se espera a que vuelva.
    health = "database";
    answer = (n) => (n === 1 ? failed() : new Response("la página"));
    const got = page();
    await new Promise((r) => setTimeout(r, 40));
    assert.deepEqual([asked, isOffline()], [1, true]);
    health = "ok";
    fire("online");
    assert.equal(await (await got).text(), "la página");
    // Si el fallo no es pasajero, a la tercera se enseña.
    asked = 0;
    answer = failed;
    assert.match(await (await page()).text(), /digest/);
    assert.equal(asked, 3);
    // Una redirección no es un fallo, y sin nada a medias no se espera.
    asked = 0;
    answer = () => new Response('1c:E{"digest":"NEXT_REDIRECT;replace;/projects;307;"}');
    await page();
    busy = false;
    answer = failed;
    await page();
    assert.equal(asked, 2);
  });

  test("la sesión ha caducado y hay algo a medias: el refresco no se lleva la página al acceso hasta que se cierre", async () => {
    remove();
    const events: string[] = [];
    Object.assign((globalThis as { window?: object }).window!, { location: { href: "http://x/p/1" }, dispatchEvent: (e: Event) => events.push(e.type) });
    let busy = true;
    remove = installPageRetry(globalThis, { build: "", busy: () => busy });
    const redirected = Object.defineProperties(new Response("acceso"), { redirected: { value: true }, url: { value: "http://x/login?next=%2Fp%2F1" } });
    for (const lost of [new Response('0:{"a":1}\n1:E{"digest":"NEXT_REDIRECT;replace;/login?next=%2Fp%2F1;307;"}\n'), redirected]) {
      asked = 0;
      events.length = 0;
      busy = true;
      answer = (n) => (n === 1 ? lost : new Response("otra vez"));
      let done = "";
      const got = page().then(async (r) => (done = await r.text()));
      await new Promise((r) => setTimeout(r, 30));
      assert.deepEqual([asked, done, events], [1, "", [SESSION_LOST_EVENT]]);
      busy = false;
      await got;
      assert.deepEqual([asked, done], [2, "otra vez"]);
    }
    // Un texto que habla de «/login» no es una redirección, y otra redirección tampoco espera.
    busy = true;
    answer = () => new Response('0:"entra en /login"\n1:E{"digest":"NEXT_REDIRECT;replace;/change-password;307;"}');
    assert.match(await (await page()).text(), /change-password/);
  });
});

describe("refresco seguro (safeRefresh)", () => {
  beforeEach(() => {
    installBrowser();
    resetConnectionForTests();
    health = "ok";
    online = true;
    probes = 0;
  });
  afterEach(() => resetConnectionForTests());

  test("con el servidor respondiendo refresca al momento", async () => {
    let n = 0;
    assert.equal(await safeRefresh(() => n++), true);
    assert.equal(n, 1);
    assert.equal(isOffline(), false);
  });

  test("con el servidor caído no refresca: queda pendiente, avisa y lo hace al volver la red", async () => {
    health = "down";
    let n = 0;
    let changes = 0;
    subscribeConnection(() => changes++);
    const refresh = () => n++;
    assert.equal(await safeRefresh(refresh), false);
    assert.equal(n, 0, "sin servidor no se pide la página");
    assert.equal(isOffline(), true);
    assert.equal(changes, 1);
    // Otro refresco con la misma clave no se apila.
    await safeRefresh(refresh);
    health = "ok";
    fire("online");
    await tick();
    await tick();
    assert.equal(n, 1, "al volver se hace una sola vez");
    assert.equal(isOffline(), false);
    assert.equal(changes, 2);
  });

  test("sin red (navigator.onLine) ni se intenta el sondeo", async () => {
    online = false;
    let n = 0;
    assert.equal(await safeRefresh(() => n++), false);
    assert.equal(probes, 0);
    assert.equal(n, 0);
  });

  test("503 por disco lleno cuenta como que responde; mientras se apaga, o un 502 del proxy, no", async () => {
    health = "disk";
    assert.equal(await probeServer(), true);
    resetConnectionForTests();
    health = "shutting_down";
    assert.equal(await probeServer(), false);
    health = "proxy502";
    assert.equal(await probeServer(), false);
  });

  test("el servidor responde sin base de datos: no se refresca, y el canal en vivo (que sigue abierto) no lo da por recuperado", async () => {
    let n = 0;
    reportServerHeard();
    doubtServer(); // la petición que siguió al aviso ha fallado
    health = "database";
    assert.equal(await safeRefresh(() => n++, "tablero"), false);
    assert.equal(isOffline(), true);
    reportServerHeard();
    assert.equal(isOffline(), true);
    reportReachable(); // una acción contesta: se pregunta, no se da por hecho
    await tick();
    await tick();
    assert.deepEqual([isOffline(), n], [true, 0]);
    health = "ok";
    reportReachable();
    await tick();
    await tick();
    await tick();
    assert.deepEqual([isOffline(), n], [false, 1]);
    reportServerHeard();
    assert.equal(await safeRefresh(() => n++, "tablero"), true);
  });

  test("varios refrescos seguidos comparten un sondeo", async () => {
    await Promise.all([safeRefresh(() => {}), safeRefresh(() => {}, "b"), safeRefresh(() => {}, "c")]);
    await safeRefresh(() => {}, "d");
    assert.equal(probes, 1);
  });

  test("una acción que no llega deja el refresco para cuando vuelva; una que llega lo hace al momento", async () => {
    let n = 0;
    reportOffline();
    refreshWhenOnline(() => n++, "tablero");
    assert.equal(isOffline(), true);
    assert.equal(n, 0);
    reportReachable();
    assert.equal(isOffline(), false);
    assert.equal(n, 1);
  });

  test("un mensaje del canal en vivo vale como sondeo: el refresco que provoca no pide /api/health", async () => {
    reportServerHeard();
    let n = 0;
    assert.equal(await safeRefresh(() => n++), true);
    assert.equal(n, 1);
    assert.equal(probes, 0);
    // Y si se daba la conexión por perdida, ha vuelto (con los refrescos pendientes).
    reportOffline();
    refreshWhenOnline(() => n++, "tablero");
    reportServerHeard();
    assert.equal(isOffline(), false);
    assert.equal(n, 2);
  });
});

describe("acciones que no llegan al servidor", () => {
  test("reconoce los errores de red de cada navegador", () => {
    online = true;
    installBrowser();
    assert.equal(isNetworkError(new TypeError("Failed to fetch")), true);
    assert.equal(isNetworkError(new TypeError("NetworkError when attempting to fetch resource.")), true);
    assert.equal(isNetworkError(new TypeError("Load failed")), true);
    assert.equal(isNetworkError(new Error("Failed to find Server Action")), false);
    assert.equal(isNetworkError(new TypeError("x is not a function")), false);
    online = false;
    assert.equal(isNetworkError(new Error("cualquiera")), true, "sin red, cualquier fallo es de red");
    online = true;
  });

  test("el aviso es «Sin conexión: no se ha guardado» en vez de «Error inesperado»", () => {
    installBrowser();
    online = true;
    assert.equal(actionThrowMessage(new TypeError("Failed to fetch"), (s) => s), OFFLINE_MESSAGE);
    assert.equal(actionThrowMessage(new Error("boom"), (s) => s), "Error inesperado. Inténtalo de nuevo.");
    assert.equal(isOfflineMessage("Offline: not saved", (s) => (s === OFFLINE_MESSAGE ? "Offline: not saved" : s)), true);
    assert.equal(isOfflineMessage("Error inesperado. Inténtalo de nuevo.", (s) => s), false);
  });
});

describe("lecturas y código que llegan al volver la red (loadWhenOnline, importWhenOnline)", () => {
  beforeEach(() => {
    installBrowser();
    resetConnectionForTests();
    health = "ok";
    online = true;
    probes = 0;
  });
  afterEach(() => resetConnectionForTests());
  const settle = async () => {
    for (let i = 0; i < 5; i++) await tick();
  };

  test("una lectura sin red avisa y se repite sola al volver la conexión", async () => {
    online = false;
    let n = 0;
    const got: string[] = [];
    loadWhenOnline(async () => {
      n++;
      if (!online) throw new TypeError("Failed to fetch");
      return "detalle";
    }, (v) => got.push(v));
    await settle();
    assert.equal(n, 1);
    assert.equal(isOffline(), true, "marca «sin conexión»");
    assert.deepEqual(got, []);
    online = true;
    fire("online");
    await settle();
    assert.equal(n, 2, "se repite al volver");
    assert.deepEqual(got, ["detalle"]);
    assert.equal(isOffline(), false);
  });

  test("cancelada (componente desmontado), no se repite ni entrega nada", async () => {
    online = false;
    let n = 0;
    const got: string[] = [];
    const stop = loadWhenOnline(async () => {
      n++;
      if (!online) throw new TypeError("Failed to fetch");
      return "x";
    }, (v) => got.push(v));
    await settle();
    stop();
    online = true;
    fire("online");
    await settle();
    assert.equal(n, 1);
    assert.deepEqual(got, []);
  });

  test("otro fallo (no de red) va a onError sin reintentos", async () => {
    const errors: unknown[] = [];
    let n = 0;
    loadWhenOnline(async () => {
      n++;
      throw new Error("boom");
    }, () => {}, (e) => errors.push(e));
    await settle();
    assert.equal(errors.length, 1);
    assert.equal(isOffline(), false);
    fire("online");
    await settle();
    assert.equal(n, 1);
  });

  test("un fragmento de código que no llega sin red espera y se carga al volver (no se rechaza)", async () => {
    online = false;
    let n = 0;
    let rejected = false;
    const loaded = importWhenOnline(async () => {
      n++;
      if (!online) throw new Error("Loading chunk 3384 failed.");
      return { Dialog: "ok" };
    });
    loaded.catch(() => (rejected = true));
    await settle();
    assert.equal(n, 1);
    assert.equal(rejected, false);
    assert.equal(isOffline(), true);
    online = true;
    fire("online");
    assert.deepEqual(await loaded, { Dialog: "ok" });
    assert.equal(n, 2);
  });

  test("un corte de un instante (el servidor ya responde): el fragmento se pide otra vez y se carga", async () => {
    let n = 0;
    const loaded = await importWhenOnline(async () => {
      if (++n === 1) throw new Error("Loading chunk 3384 failed.");
      return { Dialog: "ok" };
    });
    assert.deepEqual(loaded, { Dialog: "ok" });
    assert.equal(n, 2);
    assert.equal(isOffline(), false);
  });

  test("con el servidor respondiendo, el fragmento que no llega es de otra versión: se rechaza", async () => {
    const chunkError = new Error("Loading chunk 3384 failed.");
    let n = 0;
    await assert.rejects(importWhenOnline(async () => {
      n++;
      throw chunkError;
    }), chunkError);
    assert.equal(n, 2, "un solo segundo intento");
    assert.equal(isOffline(), false);
  });
});

describe("saveDataOn: ahorro de datos del navegador (sin precargas por adelantado)", () => {
  test("solo con navigator.connection.saveData === true", () => {
    assert.equal(saveDataOn({ connection: { saveData: true, effectiveType: "4g" } }), true);
    assert.equal(saveDataOn({ connection: { saveData: false } }), false);
    assert.equal(saveDataOn({ connection: { effectiveType: "2g" } }), false, "una red lenta sin ahorro de datos no cuenta");
    assert.equal(saveDataOn({ connection: { saveData: "true" } }), false);
    assert.equal(saveDataOn({ connection: null }), false);
    assert.equal(saveDataOn({}), false, "sin la API (Firefox, Safari)");
    assert.equal(saveDataOn(null), false, "fuera del navegador");
  });

  test("sin argumento lee el navigator global", () => {
    const prev = Object.getOwnPropertyDescriptor(globalThis, "navigator");
    try {
      Object.defineProperty(globalThis, "navigator", { configurable: true, value: { connection: { saveData: true } } });
      assert.equal(saveDataOn(), true);
      Object.defineProperty(globalThis, "navigator", { configurable: true, value: { onLine: true } });
      assert.equal(saveDataOn(), false);
    } finally {
      if (prev) Object.defineProperty(globalThis, "navigator", prev);
      else delete (globalThis as Record<string, unknown>).navigator;
    }
  });
});

describe("fetchErrorMessage: nunca el texto técnico del navegador", () => {
  test("sin red, el aviso propio; JSON roto u otro error del navegador, el genérico; un Error del código, su texto", () => {
    const msg = (err: unknown) => fetchErrorMessage(err, "sin red", "genérico");
    assert.equal(msg(new TypeError("Failed to fetch")), "sin red");
    assert.equal(msg(new TypeError("NetworkError when attempting to fetch resource.")), "sin red");
    assert.equal(msg(new TypeError("Load failed")), "sin red");
    assert.equal(msg(new SyntaxError("Unexpected token '<', \"<html>\" is not valid JSON")), "genérico");
    assert.equal(msg(new TypeError("x is not a function")), "genérico");
    assert.equal(msg(new Error("Demasiadas peticiones, espera un momento.")), "Demasiadas peticiones, espera un momento.");
    assert.equal(msg(new Error("")), "genérico");
    assert.equal(msg("texto"), "genérico");
  });
});

describe("progreso de una exportación o importación (pollJob)", () => {
  const running = { status: "RUNNING" } as TransferPollState["job"];
  const done = { status: "DONE" } as TransferPollState["job"];
  /** Las respuestas en orden (un número es un código de error; null, sin red) y lo que se fue enseñando. */
  async function run(answers: (TransferPollState["job"] | number)[], steps: (poll: ReturnType<typeof pollJob>, calls: () => number, seen: (string | null)[], wait: (ms: number) => Promise<void>) => Promise<void>) {
    mock.timers.enable({ apis: ["setTimeout"] });
    try {
      let calls = 0;
      const seen: (string | null)[] = [];
      const poll = pollJob(async () => {
        const a = answers[Math.min(calls++, answers.length - 1)]!;
        if (typeof a === "number") throw new Error(String(a));
        if (a === null) throw new TypeError("Failed to fetch");
        return { job: a, gone: false };
      }, (s) => seen.push(s.trouble ?? s.job!.status));
      const settle = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); };
      await settle();
      await steps(poll, () => calls, seen, async (ms) => { mock.timers.tick(ms); await settle(); });
      poll.stop();
    } finally {
      mock.timers.reset();
    }
  }

  test("sin red: reintenta cada vez más despacio, lo dice al tercer fallo y se recupera", async () => {
    await run([running, null, null, null, null, running, done], async (poll, calls, seen, wait) => {
      await wait(2000);
      await wait(4000);
      assert.deepEqual([calls(), seen], [3, ["RUNNING"]]);
      await wait(4000);
      assert.equal(calls(), 3, "el tercer reintento espera 8 s");
      await wait(4000);
      assert.deepEqual([calls(), seen], [4, ["RUNNING", "offline"]]);
      // Al volver la red pregunta ya, sin esperar.
      poll.retryNow();
      await wait(0);
      poll.retryNow();
      await wait(0);
      assert.deepEqual([calls(), seen], [6, ["RUNNING", "offline", "offline", "RUNNING"]]);
      await wait(2000);
      await wait(60_000);
      assert.deepEqual([calls(), seen.at(-1)], [7, "DONE"], "al terminar deja de preguntar");
    });
  });

  test("con la sesión caducada (401) lo dice y deja de preguntar", async () => {
    await run([running, 401], async (poll, calls, seen, wait) => {
      await wait(2000);
      await wait(60_000);
      poll.retryNow();
      assert.deepEqual([calls(), seen], [2, ["RUNNING", "session"]]);
    });
  });
});
