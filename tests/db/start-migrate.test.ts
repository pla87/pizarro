// Arranque del contenedor, paso de migraciones (scripts/migrate.mjs, el migrador propio con pg) con PostgreSQL de verdad:
// mismo resultado en _prisma_migrations que `prisma migrate deploy` (la CLI está en devDependencies y sirve de referencia
// en estas pruebas, no en la imagen), intercambiables, el mismo candado y el mismo tratamiento de P3009: una migración
// fallida que va entera entre BEGIN; y COMMIT; se marca como revertida y se vuelve a aplicar una sola vez; una antigua
// (sin transacción) no. Con la base al día (todas aplicadas, mismo checksum) no se toma el candado. Y una base que no
// existe se crea. Cada caso en una base propia (pizarro_test_<base de las pruebas>_<n>), que se borra al terminar, con
// una carpeta de migraciones de prueba en migrator/prisma/migrations, como la imagen.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, cpSync, readdirSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { after, test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import pg from "pg";

const base = process.env.DATABASE_URL ?? "";
const baseName = new URL(base).pathname.slice(1);
if (!/^pizarro_test_[0-9a-f]+$/.test(baseName)) throw new Error("Solo con `npm run test:db` (base pizarro_test_*).");
const withDb = (name: string) => {
  const u = new URL(base);
  u.pathname = `/${name}`;
  return u.toString();
};

async function admin(sql: string, url = withDb("postgres")): Promise<pg.QueryResult> {
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  try {
    return await c.query(sql);
  } finally {
    await c.end();
  }
}

const root = mkdtempSync(join(tmpdir(), "pz-migrate-db-"));
const created: string[] = [];
after(async () => {
  rmSync(root, { recursive: true, force: true });
  for (const name of created) await admin(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`).catch(() => {});
});

/** Base nueva y carpeta de trabajo con migrator/ (node_modules del proyecto, prisma.config.ts y las migraciones dadas). */
async function setup(name: string, migrations: Record<string, string>): Promise<{ dir: string; url: string }> {
  const dbName = `${baseName}_${name}`;
  await admin(`CREATE DATABASE "${dbName}"`);
  created.push(dbName);
  const dir = join(root, name);
  const migrator = join(dir, "migrator");
  mkdirSync(join(migrator, "prisma", "migrations"), { recursive: true });
  symlinkSync(resolve("node_modules"), join(migrator, "node_modules"));
  copyFileSync("prisma.config.ts", join(migrator, "prisma.config.ts"));
  writeFileSync(join(migrator, "prisma", "schema.prisma"), 'datasource db {\n  provider = "postgresql"\n}\n');
  writeFileSync(join(migrator, "prisma", "migrations", "migration_lock.toml"), 'provider = "postgresql"\n');
  for (const [m, sql] of Object.entries(migrations)) {
    mkdirSync(join(migrator, "prisma", "migrations", m));
    writeFileSync(join(migrator, "prisma", "migrations", m, "migration.sql"), sql);
  }
  return { dir, url: withDb(dbName) };
}

type Run = { status: number | null; stdout: string; stderr: string };
/** Arranca scripts/migrate.mjs en la carpeta `dir` (con migrator/ dentro) contra la base `url`. */
function start(dir: string, url: string, extraEnv: Record<string, string> = {}): Promise<Run> {
  const env: NodeJS.ProcessEnv = { ...process.env, DATABASE_URL: url, ...extraEnv };
  for (const k of Object.keys(env)) if (k.startsWith("RAILWAY_")) delete env[k];
  const child = spawn(process.execPath, [resolve("scripts/migrate.mjs"), "--wait", "5"], { cwd: dir, env, stdio: ["ignore", "pipe", "pipe"] });
  let stdout = "";
  let stderr = "";
  child.stdout.on("data", (c: Buffer) => (stdout += c.toString()));
  child.stderr.on("data", (c: Buffer) => (stderr += c.toString()));
  return new Promise((r) => child.on("close", (status) => r({ status, stdout, stderr })));
}

const rowsOf = async (url: string, name: string) =>
  (await admin(`SELECT finished_at, rolled_back_at FROM _prisma_migrations WHERE migration_name = '${name}' ORDER BY started_at`, url)).rows as { finished_at: Date | null; rolled_back_at: Date | null }[];
const tableExists = async (url: string, table: string) => (await admin(`SELECT to_regclass('public."${table}"') AS t`, url)).rows[0].t !== null;

const INIT = { "20260101000000_init": 'CREATE TABLE "Permiso" (id int);\n' };
/** Falla mientras "Permiso" esté vacía (división por cero): un fallo pasajero que se arregla insertando una fila. */
const UNTIL_ROW = '-- Prueba\nBEGIN;\nCREATE TABLE "Nueva" (id int);\nSELECT 1 / (SELECT count(*) FROM "Permiso");\nCOMMIT;\n';

test("migrate.mjs: con todas las migraciones aplicadas y el mismo checksum no toma el candado ni ejecuta nada; si falta una o cambia el fichero, sí", async () => {
  const nueva = "20270101000000_nueva";
  const sqls = { ...INIT, [nueva]: 'BEGIN;\nCREATE TABLE "Nueva" (id int);\nCOMMIT;\n' };
  const { dir, url } = await setup("aldia", sqls);
  const migrations = join(dir, "migrator", "prisma", "migrations");
  // Primer arranque: base vacía, sin _prisma_migrations.
  const first = await start(dir, url);
  assert.equal(first.status, 0, first.stdout + first.stderr);
  assert.match(first.stdout, /Aplicando migraciones \(2 pendientes, desde 20260101000000_init\)\.\.\./);
  // El sha256 del fichero tal cual es el checksum que guarda Prisma.
  const { rows } = await admin("SELECT migration_name, checksum FROM _prisma_migrations ORDER BY migration_name", url);
  assert.deepEqual(rows, Object.entries(sqls).map(([n, sql]) => ({ migration_name: n, checksum: createHash("sha256").update(sql).digest("hex") })));
  // Segundo: al día, sin aplicar nada.
  const second = await start(dir, url);
  assert.equal(second.status, 0, second.stdout + second.stderr);
  assert.match(second.stdout, /^\[start\] Base de datos al día: 2 migraciones aplicadas \(comprobación: [\d,]+ s(; espera a PostgreSQL: [\d,]+ s)?\)\.$/m);
  assert.doesNotMatch(second.stdout + second.stderr, /Aplicando migraciones/);
  // Migración nueva (versión siguiente): la aplica.
  const otra = "20270201000000_otra";
  mkdirSync(join(migrations, otra));
  writeFileSync(join(migrations, otra, "migration.sql"), 'BEGIN;\nCREATE TABLE "Otra" (id int);\nCOMMIT;\n');
  const third = await start(dir, url);
  assert.equal(third.status, 0, third.stdout + third.stderr);
  assert.match(third.stdout, /Aplicando migraciones \(1 pendiente: 20270201000000_otra\)\.\.\./);
  assert.equal(await tableExists(url, "Otra"), true);
  assert.match((await start(dir, url)).stdout, /Base de datos al día: 3 migraciones/);
  // Un fichero ya aplicado que cambia (otro checksum): se pasa por el migrador, que avisa y lo deja como está.
  writeFileSync(join(migrations, otra, "migration.sql"), 'BEGIN;\nCREATE TABLE "Otra" (id int);\nCOMMIT;\n-- comentario\n');
  const fourth = await start(dir, url);
  assert.equal(fourth.status, 0, fourth.stdout + fourth.stderr);
  assert.match(fourth.stdout, /Aplicando migraciones \(el checksum de 20270201000000_otra no coincide con el aplicado\)\.\.\./);
  assert.match(fourth.stdout, /AVISO: el fichero de la migración 20270201000000_otra ha cambiado/);
  assert.match(fourth.stdout, /Base de datos al día \(migraciones: [\d,]+ s, 0 aplicadas\)/);
});

// --- Migrador propio ------------------------------------------------------------------------------------

const NATIVE = {};
const realNames = () => readdirSync("prisma/migrations", { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
/** Las migraciones de verdad del proyecto (las `count` primeras, por orden, o todas) en una carpeta de migrator/. */
async function setupReal(name: string, count?: number): Promise<{ dir: string; url: string; migrations: string }> {
  const r = await setup(name, {});
  const migrations = join(r.dir, "migrator", "prisma", "migrations");
  for (const n of realNames().slice(0, count)) cpSync(join("prisma", "migrations", n), join(migrations, n), { recursive: true });
  return { ...r, migrations };
}
/** `prisma migrate deploy` a pelo, en la carpeta migrator/ de `dir`. */
function prismaDeploy(dir: string, url: string): Promise<Run> {
  const child = spawn(resolve("node_modules/.bin/prisma"), ["migrate", "deploy"], {
    cwd: join(dir, "migrator"),
    env: { ...process.env, DATABASE_URL: url, PRISMA_HIDE_UPDATE_MESSAGE: "1" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let stdout = "";
  let stderr = "";
  child.stdout.on("data", (c: Buffer) => (stdout += c.toString()));
  child.stderr.on("data", (c: Buffer) => (stderr += c.toString()));
  return new Promise((r) => child.on("close", (status) => r({ status, stdout, stderr })));
}
const dump = async (url: string) =>
  (await admin("SELECT migration_name, checksum, logs, rolled_back_at, applied_steps_count, finished_at IS NOT NULL AS done, id ~ '^[0-9a-f-]{36}$' AS uuid FROM _prisma_migrations ORDER BY migration_name", url)).rows;
const tableDef = async (url: string, table: string) =>
  (await admin(`SELECT column_name, data_type, character_maximum_length, is_nullable, column_default FROM information_schema.columns WHERE table_name = '${table}' AND table_schema = 'public' ORDER BY ordinal_position`, url)).rows;
const indexDef = async (url: string) => (await admin("SELECT indexdef FROM pg_indexes WHERE tablename = '_prisma_migrations' ORDER BY indexname", url)).rows;
const publicShape = async (url: string) => (await admin("SELECT table_name, column_name, data_type, is_nullable FROM information_schema.columns WHERE table_schema = 'public' ORDER BY 1, ordinal_position", url)).rows;
const NUEVA = 'BEGIN;\nCREATE TABLE "Nueva" (id int);\nCOMMIT;\n';

test("migrador propio: base vacía → todas aplicadas y _prisma_migrations idéntica a la de `prisma migrate deploy`", async () => {
  const a = await setupReal("nat_a");
  const b = await setupReal("nat_b");
  const mine = await start(a.dir, a.url, NATIVE);
  assert.equal(mine.status, 0, mine.stdout + mine.stderr);
  assert.doesNotMatch(mine.stdout + mine.stderr, /Loaded Prisma config/);
  assert.match(mine.stdout, /Base de datos al día \(migraciones: [\d,]+ s, \d+ aplicadas/);
  const theirs = await prismaDeploy(b.dir, b.url);
  assert.equal(theirs.status, 0, theirs.stdout + theirs.stderr);
  const rowsA = await dump(a.url);
  assert.ok(rowsA.length > 50);
  assert.deepEqual(rowsA, await dump(b.url));
  assert.ok(rowsA.every((r) => r.done && r.uuid && r.applied_steps_count === 1 && r.logs === null && r.rolled_back_at === null));
  assert.deepEqual(await tableDef(a.url, "_prisma_migrations"), await tableDef(b.url, "_prisma_migrations"));
  assert.deepEqual(await indexDef(a.url), await indexDef(b.url));
  // El esquema que dejan es el mismo (las antiguas, sin BEGIN/COMMIT, van en una transacción implícita y no cambia nada).
  assert.deepEqual(await publicShape(a.url), await publicShape(b.url));
  // Y la CLI, después del migrador propio, no encuentra nada pendiente ni protesta; y el nuestro, tras la CLI, tampoco.
  const after = await prismaDeploy(a.dir, a.url);
  assert.equal(after.status, 0, after.stdout + after.stderr);
  assert.match(after.stdout, /No pending migrations to apply/);
  assert.doesNotMatch(after.stdout + after.stderr, /drift|failed|P30\d\d/i);
  const again = await start(b.dir, b.url, NATIVE);
  assert.match(again.stdout, /Base de datos al día: \d+ migraciones aplicadas/);
});

test("migrador propio: a medio migrar (con la CLI) aplica solo las pendientes y deja intactas las filas anteriores", async () => {
  const { dir, url, migrations } = await setupReal("nat_half", 40);
  assert.equal((await prismaDeploy(dir, url)).status, 0);
  const sel = "SELECT id, checksum, started_at, finished_at FROM _prisma_migrations ORDER BY migration_name";
  const before = (await admin(sel, url)).rows;
  assert.equal(before.length, 40);
  const names = realNames();
  for (const n of names.slice(40)) cpSync(join("prisma", "migrations", n), join(migrations, n), { recursive: true });
  const run = await start(dir, url, NATIVE);
  assert.equal(run.status, 0, run.stdout + run.stderr);
  assert.ok(run.stdout.includes(`Aplicando migraciones (${names.length - 40} pendientes, desde ${names[40]})`), run.stdout);
  assert.deepEqual([...run.stdout.matchAll(/Migración (\S+) aplicada/g)].map((m) => m[1]), names.slice(40));
  const all = (await admin(sel, url)).rows;
  assert.equal(all.length, names.length);
  assert.deepEqual(all.slice(0, 40), before);
  assert.match((await prismaDeploy(dir, url)).stdout, /No pending migrations to apply/);
});

test("migrador propio: otro checksum o migraciones que no están en la carpeta solo avisan, como Prisma", async () => {
  const { dir, url } = await setup("nat_warn", { ...INIT, "20270101000000_nueva": NUEVA });
  const migrations = join(dir, "migrator", "prisma", "migrations");
  assert.equal((await start(dir, url, NATIVE)).status, 0);
  writeFileSync(join(migrations, "20270101000000_nueva", "migration.sql"), `${NUEVA}-- otro\n`);
  await admin("INSERT INTO _prisma_migrations (id, checksum, migration_name, finished_at, applied_steps_count) VALUES ('x', 'abc', '20300101000000_futura', now(), 1)", url);
  const run = await start(dir, url, NATIVE);
  assert.equal(run.status, 0, run.stdout + run.stderr);
  assert.match(run.stdout, /AVISO: el fichero de la migración 20270101000000_nueva ha cambiado/);
  assert.match(run.stdout, /AVISO: la base tiene 1 migración que no está en esta versión \(20300101000000_futura\)/);
  assert.equal((await rowsOf(url, "20270101000000_nueva")).length, 1);
  const cli = await prismaDeploy(dir, url);
  assert.equal(cli.status, 0, cli.stdout + cli.stderr);
});

test("migrador propio: una migración que falla deja la fila sin terminar y el siguiente arranque la trata como P3009", async () => {
  const name = "20270101000000_nueva";
  const { dir, url } = await setup("nat_fail", { ...INIT, [name]: UNTIL_ROW });
  const first = await start(dir, url, NATIVE);
  assert.equal(first.status, 1, first.stdout + first.stderr);
  assert.match(first.stderr, /ERROR: la migración 20270101000000_nueva ha fallado: .*division by zero/);
  assert.equal(await tableExists(url, "Nueva"), false);
  const rows = (await admin(`SELECT finished_at, rolled_back_at, applied_steps_count, logs FROM _prisma_migrations WHERE migration_name = '${name}'`, url)).rows;
  assert.equal(rows.length, 1);
  assert.equal(rows[0].finished_at, null);
  assert.equal(rows[0].applied_steps_count, 0);
  assert.match(rows[0].logs, /division by zero/);
  // Prisma lo ve igual: P3009.
  const cli = await prismaDeploy(dir, url);
  assert.equal(cli.status, 1);
  assert.match(cli.stderr + cli.stdout, /P3009/);
  // Arranque siguiente, aún roto: se marca como revertida, se reintenta una vez y falla de nuevo, con la ayuda.
  const second = await start(dir, url, NATIVE);
  assert.equal(second.status, 1);
  assert.match(second.stdout, /Se marca como revertida y se vuelve a aplicar \(solo esta vez\)/);
  assert.match(second.stderr, /ha vuelto a fallar al reintentarla/);
  assert.match(second.stderr, /UPDATE "_prisma_migrations" SET rolled_back_at = now\(\) WHERE migration_name = '20270101000000_nueva' AND finished_at IS NULL;/);
  assert.doesNotMatch(second.stderr, /prisma migrate|\.bin\/prisma/);
  const third = await start(dir, url, NATIVE);
  assert.equal(third.status, 1);
  assert.match(third.stdout, /no se reintenta sola: 20270101000000_nueva ya se volvió a aplicar una vez y falló de nuevo/);
  assert.match(third.stderr, /falló a medias \(P3009\): 20270101000000_nueva/);
  assert.equal((await rowsOf(url, name)).filter((r) => r.rolled_back_at).length, 1);
});

test("migrador propio: arreglada la causa, el arranque siguiente reintenta sola la migración transaccional; la antigua no", async () => {
  const name = "20270101000000_nueva";
  const { dir, url } = await setup("nat_retry", { ...INIT, [name]: UNTIL_ROW });
  assert.equal((await start(dir, url, NATIVE)).status, 1);
  await admin('INSERT INTO "Permiso" VALUES (1)', url);
  const second = await start(dir, url, NATIVE);
  assert.equal(second.status, 0, second.stdout + second.stderr);
  assert.match(second.stdout, /se ha aplicado bien al reintentarla/);
  assert.match(second.stdout, /Base de datos al día \(migraciones: [\d,]+ s, 1 aplicadas; con un reintento\)/);
  const rows = await rowsOf(url, name);
  assert.equal(rows.length, 2);
  assert.ok(rows[0]!.rolled_back_at && !rows[0]!.finished_at);
  assert.ok(rows[1]!.finished_at && !rows[1]!.rolled_back_at);
  assert.match((await prismaDeploy(dir, url)).stdout, /No pending migrations to apply/);
  // Antigua (sin transacción): P3009 sin reintento.
  const old = "20261120000000_vieja";
  const o = await setup("nat_old", { ...INIT, [old]: 'CREATE TABLE "Vieja" (id int);\nSELECT 1 / (SELECT count(*) FROM "Permiso");\n' });
  assert.equal((await start(o.dir, o.url, NATIVE)).status, 1);
  const again = await start(o.dir, o.url, NATIVE);
  assert.equal(again.status, 1);
  assert.match(again.stdout, /no se reintenta sola: 20261120000000_vieja es de las antiguas/);
  assert.match(again.stderr, /falló a medias \(P3009\): 20261120000000_vieja/);
});

test("migrador propio: si el proceso muere a mitad y PostgreSQL termina la migración sin él, el arranque siguiente la da por aplicada", async () => {
  // Contenedor matado (memoria, plazo de parada agotado): PostgreSQL no se entera hasta acabar la consulta en curso y la confirma.
  const name = "20270101000000_nueva";
  const old = "20261120000000_vieja";
  const { dir, url } = await setup("nat_kill", { ...INIT, [name]: '-- Prueba\nBEGIN;\nCREATE TABLE "Nueva" (id int);\nSELECT pg_sleep(1.5);\nCOMMIT;\n-- fin' });
  const o = await setup("nat_kill_old", { ...INIT, [old]: 'CREATE TABLE "Vieja" (id int);\nSELECT pg_sleep(1.5) -- sin punto y coma\n' });
  for (const [d, u, n, table] of [[dir, url, name, "Nueva"], [o.dir, o.url, old, "Vieja"]] as const) {
    const env: NodeJS.ProcessEnv = { ...process.env, DATABASE_URL: u };
    const child = spawn(process.execPath, [resolve("scripts/migrate.mjs"), "--wait", "5"], { cwd: d, env, stdio: "ignore" });
    const db = new URL(u).pathname.slice(1);
    const running = async () => (await admin(`SELECT 1 FROM pg_stat_activity WHERE datname = '${db}' AND state = 'active' AND query LIKE '%pg_sleep(1.5)%' AND pid <> pg_backend_pid()`)).rowCount;
    for (let i = 0; i < 200 && !(await running()); i++) await sleep(25);
    assert.ok(await running(), "la migración está en marcha");
    child.kill("SIGKILL");
    // Arranque inmediato: espera al candado de la conexión huérfana y no repite nada.
    const next = await start(d, u);
    assert.equal(next.status, 0, next.stdout + next.stderr);
    assert.equal(await tableExists(u, table), true);
    const rows = (await admin(`SELECT finished_at, rolled_back_at, applied_steps_count FROM _prisma_migrations WHERE migration_name = '${n}'`, u)).rows;
    assert.equal(rows.length, 1);
    assert.ok(rows[0].finished_at && !rows[0].rolled_back_at);
    assert.equal(rows[0].applied_steps_count, 1);
  }
});

test("migrador propio: un fallo pasajero (disco lleno) se reintenta en cada arranque hasta que se arregla; uno de verdad, una vez", async () => {
  // Docker reinicia la app cada pocos segundos: con el disco aún lleno se gastaba el único reintento y, al liberar espacio, la app
  // seguía sin arrancar. RAISE con el SQLSTATE 53100 hace de disco lleno mientras "Permiso" esté vacía.
  const full = "DO $$ BEGIN IF (SELECT count(*) FROM \"Permiso\") = 0 THEN RAISE EXCEPTION 'could not extend file: No space left on device' USING ERRCODE = '53100'; END IF; END $$;";
  const cases = { "20270101000000_nueva": `BEGIN;\nCREATE TABLE "T" (id int);\n${full}\nCOMMIT;\n`, "20261120000000_vieja": `CREATE TABLE "T" (id int);\n${full}\n` };
  for (const [i, [name, sql]] of Object.entries(cases).entries()) {
    const { dir, url } = await setup(`nat_full_${i}`, { ...INIT, [name]: sql });
    for (let n = 0; n < 4; n++) {
      const r = await start(dir, url, NATIVE);
      assert.equal(r.status, 1, r.stdout + r.stderr);
      assert.match(r.stderr, /sin espacio en el disco/);
      assert.match(r.stderr, /se volverá a intentar sola/);
      assert.doesNotMatch(r.stderr, /P3009/);
      assert.equal(await tableExists(url, "T"), false);
    }
    // Los intentos no llenan la tabla: como mucho, el último revertido y el pendiente.
    assert.ok((await rowsOf(url, name)).length <= 2);
    await admin('INSERT INTO "Permiso" VALUES (1)', url);
    const ok = await start(dir, url, NATIVE);
    assert.equal(ok.status, 0, ok.stdout + ok.stderr);
    assert.equal(await tableExists(url, "T"), true);
  }
});

test("migrador propio: comparte el candado de Prisma (pg_advisory_lock 72707369): espera a quien lo tiene y luego no repite nada", async () => {
  const { dir, url } = await setup("nat_lock", { ...INIT, "20270101000000_nueva": NUEVA });
  const holder = new pg.Client({ connectionString: url });
  await holder.connect();
  await holder.query("SELECT pg_advisory_lock(72707369)");
  let out = "";
  let released = false;
  try {
    const env: NodeJS.ProcessEnv = { ...process.env, DATABASE_URL: url };
    const child = spawn(process.execPath, [resolve("scripts/migrate.mjs"), "--wait", "5"], { cwd: dir, env, stdio: ["ignore", "pipe", "pipe"] });
    child.stdout.on("data", (c: Buffer) => (out += c.toString()));
    child.stderr.on("data", (c: Buffer) => (out += c.toString()));
    const done = new Promise<number | null>((r) => child.on("close", r));
    await sleep(2500);
    assert.match(out, /Otra instancia está migrando/);
    assert.equal(await tableExists(url, "Permiso"), false);
    await holder.query("SELECT pg_advisory_unlock(72707369)");
    released = true;
    assert.equal(await done, 0, out);
    assert.match(out, /La otra instancia terminó/);
    assert.equal(await tableExists(url, "Nueva"), true);
    assert.equal((await rowsOf(url, "20260101000000_init")).length, 1);
  } finally {
    if (!released) await holder.query("SELECT pg_advisory_unlock(72707369)").catch(() => {});
    await holder.end();
  }
  // Dos arranques a la vez sobre la misma base: cada migración se aplica una sola vez.
  const two = await setup("nat_two", { ...INIT, "20270101000000_nueva": NUEVA });
  const [r1, r2] = await Promise.all([start(two.dir, two.url, NATIVE), start(two.dir, two.url, NATIVE)]);
  assert.equal(r1.status, 0, r1.stdout + r1.stderr);
  assert.equal(r2.status, 0, r2.stdout + r2.stderr);
  assert.equal((await rowsOf(two.url, "20270101000000_nueva")).length, 1);
});

test("la base de DATABASE_URL no existe: se crea (conectando a «postgres») y se migra; Prisma la reconoce", async () => {
  const dbName = `${baseName}_nueva_${process.pid}`;
  created.push(dbName);
  await admin(`DROP DATABASE IF EXISTS "${dbName}" WITH (FORCE)`);
  const { dir } = await setup("creada", { ...INIT, "20270101000000_nueva": NUEVA });
  const url = withDb(dbName);
  const run = await start(dir, url);
  assert.equal(run.status, 0, run.stdout + run.stderr);
  assert.match(run.stdout, new RegExp(`La base de datos «${dbName}» no existe en .*: se crea\\.`));
  assert.match(run.stdout, new RegExp(`Base de datos «${dbName}» creada\\.`));
  assert.match(run.stdout, /Base de datos al día \(migraciones: [\d,]+ s, 2 aplicadas/);
  assert.equal(await tableExists(url, "Nueva"), true);
  assert.equal((await admin(`SELECT 1 FROM pg_database WHERE datname = '${dbName}'`)).rowCount, 1);
  // Otro arranque: ya existe, no vuelve a crearla.
  const again = await start(dir, url);
  assert.equal(again.status, 0, again.stdout + again.stderr);
  assert.doesNotMatch(again.stdout, /se crea/);
  assert.match((await prismaDeploy(dir, url)).stdout, /No pending migrations to apply/);
});

test("el nombre de la base que no existe puede llevar comillas dobles y espacios: se crea con el nombre escapado", async () => {
  const dbName = `${baseName}_raro "x" ${process.pid}`;
  created.push(dbName.replaceAll('"', '""'));
  await admin(`DROP DATABASE IF EXISTS "${dbName.replaceAll('"', '""')}" WITH (FORCE)`);
  const { dir } = await setup("rara", { ...INIT });
  const u = new URL(base);
  u.pathname = `/${encodeURIComponent(dbName)}`;
  const run = await start(dir, u.toString());
  assert.equal(run.status, 0, run.stdout + run.stderr);
  assert.equal((await admin(`SELECT 1 FROM pg_database WHERE datname = '${dbName}'`)).rowCount, 1);
});

test("la base no existe y el rol no puede crearla: error claro con la sentencia a ejecutar, sin migrar", async () => {
  const role = `pz_sinperm_${process.pid}`;
  await admin(`DROP ROLE IF EXISTS ${role}`);
  await admin(`CREATE ROLE ${role} LOGIN PASSWORD 'sinperm' NOCREATEDB`);
  try {
    const { dir } = await setup("sinperm", { ...INIT });
    const u = new URL(withDb(`${baseName}_no_existe_${process.pid}`));
    u.username = role;
    u.password = "sinperm";
    const run = await start(dir, u.toString());
    assert.equal(run.status, 1, run.stdout + run.stderr);
    assert.match(run.stderr, /ERROR: la base de datos «.*» no existe y no se ha podido crear/);
    assert.match(run.stderr, /no tiene permiso para crear bases de datos \(CREATEDB\)/);
    assert.match(run.stderr, /CREATE DATABASE "pizarro_test_[0-9a-f]+_no_existe_\d+";/);
    assert.doesNotMatch(run.stdout + run.stderr, /:sinperm@/);
  } finally {
    await admin(`DROP ROLE IF EXISTS ${role}`);
  }
});

test("la base es de otra aplicación (ya tiene una tabla «User»): error claro, sin tocar nada", async () => {
  const { dir, url } = await setup("ajena", { ...INIT });
  await admin('CREATE TABLE "User" (id int)', url);
  const run = await start(dir, url);
  assert.equal(run.status, 1, run.stdout + run.stderr);
  assert.match(run.stderr, /ya tiene tablas de otra aplicación/);
  assert.equal(await tableExists(url, "_prisma_migrations"), false);
});

test("el usuario no puede crear tablas en public (PostgreSQL 15 o posterior): dice qué ejecutar", async () => {
  const role = `pz_sincreate_${process.pid}`;
  await admin(`DROP ROLE IF EXISTS ${role}`);
  await admin(`CREATE ROLE ${role} LOGIN PASSWORD 'sincreate' NOCREATEDB`);
  try {
    const { dir, url } = await setup("sincreate", { ...INIT });
    await admin("REVOKE CREATE ON SCHEMA public FROM PUBLIC", url);
    const u = new URL(url);
    u.username = role;
    u.password = "sincreate";
    const run = await start(dir, u.toString());
    assert.equal(run.status, 1, run.stdout + run.stderr);
    assert.match(run.stderr, /no puede crear tablas en esta base.*GRANT ALL ON SCHEMA public TO/);
  } finally {
    await admin(`DROP ROLE IF EXISTS ${role}`);
  }
});

test("DATABASE_URL con ?schema= distinto de public: error claro y no toca la base", async () => {
  const { dir, url } = await setup("esquema", { ...INIT });
  const run = await start(dir, `${url}?schema=otro`);
  assert.equal(run.status, 1, run.stdout + run.stderr);
  assert.match(run.stderr, /DATABASE_URL lleva \?schema=otro, y Pizarro solo funciona con el esquema public/);
  assert.equal(await tableExists(url, "Permiso"), false);
  // ?schema=public sí se admite.
  const ok = await start(dir, `${url}?schema=public`);
  assert.equal(ok.status, 0, ok.stdout + ok.stderr);
});

test("usuario o contraseña mal: error claro y sale (esperar no lo arregla)", async () => {
  const { dir, url } = await setup("clave", { ...INIT });
  const u = new URL(url);
  u.password = "otra-clave-mala";
  const run = await start(dir, u.toString());
  assert.equal(run.status, 1, run.stdout + run.stderr);
  assert.match(run.stderr, /responde pero no acepta el usuario o la contraseña de DATABASE_URL/);
  assert.doesNotMatch(run.stdout + run.stderr, /otra-clave-mala/);
});

test("la sentencia SQL de la ayuda de P3009 deja la migración como revertida y el siguiente arranque la aplica", async () => {
  const name = "20270101000000_nueva";
  const { dir, url } = await setup("sqlayuda", { ...INIT, [name]: UNTIL_ROW });
  // Falla; el segundo arranque la reintenta una vez y vuelve a fallar; el tercero ya no la reintenta.
  for (let i = 0; i < 3; i++) assert.equal((await start(dir, url)).status, 1);
  await admin('INSERT INTO "Permiso" VALUES (1)', url);
  // La instrucción de la ayuda, tal cual, sobre las filas sin terminar (la que quedó sin revertir).
  const { rolledBackSql } = (await import(pathToFileURL(resolve("scripts/migrate.mjs")).href)) as { rolledBackSql: (n: string) => string };
  await admin(rolledBackSql(name), url);
  assert.ok((await rowsOf(url, name)).every((r) => r.rolled_back_at));
  const run = await start(dir, url);
  assert.equal(run.status, 0, run.stdout + run.stderr);
  assert.equal(await tableExists(url, "Nueva"), true);
});
