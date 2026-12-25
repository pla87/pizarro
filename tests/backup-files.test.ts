import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdir, mkdtemp, readFile, readdir, rm, truncate, utimes, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { promisify } from "node:util";
import { backupStem, decryptChunks, encryptChunks, writeBackupFile, type TableBatch } from "../src/lib/backup-core";
import { backupShrink, checkShrink, copySummary, coreRows, DirDestination, lastGoodCopy, listObjectKeys, listStems, pruneDestination, readManifest, S3Destination, syncBackup, type BackupDestination } from "../src/lib/backup-dest";
import {
  buildManifest,
  decodeManifest,
  encodeManifest,
  fileNameKey,
  hashFiles,
  objectKey,
  safeRelPath,
  scanFiles,
  selectGarbage,
  type FullManifest,
  type ManifestFile,
} from "../src/lib/backup-files";
import { checkObjects, parseSource, resolveStem, restoreFiles } from "../src/lib/backup-restore";
import { isDeleteRefused, S3Client } from "../src/lib/backup-s3";
import { startFakeS3 } from "./fake-s3";

const key = randomBytes(32);
const nameKey = fileNameKey(key);
const tmpDirs: string[] = [];
const tmp = async () => {
  const d = await mkdtemp(path.join(tmpdir(), "pz-bkfiles-"));
  tmpDirs.push(d);
  return d;
};
after(async () => {
  for (const d of tmpDirs) await rm(d, { recursive: true, force: true });
});

async function* chunked(buf: Buffer, size: number): AsyncGenerator<Buffer> {
  for (let i = 0; i < buf.length; i += size) yield buf.subarray(i, i + size);
}
async function collect(src: AsyncIterable<Buffer>): Promise<Buffer> {
  const parts: Buffer[] = [];
  for await (const c of src) parts.push(c);
  return Buffer.concat(parts);
}

test("cifrado en streaming: ida y vuelta con trozos de cualquier tamaño; alterado o con otra clave, falla", async () => {
  const plain = randomBytes(70_000);
  const magic = Buffer.from("PZXX1\n");
  const enc = await collect(encryptChunks(chunked(plain, 1000), key, magic));
  assert.equal(enc.length, plain.length + magic.length + 28);
  for (const size of [1, 7, 16, 17, 4096, 1 << 20]) assert.ok((await collect(decryptChunks(chunked(enc, size), key, magic))).equals(plain));
  const bad = Buffer.from(enc);
  bad[100] = bad[100]! ^ 1;
  await assert.rejects(collect(decryptChunks(chunked(bad, 999), key, magic)));
  await assert.rejects(collect(decryptChunks(chunked(enc, 999), randomBytes(32), magic)));
  await assert.rejects(collect(decryptChunks(chunked(enc.subarray(0, 20), 5), key, magic)), /corto/);
});

const sampleManifest = (stem: string, files: ManifestFile[]): FullManifest =>
  buildManifest({
    stem,
    dbFile: `${stem}.pzbak`,
    dbBytes: 10,
    dbSha256: "a".repeat(64),
    db: { version: 1, createdAt: "2026-10-25T03:00:00.000Z", migration: "20261031120000_job_run", build: null, tables: [{ name: "User", rows: 2 }], totalRows: 2, sha256: "b".repeat(64) },
    files,
  });

test("manifiesto: codificar y decodificar; clave equivocada o entrada peligrosa, error", async () => {
  const files: ManifestFile[] = [{ p: "abc.webp", s: 3, h: "c".repeat(64), o: "d".repeat(64) }, { p: "releases/x.bin", s: 5, h: "e".repeat(64), o: "f".repeat(64) }];
  const m = sampleManifest("pizarro-backup-20261025T030000Z", files);
  assert.equal(m.fileCount, 2);
  assert.equal(m.fileBytes, 8);
  const bytes = await encodeManifest(m, key);
  assert.ok(!bytes.includes("releases/x.bin"));
  assert.deepEqual(await decodeManifest(bytes, key), m);
  await assert.rejects(decodeManifest(bytes, randomBytes(32)), /BACKUP_KEY/);
  const evil = await encodeManifest({ ...m, files: [{ ...files[0]!, p: "../../etc/passwd" }], fileCount: 1 }, key);
  await assert.rejects(decodeManifest(evil, key), /inválida/);
});

test("rutas seguras y nombres de copia", () => {
  for (const ok of ["a.webp", "releases/b.bin", "docs/p1/informe final.pdf"]) assert.ok(safeRelPath(ok), ok);
  for (const bad of ["", "/etc/x", "../x", "a/../b", "a//b", "a\\b", "./a"]) assert.ok(!safeRelPath(bad), bad);
  assert.equal(backupStem("pizarro-backup-20261025T030000Z.pzman"), "pizarro-backup-20261025T030000Z");
  assert.equal(backupStem("pizarro-backup-20261025T030000Z.pzbak.json"), "pizarro-backup-20261025T030000Z");
  assert.equal(backupStem("status.json"), null);
});

test("recolección de basura: solo objetos que ningún manifiesto conservado nombra", () => {
  const id = (c: string) => c.repeat(64);
  const present = [objectKey(id("a")), objectKey(id("b")), objectKey(id("c")), "files/zz/raro", "otro.txt"];
  const garbage = selectGarbage(present, [{ files: [{ o: id("a") }] }, { files: [{ o: id("c") }, { o: id("a") }] }]);
  assert.deepEqual(garbage, [objectKey(id("b"))]);
  assert.deepEqual(selectGarbage(present, []), [objectKey(id("a")), objectKey(id("b")), objectKey(id("c"))]);
});

test("recorrido de UPLOAD_DIR: sin backups/, temporales ni ocultos; la caché evita releer", async () => {
  const root = await tmp();
  await mkdir(path.join(root, "backups/files/aa"), { recursive: true });
  await mkdir(path.join(root, "releases"), { recursive: true });
  await mkdir(path.join(root, "documentos/p1"), { recursive: true });
  await writeFile(path.join(root, "a1.webp"), "uno");
  await writeFile(path.join(root, "a1.thumb.webp"), "mini");
  await writeFile(path.join(root, "a2.bin.123.tmp"), "temporal");
  await writeFile(path.join(root, ".oculto"), "x");
  await writeFile(path.join(root, "releases/r1.bin"), "release");
  await writeFile(path.join(root, "documentos/p1/acta.pdf"), "pdf");
  await writeFile(path.join(root, "backups/status.json"), "{}");
  const files = await scanFiles(root, [path.join(root, "backups")]);
  assert.deepEqual(files.map((f) => f.rel), ["a1.thumb.webp", "a1.webp", "documentos/p1/acta.pdf", "releases/r1.bin"]);
  const first = await hashFiles(files, {}, nameKey);
  assert.equal(first.hashed, 4);
  const second = await hashFiles(files, first.index, nameKey);
  assert.equal(second.hashed, 0);
  assert.deepEqual(second.entries, first.entries);
  // Cambia un fichero (y su fecha): solo ese se vuelve a leer.
  await writeFile(path.join(root, "a1.webp"), "UNO!");
  await utimes(path.join(root, "a1.webp"), new Date(), new Date(Date.now() + 5000));
  const third = await hashFiles(await scanFiles(root, [path.join(root, "backups")]), second.index, nameKey);
  assert.equal(third.hashed, 1);
});

async function* oneTable(): AsyncGenerator<TableBatch> {
  yield { name: "User", rows: [JSON.stringify({ id: "u1" })] };
}

/** Prepara UPLOAD_DIR con ficheros y una copia (volcado + manifiesto) con fecha `at`. */
async function makeBackup(root: string, backups: string, at: Date, opts: { localFiles?: boolean; tables?: () => AsyncGenerator<TableBatch> } = {}): Promise<{ manifest: FullManifest; bytes: Buffer; dumpFile: string }> {
  const stem = `pizarro-backup-${at.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "")}`;
  const dumpFile = path.join(backups, `${stem}.pzbak`);
  await mkdir(backups, { recursive: true });
  const { manifest: dbm, bytes } = await writeBackupFile({ file: dumpFile, key, tables: (opts.tables ?? oneTable)(), migration: "20261031120000_job_run", now: at });
  const { entries } = await hashFiles(await scanFiles(root, [backups]), {}, nameKey);
  const { fileSha256 } = await import("../src/lib/backup-core");
  const manifest = buildManifest({ stem, dbFile: `${stem}.pzbak`, dbBytes: bytes, dbSha256: await fileSha256(dumpFile), db: dbm, files: entries, localFiles: opts.localFiles });
  return { manifest, bytes: await encodeManifest(manifest, key), dumpFile };
}

const dumpOf = (m: FullManifest, file: string) => ({ size: m.db.bytes, open: () => createReadStream(file) });

test("destinos: subida incremental, reanudación, retención y restauración de ficheros (carpeta y S3 falso)", async () => {
  const s3 = await startFakeS3({ accessKeyId: "AKIDTEST", secretAccessKey: "secreto-de-prueba", pageSize: 2 });
  try {
    const root = await tmp();
    const backups = path.join(root, "backups");
    await mkdir(path.join(root, "releases"), { recursive: true });
    await writeFile(path.join(root, "a1.webp"), randomBytes(50_000));
    await writeFile(path.join(root, "a2.bin"), randomBytes(1234));
    await writeFile(path.join(root, "copia-de-a2.bin"), await readFile(path.join(root, "a2.bin"))); // mismo contenido: un objeto
    await writeFile(path.join(root, "releases/r1.bin"), "release");
    const local = new DirDestination("local", backups, true);
    const s3dest = new S3Destination(new S3Client({ endpoint: s3.endpoint, bucket: s3.bucket, region: "auto", accessKeyId: "AKIDTEST", secretAccessKey: "secreto-de-prueba", prefix: "pizarro/" }));
    const ext = new DirDestination("dir", await tmp(), true);

    const b1 = await makeBackup(root, backups, new Date("2026-10-01T03:00:00Z"));
    assert.equal(b1.manifest.fileCount, 4);
    const r1 = await syncBackup(local, b1.manifest, b1.bytes, dumpOf(b1.manifest, b1.dumpFile), { key, uploadRoot: root });
    assert.equal(r1.uploaded, 3);
    const store = { dest: local as BackupDestination, keys: await listObjectKeys(local) };
    // Al externo, desde el almacén local (ya cifrado) y desde UPLOAD_DIR.
    for (const dest of [s3dest, ext] as BackupDestination[]) {
      const r = await syncBackup(dest, b1.manifest, b1.bytes, dumpOf(b1.manifest, b1.dumpFile), { key, uploadRoot: root, store: dest === ext ? undefined : store });
      assert.deepEqual([r.uploaded, r.skipped], [3, 0]);
    }
    assert.ok([...s3.objects.keys()].every((k) => k.startsWith("pizarro/")));
    assert.ok(s3.objects.has(`pizarro/${b1.manifest.stem}.pzman`));
    assert.ok(![...s3.objects.values()].some((v) => v.includes("release")), "nada en claro en el destino");

    // Segunda copia con un fichero nuevo: solo sube ese. Si se corta a medias, la siguiente reanuda.
    await writeFile(path.join(root, "a3.webp"), randomBytes(3000));
    await writeFile(path.join(root, "a4.webp"), randomBytes(3000));
    const b2 = await makeBackup(root, backups, new Date("2026-10-02T03:00:00Z"));
    let puts = 0;
    s3.failIf = (method, k) => method === "PUT" && k.includes("files/") && ++puts > 1;
    await assert.rejects(syncBackup(s3dest, b2.manifest, b2.bytes, dumpOf(b2.manifest, b2.dumpFile), { key, uploadRoot: root }), /HTTP 500/);
    assert.ok(!s3.objects.has(`pizarro/${b2.manifest.stem}.pzman`), "sin manifiesto si falla");
    s3.failIf = null;
    const r2 = await syncBackup(s3dest, b2.manifest, b2.bytes, dumpOf(b2.manifest, b2.dumpFile), { key, uploadRoot: root });
    assert.deepEqual([r2.uploaded, r2.skipped], [1, 4]);
    assert.deepEqual((await listStems(s3dest)).map((s) => s.stem), [b2.manifest.stem, b1.manifest.stem]);
    assert.equal((await readManifest(s3dest, b2.manifest.stem, key)).fileCount, 6);

    // Retención: con 1 diaria, 0 mensuales y 0 recientes se borra la copia del día 1 y el objeto que solo ella nombraba.
    await rm(path.join(root, "a1.webp"));
    const b3 = await makeBackup(root, backups, new Date("2026-10-03T03:00:00Z"));
    await syncBackup(s3dest, b3.manifest, b3.bytes, dumpOf(b3.manifest, b3.dumpFile), { key, uploadRoot: root, store });
    // (Con las 3 recientes de siempre no se borraría ninguna.)
    assert.deepEqual([(await pruneDestination(s3dest, key, { daily: 1, monthly: 0 })).removedBackups], [0]);
    const pruned = await pruneDestination(s3dest, key, { daily: 1, monthly: 0, recent: 0 });
    assert.deepEqual([pruned.removedBackups, pruned.removedObjects, pruned.gcSkipped], [2, 1, null]);
    assert.equal((await listObjectKeys(s3dest)).size, 4);

    // Restaurar los ficheros de la última copia desde S3 en una carpeta vacía: iguales a los originales.
    const target = await tmp();
    const m3 = await readManifest(s3dest, b3.manifest.stem, key);
    const res = await restoreFiles(s3dest, m3, target, key);
    assert.deepEqual([res.restored, res.skipped], [5, 0]);
    for (const f of m3.files) assert.ok((await readFile(path.join(target, f.p))).equals(await readFile(path.join(root, f.p))), f.p);
    // Repetirla no vuelve a descargar nada; un objeto alterado se rechaza.
    assert.equal((await restoreFiles(s3dest, m3, target, key)).skipped, 5);
    const victim = `pizarro/${objectKey(m3.files.find((f) => f.p === "releases/r1.bin")!.o)}`;
    const bad = Buffer.from(s3.objects.get(victim)!);
    bad[bad.length - 20] = bad[bad.length - 20]! ^ 1;
    s3.objects.set(victim, bad);
    await rm(path.join(target, "releases/r1.bin"));
    // …pero no impide restaurar los demás (antes se paraba ahí y no había forma de saltarlo), ni uno que ya no está.
    const absent = m3.files.find((f) => f.p === "a3.webp")!;
    s3.objects.delete(`pizarro/${objectKey(absent.o)}`);
    const target2 = await tmp();
    const partial = await restoreFiles(s3dest, m3, target2, key);
    assert.deepEqual([partial.restored, partial.failed.map((f) => f.path).sort()], [3, ["a3.webp", "releases/r1.bin"]]);
    assert.deepEqual((await restoreFiles(s3dest, m3, target, key)).failed.map((f) => f.path), ["releases/r1.bin"]);
    await assert.rejects(readFile(path.join(target, "releases/r1.bin")), "no queda un fichero a medias");
    // Lo que afecta a todos sí para: un almacenamiento que falla no se confunde con ficheros perdidos.
    s3.failIf = (method, k) => method === "GET" && k.includes("files/");
    await assert.rejects(restoreFiles(s3dest, m3, await tmp(), key), /HTTP 500/);
    s3.failIf = null;

    // Firma: con otra clave secreta, S3 responde 403 y el error no muestra secretos.
    const wrong = new S3Client({ endpoint: s3.endpoint, bucket: s3.bucket, region: "auto", accessKeyId: "AKIDTEST", secretAccessKey: "otra-clave", prefix: "" });
    await assert.rejects(wrong.head("x"), (err: Error) => /403/.test(err.message) && !err.message.includes("otra-clave"));
  } finally {
    await s3.close();
  }
});

test("un fichero borrado durante la copia que tiene otro igual en disco: el contenido se guarda desde ese", async () => {
  const root = await tmp();
  const backups = path.join(root, "backups");
  await mkdir(backups, { recursive: true });
  for (const n of ["a.bin", "b.bin"]) await writeFile(path.join(root, n), "igual");
  const b = await makeBackup(root, backups, new Date("2026-10-01T03:00:00Z"));
  await rm(path.join(root, "a.bin"));
  const dest = new DirDestination("dir", await tmp(), true);
  const r = await syncBackup(dest, b.manifest, b.bytes, dumpOf(b.manifest, b.dumpFile), { key, uploadRoot: root });
  assert.deepEqual([r.missing, r.uploaded], [undefined, 1]);
  const target = await tmp();
  const saved = await readManifest(dest, b.manifest.stem, key);
  assert.deepEqual((await restoreFiles(dest, saved, target, key)).failed, []);
  assert.equal(await readFile(path.join(target, "b.bin"), "utf8"), "igual");
  // Un almacenamiento que no contesta para: no se da cada fichero por perdido (eran minutos de espera por cada uno).
  const hung = Object.assign(Object.create(dest) as DirDestination, { get: () => { throw Object.assign(new Error("Sin respuesta de S3 en 60 s."), { code: "ETIMEDOUT" }); } });
  await assert.rejects(restoreFiles(hung, saved, await tmp(), key), /Sin respuesta/);
});

test("un fichero borrado mientras se hace la copia no se promete en su manifiesto (restaurarla fallaba)", async () => {
  const root = await tmp();
  const backups = path.join(root, "backups");
  await mkdir(backups, { recursive: true });
  for (const n of ["a.bin", "b.bin", "c.bin"]) await writeFile(path.join(root, n), n);
  const b = await makeBackup(root, backups, new Date("2026-10-01T03:00:00Z"));
  await rm(path.join(root, "b.bin"));
  const dest = new DirDestination("dir", await tmp(), true);
  const r = await syncBackup(dest, b.manifest, b.bytes, dumpOf(b.manifest, b.dumpFile), { key, uploadRoot: root });
  assert.equal(r.missing, 1);
  const saved = await readManifest(dest, b.manifest.stem, key);
  assert.deepEqual([saved.files.map((f) => f.p), saved.fileCount, saved.fileBytes], [["a.bin", "c.bin"], 2, 10]);
  assert.deepEqual((await restoreFiles(dest, saved, await tmp(), key)).failed, []);
  // Repetir la subida no reescribe el manifiesto (con un bloqueo de retención fallaría).
  assert.equal((await syncBackup(dest, b.manifest, b.bytes, dumpOf(b.manifest, b.dumpFile), { key, uploadRoot: root })).bytes, 0);
});

test("origen de la restauración: el nombre a secas es la carpeta local, una carpeta que no existe se dice y un .pzman sin su .pzbak también", async () => {
  const root = await tmp();
  const stem = "pizarro-backup-20261001T030000Z";
  assert.equal(parseSource(stem, { localDir: root }).dest.id, "local");
  await writeFile(path.join(root, `${stem}.pzman`), "x");
  await assert.rejects(resolveStem(parseSource(stem, { localDir: root })), /Falta el volcado de la base de datos \(.*\.pzbak\)/);
  const env = { BACKUP_EXTERNAL_DIR: path.join(root, "sin-montar") };
  await assert.rejects(resolveStem(parseSource("external:latest", { localDir: root, env })), /sin-montar no existe aquí.*compose\.override\.yml/);
});

test("copia mucho menor que la del destino: se detecta con mínimos (filas y ficheros)", async () => {
  assert.equal(backupShrink({ rows: 10, fileCount: 0 }, { rows: 499, fileCount: 19 }), null, "destino pequeño: no se compara");
  assert.deepEqual(backupShrink({ rows: 40, fileCount: 30 }, { rows: 5000, fileCount: 30 }), { what: "rows", local: 40, remote: 5000 });
  assert.deepEqual(backupShrink({ rows: 5000, fileCount: 2 }, { rows: 5000, fileCount: 20 }), { what: "files", local: 2, remote: 20 });
  assert.equal(backupShrink({ rows: 2500, fileCount: 10 }, { rows: 5000, fileCount: 20 }), null, "la mitad justa no bloquea");
  assert.equal(backupShrink({ rows: 9000, fileCount: 90 }, { rows: 5000, fileCount: 20 }), null);

  // Contra un destino de verdad: la última copia con manifiesto manda; la misma copia o un destino vacío, nada.
  const root = await tmp();
  for (let i = 0; i < 24; i++) await writeFile(path.join(root, `f${i}.bin`), randomBytes(100));
  const backups = path.join(root, "backups");
  const dest = new DirDestination("dir", await tmp(), true);
  const good = await makeBackup(root, backups, new Date("2026-11-02T03:15:00Z"));
  assert.deepEqual(await checkShrink(dest, good.manifest, key), { problem: null });
  await syncBackup(dest, good.manifest, good.bytes, dumpOf(good.manifest, good.dumpFile), { key, uploadRoot: root });
  assert.deepEqual(await checkShrink(dest, good.manifest, key), { problem: null });
  const empty = await tmp();
  const bad = await makeBackup(empty, path.join(empty, "backups"), new Date("2026-11-02T11:01:00Z"));
  assert.equal(bad.manifest.fileCount, 0);
  assert.deepEqual((await checkShrink(dest, bad.manifest, key)).problem, { what: "files", local: 0, remote: 24, stem: good.manifest.stem });
  // Manifiesto del destino ilegible (se ha cambiado BACKUP_KEY): vale lo que se sabía de esa copia.
  const newKey = randomBytes(32);
  const { stem, ...known } = copySummary(good.manifest);
  assert.deepEqual(await checkShrink(dest, bad.manifest, newKey, { [stem]: known }), { problem: { what: "files", local: 0, remote: 24, stem } });
  // Si no se sabía nada (otra máquina), un volcado pequeño no se compara y se dice…
  const other = await checkShrink(dest, bad.manifest, newKey);
  assert.equal(other.problem, null);
  assert.match(other.unreadable ?? "", new RegExp(good.manifest.stem));
  // …y uno que ocupaba más del doble bloquea.
  await writeFile(path.join(dest.root, `${stem}.pzbak`), randomBytes(300_000));
  const smaller = await checkShrink(dest, bad.manifest, newKey);
  assert.deepEqual(smaller.problem, { what: "size", local: bad.manifest.db.bytes, remote: 300_000, stem });
  assert.equal((await checkShrink(dest, { ...bad.manifest, db: { ...bad.manifest.db, bytes: 150_000 } }, newKey)).problem, null, "la mitad justa no bloquea");

  // El destino deja de contestar justo al leer ese manifiesto: no es otra clave ni una copia menor, es la red.
  for (const [err, cut] of [
    [Object.assign(new Error("Sin respuesta de S3 en 60 s."), { code: "ETIMEDOUT" }), true],
    [Object.assign(new Error("S3 GET: HTTP 503"), { status: 503, code: "SlowDown" }), true],
    [Object.assign(new Error("S3 GET: HTTP 403"), { status: 403, code: "AccessDenied" }), false],
  ] as const) {
    const mute: BackupDestination = { id: "dir", label: "x", files: true, put: (k, b) => dest.put(k, b), get: () => Promise.reject(err), head: (k) => dest.head(k), delete: (k) => dest.delete(k), list: (p, o) => dest.list(p, o) };
    if (cut) await assert.rejects(checkShrink(mute, bad.manifest, key), err);
    else assert.equal((await checkShrink(mute, bad.manifest, key)).problem?.what, "size", "una clave sin permiso para leer se queda como estaba");
    assert.equal((await checkShrink(mute, bad.manifest, key, { [stem]: known })).problem?.what, "files", "lo que se sabe de esa copia sigue valiendo");
  }
});

test("última copia buena: una copia mucho menor que la última buena no la sustituye; aceptar la reducción vuelve a empezar", () => {
  const c = (day: number, core: number | null, fileCount: number, rows = 100_000) => ({ stem: `pizarro-backup-202611${String(day).padStart(2, "0")}T031500Z`, rows, fileCount, core });
  assert.deepEqual(lastGoodCopy([]), { good: null, shrink: null });
  // Crece o se mantiene: la más reciente es la buena.
  assert.deepEqual(lastGoodCopy([c(1, 100, 30), c(2, 120, 31), c(3, 60, 30)]), { good: c(3, 60, 30).stem, shrink: null });
  // Se vacía la base de datos: las copias vacías nunca son buenas, aunque haya muchas (desordenadas a propósito).
  const lost = [c(5, 3, 30), c(1, 100, 30), c(6, 3, 30), c(2, 110, 30), c(4, 3, 30)];
  assert.deepEqual(lastGoodCopy(lost), { good: c(2, 0, 0).stem, shrink: { what: "core", local: 3, remote: 110, stem: c(6, 0, 0).stem, goodStem: c(2, 0, 0).stem } });
  // Se pierden los ficheros (la base de datos sigue).
  assert.deepEqual(lastGoodCopy([c(1, 100, 30), c(2, 100, 0)]).shrink, { what: "files", local: 0, remote: 30, stem: c(2, 0, 0).stem, goodStem: c(1, 0, 0).stem });
  // Manifiestos sin cuentas por tabla: total de filas.
  assert.equal(lastGoodCopy([c(1, null, 0, 5000), c(2, null, 0, 40)]).shrink?.what, "rows");
  // Se recupera (restaurada): vuelve a ser buena y el aviso desaparece.
  assert.deepEqual(lastGoodCopy([...lost, c(7, 105, 30)]), { good: c(7, 0, 0).stem, shrink: null });
  // Instalación pequeña: por debajo de los mínimos no se compara.
  assert.deepEqual(lastGoodCopy([c(1, 40, 10), c(2, 1, 0)]), { good: c(2, 0, 0).stem, shrink: null });
  // Reducción confirmada desde el día 4: las anteriores no cuentan y la de ese día es la referencia.
  assert.deepEqual(lastGoodCopy(lost, c(4, 0, 0).stem), { good: c(6, 0, 0).stem, shrink: null });
});

test("lista de copias solo por nombre: sin el tamaño de cada fichero", async () => {
  const dir = await tmp();
  await writeFile(path.join(dir, "pizarro-backup-20261101T031500Z.pzbak"), randomBytes(50));
  await writeFile(path.join(dir, "pizarro-backup-20261101T031500Z.pzman"), randomBytes(10));
  await writeFile(path.join(dir, "pizarro-backup-20261102T031500Z.pzbak"), randomBytes(70));
  const dest = new DirDestination("local", dir, true);
  assert.deepEqual((await listStems(dest)).map((s) => [s.stem.slice(15, 23), s.dumpBytes, s.partial]), [["20261102", 70, true], ["20261101", 50, false]]);
  assert.deepEqual((await listStems(dest, { sizes: false })).map((s) => [s.stem.slice(15, 23), s.dumpBytes, s.partial]), [["20261102", 0, true], ["20261101", 0, false]]);
});

test("retención en carpetas: borra los temporales abandonados de más de 24 h (raíz y files/), no los recientes", async () => {
  const root = await tmp();
  const dest = new DirDestination("dir", root, true);
  await mkdir(path.join(root, "files", "ab"), { recursive: true });
  const old = new Date(Date.now() - 25 * 3600 * 1000);
  const stale = ["pizarro-backup-20261101T031500Z.pzbak.123.tmp", "files/ab/abcdef.456.tmp"];
  const fresh = ["pizarro-backup-20261102T031500Z.pzbak.789.tmp", "files/ab/fedcba.1.tmp"];
  for (const f of [...stale, ...fresh]) await writeFile(path.join(root, f), "x");
  for (const f of stale) await utimes(path.join(root, f), old, old);
  await writeFile(path.join(root, "notas.txt"), "no es nuestro");
  await utimes(path.join(root, "notas.txt"), old, old);
  const pruned = await pruneDestination(dest, key);
  assert.equal(pruned.removedTemp, 2);
  const exists = (p: string) => readFile(path.join(root, p)).then(() => true, () => false);
  for (const f of stale) assert.equal(await exists(f), false, f);
  for (const f of [...fresh, "notas.txt"]) assert.equal(await exists(f), true, f);
});

test("BACKUP_LOCAL_FILES: automático según haya destino externo; 1/0 lo fuerzan", async () => {
  const { localFilesEnabled } = await import("../src/lib/backup-dest");
  assert.equal(localFilesEnabled({}), true);
  assert.equal(localFilesEnabled({ BACKUP_EXTERNAL_DIR: "/copias" }), false);
  assert.equal(localFilesEnabled({ BACKUP_EXTERNAL_DIR: "/copias", BACKUP_LOCAL_FILES: "1" }), true);
  assert.equal(localFilesEnabled({ BACKUP_LOCAL_FILES: "0" }), false);
});

test("aviso de copia menor: compara personas, proyectos y tareas, no el total de filas (con manifiestos antiguos, el total)", async () => {
  // Se vacían los registros (AppLog, deshacer, sesiones, avisos): menos filas, mismo contenido. No es una pérdida.
  assert.equal(backupShrink({ rows: 3000, fileCount: 0, core: 300 }, { rows: 20_000, fileCount: 0, core: 310 }), null);
  assert.deepEqual(backupShrink({ rows: 20_000, fileCount: 0, core: 12 }, { rows: 20_000, fileCount: 0, core: 300 }), { what: "core", local: 12, remote: 300 });
  assert.equal(backupShrink({ rows: 10, fileCount: 0, core: 3 }, { rows: 5000, fileCount: 0, core: 40 }), null, "destino con poco contenido: no se compara");
  assert.deepEqual(backupShrink({ rows: 40, fileCount: 0, core: 3 }, { rows: 5000, fileCount: 0, core: null }), { what: "rows", local: 40, remote: 5000 }, "manifiesto antiguo: el total");
  assert.equal(coreRows({ counts: { User: 2, Project: 3, Task: 10, AppLog: 1000 } }), 15);
  assert.equal(coreRows({}), null);

  // Con manifiestos de verdad: el destino tiene muchos registros; la copia nueva, los mismos datos y casi ningún registro.
  const rows = (n: number, prefix: string) => Array.from({ length: n }, (_, i) => JSON.stringify({ id: `${prefix}${i}` }));
  const tablesWith = (logs: number) =>
    async function* (): AsyncGenerator<TableBatch> {
      yield { name: "User", rows: rows(5, "u") };
      yield { name: "Project", rows: rows(5, "p") };
      yield { name: "Task", rows: rows(100, "t") };
      yield { name: "AppLog", rows: rows(logs, "l") };
    };
  const root = await tmp();
  const dest = new DirDestination("dir", await tmp(), true);
  const before = await makeBackup(root, path.join(root, "backups"), new Date("2026-11-03T03:00:00Z"), { tables: tablesWith(2000) });
  assert.deepEqual(before.manifest.db.counts, { User: 5, Project: 5, Task: 100, AppLog: 2000 });
  await syncBackup(dest, before.manifest, before.bytes, dumpOf(before.manifest, before.dumpFile), { key, uploadRoot: root });
  const after = await makeBackup(root, path.join(root, "backups"), new Date("2026-11-04T03:00:00Z"), { tables: tablesWith(10) });
  assert.deepEqual(await checkShrink(dest, after.manifest, key), { problem: null });
  const lost = await makeBackup(root, path.join(root, "backups"), new Date("2026-11-04T04:00:00Z"), {
    tables: async function* () {
      yield { name: "User", rows: rows(1, "u") };
      yield { name: "AppLog", rows: rows(5000, "l") };
    },
  });
  assert.deepEqual((await checkShrink(dest, lost.manifest, key)).problem, { what: "core", local: 1, remote: 110, stem: before.manifest.stem });
});

test("almacén local que deja de guardar ficheros (destino externo nuevo): no se vacía de golpe, sino con la retención", async () => {
  const root = await tmp();
  const backups = path.join(root, "backups");
  await writeFile(path.join(root, "f1.bin"), randomBytes(300));
  await writeFile(path.join(root, "f2.bin"), randomBytes(300));
  const withFiles = new DirDestination("local", backups, true);
  for (const at of ["2026-10-01T03:00:00Z", "2026-10-02T03:00:00Z"]) {
    const b = await makeBackup(root, backups, new Date(at)); // sin localFiles: como los manifiestos anteriores
    await syncBackup(withFiles, b.manifest, b.bytes, dumpOf(b.manifest, b.dumpFile), { key, uploadRoot: root });
  }
  assert.equal((await listObjectKeys(withFiles)).size, 2);
  // Se configura un destino externo: el local ya no guarda ficheros (BACKUP_LOCAL_FILES automático).
  const noFiles = new DirDestination("local", backups, false);
  await writeFile(path.join(root, "f3.bin"), randomBytes(300));
  const b3 = await makeBackup(root, backups, new Date("2026-10-03T03:00:00Z"), { localFiles: false });
  assert.equal((await syncBackup(noFiles, b3.manifest, b3.bytes, dumpOf(b3.manifest, b3.dumpFile), { key, uploadRoot: root })).uploaded, 0);
  // La retención normal: las copias que guardaban ficheros siguen ahí y retienen los suyos.
  const kept = await pruneDestination(noFiles, key);
  assert.deepEqual([kept.removedBackups, kept.removedObjects, kept.gcSkipped], [0, 0, null]);
  assert.equal((await listObjectKeys(noFiles)).size, 2, "las copias anteriores se pueden seguir restaurando con sus ficheros");
  // Cuando la retención las borra, sus objetos se van con ellas (la nueva no retiene nada en este almacén).
  const later = await pruneDestination(noFiles, key, { daily: 1, monthly: 0, recent: 0 });
  assert.deepEqual([later.removedBackups, later.removedObjects], [2, 2]);
  assert.equal((await listObjectKeys(noFiles)).size, 0);
});

test("copia cortada entre el volcado y el manifiesto: no es la última, no cuenta para la retención y se borra a las 24 h", async () => {
  const { resolveStem } = await import("../src/lib/backup-restore");
  const root = await tmp();
  const backups = path.join(root, "backups");
  const dest = new DirDestination("dir", await tmp(), true);
  const good: string[] = [];
  for (const at of ["2026-11-01T03:00:00Z", "2026-11-02T03:00:00Z"]) {
    const b = await makeBackup(root, backups, new Date(at));
    await syncBackup(dest, b.manifest, b.bytes, dumpOf(b.manifest, b.dumpFile), { key, uploadRoot: root });
    good.push(b.manifest.stem);
  }
  // Una copia de una versión antigua (solo volcado, anterior a todas) y otra cortada a medias (solo volcado, posterior).
  const legacy = "pizarro-backup-20260901T030000Z";
  const cut = "pizarro-backup-20261103T030000Z";
  for (const stem of [legacy, cut]) await writeFile(path.join(dest.root, `${stem}.pzbak`), await readFile(path.join(backups, `${good[0]}.pzbak`)));
  assert.deepEqual(
    (await listStems(dest)).map((s) => [s.stem, s.hasManifest, s.partial]),
    [[cut, false, true], [good[1], true, false], [good[0], true, false], [legacy, false, false]],
  );
  assert.equal((await resolveStem({ dest, stem: "latest" })).stem, good[1], "«latest» es la última completa");
  // Con las 2 más recientes: se conservan las dos buenas (la cortada no ocupa sitio) y se borra la antigua; la cortada
  // aún no tiene 24 h.
  const now = Date.parse("2026-11-03T12:00:00Z");
  const first = await pruneDestination(dest, key, { daily: 0, monthly: 0, recent: 2, now });
  assert.equal(first.removedBackups, 1);
  assert.deepEqual((await listStems(dest)).map((s) => s.stem), [cut, good[1], good[0]]);
  const second = await pruneDestination(dest, key, { daily: 0, monthly: 0, recent: 2, now: now + 24 * 3600 * 1000 });
  assert.equal(second.removedBackups, 1);
  assert.deepEqual((await listStems(dest)).map((s) => s.stem), [good[1], good[0]]);
});

test("copia hecha con el reloj adelantado: no es «la última» si hay otras, y no se borra ni quita sitio a las demás", async () => {
  const DAY = 24 * 3600 * 1000;
  const root = await tmp();
  for (let i = 0; i < 24; i++) await writeFile(path.join(root, `f${i}.bin`), randomBytes(50));
  const backups = path.join(root, "backups");
  const dest = new DirDestination("dir", await tmp(), true);
  const add = async (ms: number) => {
    const b = await makeBackup(root, backups, new Date(ms));
    await syncBackup(dest, b.manifest, b.bytes, dumpOf(b.manifest, b.dumpFile), { key, uploadRoot: root });
    return b.manifest.stem;
  };
  const latest = async () => (await resolveStem({ dest, stem: "latest" })).stem;
  const now = Date.now();
  // Solo copias futuras: se usan, la más reciente primero.
  const far = await add(now + 91 * DAY);
  const future = await add(now + 90 * DAY);
  assert.equal(await latest(), far);
  // Con copias normales, detrás de todas.
  const old = await add(now - 2 * DAY);
  const last = await add(now - DAY);
  assert.deepEqual((await listStems(dest)).map((s) => s.stem), [last, old, far, future]);
  assert.equal(await latest(), last);
  assert.equal((await resolveStem({ dest, stem: future })).stem, future, "por su nombre se puede pedir igual");
  // Una hora de diferencia entre relojes no es «del futuro».
  assert.equal((await listStems(dest, { now: now - DAY - 30 * 60_000 }))[0]!.stem, last);
  // checkShrink compara con la última de verdad, no con la futura.
  const empty = await tmp();
  const lost = await makeBackup(empty, path.join(empty, "backups"), new Date(now));
  assert.equal((await checkShrink(dest, lost.manifest, key)).problem?.stem, last);
  // La retención: las futuras no ocupan el sitio de las de ahora (con 1 diaria se queda la última de cada grupo).
  assert.equal((await pruneDestination(dest, key)).removedBackups, 0);
  await pruneDestination(dest, key, { daily: 1, monthly: 0, recent: 0 });
  assert.deepEqual((await listStems(dest)).map((s) => s.stem), [last, far]);
});

test("última copia buena con una de fecha futura: la pérdida de datos se sigue avisando y confirmarla vale", () => {
  const now = Date.parse("2026-12-23T12:00:00Z");
  const c = (stem: string, core: number) => ({ stem: `pizarro-backup-${stem}T031500Z`, rows: 1000, fileCount: 0, core });
  const [future, good, lost, next] = [c("20270320", 110), c("20261221", 112), c("20261222", 3), c("20261223", 4)];
  const r = lastGoodCopy([future, good, lost], null, now);
  assert.deepEqual([r.good, r.shrink?.stem, r.shrink?.goodStem], [good.stem, lost.stem, good.stem]);
  assert.deepEqual(lastGoodCopy([future, good, lost, next], lost.stem, now), { good: next.stem, shrink: null });
  // Reducción confirmada en una copia hecha con el reloj adelantado: al corregirlo, la buena de antes no vuelve a contar.
  const [big, ahead, today] = [c("20261220", 1000), c("20270320", 10), c("20261223", 11)];
  assert.equal(lastGoodCopy([big, ahead, today], ahead.stem, now).shrink?.goodStem, big.stem, "sin saber con cuál se comparó");
  assert.deepEqual(lastGoodCopy([big, ahead, today], ahead.stem, now, big.stem), { good: today.stem, shrink: null });
  assert.equal(lastGoodCopy([big, c("20270320", 1000), today], c("20270320", 0).stem, now, big.stem).shrink?.local, 11, "y una pérdida de después se sigue avisando");
  // Confirmada sobre la futura: las normales, que son posteriores, se comparan con ella.
  assert.deepEqual(lastGoodCopy([future, good], future.stem, now), { good: good.stem, shrink: null });
});

test("fichero de la copia cortado (apagón): la prueba mensual lo ve siempre y la copia siguiente lo repone", async () => {
  const root = await tmp();
  for (let i = 0; i < 40; i++) await writeFile(path.join(root, `f${i}.bin`), randomBytes(100 + i));
  const dest = new DirDestination("dir", await tmp(), true);
  const sync = async (at: string) => {
    const b = await makeBackup(root, path.join(root, "backups"), new Date(at));
    return { b, r: await syncBackup(dest, b.manifest, b.bytes, dumpOf(b.manifest, b.dumpFile), { key, uploadRoot: root }) };
  };
  const first = await sync("2026-11-05T03:00:00Z");
  assert.deepEqual(await checkObjects(dest, first.b.manifest, key, 0), { objects: 40, missing: 0, cut: 0, sampled: 0 });
  const [a, b] = first.b.manifest.files.map((f) => path.join(dest.root, ...objectKey(f.o).split("/")));
  await truncate(a!, 0);
  await truncate(b!, 50);
  assert.deepEqual(await checkObjects(dest, first.b.manifest, key, 0), { objects: 40, missing: 0, cut: 2, sampled: 0 });
  await rm(b!);
  assert.deepEqual(await checkObjects(dest, first.b.manifest, key, 0), { objects: 40, missing: 1, cut: 1, sampled: 0 });
  const second = await sync("2026-11-06T03:00:00Z");
  assert.deepEqual([second.r.uploaded, second.r.skipped], [2, 38]);
  assert.deepEqual(await checkObjects(dest, first.b.manifest, key, 40), { objects: 40, missing: 0, cut: 0, sampled: 40 }, "y la copia anterior también queda bien");
});

test("dist/restore.mjs -h enseña la ayuda, como --help", async () => {
  for (const flag of ["-h", "--help"]) {
    await assert.rejects(promisify(execFile)(process.execPath, ["--import", "tsx", "scripts/restore.ts", flag]), (err: { stderr?: string }) => /^Uso: node dist\/restore\.mjs/.test(err.stderr ?? ""), flag);
  }
});

test("BACKUP_EXTERNAL_DIR que no existe: no se crea sola y el error lo dice", async () => {
  const { externalDestinations } = await import("../src/lib/backup-dest");
  const root = await tmp();
  const missing = path.join(await tmp(), "disco-sin-montar");
  const [dest] = externalDestinations({ BACKUP_EXTERNAL_DIR: missing }).destinations;
  await writeFile(path.join(root, "f.bin"), "x");
  const b = await makeBackup(root, path.join(root, "backups"), new Date("2026-11-05T03:00:00Z"));
  await assert.rejects(syncBackup(dest!, b.manifest, b.bytes, dumpOf(b.manifest, b.dumpFile), { key, uploadRoot: root }), /La carpeta del destino externo no existe/);
  await assert.rejects(readdir(missing), "no se ha creado");
  // La carpeta local de copias (UPLOAD_DIR/backups) sí se crea sola.
  const local = new DirDestination("local", path.join(await tmp(), "backups"), true);
  await syncBackup(local, b.manifest, b.bytes, dumpOf(b.manifest, b.dumpFile), { key, uploadRoot: root });
  assert.equal((await listStems(local)).length, 1);
});

test("no se puede escribir en la carpeta de las copias: el motivo en claro, con la carpeta, en español y en inglés", async () => {
  const { folderErrorText } = await import("../src/lib/backup-dest");
  const { storedText } = await import("../src/lib/log-legacy");
  const { makeT } = await import("../src/i18n/core");
  const en = makeT("en");
  const dir = "/datos/uploads/backups";
  const fail = (code: string, syscall: string, at: string) => Object.assign(new Error(`${code}: system text, ${syscall} '${at}'`), { code, syscall, path: at });
  const cases: [Error, RegExp, RegExp][] = [
    [fail("EROFS", "open", `${dir}/x.tmp`), /El disco es de solo lectura/, /The disk is read-only/],
    [fail("EACCES", "mkdir", dir), /no tiene permiso/, /doesn't have permission/],
    [fail("EACCES", "mkdir", "/datos/uploads"), /no tiene permiso/, /doesn't have permission/],
    // Disco de solo lectura sin la carpeta: Node dice ENOENT al crearla.
    [fail("ENOENT", "mkdir", dir), /No se puede crear la carpeta .*solo lectura/, /Can't create the backups folder.*read-only/],
  ];
  for (const [err, es, english] of cases) {
    const text = folderErrorText(err, dir)!;
    assert.match(text, es);
    assert.ok(text.includes(`: ${dir}. `), text);
    assert.match(storedText(text, en), english);
    assert.ok(storedText(text, en).includes(`: ${dir}. `));
  }
  // De verdad: hay un fichero donde iría la carpeta, o la de arriba es un fichero.
  const root = await tmp();
  await writeFile(path.join(root, "backups"), "x");
  for (const at of [path.join(root, "backups"), path.join(root, "backups", "backups")]) {
    const err = await mkdir(at, { recursive: true }).then(() => null, (e: unknown) => e);
    assert.match(folderErrorText(err, at) ?? "", /No se puede crear la carpeta/);
  }
  // Un fallo de otra carpeta o de otra clase se queda como estaba.
  assert.equal(folderErrorText(fail("EACCES", "open", "/datos/uploads/foto.webp"), dir), null);
  assert.equal(folderErrorText(fail("EROFS", "open", "/datos/uploads/backups-2/x"), dir), null);
  assert.equal(folderErrorText(fail("ENOENT", "open", `${dir}/x.pzbak`), dir), null);
  assert.equal(folderErrorText(new Error("sin conexión"), dir), null);
});

test("destino externo lleno (disco o almacenamiento S3): se dice en claro, con el destino, en español y en inglés", async () => {
  const { destinationFullText } = await import("../src/lib/backup-dest");
  const { storedText } = await import("../src/lib/log-legacy");
  const { makeT } = await import("../src/i18n/core");
  const s3 = await startFakeS3({ accessKeyId: "AKIDTEST", secretAccessKey: "secreto-de-prueba" });
  try {
    s3.full = true;
    const client = new S3Client({ endpoint: s3.endpoint, bucket: s3.bucket, region: "auto", accessKeyId: "AKIDTEST", secretAccessKey: "secreto-de-prueba", prefix: "" });
    const refused = await client.put("x", Buffer.from("x")).then(() => null, (e: unknown) => e);
    for (const err of [refused, ...["ENOSPC", "EDQUOT"].map((code) => Object.assign(new Error(`${code}: no space left on device, write`), { code }))]) {
      const text = destinationFullText(err, "/mnt/nas")!;
      assert.equal(text, "El destino externo está lleno: /mnt/nas. Libera sitio o amplíalo: la copia se vuelve a intentar sola cada hora.");
      assert.match(storedText(text, makeT("en")), /^The external destination is full: \/mnt\/nas\. /);
    }
  } finally {
    await s3.close();
  }
  // Otro fallo cualquiera conserva su texto.
  assert.equal(destinationFullText(new Error("sin conexión"), "/mnt/nas"), null);
  assert.equal(destinationFullText(Object.assign(new Error("x"), { code: "EACCES" }), "/mnt/nas"), null);
});

test("almacenamiento en la nube que no deja pasar (claves, permiso, bucket, región, reloj): dice qué revisar, sin el código del proveedor", async () => {
  const { destinationAccessText } = await import("../src/lib/backup-dest");
  const { storedText } = await import("../src/lib/log-legacy");
  const { makeT } = await import("../src/i18n/core");
  const s3 = await startFakeS3({ accessKeyId: "AKIDTEST", secretAccessKey: "secreto-de-prueba" });
  const failing = async (over: { accessKeyId?: string; secretAccessKey?: string }) => {
    const c = new S3Client({ endpoint: s3.endpoint, bucket: s3.bucket, region: "auto", accessKeyId: "AKIDTEST", secretAccessKey: "secreto-de-prueba", prefix: "", ...over });
    return (async () => { for await (const _ of c.list()); return null; })().catch((e: unknown) => e);
  };
  try {
    for (const over of [{ secretAccessKey: "otra" }, { accessKeyId: "AKIDOTRA" }]) {
      const text = destinationAccessText(await failing(over), "nube/copias")!;
      assert.equal(text, "El almacenamiento en la nube no acepta las claves (nube/copias). Vuelve a copiar las dos de tu proveedor: BACKUP_S3_ACCESS_KEY_ID y BACKUP_S3_SECRET_ACCESS_KEY.");
      assert.match(storedText(text, makeT("en")), /^The cloud storage does not accept the keys \(nube\/copias\)\. /);
    }
    assert.equal(await failing({}), null, "con las buenas, pasa");
  } finally {
    await s3.close();
  }
  // Los demás motivos, con la respuesta de un proveedor de verdad.
  const answers: [number, string, RegExp | null, string?][] = [
    [403, "AccessDenied", /no tienen permiso/], [404, "NoSuchBucket", /El bucket no existe/], [400, "AuthorizationHeaderMalformed", /otra región/],
    [403, "RequestTimeTooSkewed", /no está en hora/], [403, "ObjectLockedByBucketPolicy", null], [400, "EntityTooLarge", null],
    // Un bucket en otra dirección, y palabras que se parecen a un bloqueo de retención sin serlo.
    [301, "PermanentRedirect", /otra región/], [403, "RequestTimeTooSkewed", /no está en hora/, "The server's clock is ahead."],
    [403, "InvalidAccessKeyId", /no acepta las claves/, "The access key is blocked."], [403, "AccessDenied", /no tienen permiso/, "No access to blocks-copias/x"],
    [403, "AccessDenied", null, "The object is locked until 2027."],
  ];
  for (const [status, code, expected, message = "x"] of answers) {
    const server = createServer((_req, res) => { res.writeHead(status); res.end(`<Error><Code>${code}</Code><Message>${message}</Message></Error>`); });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const c = new S3Client({ endpoint: `http://127.0.0.1:${(server.address() as { port: number }).port}`, bucket: "blocks-copias", region: "auto", accessKeyId: "a", secretAccessKey: "s", prefix: "" });
    const text = destinationAccessText(await c.put("x", Buffer.from("x")).catch((e: unknown) => e), "nube/copias");
    if (expected) assert.match(text ?? "", expected, code);
    else assert.equal(text, null, code);
    server.close();
  }
  assert.equal(destinationAccessText(new Error("sin conexión"), "nube/copias"), null);
});

test("bloqueo de retención en el bucket (Bucket Lock de R2): la poda salta lo retenido, lo cuenta y la copia vale", async () => {
  const s3 = await startFakeS3({ accessKeyId: "AKIDTEST", secretAccessKey: "secreto-de-prueba", pageSize: 5 });
  try {
    const root = await tmp();
    const backups = path.join(root, "backups");
    await writeFile(path.join(root, "a1.webp"), randomBytes(2000));
    await writeFile(path.join(root, "a2.webp"), randomBytes(2000));
    const client = new S3Client({ endpoint: s3.endpoint, bucket: s3.bucket, region: "auto", accessKeyId: "AKIDTEST", secretAccessKey: "secreto-de-prueba", prefix: "pizarro/" });
    const s3dest = new S3Destination(client);
    const upload = async (at: string) => {
      const b = await makeBackup(root, backups, new Date(at));
      await syncBackup(s3dest, b.manifest, b.bytes, dumpOf(b.manifest, b.dumpFile), { key, uploadRoot: root });
      return b;
    };
    const b1 = await upload("2026-10-01T03:00:00Z");
    // a1 solo lo nombra la primera copia: al podarla, su objeto es basura.
    await rm(path.join(root, "a1.webp"));
    const b2 = await upload("2026-10-02T03:00:00Z");
    const b3 = await upload("2026-10-03T03:00:00Z");
    const before = [...s3.objects.keys()].sort();

    // Todo bloqueado: nada se borra, no es un error y se cuentan los objetos retenidos (manifiesto y volcado de b1 y b2).
    s3.locked = () => true;
    s3.log.length = 0;
    const all = await pruneDestination(s3dest, key, { daily: 1, monthly: 0, recent: 0 });
    assert.deepEqual([all.removedBackups, all.removedObjects, all.gcSkipped, all.retained], [0, 0, null, 4]);
    assert.deepEqual([...s3.objects.keys()].sort(), before);
    // Una copia que el bucket no deja borrar sigue reteniendo sus ficheros: el de a1 ni se intenta borrar.
    assert.ok(!s3.log.some((r) => r.method === "DELETE" && r.key.includes("files/")), "sin borrados de ficheros que siguen nombrados");
    // Y del volcado de una copia cuyo manifiesto no se pudo borrar, tampoco (no queda una copia a medias).
    assert.ok(!s3.log.some((r) => r.method === "DELETE" && r.key.endsWith(".pzbak")));

    // Volver a subir la última copia (el botón «Copiar ahora») no sobrescribe nada: con el bloqueo, eso fallaría.
    s3.log.length = 0;
    const again = await syncBackup(s3dest, b3.manifest, b3.bytes, dumpOf(b3.manifest, b3.dumpFile), { key, uploadRoot: root });
    assert.deepEqual([again.uploaded, again.skipped], [0, 1]);
    assert.ok(!s3.log.some((r) => r.method === "PUT"), "nada se sobrescribe");
    // Una subida que llegó pero cuya respuesta se perdió se reintenta sobre el objeto ya escrito: el bucket la rechaza,
    // pero el objeto está entero (mismo tamaño), así que vale. Con otro tamaño sí es un error.
    const [objKey] = [...s3.objects.keys()].filter((k) => k.startsWith("pizarro/files/"));
    const obj = s3.objects.get(objKey!)!;
    await s3dest.put(objKey!.slice("pizarro/".length), Buffer.from(obj));
    await assert.rejects(s3dest.put(objKey!.slice("pizarro/".length), Buffer.concat([obj, Buffer.from("x")])), /AccessDenied/);
    assert.ok(s3.objects.get(objKey!)!.equals(obj), "el objeto retenido no cambia");

    // Solo b1 sigue bloqueada (con el código de error de otro proveedor): b2 se borra, b1 se cuenta y sus ficheros se
    // conservan.
    s3.locked = (k) => k.includes(b1.manifest.stem);
    s3.lockCode = "ObjectLockedByBucketPolicy";
    const some = await pruneDestination(s3dest, key, { daily: 1, monthly: 0, recent: 0 });
    assert.deepEqual([some.removedBackups, some.removedObjects, some.retained], [1, 0, 2]);
    assert.ok(s3.objects.has(`pizarro/${b1.manifest.stem}.pzman`) && !s3.objects.has(`pizarro/${b2.manifest.stem}.pzman`));
    assert.equal((await listObjectKeys(s3dest)).size, 2, "a1 sigue: lo nombra b1, que el bucket retiene");

    // Vencido el bloqueo, la siguiente poda borra lo que sobra.
    s3.locked = null;
    const free = await pruneDestination(s3dest, key, { daily: 1, monthly: 0, recent: 0 });
    assert.deepEqual([free.removedBackups, free.removedObjects, free.retained], [1, 1, undefined]);

    // Una clave sin permiso para borrar: tras 50 rechazos seguidos sin ningún borrado, el resto no se intenta esta vez.
    for (let i = 0; i < 80; i++) s3.objects.set(`pizarro/${objectKey(String(i).padStart(64, "0"))}`, Buffer.from("x"));
    s3.locked = () => true;
    s3.lockCode = undefined;
    s3.log.length = 0;
    const denied = await pruneDestination(s3dest, key, { daily: 1, monthly: 0, recent: 0 });
    assert.equal(denied.retained, 80);
    assert.equal(s3.log.filter((r) => r.method === "DELETE").length, 50);

    // Qué cuenta como «retenido»: el bloqueo o la falta de permiso, no un error de firma (fallaría también al subir).
    const refused = await client.delete(`${b3.manifest.stem}.pzman`).then(() => null, (e: unknown) => e);
    assert.equal(isDeleteRefused(refused), true);
    const wrong = new S3Client({ endpoint: s3.endpoint, bucket: s3.bucket, region: "auto", accessKeyId: "AKIDTEST", secretAccessKey: "otra-clave", prefix: "pizarro/" });
    assert.equal(isDeleteRefused(await wrong.delete("x").then(() => null, (e: unknown) => e)), false);
    assert.equal(isDeleteRefused(new Error("HTTP 403 AccessDenied")), false);
  } finally {
    await s3.close();
  }
});

test("S3: una respuesta 200 que no es el listado, o un listado que repite la misma página, falla en vez de darlo por vacío o no acabar", async () => {
  let body = "<html><body>Portal de acceso</body></html>";
  let asked = 0;
  const server = createServer((_req, res) => { asked++; res.writeHead(200, { "Content-Type": "text/html" }).end(body); });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const client = new S3Client({ endpoint: `http://127.0.0.1:${(server.address() as { port: number }).port}`, bucket: "copias", region: "auto", accessKeyId: "AKIDTEST", secretAccessKey: "secreto-de-prueba", prefix: "" });
  const all = async () => { const keys: string[] = []; for await (const o of client.list()) keys.push(o.key); return keys; };
  try {
    await assert.rejects(all, /no es el listado/);
    body = '<?xml version="1.0"?><ListBucketResult><IsTruncated>true</IsTruncated><NextContinuationToken>uno</NextContinuationToken><Contents><Key>a</Key><Size>1</Size></Contents></ListBucketResult>';
    asked = 0;
    await assert.rejects(all, /repite siempre/);
    assert.equal(asked, 2);
    body = '<ListBucketResult xmlns="http://s3.amazonaws.com/doc/2006-03-01/"><IsTruncated>false</IsTruncated></ListBucketResult>';
    assert.deepEqual(await all(), []);
  } finally {
    server.close();
    server.closeAllConnections();
  }
});

test("S3: un 429 con Retry-After se respeta (con un tope) antes de reintentar", async () => {
  const at: number[] = [];
  const server = createServer((_req, res) => {
    at.push(Date.now());
    if (at.length === 1) res.writeHead(429, { "Retry-After": "2" }).end();
    else res.writeHead(200, { "Content-Length": "7" }).end();
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const client = new S3Client({ endpoint: `http://127.0.0.1:${(server.address() as { port: number }).port}`, bucket: "copias", region: "auto", accessKeyId: "AKIDTEST", secretAccessKey: "secreto-de-prueba", prefix: "" });
  try {
    assert.equal(await client.head("x"), 7);
    assert.ok(at[1]! - at[0]! >= 1900, String(at[1]! - at[0]!));
  } finally {
    server.close();
    server.closeAllConnections();
  }
});
