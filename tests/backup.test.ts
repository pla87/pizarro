import assert from "node:assert/strict";
import { createCipheriv, randomBytes } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { gzipSync } from "node:zlib";
import {
  backupFileName,
  orderTables,
  parseBackupFileName,
  diagnoseBackupKey,
  encryptedWithOtherKey,
  parseBackupKey,
  readLines,
  selectBackupsToKeep,
  splitLines,
  verifyBackupFile,
  writeBackupFile,
  type ReferenceDef,
  type TableBatch,
} from "../src/lib/backup-core";
import { assertFastAsync } from "./timing";

const key = randomBytes(32);

async function* tables(): AsyncGenerator<TableBatch> {
  yield { name: "User", rows: [] };
  yield { name: "User", rows: [JSON.stringify({ id: "u1", name: "Ana «ñ» 日本" }), JSON.stringify({ id: "u2", name: "Luis\nlínea" })] };
  yield { name: "Empty", rows: [] };
  yield { name: "Task", rows: [JSON.stringify({ id: "t1", position: 1.5, tags: ["a"], when: "2026-10-22T10:00:00.000" })] };
}

async function withTmp<T>(fn: (dir: string) => Promise<T>): Promise<T> {
  const dir = await mkdtemp(path.join(tmpdir(), "pz-backup-"));
  try {
    return await fn(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

test("BACKUP_KEY: solo 32 bytes (base64, base64url o hexadecimal)", () => {
  assert.equal(parseBackupKey(undefined), null);
  assert.equal(parseBackupKey(""), null);
  assert.equal(parseBackupKey("   "), null);
  assert.equal(parseBackupKey(randomBytes(16).toString("base64")), null);
  assert.equal(parseBackupKey(randomBytes(33).toString("base64")), null);
  assert.equal(parseBackupKey(randomBytes(16).toString("hex")), null);
  assert.equal(parseBackupKey(randomBytes(33).toString("hex")), null);
  assert.equal(parseBackupKey("no-es-una-clave"), null);
  assert.equal(parseBackupKey(key.toString("base64"))?.length, 32);
});

test("BACKUP_KEY: formas aceptadas dan los mismos 32 bytes", () => {
  // Una clave base64 que ya era válida no cambia de bytes.
  assert.deepEqual(parseBackupKey(key.toString("base64")), key);
  assert.deepEqual(parseBackupKey(key.toString("base64url")), key);
  assert.deepEqual(parseBackupKey(key.toString("hex")), key);
  assert.deepEqual(parseBackupKey(key.toString("hex").toUpperCase()), key);
  // Comillas, espacios y saltos de línea de un .env.
  for (const raw of [`"${key.toString("base64")}"`, `'${key.toString("base64")}'`, `  ${key.toString("base64")}\n`, `"  ${key.toString("hex")} "`, `BACKUP_KEY="${key.toString("base64")}"`, `“${key.toString("base64")}”`]) {
    assert.deepEqual(parseBackupKey(raw), key, raw);
  }
});

test("BACKUP_KEY: diagnóstico sin revelar el valor", () => {
  assert.equal(diagnoseBackupKey(key.toString("base64")), null);
  assert.deepEqual(diagnoseBackupKey(randomBytes(20).toString("hex")), { kind: "hex", chars: 40, quoted: false, spaces: false });
  assert.deepEqual(diagnoseBackupKey(`"${randomBytes(16).toString("base64")}"`), { kind: "base64", chars: 24, bytes: 16, quoted: true, spaces: false });
  assert.equal(diagnoseBackupKey("a b c d")?.spaces, true);
  assert.deepEqual(diagnoseBackupKey("¡clave!"), { kind: "other", chars: 7, quoted: false, spaces: false });
  assert.equal(diagnoseBackupKey("''")?.kind, "empty");
  assert.ok(!JSON.stringify(diagnoseBackupKey("secreto-secreto-secreto")).includes("secreto"));
});

test("cifrar y descifrar: ida y vuelta con manifiesto correcto", async () => {
  await withTmp(async (dir) => {
    const file = path.join(dir, "a.pzbak");
    const { manifest, bytes } = await writeBackupFile({ file, key, tables: tables(), migration: "20261023130000_cuota_copias", now: new Date("2026-10-22T03:00:00Z") });
    assert.ok(bytes > 0);
    assert.equal(manifest.totalRows, 3);
    assert.deepEqual(manifest.tables, [{ name: "User", rows: 2 }, { name: "Empty", rows: 0 }, { name: "Task", rows: 1 }]);
    // El fichero no contiene el texto en claro.
    assert.ok(!(await readFile(file)).includes("Ana"));
    const verified = await verifyBackupFile(file, key);
    assert.deepEqual(verified.manifest, manifest);
    const lines: string[] = [];
    for await (const l of readLines(file, key)) lines.push(l);
    assert.equal(lines.length, 4);
    assert.deepEqual(JSON.parse(lines[0]!), { t: "User", r: { id: "u1", name: "Ana «ñ» 日本" } });
    assert.equal(JSON.parse(lines[1]!).r.name, "Luis\nlínea");
    assert.ok(lines[3]!.startsWith('{"manifest":'));
  });
});

test("con otra clave no se descifra", async () => {
  await withTmp(async (dir) => {
    const file = path.join(dir, "a.pzbak");
    await writeBackupFile({ file, key, tables: tables(), migration: null });
    await assert.rejects(() => verifyBackupFile(file, randomBytes(32)));
  });
});

test("un byte alterado o un fichero truncado se detecta", async () => {
  await withTmp(async (dir) => {
    const file = path.join(dir, "a.pzbak");
    await writeBackupFile({ file, key, tables: tables(), migration: null });
    const good = await readFile(file);
    const flipped = Buffer.from(good);
    flipped[Math.floor(flipped.length / 2)]! ^= 0xff;
    await writeFile(file, flipped);
    await assert.rejects(() => verifyBackupFile(file, key));
    await writeFile(file, good.subarray(0, good.length - 40));
    await assert.rejects(() => verifyBackupFile(file, key));
    await writeFile(file, Buffer.from("no es una copia"));
    await assert.rejects(() => verifyBackupFile(file, key));
  });
});

test("manifiesto: las cuentas deben coincidir con los datos", async () => {
  await withTmp(async (dir) => {
    const file = path.join(dir, "a.pzbak");
    // Se fabrica una copia con un manifiesto mentiroso: se cifra con el mismo formato a mano.
    const { manifest } = await writeBackupFile({ file, key, tables: tables(), migration: null });
    const lies = path.join(dir, "lies.pzbak");
    const lines: string[] = [];
    for await (const l of readLines(file, key)) lines.push(l);
    const fake = { ...manifest, tables: manifest.tables.map((t) => (t.name === "User" ? { ...t, rows: 3 } : t)) };
    lines[lines.length - 1] = JSON.stringify({ manifest: fake });
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", key, iv);
    const body = Buffer.concat([cipher.update(gzipSync(Buffer.from(lines.join("\n") + "\n"))), cipher.final()]);
    await writeFile(lies, Buffer.concat([Buffer.from("PZBK1\n"), iv, body, cipher.getAuthTag()]));
    await assert.rejects(() => verifyBackupFile(lies, key), /manifiesto dice 3 filas/);
  });
});

test("orden de tablas por claves foráneas", () => {
  const { order, cyclic } = orderTables(["Task", "User", "Column", "Project"], [
    { child: "Task", parent: "Column" },
    { child: "Column", parent: "Project" },
    { child: "Task", parent: "User" },
    { child: "Project", parent: "Project" },
  ]);
  assert.equal(cyclic, false);
  assert.ok(order.indexOf("Project") < order.indexOf("Column"));
  assert.ok(order.indexOf("Column") < order.indexOf("Task"));
  assert.ok(order.indexOf("User") < order.indexOf("Task"));
  assert.equal(orderTables(["A", "B"], [{ child: "A", parent: "B" }, { child: "B", parent: "A" }]).cyclic, true);
});

test("nombres de fichero y retención 14 diarias + 6 mensuales", () => {
  const d = new Date("2026-10-22T03:15:00Z");
  const name = backupFileName(d);
  assert.equal(name, "pizarro-backup-20261022T031500Z.pzbak");
  assert.equal(parseBackupFileName(name)?.toISOString(), d.toISOString());
  assert.equal(parseBackupFileName("otra-cosa.pzbak"), null);

  // Una copia al día durante 400 días (más una segunda el último día).
  const names: string[] = [];
  for (let i = 0; i < 400; i++) names.push(backupFileName(new Date(Date.UTC(2026, 9, 22, 3, 0, 0) - i * 86_400_000)));
  names.push(backupFileName(new Date("2026-10-22T20:00:00Z")));
  const keep = selectBackupsToKeep(names, 14, 6, 0);
  // 14 días + (meses distintos de los últimos 6 que no coincidan con esos días).
  const kept = [...keep].sort().reverse();
  assert.ok(keep.has(backupFileName(new Date("2026-10-22T20:00:00Z"))), "la más reciente del día se queda");
  assert.ok(!keep.has(backupFileName(new Date("2026-10-22T03:00:00Z"))), "sin «recientes», la otra del mismo día se descarta");
  const months = new Set(kept.map((n) => parseBackupFileName(n)!.toISOString().slice(0, 7)));
  assert.ok(months.size >= 6);
  assert.ok(kept.length >= 14 && kept.length <= 14 + 6);
  assert.ok(!keep.has(backupFileName(new Date(Date.UTC(2026, 9, 22, 3) - 100 * 86_400_000))), "una copia diaria antigua no se conserva");
  // Por defecto, además, las 3 más recientes siempre: la otra del mismo día también se queda.
  const byDefault = selectBackupsToKeep(names);
  assert.ok(byDefault.has(backupFileName(new Date("2026-10-22T03:00:00Z"))));
  assert.deepEqual([...byDefault].filter((n) => !keep.has(n)), [backupFileName(new Date("2026-10-22T03:00:00Z"))]);
});

test("retención: una copia hecha tras perder los datos no borra la buena del mismo día", () => {
  // La buena de las 03:15 y, el mismo día, la de una base de datos vacía (primera copia tras el arranque).
  const names = ["pizarro-backup-20261101T031500Z.pzbak", "pizarro-backup-20261102T031500Z.pzbak", "pizarro-backup-20261102T110100Z.pzbak"];
  assert.deepEqual([...selectBackupsToKeep(names)].sort(), [...names].sort());
  // Varias copias seguidas el mismo día: se quedan las 3 últimas (y la última de cada día anterior).
  const many = Array.from({ length: 6 }, (_, i) => backupFileName(new Date(Date.UTC(2026, 10, 2, 10 + i))));
  const keep = selectBackupsToKeep(["pizarro-backup-20261101T031500Z.pzbak", ...many]);
  assert.deepEqual([...keep].sort(), ["pizarro-backup-20261101T031500Z.pzbak", ...many.slice(3)].sort());
});

test("copia cortada (sin manifiesto): restaurarla da un mensaje comprensible, no el de OpenSSL", async () => {
  const { parseSource, restoreBackup } = await import("../src/lib/backup-restore");
  await withTmp(async (dir) => {
    const file = path.join(dir, "pizarro-backup-20261101T030000Z.pzbak");
    await writeBackupFile({ file, key, tables: tables(), migration: "20261031120000_job_run" });
    const good = await readFile(file);
    await writeFile(file, good.subarray(0, good.length - 40));
    const explained = (err: Error) => /incompleto o dañado/.test(err.message) && !/Unsupported state|authenticate data/.test(err.message);
    await assert.rejects(verifyBackupFile(file, key), explained);
    await assert.rejects(
      restoreBackup({ databaseUrl: "postgresql://nadie@127.0.0.1:1/nada", source: parseSource(file, { localDir: dir }), key, migrationsDir: path.resolve("prisma/migrations") }),
      explained,
    );
  });
});

test("verificación de referencias: hacia delante valen; si falta la fila apuntada, la copia no se podría restaurar", async () => {
  const refs: ReferenceDef[] = [
    { child: "Task", columns: ["blockedById"], parent: "Task", refColumns: ["id"] },
    { child: "Task", columns: ["projectId"], parent: "Project", refColumns: ["id"] },
    { child: "Comment", columns: ["parentId"], parent: "Comment", refColumns: ["id"] },
  ];
  const row = (o: object) => JSON.stringify(o);
  const data = (dangling: boolean) =>
    async function* (): AsyncGenerator<TableBatch> {
      yield { name: "Project", rows: [row({ id: "p1" })] };
      // t1 apunta a t3, que va después (lo normal tras editar t3); t2 no apunta a nada.
      yield { name: "Task", rows: [row({ id: "t1", projectId: "p1", blockedById: "t3" }), row({ id: "t2", projectId: "p1", blockedById: null })] };
      yield { name: "Task", rows: [row({ id: "t3", projectId: "p1", blockedById: dangling ? "t9" : "t1" })] };
      yield { name: "Comment", rows: [row({ id: "c1", parentId: "c2" }), row({ id: "c2", parentId: null })] };
    };
  await withTmp(async (dir) => {
    const file = path.join(dir, "a.pzbak");
    await writeBackupFile({ file, key, tables: data(false)(), migration: null });
    assert.equal((await verifyBackupFile(file, key, { references: refs })).referencesChecked, 6);
    await writeBackupFile({ file, key, tables: data(true)(), migration: null });
    await assert.rejects(verifyBackupFile(file, key, { references: refs }), /1 valores de Task \(blockedById\) apuntan a filas de Task que no están en la copia/);
    // Sin referencias que comprobar, como antes.
    assert.equal((await verifyBackupFile(file, key)).referencesChecked, 0);
  });
});

test("splitLines: líneas partidas entre trozos, vacías y sin salto final", async () => {
  async function* chunks() {
    yield "ab";
    yield "c\nd";
    yield "\n\nef";
    yield "g";
  }
  const out: string[] = [];
  for await (const l of splitLines(chunks())) out.push(l);
  assert.deepEqual(out, ["abc", "d", "", "efg"]);
});

test("splitLines: una línea enorme en muchos trozos no cuesta tiempo cuadrático (restaurar una fila de 85 MB se colgaba)", async () => {
  const piece = "a".repeat(64 * 1024);
  const n = 400; // 25 MB en trozos de 64 KB
  async function* chunks() {
    for (let i = 0; i < n; i++) yield piece;
    yield "\nfin\n";
  }
  const lens = await assertFastAsync(3000, async () => {
    const out: number[] = [];
    for await (const l of splitLines(chunks())) out.push(l.length);
    return out;
  }, "partir una línea de 25 MB");
  assert.deepEqual(lens, [piece.length * n, 3]);
});

test("saber si una copia se hizo con otra BACKUP_KEY mira solo su principio", async () => {
  await withTmp(async (dir) => {
    const file = path.join(dir, "c.pzbak");
    await writeBackupFile({ file, key, tables: tables(), migration: "m1" });
    assert.equal(await encryptedWithOtherKey(file, key), false);
    assert.equal(await encryptedWithOtherKey(file, randomBytes(32)), true);
    // Sin el final (cortada) se sabe igual: no se descifra entera.
    await writeFile(file, (await readFile(file)).subarray(0, 40));
    assert.equal(await encryptedWithOtherKey(file, key), false);
    // Lo que no es una copia, o no llega, no se marca.
    await writeFile(file, "otra cosa que no es una copia de Pizarro");
    assert.equal(await encryptedWithOtherKey(file, key), false);
    assert.equal(await encryptedWithOtherKey(path.join(dir, "no-existe"), key), false);
  });
});
