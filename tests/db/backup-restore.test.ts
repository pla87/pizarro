// Copias completas de punta a punta: copia (base de datos + ficheros) → subida a un S3 falso y a una carpeta externa
// → «se pierde todo» → restauración sin git en una base de datos nueva y una carpeta de subidas vacía → mismos datos
// y mismos ficheros. También: migraciones hasta la de la copia y después hacia delante, negativa a pisar una base con
// datos, compatibilidad con `prisma migrate`, la prueba de restauración mensual en una base temporal y las filas que
// apuntan a otras de la misma tabla que van más de un lote después.
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import { db, makeProject, makeTask, makeUser } from "./helpers";
import { startFakeS3, type FakeS3 } from "../fake-s3";

const { createBackup, monthlyRestoreTestJob, readStatus, restoreTestDbPrefix, runRestoreTest, syncExternal } = await import("../../src/lib/backup");
const { computeBackupAlert } = await import("../../src/lib/backup-alert");
const { applyMigrations, listMigrations, parseSource, restoreBackup } = await import("../../src/lib/backup-restore");
const { connectPg, withDatabase } = await import("../../src/lib/backup-pg");
const { dumpDatabase, INSERT_ROWS, listForeignKeys, restoreDatabase } = await import("../../src/lib/backup-db");
const { readLines, splitDataLine, verifyBackupFile, writeBackupFile } = await import("../../src/lib/backup-core");

const MIGRATIONS = path.resolve("prisma/migrations");
const baseUrl = process.env.DATABASE_URL!;
const created: string[] = [];
const dirs: string[] = [];
let s3: FakeS3;
let uploads: string;

async function newDatabase(): Promise<string> {
  // Mismo prefijo que la base de pruebas, con sufijo: así es evidente que es de los tests.
  const name = `${new URL(baseUrl).pathname.slice(1)}_r${randomBytes(3).toString("hex")}`;
  await db.$executeRawUnsafe(`CREATE DATABASE "${name}"`);
  created.push(name);
  return withDatabase(baseUrl, name);
}

async function tmp(): Promise<string> {
  const d = await mkdtemp(path.join(tmpdir(), "pz-restore-"));
  dirs.push(d);
  return d;
}

/** Huella de cada tabla (filas y md5 de su contenido), sin las que cambian solas (logs) ni la de migraciones. */
async function fingerprint(url: string): Promise<Record<string, string>> {
  const sql = await connectPg(url);
  try {
    const tables = (await sql.$queryRawUnsafe<{ t: string }[]>("SELECT tablename AS t FROM pg_tables WHERE schemaname = 'public' ORDER BY 1")).map((r) => r.t).filter((t) => !["_prisma_migrations", "AppLog"].includes(t));
    const out: Record<string, string> = {};
    for (const t of tables) {
      const [row] = await sql.$queryRawUnsafe<{ n: number; h: string }[]>(`SELECT count(*)::int AS n, md5(coalesce(string_agg(r, E'\\n' ORDER BY r), '')) AS h FROM (SELECT row_to_json(x)::text AS r FROM "${t}" x) s`);
      out[t] = `${row!.n}:${row!.h}`;
    }
    return out;
  } finally {
    await sql.end();
  }
}

/** Bases temporales de esta instalación (otros ficheros de prueba pueden tener la suya a la vez). */
async function ownTempDatabases(): Promise<number> {
  const [me] = await db.$queryRawUnsafe<{ n: string }[]>("SELECT current_database() AS n");
  const [row] = await db.$queryRawUnsafe<{ n: number }[]>(`SELECT count(*)::int AS n FROM pg_database WHERE starts_with(datname, '${restoreTestDbPrefix(me!.n)}')`);
  return row!.n;
}

before(async () => {
  s3 = await startFakeS3({ accessKeyId: "AKIDTEST", secretAccessKey: "secreto-de-prueba", pageSize: 5 });
  uploads = await tmp();
  Object.assign(process.env, {
    UPLOAD_DIR: uploads,
    BACKUP_KEY: randomBytes(32).toString("base64"),
    BACKUP_EXTERNAL_DIR: await tmp(),
    BACKUP_LOCAL_FILES: "1",
    BACKUP_S3_ENDPOINT: s3.endpoint,
    BACKUP_S3_BUCKET: s3.bucket,
    BACKUP_S3_ACCESS_KEY_ID: "AKIDTEST",
    BACKUP_S3_SECRET_ACCESS_KEY: "secreto-de-prueba",
    BACKUP_S3_PREFIX: "pizarro",
  });
});

after(async () => {
  for (const name of created) await db.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`).catch(() => {});
  for (const d of dirs) await rm(d, { recursive: true, force: true });
  await s3?.close();
  for (const k of ["UPLOAD_DIR", "BACKUP_KEY", "BACKUP_LOCAL_FILES", "BACKUP_EXTERNAL_DIR", "BACKUP_S3_ENDPOINT", "BACKUP_S3_BUCKET", "BACKUP_S3_ACCESS_KEY_ID", "BACKUP_S3_SECRET_ACCESS_KEY", "BACKUP_S3_PREFIX"]) delete process.env[k];
});

describe("copias completas", () => {
  test("copia → destino externo → restauración en una base y una carpeta vacías: todo igual", async () => {
    const owner = await makeUser({ name: "Persona Copia" });
    // Una sesión abierta en la copia: al restaurar no vuelve (todo el mundo entra otra vez).
    await db.session.create({ data: { id: "sesion-de-la-copia", userId: owner.id, expiresAt: new Date(Date.now() + 86400_000) } });
    const f = await makeProject({ owner });
    await makeTask(f, { title: "Tarea con adjunto «ñ» 日本" });
    // Una columna que pasó a ser de rutinas con tareas ya dentro: su origen sigue vacío (al restaurar, el disparador de la
    // tabla se lo ponía).
    const routines = await db.column.create({ data: { projectId: f.project.id, name: "Rutinas", position: 99 } });
    await db.task.update({ where: { id: (await makeTask(f, { title: "De antes" })).id }, data: { columnId: routines.id } });
    await db.column.update({ where: { id: routines.id }, data: { role: "ROUTINES" } });
    // Ficheros como los de la app: adjuntos, miniaturas, copias de releases, documentos; y cosas que NO van.
    await mkdir(path.join(uploads, "releases"), { recursive: true });
    await mkdir(path.join(uploads, "documentos", f.project.id), { recursive: true });
    const files: Record<string, Buffer> = {
      "att1.webp": randomBytes(40_000),
      "att1.thumb.webp": randomBytes(2_000),
      "att2.bin": randomBytes(150_000),
      "releases/rel1.webp": randomBytes(3_000),
      [`documentos/${f.project.id}/acta.pdf`]: Buffer.from("%PDF-1.4 acta"),
    };
    for (const [p, data] of Object.entries(files)) await writeFile(path.join(uploads, p), data);
    await writeFile(path.join(uploads, "att3.bin.999.tmp"), "subida a medias");

    const run = await createBackup();
    assert.equal(run.ok, true, run.error);
    assert.deepEqual([run.files, run.filesNew], [5, 5]);
    const ext = await syncExternal();
    assert.deepEqual(ext.map((r) => [r.ok, r.uploaded, r.error ?? null]), [[true, 5, null], [true, 5, null]]);
    const status = await readStatus();
    assert.ok(status.external?.s3?.lastOkAt && status.external?.dir?.lastOkAt);
    assert.equal((await computeBackupAlert()).active, false);
    // Sin cambios, la siguiente pasada no sube nada; una copia nueva solo sube lo nuevo.
    assert.deepEqual(await syncExternal(), []);
    // Ya subida a todos los destinos: ni siquiera se lee el manifiesto local (uno ilegible no cambia nada; antes de
    // comprobarlo se descifraba en cada pasada y aquí fallaría).
    const localBackups = path.join(uploads, "backups");
    const man = (await readdir(localBackups)).filter((n) => n.endsWith(".pzman")).sort().at(-1)!;
    const manBytes = await readFile(path.join(localBackups, man));
    await writeFile(path.join(localBackups, man), "no es un manifiesto");
    try {
      assert.deepEqual(await syncExternal(), []);
    } finally {
      await writeFile(path.join(localBackups, man), manBytes);
    }
    await writeFile(path.join(uploads, "att4.webp"), randomBytes(500));
    await new Promise((r) => setTimeout(r, 1100)); // los nombres de las copias van por segundos
    assert.equal((await createBackup()).filesNew, 1);
    files["att4.webp"] = await readFile(path.join(uploads, "att4.webp"));
    const ext2 = await syncExternal();
    assert.deepEqual(ext2.map((r) => [r.ok, r.uploaded, r.skipped]), [[true, 1, 5], [true, 1, 5]]);
    const expected = await fingerprint(baseUrl);
    // Lo único que no vuelve igual: las sesiones, los dispositivos de confianza, los push y los segundos pasos a medias (se cierran
    // todos al restaurar; otras pruebas de la misma base pueden haber dejado filas en ellas).
    // (v1.78) Los dispositivos push van atados a su sesión: se quitan con ella.
    // (v1.82) Los registros y el historial de deshacer no van en la copia y se vacían al restaurar.
    const noSessions = (fp: Record<string, string>) => ({ ...fp, Session: "0:", KnownDevice: "0:", LoginChallenge: "0:", PushSubscription: "0:", AppLog: "0:", UndoEntry: "0:" });
    const sessionsLeft = async (u: string) => {
      const c = await connectPg(u);
      try {
        return (await c.$queryRawUnsafe<{ n: number }[]>(`SELECT count(*)::int AS n FROM "Session"`))[0]!.n;
      } finally {
        await c.end();
      }
    };

    // «Se pierde el disco»: base de datos nueva y UPLOAD_DIR vacía; se restaura desde S3.
    const url = await newDatabase();
    const fresh = await tmp();
    const res = await restoreBackup({ databaseUrl: url, source: parseSource("s3:latest", { localDir: path.join(fresh, "backups") }), key: Buffer.from(process.env.BACKUP_KEY!, "base64"), migrationsDir: MIGRATIONS, files: true, uploadRoot: fresh });
    assert.equal(res.files?.restored, 6);
    assert.equal(await sessionsLeft(url), 0);
    assert.deepEqual(noSessions(await fingerprint(url)), noSessions(expected));
    for (const [p, data] of Object.entries(files)) assert.ok((await readFile(path.join(fresh, p))).equals(data), p);
    assert.ok(!(await readdir(fresh)).includes("att3.bin.999.tmp"));

    // Las migraciones quedan registradas como las deja `migrate deploy`: todas terminadas y con el checksum de su fichero
    // (lo que `prisma migrate status` da por «al día»). Antes se lanzaba la CLI con spawnSync, que bloquea el proceso
    // entero: si tardaba, la prueba no podía ni avisar y se cortaba a los 10 min (falló así la Release de la v1.81.1).
    const local = await Promise.all((await listMigrations(MIGRATIONS)).map(async (name) => ({ name, checksum: createHash("sha256").update(await readFile(path.join(MIGRATIONS, name, "migration.sql"))).digest("hex") })));
    const reg = await connectPg(url);
    try {
      const rows = await reg.$queryRawUnsafe<{ migration_name: string; checksum: string }[]>(`SELECT migration_name, checksum FROM "_prisma_migrations" WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL`);
      const applied = new Map(rows.map((r) => [r.migration_name, r.checksum]));
      assert.deepEqual(local.filter((m) => applied.get(m.name) !== m.checksum).map((m) => m.name), [], "migraciones sin registrar o con otro checksum");
    } finally {
      await reg.end();
    }

    // Sobre una base con datos se niega; con --force la vacía y restaura (también desde la carpeta externa).
    const again = { databaseUrl: url, key: Buffer.from(process.env.BACKUP_KEY!, "base64"), migrationsDir: MIGRATIONS };
    await assert.rejects(restoreBackup({ ...again, source: parseSource("external:latest", { localDir: "/nada" }) }), /NO está vacía/);
    await restoreBackup({ ...again, source: parseSource("external:latest", { localDir: "/nada" }), force: true });
    assert.equal(await sessionsLeft(url), 0);
    assert.deepEqual(noSessions(await fingerprint(url)), noSessions(expected));
  });

  test("lo que no se puede restaurar entero se dice antes de borrar la base de destino", async () => {
    const key = Buffer.from(process.env.BACKUP_KEY!, "base64");
    const url = await newDatabase();
    const localDir = path.join(await tmp(), "backups");
    await mkdir(localDir, { recursive: true });
    const saved = process.env.UPLOAD_DIR;
    try {
      // Con destino externo, la copia local no guarda los ficheros.
      const up = path.dirname(localDir);
      Object.assign(process.env, { UPLOAD_DIR: up, BACKUP_LOCAL_FILES: "0" });
      await writeFile(path.join(up, "a1.bin"), "uno");
      assert.equal((await createBackup()).ok, true);
      const opts = { databaseUrl: url, key, migrationsDir: MIGRATIONS, files: true, uploadRoot: up, force: true };
      await restoreBackup({ ...opts, source: parseSource("latest", { localDir }) }); // el fichero sigue en su sitio: vale
      await db.$queryRawUnsafe("SELECT 1");
      const before = await fingerprint(url);
      await rm(path.join(up, "a1.bin"));
      await assert.rejects(restoreBackup({ ...opts, source: parseSource("latest", { localDir }) }), /faltan 1 de 1 ficheros.*No se ha tocado nada: usa external:/);
      // Un .pzbak suelto no lleva ficheros.
      const [pzbak] = (await readdir(localDir)).filter((n) => n.endsWith(".pzbak"));
      const alone = await tmp();
      await writeFile(path.join(alone, pzbak!), await readFile(path.join(localDir, pzbak!)));
      await assert.rejects(restoreBackup({ ...opts, source: parseSource(path.join(alone, pzbak!), { localDir }) }), /solo la base de datos.*No se ha tocado nada/);
      assert.deepEqual(await fingerprint(url), before);
    } finally {
      Object.assign(process.env, { UPLOAD_DIR: saved, BACKUP_LOCAL_FILES: "1" });
    }
  });

  test("copia de una versión anterior: migra hasta la de la copia, carga y sigue migrando", async () => {
    const all = await listMigrations(MIGRATIONS);
    const old = all[2]!;
    // Una base «antigua» en la migración `old`, con un usuario, volcada con el mismo código que la app.
    const oldUrl = await newDatabase();
    const oldDb = await connectPg(oldUrl);
    const dir = await tmp();
    const dump = path.join(dir, "pizarro-backup-20261001T030000Z.pzbak");
    const key = randomBytes(32);
    try {
      assert.equal(await applyMigrations(oldDb, MIGRATIONS, { upTo: old }), 3);
      await oldDb.$executeRawUnsafe(`INSERT INTO "User" (id, email, name, "passwordHash", "updatedAt") VALUES ('u-old', 'antiguo@example.com', 'Antiguo', '!', now())`);
      await dumpDatabase(oldDb, dump, key);
    } finally {
      await oldDb.end();
    }
    const url = await newDatabase();
    const logs: string[] = [];
    const res = await restoreBackup({ databaseUrl: url, source: parseSource(dump, { localDir: "/nada" }), key, migrationsDir: MIGRATIONS, log: (m) => logs.push(m) });
    assert.deepEqual([res.manifest, res.migrationsBefore, res.migrationsAfter], [null, 3, all.length - 3]);
    const sql = await connectPg(url);
    try {
      const [u] = await sql.$queryRawUnsafe<{ email: string; role: string }[]>(`SELECT email, role::text FROM "User" WHERE id = 'u-old'`);
      assert.deepEqual(u, { email: "antiguo@example.com", role: "MEMBER" });
      const [m] = await sql.$queryRawUnsafe<{ n: number }[]>(`SELECT count(*)::int AS n FROM "_prisma_migrations"`);
      assert.equal(m!.n, all.length);
    } finally {
      await sql.end();
    }
    // Una copia de una versión MÁS NUEVA que la imagen se rechaza con un mensaje claro.
    const fewer = await tmp();
    for (const name of all.slice(0, 2)) {
      await mkdir(path.join(fewer, name));
      await writeFile(path.join(fewer, name, "migration.sql"), await readFile(path.join(MIGRATIONS, name, "migration.sql")));
    }
    await assert.rejects(restoreBackup({ databaseUrl: await newDatabase(), source: parseSource(dump, { localDir: "/nada" }), key, migrationsDir: fewer }), /más nueva/);
  });

  test("ronda 71: sin disco para la base temporal, la prueba mensual verifica el archivo y lo dice", async () => {
    const saved = process.env.DISK_MIN_FREE_MB;
    // Un margen imposible de cumplir: assertDiskRoom da el volumen por lleno.
    process.env.DISK_MIN_FREE_MB = "999999999";
    try {
      const run = await runRestoreTest();
      assert.equal(run.ok, true, run.error);
      assert.equal(run.mode, "verify");
      assert.equal(run.limit, "disk");
    } finally {
      if (saved === undefined) delete process.env.DISK_MIN_FREE_MB;
      else process.env.DISK_MIN_FREE_MB = saved;
    }
    assert.equal(await ownTempDatabases(), 0);
    // Con disco de sobra vuelve a restaurar de verdad.
    assert.equal((await runRestoreTest()).mode, "database");
  });

  test("prueba de restauración mensual: restaura de verdad en una base temporal y comprueba los ficheros", async () => {
    const run = await runRestoreTest();
    assert.equal(run.ok, true, run.error);
    assert.equal(run.mode, "database");
    assert.ok((run.objectsChecked ?? 0) >= 6);
    assert.equal(await ownTempDatabases(), 0);
    // La base de datos guardada fuera: cortada, con otro contenido del mismo tamaño o borrada, y el sitio vacío. Restaurar
    // desde allí fallaría: antes la prueba salía «Correcta».
    const dumpAt = [...s3.objects.keys()].filter((k) => k.endsWith(".pzbak")).sort().at(-1)!;
    const whole = s3.objects.get(dumpAt)!;
    const flipped = Buffer.from(whole);
    flipped[flipped.length - 9]! ^= 1;
    for (const bad of [whole.subarray(0, whole.length - 40), flipped]) {
      s3.objects.set(dumpAt, bad);
      const r = await runRestoreTest();
      assert.deepEqual([r.ok, /está dañada en .*no se podría restaurar desde allí/.test(r.error ?? "")], [false, true], r.error);
    }
    const all = new Map(s3.objects);
    s3.objects.clear();
    assert.match((await runRestoreTest()).error ?? "", /Ya no hay ninguna copia en .*, y antes las había\./);
    for (const [k, v] of all) s3.objects.set(k, v);
    s3.objects.set(dumpAt, whole);
    assert.equal((await runRestoreTest()).ok, true);
    // Si falta un objeto en el destino externo, la prueba falla.
    const victim = [...s3.objects.keys()].find((k) => k.includes("/files/"))!;
    s3.objects.delete(victim);
    const bad = await runRestoreTest();
    assert.equal(bad.ok, false);
    assert.match(bad.error ?? "", /Faltan 1 de/);
    // Los administradores se enteran: aviso en la app y email con el motivo.
    const { notifyBackupAlertIfDue } = await import("../../src/lib/backup-alert");
    const outbox = process.env.MAIL_OUTBOX_DIR = await mkdtemp(path.join(tmpdir(), "pz-restore-mail-"));
    process.env.MAIL_OUTBOX_IN_PRODUCTION = "1";
    try {
      await db.appState.deleteMany({ where: { key: "backupAlertMailAt" } });
      await makeUser({ role: "ADMIN" });
      const alert = await computeBackupAlert();
      assert.deepEqual([alert.active, alert.reason, alert.test?.error], [true, "testFailed", bad.error]);
      assert.ok((await notifyBackupAlertIfDue()) > 0);
      const mails = await Promise.all((await readdir(outbox)).map((f) => readFile(path.join(outbox, f), "utf8")));
      assert.ok(mails.some((m) => m.includes("la prueba de restauración de la copia ha fallado") && m.includes("Faltan 1 de")), mails[0]?.slice(0, 600));
    } finally {
      delete process.env.MAIL_OUTBOX_DIR;
      delete process.env.MAIL_OUTBOX_IN_PRODUCTION;
      await rm(outbox, { recursive: true, force: true });
      await db.appState.deleteMany({ where: { key: "backupAlertMailAt" } });
    }
    // La nube no acepta las claves: el motivo sale en claro, no «HTTP 403 InvalidAccessKeyId».
    const keyId = process.env.BACKUP_S3_ACCESS_KEY_ID;
    process.env.BACKUP_S3_ACCESS_KEY_ID = "AKIDOTRA";
    const denied = await runRestoreTest();
    process.env.BACKUP_S3_ACCESS_KEY_ID = keyId;
    assert.match(denied.error ?? "", /no acepta las claves/);
    // La tarea programada también falla (antes terminaba bien y Tareas de mantenimiento la daba por correcta).
    await assert.rejects(monthlyRestoreTestJob(Date.now() + 2 * 24 * 3600 * 1000), /Faltan 1 de/);
    // Tras un fallo, la pasada de una hora después no la repite (lo hará al día siguiente) y lo dice.
    assert.deepEqual(await monthlyRestoreTestJob(Date.now() + 3600_000), { skipped: "retryTomorrow" });
  });

  test("ronda 92: la prueba mensual no borra la base temporal de otra instalación del mismo PostgreSQL", async () => {
    const mine = (await db.$queryRawUnsafe<{ n: string }[]>("SELECT current_database() AS n"))[0]!.n;
    const hex = () => randomBytes(6).toString("hex");
    // La de otra instalación (con su huella), la de una versión anterior (sin huella), en uso las dos, y un resto nuestro.
    const other = `${restoreTestDbPrefix(`${mine}_otra`)}${hex()}`;
    const oldInUse = `pizarro_restoretest_${hex()}`;
    const ours = `${restoreTestDbPrefix(mine)}${hex()}`;
    const url = (name: string) => Object.assign(new URL(process.env.DATABASE_URL!), { pathname: `/${name}` }).toString();
    for (const name of [other, oldInUse, ours]) {
      await db.$executeRawUnsafe(`CREATE DATABASE "${name}"`);
      created.push(name);
    }
    const open = [await connectPg(url(other)), await connectPg(url(oldInUse))];
    try {
      const run = await runRestoreTest();
      assert.equal(run.mode ?? run.error?.slice(0, 8), "Faltan 1"); // el objeto que quitó la prueba anterior: la base sí se restauró
      for (const c of open) assert.deepEqual(await c.$queryRawUnsafe("SELECT 1 AS n"), [{ n: 1 }]);
      const left = await db.$queryRawUnsafe<{ n: string }[]>(`SELECT datname AS n FROM pg_database WHERE datname IN ('${other}', '${oldInUse}') OR starts_with(datname, '${restoreTestDbPrefix(mine)}')`);
      assert.deepEqual(left.map((x) => x.n).sort(), [other, oldInUse].sort());
    } finally {
      for (const c of open) await c.end();
    }
  });

  test("aviso: se pierde BACKUP_KEY (o queda cortada) y ya había copias: menú y email, con lo que hay que hacer", async () => {
    const saved = process.env.BACKUP_KEY!;
    const outbox = process.env.MAIL_OUTBOX_DIR = await mkdtemp(path.join(tmpdir(), "pz-key-mail-"));
    process.env.MAIL_OUTBOX_IN_PRODUCTION = "1";
    const { notifyBackupAlertIfDue } = await import("../../src/lib/backup-alert");
    const later = Date.now() + 5 * 24 * 3600 * 1000;
    try {
      await makeUser({ role: "ADMIN" });
      for (const [value, key, text] of [["", "missing", "falta la variable BACKUP_KEY"], [saved.slice(0, 20), "invalid", "BACKUP_KEY no es una clave v"]] as const) {
        process.env.BACKUP_KEY = value;
        await db.appState.deleteMany({ where: { key: "backupAlertMailAt" } });
        assert.equal((await computeBackupAlert()).active, false, "la última es de hoy");
        const alert = await computeBackupAlert(later);
        assert.deepEqual([alert.active, alert.reason, alert.key], [true, "stale", key]);
        assert.ok((await notifyBackupAlertIfDue(later)) > 0);
        const mails = await Promise.all((await readdir(outbox)).map((f) => readFile(path.join(outbox, f), "utf8")));
        assert.ok(mails.some((m) => m.includes(text)), mails.at(-1)?.slice(0, 900));
      }
    } finally {
      process.env.BACKUP_KEY = saved;
      delete process.env.MAIL_OUTBOX_DIR;
      delete process.env.MAIL_OUTBOX_IN_PRODUCTION;
      await rm(outbox, { recursive: true, force: true });
      await db.appState.deleteMany({ where: { key: "backupAlertMailAt" } });
    }
  });

  test("aviso: destino externo configurado sin ninguna subida correcta", async () => {
    const saved = process.env.BACKUP_S3_BUCKET;
    process.env.BACKUP_S3_BUCKET = "";
    try {
      // Configuración a medias: cuenta como destino que nunca ha recibido copia.
      assert.equal((await computeBackupAlert()).reason, "externalNone");
    } finally {
      process.env.BACKUP_S3_BUCKET = saved;
    }
  });
});

describe("referencias entre filas de la misma tabla", () => {
  test("filas que apuntan a otras que van más de un lote después (Task, TaskComment, Column): se restaura igual", async () => {
    // El volcado va en orden físico y una fila editada se va al final: la que apunta a ella puede quedar en un lote
    // anterior. Se reproduce sin depender de cómo coloque Postgres las filas: con los disparadores de las claves
    // foráneas apagados en esta sesión, primero las filas que apuntan y después, lejos, las apuntadas.
    const srcUrl = await newDatabase();
    const src = await connectPg(srcUrl);
    const dir = await tmp();
    const dump = path.join(dir, "pizarro-backup-20261110T030000Z.pzbak");
    const key = randomBytes(32);
    const far = INSERT_ROWS + 100;
    let fks: Awaited<ReturnType<typeof listForeignKeys>>;
    try {
      await applyMigrations(src, MIGRATIONS);
      fks = await listForeignKeys(src);
      // Todas las claves de una tabla a sí misma están cubiertas por esta prueba.
      assert.deepEqual(
        fks.filter((k) => k.child === k.parent).map((k) => `${k.child}.${k.columns.join(",")}`).sort(),
        ["Column.routineTargetColumnId", "Task.blockedById", "Task.recurrenceFromId", "TaskComment.parentId"],
        "¿una autorreferencia nueva? Añádela a esta prueba",
      );
      await src.exec(`
        SET session_replication_role = replica;
        INSERT INTO "User" (id, email, name, "passwordHash", "updatedAt") VALUES ('u1', 'lotes@example.com', 'Lotes', '!', now());
        INSERT INTO "Project" (id, name, "updatedAt") VALUES ('p1', 'Lotes', now());
        INSERT INTO "Column" (id, "projectId", name, position, "routineTargetColumnId")
          SELECT 'col' || i, 'p1', 'C' || i, i, CASE WHEN i = 0 THEN 'col${far}' END FROM generate_series(0, ${far}) i;
        INSERT INTO "Task" (id, "projectId", "columnId", title, position, "updatedAt", "kindId", "blockedById", "recurrenceFromId")
          SELECT 't' || i, 'p1', 'col1', 'T' || i, i, now(), 'kind_funcionalidad',
                 CASE WHEN i = 0 THEN 't${far}' END, CASE WHEN i = 1 THEN 't${far - 1}' END
            FROM generate_series(0, ${far}) i;
        INSERT INTO "TaskComment" (id, "taskId", body, "parentId")
          SELECT 'c' || i, 't2', 'comentario ' || i, CASE WHEN i = 0 THEN 'c${far}' END FROM generate_series(0, ${far}) i;
        SET session_replication_role = origin;
      `);
      await dumpDatabase(src, dump, key);
    } finally {
      await src.end();
    }
    // En la copia, cada fila que apunta va más de un lote (INSERT_ROWS) antes que la apuntada.
    const at = new Map<string, number>();
    let n = 0;
    for await (const line of readLines(dump, key)) {
      const p = splitDataLine(line);
      if (p) at.set(`${p.table}:${(JSON.parse(p.row) as { id: string }).id}`, n++);
    }
    const pairs: [string, string][] = [["Column:col0", `Column:col${far}`], ["Task:t0", `Task:t${far}`], ["Task:t1", `Task:t${far - 1}`], ["TaskComment:c0", `TaskComment:c${far}`]];
    for (const [from, to] of pairs) {
      assert.ok(at.get(to)! - at.get(from)! > INSERT_ROWS, `${from} → ${to}`);
    }
    // La comprobación de la prueba mensual sin base temporal («verify») la da por buena: no falta ninguna fila apuntada.
    assert.ok((await verifyBackupFile(dump, key, { references: fks })).referencesChecked > 3 * far);

    const url = await newDatabase();
    await restoreBackup({ databaseUrl: url, source: parseSource(dump, { localDir: "/nada" }), key, migrationsDir: MIGRATIONS });
    assert.deepEqual(await fingerprint(url), await fingerprint(srcUrl));
    // Las claves foráneas quedan como estaban (no aplazables).
    const sql = await connectPg(url);
    try {
      assert.deepEqual((await listForeignKeys(sql)).filter((k) => k.deferrable).map((k) => k.name), []);
      const [t] = await sql.$queryRawUnsafe<{ b: string; r: string }[]>(`SELECT "blockedById" AS b, (SELECT "recurrenceFromId" FROM "Task" WHERE id = 't1') AS r FROM "Task" WHERE id = 't0'`);
      assert.deepEqual(t, { b: `t${far}`, r: `t${far - 1}` });
      // Y siguen comprobando: una referencia a una tarea que no existe se rechaza al momento.
      await assert.rejects(sql.$executeRawUnsafe(`UPDATE "Task" SET "blockedById" = 'no-existe' WHERE id = 't3'`), /foreign key/);
    } finally {
      await sql.end();
    }
  });

  test("una referencia que de verdad falta: la restauración falla entera y la verificación lo dice", async () => {
    const srcUrl = await newDatabase();
    const src = await connectPg(srcUrl);
    const dir = await tmp();
    const dump = path.join(dir, "pizarro-backup-20261110T040000Z.pzbak");
    const key = randomBytes(32);
    let fks: Awaited<ReturnType<typeof listForeignKeys>>;
    try {
      await applyMigrations(src, MIGRATIONS);
      fks = await listForeignKeys(src);
      await src.exec(`
        SET session_replication_role = replica;
        INSERT INTO "Project" (id, name, "updatedAt") VALUES ('p1', 'Rota', now());
        INSERT INTO "Column" (id, "projectId", name, position) VALUES ('col1', 'p1', 'C', 1);
        INSERT INTO "Task" (id, "projectId", "columnId", title, position, "updatedAt", "kindId", "blockedById")
          VALUES ('t1', 'p1', 'col1', 'T', 1, now(), 'kind_funcionalidad', 'no-existe');
        SET session_replication_role = origin;
      `);
      await dumpDatabase(src, dump, key);
    } finally {
      await src.end();
    }
    await assert.rejects(verifyBackupFile(dump, key, { references: fks }), /1 valores de Task \(blockedById\) apuntan a filas de Task/);
    const url = await newDatabase();
    await assert.rejects(restoreBackup({ databaseUrl: url, source: parseSource(dump, { localDir: "/nada" }), key, migrationsDir: MIGRATIONS }), /foreign key|clave foránea/);
    const sql = await connectPg(url);
    try {
      const [row] = await sql.$queryRawUnsafe<{ n: number }[]>(`SELECT count(*)::int AS n FROM "Project"`);
      assert.equal(row!.n, 0, "nada a medias");
      assert.deepEqual((await listForeignKeys(sql)).filter((k) => k.deferrable).map((k) => k.name), []);
    } finally {
      await sql.end();
    }
  });
});

describe("registros y deshacer fuera de la copia", () => {
  const SEED = `
    INSERT INTO "User" (id, email, name, "passwordHash", "updatedAt") VALUES ('u1', 'logs@example.com', 'Logs', '!', now());
    INSERT INTO "Project" (id, name, "updatedAt") VALUES ('p1', 'Logs', now());
    INSERT INTO "AppLog" (id, level, category, action) SELECT 'l' || i, 'info', 'action', 'tasks.updateTask' FROM generate_series(1, 25) i;
    INSERT INTO "UndoEntry" (id, "userId", "projectId", label, ops) SELECT 'e' || i, 'u1', 'p1', 'Editar', '[]'::jsonb FROM generate_series(1, 7) i;
  `;
  const count = async (sql: Awaited<ReturnType<typeof connectPg>>, table: string) => (await sql.$queryRawUnsafe<{ n: number }[]>(`SELECT count(*)::int AS n FROM "${table}"`))[0]!.n;

  async function seededSource(): Promise<Awaited<ReturnType<typeof connectPg>>> {
    const src = await connectPg(await newDatabase());
    await applyMigrations(src, MIGRATIONS);
    await src.exec(SEED);
    return src;
  }

  test("la copia no trae AppLog ni UndoEntry y al restaurar se vacían aunque la base de destino los tuviera", async () => {
    const src = await seededSource();
    const dump = path.join(await tmp(), "pizarro-backup-20261120T030000Z.pzbak");
    const key = randomBytes(32);
    try {
      const { manifest } = await dumpDatabase(src, dump, key);
      assert.ok(manifest.tables.length > 10);
      assert.ok(manifest.tables.some((t) => t.name === "User"));
      assert.deepEqual(manifest.tables.filter((t) => t.name === "AppLog" || t.name === "UndoEntry"), []);
    } finally {
      await src.end();
    }
    for await (const line of readLines(dump, key)) assert.ok(!/^\{"t":"(AppLog|UndoEntry)"/.test(line));

    // Destino recién migrado con un registro y una entrada de deshacer que apuntan a datos que van a desaparecer.
    const target = await connectPg(await newDatabase());
    try {
      await applyMigrations(target, MIGRATIONS);
      await target.exec(`INSERT INTO "AppLog" (id, level, category, action) VALUES ('viejo', 'info', 'action', 'x')`);
      await restoreDatabase(target, dump, key);
      assert.equal(await count(target, "User"), 1);
      assert.equal(await count(target, "Project"), 1);
      assert.equal(await count(target, "AppLog"), 0);
      assert.equal(await count(target, "UndoEntry"), 0);
    } finally {
      await target.end();
    }
  });

  test("una copia antigua que sí trae AppLog y UndoEntry se verifica y se restaura: se ignoran y quedan vacías", async () => {
    const src = await seededSource();
    const current = path.join(await tmp(), "pizarro-backup-20261120T040000Z.pzbak");
    const old = path.join(await tmp(), "pizarro-backup-20261101T030000Z.pzbak");
    const key = randomBytes(32);
    try {
      const { manifest } = await dumpDatabase(src, current, key);
      // Reconstruye el formato antiguo: las mismas tablas más las dos que entonces se copiaban (al final del orden).
      const rows = new Map<string, string[]>();
      for await (const line of readLines(current, key)) {
        const p = splitDataLine(line);
        if (p) rows.set(p.table, [...(rows.get(p.table) ?? []), p.row]);
      }
      for (const table of ["AppLog", "UndoEntry"]) {
        rows.set(table, (await src.$queryRawUnsafe<{ j: string }[]>(`SELECT row_to_json(t)::text AS j FROM "${table}" t`)).map((r) => r.j));
      }
      async function* oldTables() {
        for (const t of manifest.tables) yield { name: t.name, rows: rows.get(t.name) ?? [] };
        yield { name: "AppLog", rows: rows.get("AppLog")! };
        yield { name: "UndoEntry", rows: rows.get("UndoEntry")! };
      }
      const written = await writeBackupFile({ file: old, key, tables: oldTables(), migration: manifest.migration });
      assert.equal(written.manifest.tables.find((t) => t.name === "AppLog")?.rows, 25);
      assert.equal(written.manifest.tables.find((t) => t.name === "UndoEntry")?.rows, 7);
    } finally {
      await src.end();
    }
    assert.equal((await verifyBackupFile(old, key)).manifest.tables.find((t) => t.name === "UndoEntry")?.rows, 7);

    const url = await newDatabase();
    await restoreBackup({ databaseUrl: url, source: parseSource(old, { localDir: "/nada" }), key, migrationsDir: MIGRATIONS });
    const sql = await connectPg(url);
    try {
      assert.equal(await count(sql, "User"), 1);
      assert.equal(await count(sql, "Project"), 1);
      assert.equal(await count(sql, "AppLog"), 0);
      assert.equal(await count(sql, "UndoEntry"), 0);
    } finally {
      await sql.end();
    }
  });
});
