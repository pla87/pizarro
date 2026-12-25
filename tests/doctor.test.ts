// Diagnóstico para soporte (lib/doctor-core.ts): nunca valores de variables, emails ni nombres.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";

const {
  DOCUMENTED_ENV_VARS, configFlags, configWarnings, envPresence, invalidFlags, groupLogCounts, migrationStatus, scrubDeep, scrubText, secretEnvValues,
} = await import("../src/lib/doctor-core");

const SECRET = "Zx9-very-secret-session-value-0123456789";
const env = {
  DATABASE_URL: "postgresql://pizarro:SuperClave123@db:5432/pizarro",
  SESSION_SECRET: SECRET,
  TOKEN_SECRET: "corta",
  BACKUP_KEY: "no-es-base64-de-32",
  SMTP_PASS: "clave-del-correo-123",
  SMTP_HOST: "smtp.example.com",
  SMTP_FROM: "Pizarro <avisos@example.com>",
  APP_URL: "https://pizarro.example.com",
  GOOGLE_CLIENT_ID: "1234567890-abc.apps.googleusercontent.com",
  GOOGLE_CLIENT_SECRET: "GOCSPX-secretodegoogle",
  AUTH_ALLOW_ADMIN_PASSWORD: "true",
  OTHER_UNDOCUMENTED: "lo que sea",
};

describe("presencia de variables", () => {
  test("solo set/unset/invalid, nunca el valor", () => {
    const p = envPresence(env);
    assert.deepEqual(Object.keys(p), [...DOCUMENTED_ENV_VARS]);
    assert.equal(p.SESSION_SECRET, "set");
    assert.equal(p.DATABASE_URL, "set");
    assert.equal(p.ENCRYPTION_KEY, "unset");
    assert.equal(p.TOKEN_SECRET, "invalid");
    assert.equal(p.BACKUP_KEY, "invalid");
    assert.equal(p.OTHER_UNDOCUMENTED, undefined);
    assert.equal(p.APP_TIMEZONE, "unset");
    const json = JSON.stringify(p);
    for (const v of Object.values(env)) if (v.length > 4) assert.ok(!json.includes(v), v);
  });

  test("SMTP_ALLOW_PLAINTEXT: «set» con 1/true/0/false; otro valor, «invalid» (no permite enviar sin cifrar)", () => {
    for (const v of ["1", "true", "0", "false", "TRUE"]) assert.equal(envPresence({ SMTP_ALLOW_PLAINTEXT: v }).SMTP_ALLOW_PLAINTEXT, "set", v);
    for (const v of ["yes", "si", "2"]) assert.equal(envPresence({ SMTP_ALLOW_PLAINTEXT: v }).SMTP_ALLOW_PLAINTEXT, "invalid", v);
    assert.equal(envPresence({}).SMTP_ALLOW_PLAINTEXT, "unset");
  });

  test("un interruptor que no es ni sí ni no se señala, y se avisa al arrancar", () => {
    const env = { AUTH_GOOGLE_ONLY: "verdadero", COOKIE_SECURE: "TRUE", LANDING_AT_ROOT: "", CANONICAL_REDIRECT: "2" };
    const p = envPresence(env);
    assert.deepEqual([p.AUTH_GOOGLE_ONLY, p.COOKIE_SECURE, p.LANDING_AT_ROOT, p.CANONICAL_REDIRECT], ["invalid", "set", "unset", "invalid"]);
    assert.deepEqual(invalidFlags(env), ["AUTH_GOOGLE_ONLY", "CANONICAL_REDIRECT"]);
  });

  test("APP_TIMEZONE mal escrita: «invalid» (la app la ignora); bien escrita: «set»", () => {
    assert.equal(envPresence({ APP_TIMEZONE: "Europe/Madird" }).APP_TIMEZONE, "invalid");
    assert.equal(envPresence({ APP_TIMEZONE: "Europe/Madrid" }).APP_TIMEZONE, "set");
    assert.equal(envPresence({ APP_TIMEZONE: "UTC" }).APP_TIMEZONE, "set");
  });

  test("la lista cubre todas las variables de la app documentadas en .env.example, deploy/.env.example y el README", () => {
    // Solo de Docker Compose o de la compilación: no las lee el proceso de la app.
    const notApp = new Set(["DOMAIN", "POSTGRES_PASSWORD", "APP_DB_USER", "APP_DB_PASSWORD", "APP_MEM_LIMIT", "POSTGRES_MEM_LIMIT", "CADDY_MEM_LIMIT", "COMPOSE_FILE", "PIZARRO_IMAGE", "GIT_SHA"]);
    const listed = new Set<string>(DOCUMENTED_ENV_VARS);
    const fromEnvFile = (path: string) => [...readFileSync(path, "utf8").matchAll(/^#?[ \t]*([A-Z][A-Z0-9_]{2,})=/gm)].map((m) => m[1]!);
    // Primera columna de la tabla de variables del README («| `A` / `B` | …»).
    const fromReadme = readFileSync("README.md", "utf8").split("\n").filter((l) => /^\| `[A-Z]/.test(l))
      .flatMap((l) => [...l.split("|")[1]!.matchAll(/`([A-Z][A-Z0-9_]+)`/g)].map((m) => m[1]!));
    for (const [source, names] of [[".env.example", fromEnvFile(".env.example")], ["deploy/.env.example", fromEnvFile("deploy/.env.example")], ["README.md", fromReadme]] as const) {
      assert.ok(names.length > 10, `${source}: no se ha leído ninguna variable`);
      const missing = [...new Set(names)].filter((n) => !listed.has(n) && !notApp.has(n));
      assert.deepEqual(missing, [], `${source} documenta variables que faltan en DOCUMENTED_ENV_VARS (src/lib/doctor-core.ts)`);
    }
    // Y al revés: las que se pueden poner a mano según .env.example están en la tabla del README.
    const readme = readFileSync("README.md", "utf8");
    assert.deepEqual([...new Set(fromEnvFile(".env.example"))].filter((n) => !readme.includes(n)), [], "faltan en la tabla del README");
  });

  test("flags de configuración", () => {
    const f = configFlags(env);
    assert.equal(f.google, true);
    assert.equal(f.smtp, true);
    assert.equal(f.email, true);
    assert.equal(f.whatsapp, false);
    assert.equal(f.backups, false);
    assert.equal(f.separateTokenSecret, true);
    assert.equal(f.separateEncryptionKey, false);
    // El buzón de pruebas no cuenta en producción salvo que se permita.
    assert.equal(configFlags({ MAIL_OUTBOX_DIR: "/tmp/x", NODE_ENV: "production" }).email, false);
    assert.equal(configFlags({ MAIL_OUTBOX_DIR: "/tmp/x", NODE_ENV: "production", MAIL_OUTBOX_IN_PRODUCTION: "1" }).email, true);
  });

  test("valores a tachar: los de nombre secreto, no los inofensivos ni los cortos", () => {
    const vals = secretEnvValues(env);
    assert.ok(vals.includes(SECRET));
    assert.ok(vals.includes("clave-del-correo-123"));
    assert.ok(vals.includes(env.DATABASE_URL));
    assert.ok(vals.includes(env.GOOGLE_CLIENT_ID));
    assert.ok(!vals.includes("true"));
    assert.ok(!vals.includes("smtp.example.com"));
  });
});

describe("limpieza de textos", () => {
  const ctx = { literals: [...secretEnvValues(env), "Ana Pérez", "ana@example.com"], paths: { "/srv/pizarro/uploads": "[UPLOAD_DIR]" } };

  test("sin emails", () => {
    const s = scrubText("Fallo al enviar a persona@example.org y a Otra.Persona+x@sub.example.co.uk", ctx);
    assert.ok(!/@/.test(s.replace(/\[email\]/g, "")), s);
    assert.equal((s.match(/\[email\]/g) ?? []).length, 2);
  });

  test("sin valores de variables secretas, aunque aparezcan dentro de otro texto", () => {
    const s = scrubText(`error: clave ${SECRET} rechazada; smtp pass=clave-del-correo-123; ${env.DATABASE_URL}`, ctx);
    assert.ok(!s.includes(SECRET));
    assert.ok(!s.includes("clave-del-correo-123"));
    assert.ok(!s.includes("SuperClave123"));
    assert.ok(s.includes("[oculto]"));
  });

  test("credenciales de URL que no son variables conocidas", () => {
    const s = scrubText("connect ECONNREFUSED postgresql://usuario:otraclave@10.0.0.1:5432/db", ctx);
    assert.ok(!s.includes("usuario"));
    assert.ok(!s.includes("otraclave"));
    assert.ok(s.includes("postgresql://[oculto]@10.0.0.1"));
  });

  test("nombres de personas conocidas (sin distinguir mayúsculas), rutas y tokens largos", () => {
    const s = scrubText("Tarea de ANA PÉREZ falló en /srv/pizarro/uploads/backups con token abcdefghijklmnopqrstuvwxyz012345", ctx);
    assert.ok(!/ana p/i.test(s), s);
    assert.ok(s.includes("[UPLOAD_DIR]/backups"));
    assert.ok(s.includes("[token]"));
    assert.ok(!s.includes("abcdefghijklmnopqrstuvwxyz012345"));
  });

  test("los nombres de las copias se leen (solo llevan la fecha); lo que vaya pegado a ellos, no", () => {
    const stem = "pizarro-backup-20261022T031500Z";
    assert.deepEqual(scrubDeep({ lastBackup: { file: `${stem}.pzbak` }, copies: { [stem]: { rows: 3 } } }, ctx), { lastBackup: { file: `${stem}.pzbak` }, copies: { [stem]: { rows: 3 } } });
    assert.equal(scrubText(`Falta /srv/backups/${stem}.pzbak y ${stem}.pzman`, ctx), `Falta /srv/backups/${stem}.pzbak y ${stem}.pzman`);
    assert.doesNotMatch(scrubText(`${stem}-${SECRET.slice(0, 30)} ${"a1B2".repeat(8)}`, { literals: [] }), /Zx9|a1B2/);
  });

  test("recorta los textos largos", () => {
    assert.ok(scrubText("x ".repeat(1000), ctx).length <= 301);
  });

  test("objetos: quita campos sensibles y limpia los textos anidados", () => {
    const out = scrubDeep({
      lastBackup: { at: "2026-10-25T03:00:00.000Z", ok: false, error: `No se pudo escribir: ${SECRET}`, bytes: 12 },
      external: { ok: true, target: "s3://bucket", email: "admin@example.com", password: "x", token: "y", userName: "Ana" },
    }, ctx) as Record<string, Record<string, unknown>>;
    assert.equal(out.lastBackup!.bytes, 12);
    assert.equal(out.lastBackup!.ok, false);
    assert.ok(!String(out.lastBackup!.error).includes(SECRET));
    assert.deepEqual(Object.keys(out.external!), ["ok", "target"]);
  });

  test("pasada final: sin tachar tokens ni campos, pero sin secretos ni emails", () => {
    const report = { migrations: { pending: ["20261101130000_una_migracion_con_nombre_largo"] }, jobs: [{ name: "orphanFiles" }], note: `x ${SECRET} y a@example.com` };
    const out = scrubDeep(report, { literals: secretEnvValues(env), tokens: false, dropFields: false });
    const json = JSON.stringify(out);
    assert.ok(json.includes("20261101130000_una_migracion_con_nombre_largo"));
    assert.ok(json.includes("orphanFiles"));
    assert.ok(!json.includes(SECRET));
    assert.ok(!json.includes("a@example.com"));
  });
});

describe("migraciones y logs", () => {
  const applied = (name: string) => ({ migration_name: name, finished_at: new Date(), rolled_back_at: null });

  test("pendientes, desconocidas y fallidas", () => {
    const s = migrationStatus(
      ["20260101000000_a", "20260102000000_b", "20260103000000_c"],
      [applied("20260101000000_a"), applied("20259999000000_vieja"), { migration_name: "20260102000000_b", finished_at: null, rolled_back_at: null }],
    );
    assert.deepEqual(s, {
      folder: 3, applied: 2, pending: ["20260102000000_b", "20260103000000_c"], unknown: ["20259999000000_vieja"], failed: ["20260102000000_b"], folderFound: true,
    });
  });

  test("sin carpeta: solo lo aplicado", () => {
    const s = migrationStatus(null, [applied("20260101000000_a")]);
    assert.equal(s.folderFound, false);
    assert.equal(s.applied, 1);
    assert.deepEqual(s.pending, []);
  });

  test("errores y avisos agrupados por acción, sin mensajes, de más a menos", () => {
    const g = groupLogCounts([
      { level: "warn", action: "auth.loginFailed", _count: { _all: 3 } },
      { level: "error", action: "action.error", _count: { _all: 7 } },
      { level: "info", action: "auth.login", _count: { _all: 50 } },
    ]);
    assert.deepEqual(g, [{ level: "error", action: "action.error", count: 7 }, { level: "warn", action: "auth.loginFailed", count: 3 }]);
  });
});

describe("avisos de configuración", () => {
  const codes = (e: Record<string, string | undefined>) => configWarnings(e).map((w) => w.code);

  test("SMTP en otra máquina por un puerto distinto de 465 y sin SMTP_ALLOW_PLAINTEXT: recuerda que ahora se exige STARTTLS", () => {
    assert.deepEqual(codes({ SMTP_HOST: "smtp.example.com", SMTP_PORT: "587" }), ["smtp_starttls_required"]);
    assert.deepEqual(codes({ SMTP_HOST: "smtp.example.com", SMTP_PORT: "25", SMTP_ALLOW_PLAINTEXT: "no" }), ["smtp_starttls_required"], "un valor no válido no permite enviar en claro");
    assert.match(configWarnings({ SMTP_HOST: "smtp.example.com", SMTP_PORT: "587" })[0]!.text, /STARTTLS/);
  });

  test("sin aviso: sin SMTP_HOST, con el 465 (o sin puerto), un servidor local o SMTP_ALLOW_PLAINTEXT", () => {
    assert.deepEqual(codes({}), []);
    assert.deepEqual(codes({ SMTP_HOST: "  ", SMTP_PORT: "587" }), []);
    assert.deepEqual(codes({ SMTP_HOST: "smtp.example.com", SMTP_PORT: "465" }), []);
    assert.deepEqual(codes({ SMTP_HOST: "smtp.example.com" }), []);
    assert.deepEqual(codes({ SMTP_HOST: "localhost", SMTP_PORT: "25" }), []);
    assert.deepEqual(codes({ SMTP_HOST: "127.0.0.1", SMTP_PORT: "587" }), []);
    assert.deepEqual(codes({ SMTP_HOST: "relay.example.com", SMTP_PORT: "25", SMTP_ALLOW_PLAINTEXT: "1" }), []);
    assert.deepEqual(codes({ SMTP_HOST: "relay.example.com", SMTP_PORT: "25", SMTP_ALLOW_PLAINTEXT: "true" }), []);
  });

  test("memoria: NODE_OPTIONS con --max-old-space-size (anula el techo del PDF) y APP_HEAP_MB, que ya no se usa", () => {
    assert.deepEqual(codes({ NODE_OPTIONS: "--use-openssl-ca --max-old-space-size=640" }), ["node_options_heap"]);
    assert.match(configWarnings({ NODE_OPTIONS: "--max-old-space-size=640" })[0]!.text, /PDF_WORKER_MAX_MB/);
    assert.deepEqual(codes({ APP_HEAP_MB: "640" }), ["app_heap_mb_unused"]);
    assert.deepEqual(codes({ NODE_OPTIONS: "--use-openssl-ca", APP_HEAP_MB: " " }), []);
  });

  test("Railway sin RAILWAY_DEPLOYMENT_DRAINING_SECONDS: avisa (fuera de Railway, o con la variable, no)", () => {
    assert.deepEqual(codes({ RAILWAY_ENVIRONMENT: "production" }), ["railway_no_draining"]);
    assert.deepEqual(codes({ RAILWAY_PROJECT_ID: "p", RAILWAY_DEPLOYMENT_DRAINING_SECONDS: "0" }), ["railway_no_draining"]);
    assert.deepEqual(codes({ RAILWAY_ENVIRONMENT: "production", RAILWAY_DEPLOYMENT_DRAINING_SECONDS: "15" }), []);
    assert.deepEqual(codes({ RAILWAY_DEPLOYMENT_DRAINING_SECONDS: "" }), []);
  });

  test("el aviso no lleva el valor de ninguna variable", () => {
    const text = JSON.stringify(configWarnings({ SMTP_HOST: "smtp.example.com", SMTP_PORT: "2525", SMTP_PASS: "clave-del-correo-123" }));
    assert.ok(!text.includes("example.com") && !text.includes("2525") && !text.includes("clave-del-correo"));
  });
});

test("con la base muda, ningún apartado la espera por su cuenta: los que la leen van con dbSection", () => {
  const src = readFileSync("src/lib/doctor.ts", "utf8");
  // Cada apartado, desde su `section(`/`dbSection(` hasta su `}, ctx)` o `}), ctx)`.
  const sections = [...src.matchAll(/(\w+)(?: =|:) await (section|dbSection)\(async[\s\S]*?\}\)?, ctx\)/g)];
  assert.ok(sections.length >= 10, `${sections.length} apartados`);
  assert.deepEqual(sections.filter((m) => m[2] === "section" && /\bdb\.\$?\w/.test(m[0])).map((m) => m[1]), []);
});

describe("tareas de fondo en el diagnóstico (jobRunView, lib/job-run.ts)", async () => {
  const { jobRunView } = await import("../src/lib/job-run");
  const at = new Date("2026-11-22T10:00:00Z");
  const row = (lastOk: boolean | null, lastError: string | null) => ({ name: "backup", lastStartedAt: at, lastFinishedAt: at, lastOk, lastError });

  test("una tarea omitida no sale como error", () => {
    const v = jobRunView(row(true, "skip:alreadyToday"));
    assert.equal(v.lastError, null);
    assert.equal(v.skipped, "alreadyToday");
    assert.equal(v.lastFinishedAt, at.toISOString());
  });

  test("un error real se queda como error, aunque empiece por «skip:»", () => {
    const v = jobRunView(row(false, "skip: disco lleno"));
    assert.deepEqual([v.lastError, v.skipped], ["skip: disco lleno", null]);
    assert.deepEqual([jobRunView(row(false, "ENOSPC")).lastError, jobRunView(row(true, null)).skipped], ["ENOSPC", null]);
  });

  test("doctor.ts lee las tareas con jobRunView", () => {
    assert.match(readFileSync("src/lib/doctor.ts", "utf8"), /jobRun\.findMany\([^)]*\)\)\.map\(jobRunView\)/);
  });
});

test("npm run doctor sin DATABASE_URL: dice qué falta y dónde ponerlo, sin el error técnico", () => {
  const { DATABASE_URL: _, ...rest } = process.env;
  const r = spawnSync(process.execPath, ["--import", "tsx", "scripts/doctor.ts"], { encoding: "utf8", env: { ...rest, NODE_OPTIONS: "" }, timeout: 60_000 });
  assert.equal(r.status, 1, r.stderr);
  assert.equal(r.stdout, "");
  assert.match(r.stderr, /Falta DATABASE_URL, la dirección de la base de datos/);
  assert.ok(r.stderr.includes(path.resolve(".env")), r.stderr);
  assert.doesNotMatch(r.stderr, /\bat .*:\d+:\d+|Node\.js v/, "sin la pila del error");
});
