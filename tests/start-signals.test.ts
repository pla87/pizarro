// `npm start` parado con SIGTERM al proceso de npm: npm reenvía la señal al `sh -c` que ejecuta el script; dash muere sin
// pasarla a node. start-local.mjs vigila al proceso padre (scripts/parent-watch.mjs) y se apaga de forma ordenada en
// cuanto desaparece, así que el servidor no se queda huérfano escuchando. El script no empieza por `exec`: en Windows npm
// usa cmd.exe, que no lo entiende, y `npm start` no arrancaba.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { EventEmitter } from "node:events";
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

type WatchOpts = { parentPid?: number; currentPpid?: () => number; isAlive?: (pid: number) => boolean; onOrphan: () => void; intervalMs?: number };
// Especificador no literal: el script es .mjs (lo ejecuta node sin compilar) y tsc no tiene sus tipos.
const { watchParent, shutdownAsIfSigterm, processAlive } = (await import(new URL("../scripts/parent-watch.mjs", import.meta.url).href)) as {
  watchParent: (o: WatchOpts) => () => void;
  shutdownAsIfSigterm: (proc: unknown) => void;
  processAlive: (pid: number) => boolean;
};

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const startScript = (JSON.parse(readFileSync(path.join(root, "package.json"), "utf8")) as { scripts: Record<string, string> }).scripts.start!;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** ¿Sigue en marcha? Un proceso ya terminado que su nuevo padre aún no ha recogido (zombi) no cuenta. */
const running = (pid: number) => {
  if (!processAlive(pid)) return false;
  try {
    return !/^\d+ \(.*\) Z/.test(readFileSync(`/proc/${pid}/stat`, "utf8"));
  } catch {
    return true;
  }
};

test("el script start funciona con cualquier shell (sin `exec`, que cmd.exe no entiende) y arranca start-local.mjs", () => {
  assert.doesNotMatch(startScript, /\bexec\b/);
  assert.match(startScript, /^node /);
  assert.match(startScript, /scripts\/start-local\.mjs$/);
  // Nada de sintaxis de shell POSIX (;, &&, $VAR, comillas simples) que cmd.exe interpretaría de otra forma.
  assert.doesNotMatch(startScript, /[;&|$'`]/);
});

/** dist/boot.mjs de prueba: se ejecuta solo (como `node dist/boot.mjs`), anota cuándo corren las tareas de arranque (o falla, con `fail`). */
async function fakeBoot(dir: string, log: string, fail = false): Promise<void> {
  await mkdir(path.join(dir, "dist"), { recursive: true });
  await writeFile(
    path.join(dir, "dist", "boot.mjs"),
    [
      `import fs from "node:fs";`,
      fail ? `console.error("[boot] Error: base inaccesible");\nprocess.exitCode = 1;` : `fs.appendFileSync(${JSON.stringify(log)}, "boot " + process.pid + " " + process.env.NODE_ENV + " " + process.env.PIZARRO_LAUNCHER + " " + Date.now() + "\\n");`,
    ].join("\n"),
  );
}

/** Lo imprescindible para arrancar (sin base de datos: las tareas de arranque son de mentira). */
const ENV = { DATABASE_URL: "postgresql://u:p@127.0.0.1:1/pizarro", SESSION_SECRET: "x".repeat(32), TOKEN_SECRET: "", ENCRYPTION_KEY: "", TOKEN_SECRET_PREVIOUS: "", ENCRYPTION_KEY_PREVIOUS: "" };

test("start-local.mjs: sin dist/boot.mjs, o si fallan las tareas de arranque, no arranca el servidor", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "pz-start-boot-"));
  try {
    await mkdir(path.join(dir, "scripts"));
    await mkdir(path.join(dir, ".next", "standalone"), { recursive: true });
    for (const f of ["start-local.mjs", "parent-watch.mjs", "local-paths.mjs", "port-free.mjs", "migrate.mjs"]) await copyFile(path.join(root, "scripts", f), path.join(dir, "scripts", f));
    const log = path.join(dir, "server.log");
    await writeFile(path.join(dir, ".next", "standalone", "server.js"), `require("fs").appendFileSync(${JSON.stringify(log)}, "listo\\n");`);
    const run = (extra: Record<string, string> = {}) =>
      spawnSync(process.execPath, [path.join(dir, "scripts", "start-local.mjs")], { cwd: dir, encoding: "utf8", env: { ...process.env, ...ENV, npm_lifecycle_event: "", ...extra } });
    let r = run();
    assert.equal(r.status, 1);
    assert.match(r.stderr, /No existe dist\/boot\.mjs/);
    await fakeBoot(dir, log, true);
    // Secretos cortos o DATABASE_URL mal copiada: se dice antes de nada, como en el contenedor (start.sh).
    r = run({ SESSION_SECRET: "corta", ENCRYPTION_KEY: "x" });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /SESSION_SECRET, ENCRYPTION_KEY faltan o son demasiado cortas/);
    assert.doesNotMatch(r.stderr, /base inaccesible/);
    r = run({ DATABASE_URL: `"${ENV.DATABASE_URL}"` });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /DATABASE_URL va entre comillas/);
    r = run();
    assert.equal(r.status, 1);
    assert.match(r.stderr, /base inaccesible[\s\S]*Fallaron las tareas de arranque[\s\S]*código 1/);
    assert.equal(await readFile(log, "utf8").catch(() => ""), "", "el servidor no llegó a cargarse");
    await fakeBoot(dir, log);
    r = run();
    assert.equal(r.status, 0, r.stderr);
    assert.match(await readFile(log, "utf8"), /^boot \d+ production npm \d+\nlisto\n$/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("start-local.mjs con el puerto en uso: lo dice sin tocar nada (antes cambiaba el código de /setup de la otra terminal)", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "pz-start-port-"));
  const taken = createServer();
  await new Promise<void>((r) => taken.listen(0, "0.0.0.0", r));
  const port = (taken.address() as { port: number }).port;
  try {
    await mkdir(path.join(dir, "scripts"));
    await mkdir(path.join(dir, ".next", "standalone"), { recursive: true });
    for (const f of ["start-local.mjs", "parent-watch.mjs", "local-paths.mjs", "port-free.mjs", "migrate.mjs"]) await copyFile(path.join(root, "scripts", f), path.join(dir, "scripts", f));
    const log = path.join(dir, "server.log");
    await fakeBoot(dir, log);
    await writeFile(path.join(dir, ".next", "standalone", "server.js"), `require("fs").appendFileSync(${JSON.stringify(log)}, "listo\\n");`);
    const run = () => spawnSync(process.execPath, [path.join(dir, "scripts", "start-local.mjs")], { cwd: dir, encoding: "utf8", env: { ...process.env, ...ENV, npm_lifecycle_event: "", HOSTNAME: "", PORT: String(port) } });
    const r = run();
    assert.equal(r.status, 1);
    assert.match(r.stderr, new RegExp(`El puerto ${port} ya está en uso: puede que Pizarro ya esté en marcha`));
    assert.equal(await readFile(log, "utf8").catch(() => ""), "", "ni las tareas de arranque ni el servidor");
    await new Promise((r) => taken.close(r));
    assert.equal(run().status, 0);
    assert.match(await readFile(log, "utf8"), /^boot [\s\S]*listo\n$/);
  } finally {
    taken.close();
    await rm(dir, { recursive: true, force: true });
  }
});

const hasNpm = process.platform !== "win32" && spawnSync("npm", ["--version"], { stdio: "ignore" }).status === 0;

test("`npm start` parado con SIGTERM al pid de npm: el servidor se apaga de forma ordenada en ~1 s y no queda huérfano", { skip: !hasNpm }, async () => {
  // Copia mínima del proyecto: el script start de package.json, start-local.mjs con sus módulos y un servidor de prueba en
  // .next/standalone/server.js que anota cuándo arranca y cuándo recibe el apagado ordenado.
  const dir = await mkdtemp(path.join(tmpdir(), "pz-start-"));
  try {
    await mkdir(path.join(dir, "scripts"));
    await mkdir(path.join(dir, ".next", "standalone"), { recursive: true });
    for (const f of ["start-local.mjs", "parent-watch.mjs", "local-paths.mjs", "port-free.mjs", "migrate.mjs", "server.env"]) await copyFile(path.join(root, "scripts", f), path.join(dir, "scripts", f));
    await writeFile(path.join(dir, "package.json"), JSON.stringify({ name: "pz-start-test", private: true, scripts: { start: startScript } }));
    const log = path.join(dir, "server.log");
    await fakeBoot(dir, log);
    await writeFile(
      path.join(dir, ".next", "standalone", "server.js"),
      [
        `const fs = require("fs");`,
        `const log = (m) => fs.appendFileSync(${JSON.stringify(log)}, m + " " + Date.now() + "\\n");`,
        `process.on("SIGTERM", () => { log("apagado"); setTimeout(() => process.exit(0), 50); });`,
        `log("listo " + process.pid);`,
        `setInterval(() => {}, 1000);`,
      ].join("\n"),
    );
    const npm = spawn("npm", ["start", "--silent"], { cwd: dir, stdio: "ignore", env: { ...process.env, ...ENV, npm_config_update_notifier: "false" } });
    let server = 0;
    for (let i = 0; i < 200 && !server; i++) {
      await sleep(50);
      const m = /listo (\d+)/.exec(await readFile(log, "utf8").catch(() => ""));
      if (m) server = Number(m[1]);
    }
    assert.ok(server > 0, "el servidor de prueba no arrancó");
    assert.match(await readFile(log, "utf8"), new RegExp(`^boot \\d+ production npm \\d+\\nlisto ${server} `), "las tareas de arranque van antes del servidor");
    assert.notEqual(/^boot (\d+) /.exec(await readFile(log, "utf8"))![1], String(server), "y en un proceso aparte (su memoria no se queda en el servidor)");
    const npmExited = new Promise<void>((r) => npm.on("exit", () => r()));
    const killedAt = Date.now();
    npm.kill("SIGTERM");
    await npmExited;
    let stoppedAt = 0;
    for (let i = 0; i < 100 && !stoppedAt; i++) {
      await sleep(50);
      const m = /apagado (\d+)/.exec(await readFile(log, "utf8"));
      if (m) stoppedAt = Number(m[1]);
    }
    assert.ok(stoppedAt, "el servidor no recibió el apagado ordenado");
    assert.ok(stoppedAt - killedAt < 2500, `apagado ${stoppedAt - killedAt} ms después de parar npm`);
    // Sale 50 ms después del apagado; con la máquina cargada puede tardar más: el mismo margen que la espera anterior.
    for (let i = 0; i < 100 && running(server); i++) await sleep(50);
    const orphan = running(server);
    if (orphan) {
      // Puede terminar justo ahora (ESRCH): no es un fallo de la prueba, que ya lo ha visto vivo tras el margen.
      try {
        process.kill(server, "SIGKILL");
      } catch {
        // ya había salido
      }
    }
    assert.equal(orphan, false, "el servidor quedó huérfano");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("watchParent avisa una sola vez cuando el padre cambia (adoptado por init) o deja de existir", async () => {
  let ppid = 4242;
  let alive = true;
  let calls = 0;
  const stop = watchParent({ parentPid: 4242, currentPpid: () => ppid, isAlive: () => alive, onOrphan: () => calls++, intervalMs: 5 });
  await sleep(30);
  assert.equal(calls, 0, "con el padre vivo no hace nada");
  ppid = 1;
  await sleep(30);
  assert.equal(calls, 1);
  await sleep(30);
  assert.equal(calls, 1, "solo una vez");
  stop();

  // Windows no cambia el ppid al morir el padre: se comprueba también que siga existiendo.
  let calls2 = 0;
  const stop2 = watchParent({ parentPid: 4242, currentPpid: () => 4242, isAlive: () => alive, onOrphan: () => calls2++, intervalMs: 5 });
  alive = false;
  await sleep(30);
  assert.equal(calls2, 1);
  stop2();
});

test("watchParent no vigila si ya no había padre al arrancar", async () => {
  let calls = 0;
  watchParent({ parentPid: 1, currentPpid: () => 1, isAlive: () => false, onOrphan: () => calls++, intervalMs: 5 })();
  await sleep(20);
  assert.equal(calls, 0);
});

test("shutdownAsIfSigterm avisa a los manejadores de SIGTERM (apagado ordenado) y, sin ellos, sale con 143", () => {
  const withHandler = Object.assign(new EventEmitter(), { exit: (c: number) => assert.fail(`no debía salir (${c})`) });
  let got = "";
  withHandler.on("SIGTERM", (sig: string) => (got = sig));
  shutdownAsIfSigterm(withHandler);
  assert.equal(got, "SIGTERM");
  let code = 0;
  shutdownAsIfSigterm(Object.assign(new EventEmitter(), { exit: (c: number) => (code = c) }));
  assert.equal(code, 143);
});

test("processAlive: el proceso actual existe; un pid que no existe, no", () => {
  assert.equal(processAlive(process.pid), true);
  assert.equal(processAlive(2 ** 22 + 12345), false);
});
