// Arranque del contenedor, paso de migraciones (scripts/migrate.mjs, llamado por scripts/start.sh): espera a que
// PostgreSQL responda (hasta 3 min, sin esperar si ya responde), aplica las migraciones con el migrador propio (pg) y
// explica P3009 con una sentencia SQL. Sin Docker ni base de datos: solo lo que no necesita PostgreSQL (los casos con
// base de verdad, en tests/db/start-migrate.test.ts).
import assert from "node:assert/strict";
import { type ChildProcessByStdio, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:net";
import { tmpdir } from "node:os";
import type { Readable } from "node:stream";
import { join } from "node:path";
import { after, test } from "node:test";

type Mod = {
  rolledBackSql: (name: string) => string;
  dbName: (url: string) => string;
  createDatabaseSql: (name: string) => string;
  schemaHelp: (url: string) => string[];
  p3009Help: (names: string[], env?: Record<string, string | undefined>) => string[];
  transientDbError: (e: unknown) => boolean;
  databaseUrlProblem: (url: string) => string | null;
  dbErrorReason: (e: unknown) => string;
  dbTarget: (url: string | undefined) => string;
  autoResolvePlan: (names: string[], sqlOf: (name: string) => string | null, rows: { migration_name: string; rolled_back_at: Date | null }[] | null) => { ok: boolean; reason?: string };
  migrationsUpToDate: (
    local: { name: string; checksum: string }[] | null,
    rows: { migration_name: string; checksum: string; finished_at: Date | null; rolled_back_at: Date | null }[] | null,
  ) => { ok: true; count: number } | { ok: false; reason: string | null };
};
// Especificador no literal: el script es .mjs (lo ejecuta node sin compilar) y tsc no tiene sus tipos.
const SCRIPT = new URL("../scripts/migrate.mjs", import.meta.url);
const m = (await import(SCRIPT.href)) as Mod;

const root = mkdtempSync(join(tmpdir(), "pz-migrate-"));
after(() => rmSync(root, { recursive: true, force: true }));

/** Carpeta de trabajo vacía. */
function workdir(name: string): string {
  const dir = join(root, name);
  mkdirSync(dir, { recursive: true });
  return dir;
}

/** Un servidor que acepta y cierra: ocupa un puerto para sacar uno libre después. */
function fakePg(port = 0): Promise<Server> {
  const srv = createServer((sock) => sock.destroy());
  return new Promise((resolve) => srv.listen(port, "127.0.0.1", () => resolve(srv)));
}
const portOf = (s: Server) => (s.address() as { port: number }).port;
const close = (s: Server) => new Promise<void>((r) => s.close(() => r()));

/** Un puerto en el que no escucha nadie (se abre y se cierra). */
async function closedPort(): Promise<number> {
  const s = await fakePg();
  const p = portOf(s);
  await close(s);
  return p;
}

function run(cwd: string, port: number, args: string[] = [], env: Record<string, string> = {}) {
  const childEnv: NodeJS.ProcessEnv = { ...process.env, DATABASE_URL: `postgresql://pizarro:secreto@127.0.0.1:${port}/pizarro`, ...env };
  for (const k of Object.keys(childEnv)) if (k.startsWith("RAILWAY_") && !(k in env)) delete childEnv[k];
  const child: ChildProcessByStdio<null, Readable, Readable> = spawn(process.execPath, [SCRIPT.pathname, ...args], {
    cwd,
    env: childEnv,
    stdio: ["ignore", "pipe", "pipe"],
  });
  let stdout = "";
  let stderr = "";
  child.stdout.on("data", (c: Buffer) => {
    stdout += c.toString();
  });
  child.stderr.on("data", (c: Buffer) => {
    stderr += c.toString();
  });
  const t0 = Date.now();
  return new Promise<{ status: number | null; stdout: string; stderr: string; ms: number }>((resolve) =>
    child.on("close", (status: number | null) => resolve({ status, stdout, stderr, ms: Date.now() - t0 })),
  );
}

test("migrate.mjs: la ayuda de P3009 da la sentencia SQL y cómo ejecutarla en Docker Compose o en Railway, sin la CLI de Prisma", () => {
  const nombre = "20261126100000_quitar_indice";
  const sql = `UPDATE "_prisma_migrations" SET rolled_back_at = now() WHERE migration_name = '${nombre}' AND finished_at IS NULL;`;
  assert.equal(m.rolledBackSql(nombre), sql);
  const docker = m.p3009Help([nombre], {}).join("\n");
  assert.match(docker, /P3009/);
  assert.ok(docker.includes(sql));
  assert.match(docker, /docker compose exec postgres sh -c 'psql -U "\$\{APP_DB_USER:-pizarro\}" pizarro'/);
  assert.match(docker, /docker compose up -d/);
  assert.match(docker, /docs\/INSTALL\.md, sección 8/);
  assert.doesNotMatch(docker, /railway/i);
  const railway = m.p3009Help([nombre], { RAILWAY_ENVIRONMENT: "production" }).join("\n");
  assert.ok(railway.includes(sql));
  assert.match(railway, /Data → Query/);
  assert.match(railway, /railway connect/);
  assert.doesNotMatch(railway, /docker compose/);
  // Ninguna ayuda manda ya a la CLI de Prisma (la imagen no la lleva).
  assert.doesNotMatch(docker + railway, /prisma migrate|node_modules\/\.bin\/prisma|\/app\/migrator/);
  // Sin nombre (salida inesperada) se explica igual, con un hueco para el nombre.
  assert.match(m.p3009Help([], {}).join("\n"), /migration_name = '<nombre de la migración>'/);
});

test("migrate.mjs: espera ante errores pasajeros, no ante una contraseña mala; el log no lleva credenciales", () => {
  for (const code of ["ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN", "57P03"]) assert.equal(m.transientDbError({ code }), true, code);
  assert.equal(m.transientDbError(new Error("Connection terminated due to connection timeout")), true);
  assert.equal(m.transientDbError({ code: "28P01", message: "password authentication failed" }), false);
  assert.equal(m.dbTarget("postgresql://u:secreto@postgres:5432/pizarro"), "postgres:5432, base pizarro");
});

test("migrate.mjs: el nombre de la base se saca de DATABASE_URL y CREATE DATABASE lo lleva entre comillas dobles escapadas", () => {
  assert.equal(m.dbName("postgresql://u:p@h:5432/pizarro"), "pizarro");
  assert.equal(m.dbName("postgresql://u:p@h:5432/mi%20base?sslmode=require"), "mi base");
  assert.equal(m.dbName("postgresql://u:p@h:5432/"), "");
  assert.equal(m.dbName("no es una url"), "");
  assert.equal(m.createDatabaseSql("pizarro"), 'CREATE DATABASE "pizarro"');
  assert.equal(m.createDatabaseSql('raro"; DROP DATABASE x; --'), 'CREATE DATABASE "raro""; DROP DATABASE x; --"');
});

test("migrate.mjs: DATABASE_URL entre comillas, con espacios o que no es de PostgreSQL: lo dice al momento, sin esperar a la base", async () => {
  const dir = workdir("mal-copiada");
  const good = "postgresql://u:secreto@127.0.0.1:1/pizarro";
  for (const [url, why] of [[`"${good}"`, /va entre comillas/], [` ${good}`, /lleva espacios/], ["mysql://u:secreto@127.0.0.1/x", /no es una dirección de PostgreSQL/], ["", /no es una dirección de PostgreSQL/]] as const) {
    const r = await run(dir, 1, [], { DATABASE_URL: url });
    assert.equal(r.status, 1, r.stdout + r.stderr);
    assert.match(r.stderr, why);
    assert.doesNotMatch(r.stdout + r.stderr, /secreto|schema=|no responde/);
  }
  assert.equal(m.databaseUrlProblem(good), null);
  assert.equal(m.databaseUrlProblem("postgres://u:p%40x@h/db?sslmode=require"), null);
  assert.match(m.dbErrorReason({ code: "SELF_SIGNED_CERT_IN_CHAIN", message: "self-signed certificate in certificate chain" }), /sslmode=no-verify/);
});

test("migrate.mjs: con ?schema= distinto de public sale con un error claro, sin tocar la base", async () => {
  const dir = workdir("schema");
  for (const url of ["postgresql://u:secreto@127.0.0.1:1/pizarro?schema=otro", "postgresql://u:secreto@127.0.0.1:1/pizarro?sslmode=disable&schema=app"]) {
    const r = await run(dir, 1, [], { DATABASE_URL: url });
    assert.equal(r.status, 1, r.stdout + r.stderr);
    assert.match(r.stderr, /DATABASE_URL lleva \?schema=(otro|app), y Pizarro solo funciona con el esquema public/);
    assert.match(r.stderr, /Quita «\?schema=…»/);
    assert.doesNotMatch(r.stdout + r.stderr, /secreto|no responde/);
  }
  assert.match(m.schemaHelp("postgresql://u:p@h/db?schema=otro").join("\n"), /\?schema=otro/);
});

test("migrate.mjs: con la base caída reintenta y se rinde al tope con un mensaje en español", async () => {
  const dir = workdir("caida");
  const r = await run(dir, await closedPort(), ["--wait", "4"]);
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.ok(r.ms >= 3500, `esperó ${r.ms} ms`);
  assert.match(r.stdout, /PostgreSQL aún no responde \(127\.0\.0\.1:\d+, base pizarro\): rechaza la conexión/);
  assert.match(r.stderr, /ERROR: No se puede conectar con PostgreSQL \(127\.0\.0\.1:\d+, base pizarro\) tras 4 s/);
  assert.match(r.stderr, /docker compose logs --tail 50 postgres/);
  assert.doesNotMatch(r.stdout + r.stderr, /secreto/);
  const rw = await run(dir, await closedPort(), ["--wait", "1"], { RAILWAY_PROJECT_ID: "x" });
  assert.match(rw.stderr, /\$\{\{Postgres\.DATABASE_URL\}\}/);
});

test("migrate.mjs: solo se reintenta sola una migración en una transacción, posterior a la v1.62.0 y por primera vez", () => {
  const nueva = "20270101000000_nueva";
  const tx = "-- Qué hace\nBEGIN;\nALTER TABLE \"Task\" ADD COLUMN \"x\" TEXT;\nCOMMIT;\n";
  const sql = (text: string | null) => () => text;
  const failed = [{ migration_name: nueva, rolled_back_at: null }];
  assert.deepEqual(m.autoResolvePlan([nueva], sql(tx), failed), { ok: true });
  // Ya se volvió a aplicar una vez (fila revertida) y ha vuelto a fallar: no se repite en cada arranque.
  assert.match(m.autoResolvePlan([nueva], sql(tx), [{ migration_name: nueva, rolled_back_at: new Date() }, ...failed]).reason!, /ya se volvió a aplicar una vez/);
  // Antiguas (hasta 20261126100000, sin transacción) o sin BEGIN;/COMMIT;: pudo quedar a medias.
  assert.match(m.autoResolvePlan(["20261126100000_quitar_indice"], sql(tx), failed).reason!, /antiguas/);
  assert.match(m.autoResolvePlan([nueva], sql("ALTER TABLE \"Task\" ADD COLUMN \"x\" TEXT;\n"), failed).reason!, /no empieza por «BEGIN;»/);
  assert.match(m.autoResolvePlan([nueva], sql(null), failed).reason!, /no se encuentra/);
  // Varias: todas deben cumplirlo. Sin nombre o sin poder leer la base, no.
  assert.equal(m.autoResolvePlan([nueva, "20261120000000_vieja"], sql(tx), failed).ok, false);
  assert.equal(m.autoResolvePlan([], sql(tx), failed).ok, false);
  assert.match(m.autoResolvePlan([nueva], sql(tx), null).reason!, /estado/);
});

test("migrate.mjs: no aplica nada solo si todas las migraciones de la carpeta están aplicadas, terminadas y con el mismo checksum", () => {
  const local = [{ name: "20260101000000_init", checksum: "a".repeat(64) }, { name: "20270101000000_nueva", checksum: "b".repeat(64) }];
  const t = new Date();
  const row = (name: string, checksum: string, finished: Date | null = t, rolledBack: Date | null = null) => ({ migration_name: name, checksum, finished_at: finished, rolled_back_at: rolledBack });
  const applied = [row("20260101000000_init", "a".repeat(64)), row("20270101000000_nueva", "b".repeat(64))];
  assert.deepEqual(m.migrationsUpToDate(local, applied), { ok: true, count: 2 });
  // Una revertida y vuelta a aplicar (el reintento de P3009) cuenta como aplicada; las de una versión posterior no estorban.
  assert.deepEqual(m.migrationsUpToDate(local, [row("20270101000000_nueva", "b".repeat(64), null, t), ...applied, row("20280101000000_futura", "c".repeat(64))]), { ok: true, count: 2 });
  // Pendientes (también la base recién creada, sin filas).
  assert.deepEqual(m.migrationsUpToDate(local, applied.slice(0, 1)), { ok: false, reason: "1 pendiente: 20270101000000_nueva" });
  assert.deepEqual(m.migrationsUpToDate(local, []), { ok: false, reason: "2 pendientes, desde 20260101000000_init" });
  // Solo revertida (sin volver a aplicarla): pendiente.
  assert.equal(m.migrationsUpToDate(local, [applied[0]!, row("20270101000000_nueva", "b".repeat(64), null, t)]).ok, false);
  // A medias o fallida (la de P3009), aunque sea de una migración que no está en la carpeta.
  assert.deepEqual(m.migrationsUpToDate(local, [...applied, row("20280101000000_futura", "c".repeat(64), null)]), { ok: false, reason: "20280101000000_futura quedó a medias o falló" });
  assert.equal(m.migrationsUpToDate(local, [applied[0]!, row("20270101000000_nueva", "b".repeat(64), null)]).ok, false);
  // Otro checksum (alguien editó una migración publicada): que lo vea el migrador (avisa en el log).
  assert.deepEqual(m.migrationsUpToDate(local, [applied[0]!, row("20270101000000_nueva", "d".repeat(64))]), { ok: false, reason: "el checksum de 20270101000000_nueva no coincide con el aplicado" });
  // Sin poder leer la carpeta o la base, o sin migraciones: se aplica el migrador, sin más explicación.
  assert.deepEqual(m.migrationsUpToDate(null, applied), { ok: false, reason: null });
  assert.deepEqual(m.migrationsUpToDate([], applied), { ok: false, reason: null });
  assert.deepEqual(m.migrationsUpToDate(local, null), { ok: false, reason: null });
});

test("start.sh usa migrate.mjs y el Dockerfile lo copia a la imagen", () => {
  const sh = readFileSync("scripts/start.sh", "utf8");
  assert.match(sh, /if ! run_step node scripts\/migrate\.mjs; then/);
  // Si fallan las tareas de arranque, la misma pausa antes de salir (no reiniciar en bucle rápido), salvo si se pidió
  // apagar (ronda 73: el paso en curso termina y se sale con 143, sin cortar una migración a medias).
  assert.match(sh, /if ! run_step node dist\/boot\.mjs; then\n\s+stop_if_asked\n\s+sleep 20\n\s+exit 1\n\s*fi/);
  assert.match(sh, /trap '[^']*' TERM INT/);
  assert.match(sh, /trap - TERM INT\n/);
  assert.doesNotMatch(sh, /prisma migrate deploy\)/);
  assert.match(readFileSync("Dockerfile", "utf8"), /^COPY scripts\/start\.sh scripts\/migrate\.mjs \.\/scripts\/$/m);
  // Sin la CLI de Prisma (v1.81): migrate.mjs no la lanza ni la nombra como camino, y no queda PIZARRO_MIGRATOR.
  const migrate = readFileSync("scripts/migrate.mjs", "utf8");
  assert.doesNotMatch(migrate, /child_process|runPrisma|PIZARRO_MIGRATOR|\.bin\/prisma/);
});
