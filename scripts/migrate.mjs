// Paso de migraciones del arranque del contenedor (scripts/start.sh): espera a que PostgreSQL responda y aplica las
// migraciones pendientes. Solo usa node:* y pg (que la salida standalone de Next ya trae en /app/node_modules).
// Se ejecuta desde /app: `node scripts/migrate.mjs`.
//
// MIGRADOR PROPIO (applyNative): aplica él mismo las migraciones de migrator/prisma/migrations con pg, sobre la misma
// tabla _prisma_migrations y con el mismo candado (el bloqueo consultivo 72707369) que `prisma migrate deploy`, de modo que
// una instalación puede alternar entre los dos. Es el camino por defecto. `PIZARRO_MIGRATOR=prisma` fuerza el camino
// antiguo (el Prisma CLI aislado de migrator/, etapa «migrator» del Dockerfile), que sigue en la imagen como red de
// seguridad. CONTRAER: en la versión siguiente se quitan la etapa «migrator» del Dockerfile, migrator-deps.mjs y el
// camino del Prisma CLI de este fichero (runPrisma, la ayuda de P3009 con `prisma migrate resolve` pasaría a SQL).
// También cae al Prisma CLI, con un aviso, si la base aún no existe (Prisma la crea), si no deja conectar o si DATABASE_URL
// lleva `?schema=` distinto de public (pg no lo aplica).
//
// Lo que Prisma hace y se reproduce (comprobado con `prisma migrate deploy` 7): crea _prisma_migrations si falta; ignora
// sin avisar las filas de migraciones que no están en la carpeta y un checksum distinto en una ya aplicada (aquí se avisa
// en el log, pero se sigue); ante una fila sin terminar ni revertir (P3009) no aplica nada; por cada pendiente, en orden de
// nombre de carpeta, inserta la fila (started_at), ejecuta el migration.sql y la termina (finished_at, applied_steps_count=1);
// si falla, la fila queda sin finished_at. Diferencia: el SQL va en un solo `query` (Prisma lo parte por sentencias), así
// que un fichero sin BEGIN/COMMIT (anterior a LAST_WITHOUT_TRANSACTION) se ejecuta en una transacción implícita.
//
// Antes, con la base aún arrancando o caída, `prisma migrate deploy` fallaba al segundo (P1001, en inglés) y el
// contenedor salía: Railway lo daba por «Crashed» tras 5 reinicios. Ahora se reintenta cada 3 s durante 3 min, con
// un mensaje claro en español al agotarlo. Si la base responde a la primera, no añade espera.
// Una migración que falló a medias deja P3009 en cada arranque: se reconoce y se explica qué hacer. Si es de las que van
// enteras entre BEGIN; y COMMIT; (las posteriores a LAST_WITHOUT_TRANSACTION), PostgreSQL ya deshizo lo que hizo: se
// marca como revertida y se vuelve a aplicar, una sola vez (ver autoResolvePlan).
//
// Las líneas informativas que Prisma escribe en stderr («Loaded Prisma config…», «Prisma schema loaded…») pasan a stdout:
// Railway pinta en rojo todo lo que llega por stderr y parecían errores.
//
// Si _prisma_migrations ya tiene aplicadas y terminadas todas las migraciones de migrator/prisma/migrations, con el mismo
// checksum (sha256 del migration.sql, el que guarda Prisma), no se lanza el Prisma CLI: arrancarlo para que diga «No
// pending migrations to apply» costaba de uno a varios segundos en cada despliegue (ver migrationsUpToDate). Ante cualquier
// duda (una pendiente, una a medias o fallida, otro checksum, la tabla sin crear, un error al leer) se lanza como siempre.
import { spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const RETRY_MS = 3000;
const ATTEMPT_TIMEOUT_MS = 5000;
const DEFAULT_WAIT_S = 180;
/** Cada cuánto se repite en el log que la base sigue sin responder. */
const LOG_EVERY_MS = 30_000;
const PRISMA = "./node_modules/.bin/prisma";
/** El candado que toma `prisma migrate deploy` (bloqueo consultivo 72707369; en src/lib/advisory-locks.ts, LOCK_PRISMA_MIGRATE): mismo número, para no chocar con él. */
export const PRISMA_MIGRATE_KEY = 72707369;
const MIGRATOR_WAIT_MS = 10 * 60_000;
const MIGRATOR_POLL_MS = 1000;
/**
 * Última migración publicada sin BEGIN;/COMMIT; (v1.62.0). Las posteriores van enteras en una transacción
 * (tests/migrations.test.ts lo exige): si fallan o se cortan, no dejan nada a medias.
 */
export const LAST_WITHOUT_TRANSACTION = "20261126100000";

const log = (msg) => console.log(`[start] ${msg}`);
const err = (msg) => console.error(`[start] ${msg}`);

/** Errores de conexión por los que merece la pena esperar: la base no está (aún) o está arrancando. */
const TRANSIENT = new Set([
  "ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN", "ETIMEDOUT", "ECONNRESET", "EHOSTUNREACH", "ENETUNREACH", "EPIPE", "ECONNABORTED",
  "57P01", "57P02", "57P03", "53300",
]);

/** ¿Es un error de los que se arreglan solos esperando (base arrancando, caída o aún sin nombre en la red)? */
export function transientDbError(e) {
  return TRANSIENT.has(e?.code) || /timeout|terminated/i.test(e?.message ?? "");
}

/** El motivo, en español y sin datos de acceso. */
export function dbErrorReason(e) {
  const code = e?.code;
  const raw = e?.message ?? String(e);
  if (/timeout/i.test(raw)) return `no ha respondido en ${ATTEMPT_TIMEOUT_MS / 1000} s`;
  if (code === "ECONNREFUSED") return "rechaza la conexión (¿está en marcha?)";
  if (code === "ENOTFOUND" || code === "EAI_AGAIN") return "no se encuentra el servidor (revisa el nombre en DATABASE_URL)";
  if (code === "57P03") return "está arrancando";
  if (code === "57P01" || code === "57P02") return "se está apagando o reiniciando";
  if (code === "53300") return "no admite más conexiones";
  if (code === "28P01" || code === "28000") return "no acepta el usuario o la contraseña de DATABASE_URL";
  return raw;
}

/** Servidor y base de DATABASE_URL para el log (sin usuario ni contraseña), como dbTarget de src/lib/db-pool.ts. */
export function dbTarget(url) {
  try {
    const u = new URL(url ?? "");
    return `${u.hostname}${u.port ? `:${u.port}` : ""}${u.pathname && u.pathname !== "/" ? `, base ${decodeURIComponent(u.pathname.slice(1))}` : ""}`;
  } catch {
    return "DATABASE_URL no válida";
  }
}

const duration = (s) => (s >= 60 && s % 60 === 0 ? `${s / 60} min` : `${s} s`);
const onRailway = (env) => Boolean(env.RAILWAY_ENVIRONMENT || env.RAILWAY_PROJECT_ID);

/** Nombres de las migraciones que `prisma migrate deploy` da por fallidas (P3009), sin repetir. */
export function failedMigrations(output) {
  if (!/\bP3009\b/.test(output)) return [];
  return [...new Set([...output.matchAll(/The `([^`]+)` migration started at [^\n]*? failed/g)].map((m) => m[1]))];
}

/** Las sentencias de verdad: sin líneas vacías ni comentarios de línea (`-- …`) al principio y al final. */
function sqlBody(sql) {
  const lines = sql.split(/\r?\n/).map((l) => l.trim());
  const meaningful = (l) => l !== "" && !l.startsWith("--");
  const first = lines.findIndex(meaningful);
  const last = lines.findLastIndex(meaningful);
  return first < 0 ? [] : lines.slice(first, last + 1);
}

/** Motivo por el que una migración no va entera en una transacción explícita, o null si va bien (tests/migrations.test.ts). */
export function transactionProblem(sql) {
  const b = sqlBody(sql);
  if (b.length === 0) return "está vacía";
  if (!/^BEGIN;$/i.test(b[0])) return `no empieza por «BEGIN;» (empieza por «${b[0]}»)`;
  if (!/^COMMIT;$/i.test(b.at(-1))) return `no termina en «COMMIT;» (termina en «${b.at(-1)}»)`;
  if (b.length < 3) return "no tiene nada entre BEGIN; y COMMIT;";
  // Nada en medio que cierre o abra otra transacción ni que no pueda ir dentro de una (CONCURRENTLY): si no, un reintento
  // repetiría lo ya confirmado. Lo que va entre $$ (cuerpos de funciones y bloques DO, con su BEGIN/END propios) no cuenta.
  // Sin cuerpos entre $$, textos entre comillas ni comentarios; después se mira cada sentencia entera (así «CASE … END;»
  // de un UPDATE no cuenta, y «COMMIT WORK;» o «END TRANSACTION;» sí).
  const outside = b.slice(1, -1).join("\n")
    .replace(/\$([A-Za-z_]*)\$[\s\S]*?\$\1\$/g, "''")
    .replace(/'(?:[^']|'')*'/g, "''")
    .replace(/"(?:[^"]|"")*"/g, '""')
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/--[^\n]*/g, "");
  const statements = outside.split(";").map((x) => x.trim().replace(/\s+/g, " "));
  const txControl = /^(?:(?:BEGIN|START TRANSACTION|COMMIT|END|ROLLBACK|ABORT)(?:\s+(?:WORK|TRANSACTION)\b.*)?|(?:SAVEPOINT|RELEASE|ROLLBACK TO|PREPARE TRANSACTION|COMMIT PREPARED)\b.*)$/i;
  const bad = statements.find((x) => txControl.test(x)) ?? statements.find((x) => /\bCONCURRENTLY\b/i.test(x))?.match(/\bCONCURRENTLY\b/i)?.[0];
  if (bad) return `tiene «${bad}» entre BEGIN; y COMMIT;`;
  return null;
}

/**
 * ¿Se pueden marcar como revertidas y volver a aplicar solas las migraciones fallidas (P3009)? Solo si todas van enteras
 * en una transacción (posteriores a LAST_WITHOUT_TRANSACTION y con BEGIN;/COMMIT;): falle una sentencia o se corte el
 * proceso, PostgreSQL deshace la transacción entera y la base queda como antes de empezarla. Y solo la primera vez: si ya
 * hay una fila de esa migración marcada como revertida (este mismo reintento en un arranque anterior, o alguien a mano),
 * ya se volvió a intentar y falló otra vez, así que se explica qué hacer en vez de repetirlo en cada arranque.
 *
 * `sqlOf(nombre)`: el migration.sql de la carpeta del migrador (null si no se puede leer). `rows`: las filas de
 * _prisma_migrations de esas migraciones (null si no se pudieron leer). Devuelve { ok: true } o { ok: false, reason }.
 */
export function autoResolvePlan(names, sqlOf, rows) {
  if (names.length === 0) return { ok: false, reason: "no se sabe qué migración es" };
  if (!rows) return { ok: false, reason: "no se pudo leer su estado en la base de datos" };
  for (const name of names) {
    if (!/^\d{14}_/.test(name) || name.slice(0, 14) <= LAST_WITHOUT_TRANSACTION) return { ok: false, reason: `${name} es de las antiguas, sin transacción, y pudo quedar a medias` };
    const sql = sqlOf(name);
    if (sql === null) return { ok: false, reason: `no se encuentra prisma/migrations/${name}/migration.sql` };
    const problem = transactionProblem(sql);
    if (problem) return { ok: false, reason: `${name}/migration.sql ${problem}` };
    if (rows.some((r) => r.migration_name === name && r.rolled_back_at)) return { ok: false, reason: `${name} ya se volvió a aplicar una vez y falló de nuevo` };
  }
  return { ok: true };
}

/** Qué hacer ante P3009, con el comando de Docker Compose o el de Railway. */
export function p3009Help(names, env = process.env) {
  const list = names.length ? names : ["<nombre de la migración>"];
  const lines = [
    `ERROR: una migración de la base de datos falló a medias (P3009): ${list.join(", ")}.`,
    "Prisma no aplicará ninguna otra hasta resolverlo, y la app no arranca. Qué hacer:",
    "  1. Busca más arriba, o en el log del arranque anterior, el error de esa migración y corrige la causa (p. ej. disco lleno).",
    "     Si Prisma solo dice «current transaction is aborted», el error de verdad está en el log de PostgreSQL (la sentencia que falló).",
    `  2. Mira qué hace: prisma/migrations/${list[0]}/migration.sql (en el repositorio).`,
    "     Si no llegó a cambiar nada, o deshaces a mano lo que hizo, márcala como revertida y arranca de nuevo: se volverá a aplicar.",
  ];
  const resolve = (n) => `./node_modules/.bin/prisma migrate resolve --rolled-back ${n}`;
  if (onRailway(env)) {
    lines.push("     Con la CLI de Railway, en el servicio de la app:  railway ssh");
    for (const n of list) lines.push(`     y dentro:  cd /app/migrator && ${resolve(n)}`);
    lines.push("     Después, «Redeploy» del último despliegue. Si no hay ningún despliegue en marcha: docs/INSTALL.md, sección 8.");
  } else {
    lines.push("     En la carpeta deploy (p. ej. cd /opt/pizarro/deploy):");
    for (const n of list) lines.push(`     docker compose run --rm --no-deps -w /app/migrator app ${resolve(n)}`);
    lines.push("     docker compose up -d");
  }
  lines.push(
    "  3. Si no sabes qué dejó hecho, restaura la copia de antes de actualizar (docs/INSTALL.md, sección 6).",
    "Guía: docs/INSTALL.md, sección 8 («Una migración falló a medias (P3009)»).",
  );
  return lines;
}

/** Mensaje al agotar la espera: qué comprobar en Docker Compose o en Railway. */
export function dbWaitTimeoutHelp(url, reason, waitS, env = process.env) {
  const lines = [
    `ERROR: No se puede conectar con PostgreSQL (${dbTarget(url)}) tras ${duration(waitS)} intentándolo: ${reason}.`,
    "Comprueba que la base de datos está en marcha y que DATABASE_URL apunta a ella:",
  ];
  if (onRailway(env)) {
    lines.push(
      "  - Que el servicio de PostgreSQL del proyecto está activo (Online) y su log no muestra errores (disco lleno, memoria).",
      "  - Que DATABASE_URL, en Variables del servicio de la app, es ${{Postgres.DATABASE_URL}} (con el nombre de tu servicio).",
    );
  } else {
    lines.push(
      "  - En la carpeta deploy (p. ej. cd /opt/pizarro/deploy):  docker compose ps  y  docker compose logs --tail 50 postgres",
      "  - Disco lleno o falta de memoria detienen PostgreSQL:  df -h  y  free -m",
    );
  }
  lines.push("El contenedor se reiniciará y lo volverá a intentar.");
  return lines;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Intenta una conexión; null si entra, el error si no. */
async function tryConnect(pg, url) {
  const client = new pg.Client({ connectionString: url, connectionTimeoutMillis: ATTEMPT_TIMEOUT_MS });
  client.on("error", () => {});
  try {
    await client.connect();
    return null;
  } catch (e) {
    return e;
  } finally {
    await client.end().catch(() => {});
  }
}

/** Espera a que la base acepte conexiones. true si responde (o no se puede comprobar), false si se agota el tope. */
export async function waitForDb(url, { waitS = DEFAULT_WAIT_S, env = process.env } = {}) {
  let pg;
  try {
    pg = (await import("pg")).default;
  } catch {
    log("AVISO: no se puede comprobar PostgreSQL antes de migrar (falta el módulo pg); se migra directamente.");
    return true;
  }
  const start = Date.now();
  const deadline = start + waitS * 1000;
  let lastLog = 0;
  let waited = false;
  for (;;) {
    const e = await tryConnect(pg, url);
    if (!e) {
      if (waited) log(`PostgreSQL ya responde (tras ${Math.round((Date.now() - start) / 1000)} s).`);
      return true;
    }
    // Base inexistente: `prisma migrate deploy` la crea (primer arranque con una base vacía en un servidor propio).
    if (e?.code === "3D000") return true;
    if (!transientDbError(e)) {
      // Responde pero no deja entrar (usuario o contraseña, TLS): esperar no lo arregla. Prisma da el detalle.
      log(`AVISO: PostgreSQL (${dbTarget(url)}) responde pero ${dbErrorReason(e)}. Revisa DATABASE_URL.`);
      return true;
    }
    const now = Date.now();
    if (now >= deadline) {
      for (const l of dbWaitTimeoutHelp(url, dbErrorReason(e), waitS, env)) err(l);
      return false;
    }
    if (!waited || now - lastLog >= LOG_EVERY_MS) {
      log(
        waited
          ? `PostgreSQL sigue sin responder (${dbTarget(url)}, ${Math.round((now - start) / 1000)} s): ${dbErrorReason(e)}.`
          : `PostgreSQL aún no responde (${dbTarget(url)}): ${dbErrorReason(e)}. Se reintenta cada ${RETRY_MS / 1000} s durante ${duration(waitS)}...`,
      );
      lastLog = now;
    }
    waited = true;
    await sleep(Math.min(RETRY_MS, Math.max(0, deadline - now)));
  }
}

/**
 * Líneas que Prisma escribe en stderr sin ser errores: la configuración y el esquema cargados, el origen de las variables
 * y las líneas en blanco entre ellas. Van a stdout (Railway pinta stderr en rojo). Todo lo demás sigue en stderr.
 */
const PRISMA_INFO = /^(Loaded Prisma config from |Prisma schema loaded from |Environment variables loaded from |Datasource "|\s*$)/;

export function isPrismaInfoLine(line) {
  return PRISMA_INFO.test(line);
}

/** Reparte por líneas lo que llega por stderr: las informativas a `info`, el resto a `error`. */
function lineRouter(info, error) {
  let pending = "";
  const emit = (line) => (isPrismaInfoLine(line) ? info : error)(`${line}\n`);
  return {
    write(chunk) {
      pending += chunk.toString("utf8");
      const lines = pending.split("\n");
      pending = lines.pop() ?? "";
      for (const l of lines) emit(l);
    },
    end() {
      if (pending) emit(pending);
      pending = "";
    },
  };
}

/** El Prisma CLI de migrator/ con `args`, mostrando su salida y guardando el final para reconocer P3009. */
function runPrisma(cwd, args) {
  return new Promise((resolve) => {
    // Sin el aviso de versión nueva de Prisma: la versión va fijada en la imagen y quien instala no puede cambiarla.
    const child = spawn(PRISMA, args, { cwd, stdio: ["ignore", "pipe", "pipe"], env: { PRISMA_HIDE_UPDATE_MESSAGE: "1", ...process.env } });
    let out = "";
    const keep = (chunk) => {
      out = (out + chunk.toString("utf8")).slice(-65_536);
    };
    const stderr = lineRouter((l) => process.stdout.write(l), (l) => process.stderr.write(l));
    child.stdout.on("data", (c) => {
      process.stdout.write(c);
      keep(c);
    });
    child.stderr.on("data", (c) => {
      stderr.write(c);
      keep(c);
    });
    child.on("error", (e) => resolve({ code: 1, out: `${out}\n${e.message}` }));
    child.on("close", (code) => {
      stderr.end();
      resolve({ code: code ?? 1, out });
    });
  });
}

/**
 * Filas de _prisma_migrations (solo las de `names`, o todas con null), o null si no se pueden leer. Sin la tabla
 * (base recién creada, aún sin migrar), ninguna fila.
 */
async function migrationRows(url, names = null) {
  let pg;
  try {
    pg = (await import("pg")).default;
  } catch {
    return null;
  }
  const client = new pg.Client({ connectionString: url, connectionTimeoutMillis: ATTEMPT_TIMEOUT_MS, query_timeout: ATTEMPT_TIMEOUT_MS });
  client.on("error", () => {});
  try {
    await client.connect();
    const cols = "SELECT migration_name, checksum, finished_at, rolled_back_at FROM _prisma_migrations";
    const { rows } = names ? await client.query(`${cols} WHERE migration_name = ANY($1)`, [names]) : await client.query(cols);
    return rows;
  } catch (e) {
    return e?.code === "42P01" ? [] : null;
  } finally {
    await client.end().catch(() => {});
  }
}

/**
 * Las migraciones de la carpeta del migrador, como las lee Prisma (cada subcarpeta de prisma/migrations, en orden), con
 * el sha256 en hexadecimal de su migration.sql tal cual (el `checksum` que Prisma guarda en _prisma_migrations). null si
 * no se puede leer la carpeta o alguna no tiene migration.sql.
 */
function localMigrations(migratorDir) {
  const dir = path.join(migratorDir, "prisma", "migrations");
  try {
    const names = readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
    return names.map((name) => ({ name, checksum: createHash("sha256").update(readFileSync(path.join(dir, name, "migration.sql"))).digest("hex") }));
  } catch {
    return null;
  }
}

/**
 * ¿Está la base al día sin lanzar Prisma? Solo si cada migración de `local` ({ name, checksum }) tiene en `rows`
 * (_prisma_migrations, null si no se pudo leer) una fila terminada (finished_at) y no revertida, con su mismo checksum, y
 * no hay ninguna fila a medias o fallida (sin finished_at ni rolled_back_at, la que da P3009, sea de la migración que
 * sea). Las filas revertidas no cuentan (las deja el reintento de P3009 o `migrate resolve --rolled-back`). Las filas de
 * migraciones que no están en la carpeta (de una versión posterior, si se volvió atrás) se ignoran, como hace Prisma.
 * Devuelve { ok: true, count } o { ok: false, reason } (por qué hay que lanzar Prisma, para el log; null si no hace falta
 * decirlo).
 */
export function migrationsUpToDate(local, rows) {
  if (!local || local.length === 0) return { ok: false, reason: null };
  if (!rows) return { ok: false, reason: null };
  const failed = rows.find((r) => !r.finished_at && !r.rolled_back_at);
  if (failed) return { ok: false, reason: `${failed.migration_name} quedó a medias o falló` };
  const live = new Map();
  for (const r of rows) if (!r.rolled_back_at) live.set(r.migration_name, [...(live.get(r.migration_name) ?? []), r]);
  const pending = local.filter((m) => !live.has(m.name));
  if (pending.length) return { ok: false, reason: pending.length === 1 ? `1 pendiente: ${pending[0].name}` : `${pending.length} pendientes, desde ${pending[0].name}` };
  const changed = local.find((m) => live.get(m.name).some((r) => r.checksum !== m.checksum));
  if (changed) return { ok: false, reason: `el checksum de ${changed.name} no coincide con el aplicado` };
  return { ok: true, count: local.length };
}

/**
 * Para `npm start` (scripts/start-local.mjs), que no migra solo: por qué la base no está al día con las migraciones de
 * `dir` (texto para el aviso), o null si lo está o no se puede saber (sin carpeta, otro esquema, base inaccesible: entonces
 * avisa el arranque).
 */
export async function pendingMigrationsReason(dir, url) {
  const local = localMigrations(dir);
  if (!local?.length || !defaultSchema(url)) return null;
  const rows = await migrationRows(url);
  if (!rows) return null;
  const state = migrationsUpToDate(local, rows);
  return state.ok ? null : state.reason ?? "faltan migraciones";
}

/** ¿Lee pg la misma tabla que Prisma? Prisma usa el esquema de `?schema=` (public si no hay); pg, siempre el de search_path. */
function defaultSchema(url) {
  try {
    const schema = new URL(url).searchParams.get("schema");
    return !schema || schema === "public";
  } catch {
    return false;
  }
}

/** migration.sql de una migración en la carpeta del migrador, o null. */
function readMigrationSql(migratorDir, name) {
  if (!/^[0-9A-Za-z_]+$/.test(name)) return null;
  try {
    return readFileSync(path.join(migratorDir, "prisma", "migrations", name, "migration.sql"), "utf8");
  } catch {
    return null;
  }
}

/** Los dos arranques que pueden elegir el camino: `PIZARRO_MIGRATOR=prisma` fuerza el Prisma CLI. */
export function nativeMigratorEnabled(env = process.env) {
  return (env.PIZARRO_MIGRATOR ?? "").trim().toLowerCase() !== "prisma";
}

/** Lo mismo que Prisma al crear la tabla (copiado de su motor de migraciones; comprobado con pg_dump -s). */
const CREATE_MIGRATIONS_TABLE = `CREATE TABLE _prisma_migrations (
    id                      VARCHAR(36) PRIMARY KEY NOT NULL,
    checksum                VARCHAR(64) NOT NULL,
    finished_at             TIMESTAMPTZ,
    migration_name          VARCHAR(255) NOT NULL,
    logs                    TEXT,
    rolled_back_at          TIMESTAMPTZ,
    started_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
    applied_steps_count     INTEGER NOT NULL DEFAULT 0
)`;

/** Migraciones de la carpeta con su SQL y su checksum (como localMigrations, pero leyendo el texto). Lanza si no se puede. */
function readLocalMigrations(migratorDir) {
  const dir = path.join(migratorDir, "prisma", "migrations");
  const names = readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
  return names.map((name) => {
    const buf = readFileSync(path.join(dir, name, "migration.sql"));
    return { name, checksum: createHash("sha256").update(buf).digest("hex"), sql: buf.toString("utf8") };
  });
}

/**
 * Aplica las migraciones pendientes de `migratorDir` con pg, sobre _prisma_migrations, bajo el candado de Prisma.
 * `rollBack`: nombres de migraciones fallidas que se marcan como revertidas (lo que hace `prisma migrate resolve
 * --rolled-back`) antes de aplicar, ya con el candado (reintento de P3009).
 * Devuelve { fallback: motivo } si no se puede usar este camino (se lanza el Prisma CLI), o
 * { code, applied, failed, lockWaitedMs }: failed = nombres con P3009 (sin aplicar nada), y code 1 si falló una migración
 * (su error ya está en el log) o hay P3009.
 */
export async function applyNative(url, migratorDir, { rollBack = [], say = log, complain = err, lockWaitMs = MIGRATOR_WAIT_MS } = {}) {
  let pg;
  let local;
  try {
    pg = (await import("pg")).default;
    local = readLocalMigrations(migratorDir);
  } catch (e) {
    return { fallback: `no se pueden leer las migraciones o el módulo pg (${e?.message ?? e})` };
  }
  const client = new pg.Client({ connectionString: url, connectionTimeoutMillis: ATTEMPT_TIMEOUT_MS, keepAlive: true });
  client.on("error", () => {});
  try {
    await client.connect();
    // Como Prisma con la URL sin ?schema=: todo en public (un esquema con el nombre del rol no desvía la tabla).
    await client.query("SET search_path TO public");
  } catch (e) {
    await client.end().catch(() => {});
    return { fallback: `no se pudo conectar con pg (${dbErrorReason(e)})` };
  }
  let lockWaitedMs = 0;
  let locked = false;
  try {
    // Sin esperar si está libre; si no, se avisa y se espera su turno (otra réplica, o `prisma migrate deploy`, migrando).
    const tryLock = async () => (await client.query("SELECT pg_try_advisory_lock($1) AS ok", [PRISMA_MIGRATE_KEY])).rows[0].ok;
    locked = await tryLock();
    if (!locked) {
      const t0 = Date.now();
      say("Otra instancia está migrando la base de datos (o `prisma migrate deploy`): se espera a que termine...");
      while (!locked && Date.now() - t0 < lockWaitMs) {
        await sleep(MIGRATOR_POLL_MS);
        locked = await tryLock();
      }
      lockWaitedMs = Date.now() - t0;
      if (!locked) {
        complain(`ERROR: otra instancia sigue migrando la base de datos tras ${duration(Math.round(lockWaitMs / 1000))}. El contenedor se reiniciará y lo volverá a intentar.`);
        return { code: 1, applied: 0, failed: [], lockWaitedMs };
      }
      say(`La otra instancia terminó (tras ${seconds(lockWaitedMs)}).`);
    }
    // Con el candado: si otra instancia ya terminó, aquí no queda nada pendiente.
    const hasTable = (await client.query("SELECT to_regclass('_prisma_migrations') AS t")).rows[0].t !== null;
    if (!hasTable) await client.query(CREATE_MIGRATIONS_TABLE);
    if (rollBack.length) {
      await client.query("UPDATE _prisma_migrations SET rolled_back_at = now() WHERE migration_name = ANY($1) AND finished_at IS NULL AND rolled_back_at IS NULL", [rollBack]);
    }
    const { rows } = await client.query('SELECT id, checksum, finished_at, migration_name, rolled_back_at FROM _prisma_migrations ORDER BY started_at ASC');
    const failed = [...new Set(rows.filter((r) => !r.finished_at && !r.rolled_back_at).map((r) => r.migration_name))];
    if (failed.length) return { code: 1, applied: 0, failed, lockWaitedMs };
    const live = new Map();
    for (const r of rows) if (!r.rolled_back_at) live.set(r.migration_name, r);
    const folder = new Set(local.map((m) => m.name));
    for (const m of local) {
      const r = live.get(m.name);
      if (r && r.checksum !== m.checksum) say(`AVISO: el fichero de la migración ${m.name} ha cambiado desde que se aplicó (otro checksum). Se deja como está, igual que Prisma.`);
    }
    const unknown = [...live.keys()].filter((n) => !folder.has(n));
    if (unknown.length) say(`AVISO: la base tiene ${unknown.length === 1 ? "1 migración" : `${unknown.length} migraciones`} que no está${unknown.length === 1 ? "" : "n"} en esta versión (${unknown.slice(0, 3).join(", ")}${unknown.length > 3 ? ", …" : ""}); se ignoran.`);
    const pending = local.filter((m) => !live.has(m.name));
    let applied = 0;
    for (const m of pending) {
      const t0 = Date.now();
      say(`Aplicando la migración ${m.name}...`);
      const id = randomUUID();
      await client.query("INSERT INTO _prisma_migrations (id, checksum, started_at, migration_name) VALUES ($1, $2, now(), $3)", [id, m.checksum, m.name]);
      try {
        await client.query(m.sql);
      } catch (e) {
        // Una transacción abortada (BEGIN sin COMMIT) impediría guardar el motivo.
        await client.query("ROLLBACK").catch(() => {});
        const reason = [e?.message ?? String(e), e?.detail, e?.where].filter(Boolean).join("\n");
        await client.query("UPDATE _prisma_migrations SET logs = $1 WHERE id = $2", [reason, id]).catch(() => {});
        complain(`ERROR: la migración ${m.name} ha fallado: ${reason}`);
        return { code: 1, applied, failed: [m.name], lockWaitedMs, ownFailure: true };
      }
      await client.query("UPDATE _prisma_migrations SET applied_steps_count = applied_steps_count + 1, finished_at = now() WHERE id = $1", [id]);
      applied++;
      say(`Migración ${m.name} aplicada (${seconds(Date.now() - t0)}).`);
    }
    return { code: 0, applied, failed: [], lockWaitedMs };
  } finally {
    if (locked) await client.query("SELECT pg_advisory_unlock($1)", [PRISMA_MIGRATE_KEY]).catch(() => {});
    await client.end().catch(() => {});
  }
}

/** Opciones (solo para las pruebas): --wait <segundos>. */
function parseArgs(argv) {
  let waitS = DEFAULT_WAIT_S;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--wait" && /^\d+$/.test(argv[i + 1] ?? "")) waitS = Number(argv[++i]);
  }
  return { waitS };
}

const seconds = (ms) => `${(ms / 1000).toFixed(1).replace(".", ",")} s`;

/**
 * El migrador propio con el tratamiento de P3009 de siempre. Devuelve el código de salida, o null si hay que seguir con el
 * Prisma CLI (applyNative no se puede usar: base sin crear, sin conexión por pg...).
 */
async function migrateNative(url, migrator, started, waitedNote) {
  let r = await applyNative(url, migrator);
  if (r.fallback) {
    log(`AVISO: el migrador propio no se puede usar (${r.fallback}); se usa el Prisma CLI.`);
    return null;
  }
  let retried = false;
  if (r.code !== 0 && r.failed.length && !r.ownFailure) {
    const names = r.failed;
    const sqlOf = (n) => readMigrationSql(migrator, n);
    let plan = autoResolvePlan(names, sqlOf, []);
    if (plan.ok) plan = autoResolvePlan(names, sqlOf, await migrationRows(url, names));
    if (plan.ok) {
      log(`La migración ${names.join(", ")} falló en un arranque anterior, pero va entera en una transacción (BEGIN/COMMIT): PostgreSQL deshizo lo que hizo y no quedó nada a medias. Se marca como revertida y se vuelve a aplicar (solo esta vez).`);
      retried = true;
      r = await applyNative(url, migrator, { rollBack: names });
      if (r.fallback) return null;
      if (r.code === 0) log(`La migración ${names.join(", ")} se ha aplicado bien al reintentarla.`);
      else {
        err(`La migración ${names.join(", ")} ha vuelto a fallar al reintentarla (el error está justo encima): no se reintentará sola otra vez.`);
        for (const l of p3009Help(names)) err(l);
        return r.code || 1;
      }
    } else log(`La migración fallida no se reintenta sola: ${plan.reason}.`);
  }
  if (r.code === 0) {
    const note = r.lockWaitedMs >= 1000 ? `; esperó a otra instancia: ${seconds(r.lockWaitedMs)}` : "";
    log(`Base de datos al día (migraciones: ${seconds(Date.now() - started)}, ${r.applied} aplicadas${waitedNote}${note}${retried ? "; con un reintento" : ""}).`);
    return 0;
  }
  if (r.failed.length && !r.ownFailure) for (const l of p3009Help(r.failed)) err(l);
  return r.code || 1;
}

async function main() {
  const { waitS } = parseArgs(process.argv.slice(2));
  const url = process.env.DATABASE_URL ?? "";
  const waitStart = Date.now();
  if (!(await waitForDb(url, { waitS }))) return 1;
  const migrator = path.resolve("migrator");
  // Solo lectura y sin bloqueo: si otro arranque está migrando, su fila sin terminar (o la que aún falta) manda a Prisma,
  // que espera a su bloqueo. Sin migraciones en la carpeta no se consulta la base.
  const checkStart = Date.now();
  const local = localMigrations(migrator);
  const state = local?.length && defaultSchema(url) ? migrationsUpToDate(local, await migrationRows(url)) : { ok: false, reason: null };
  const waited = checkStart - waitStart;
  const waitedNote = waited >= 1000 ? `; espera a PostgreSQL: ${seconds(waited)}` : "";
  if (state.ok) {
    log(`Base de datos al día: ${state.count} migraciones aplicadas, sin lanzar Prisma (comprobación: ${seconds(Date.now() - checkStart)}${waitedNote}).`);
    return 0;
  }
  log(state.reason ? `Aplicando migraciones (${state.reason})...` : "Aplicando migraciones...");
  const started = Date.now();
  if (nativeMigratorEnabled() && defaultSchema(url)) {
    const r = await migrateNative(url, migrator, started, waitedNote);
    if (r !== null) return r;
  } else if (!nativeMigratorEnabled()) log("PIZARRO_MIGRATOR=prisma: se usa el Prisma CLI.");
  let { code, out } = await runPrisma(migrator, ["migrate", "deploy"]);
  let retried = false;
  if (code !== 0 && /\bP3009\b/.test(out)) {
    const names = failedMigrations(out);
    const sqlOf = (n) => readMigrationSql(migrator, n);
    // La base solo se consulta si la migración es de las que van en una transacción.
    let plan = autoResolvePlan(names, sqlOf, []);
    if (plan.ok) plan = autoResolvePlan(names, sqlOf, await migrationRows(url, names));
    if (plan.ok) {
      log(`La migración ${names.join(", ")} falló en un arranque anterior, pero va entera en una transacción (BEGIN/COMMIT): PostgreSQL deshizo lo que hizo y no quedó nada a medias. Se marca como revertida y se vuelve a aplicar (solo esta vez).`);
      let resolved = true;
      for (const n of names) {
        const r = await runPrisma(migrator, ["migrate", "resolve", "--rolled-back", n]);
        if (r.code !== 0) {
          err(`No se pudo marcar ${n} como revertida (código ${r.code}).`);
          resolved = false;
          break;
        }
      }
      if (resolved) {
        retried = true;
        ({ code, out } = await runPrisma(migrator, ["migrate", "deploy"]));
        if (code === 0) log(`La migración ${names.join(", ")} se ha aplicado bien al reintentarla.`);
        else {
          err(`La migración ${names.join(", ")} ha vuelto a fallar al reintentarla (el error está justo encima): no se reintentará sola otra vez.`);
          for (const l of p3009Help(names)) err(l);
          return code || 1;
        }
      }
    } else if (names.length) log(`La migración fallida no se reintenta sola: ${plan.reason}.`);
  }
  if (code === 0) {
    // Cuánto ha tardado cada parte: así se ve en el log si el arranque espera a la base o a las migraciones.
    log(`Base de datos al día (migraciones: ${seconds(Date.now() - started)}${waitedNote}${retried ? "; con un reintento" : ""}).`);
    return 0;
  }
  if (/\bP3009\b/.test(out)) for (const l of p3009Help(failedMigrations(out))) err(l);
  return code || 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = await main();
}
