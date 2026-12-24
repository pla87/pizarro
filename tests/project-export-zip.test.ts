// ZIP en flujo y lector seguro del exportador de proyectos, más las piezas puras del formato (versión, menciones, nombres).
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { crc32, deflateRawSync } from "node:zlib";
import { importMaxBytes } from "../src/lib/project-export/config";
import { mapMentions } from "../src/lib/project-export/mentions";
import { EXPORT_FORMAT, EXPORT_FORMAT_VERSION, type ExportManifest } from "../src/lib/project-export/types";
import { assertSupportedVersion, upgrade } from "../src/lib/project-export/upgrade";
import { isSafeEntryName, ZipFile, ZipReadError } from "../src/lib/zip-read";
import { deflatedEntry, streamZip, streamZipSize, type StreamZipEntry } from "../src/lib/zip-stream";
import { personLine } from "../src/lib/person-line";
import { assertFast } from "./timing";

const dir = mkdtempSync(path.join(tmpdir(), "pz-pexport-"));

async function collect(entries: StreamZipEntry[]): Promise<Buffer> {
  const parts: Buffer[] = [];
  for await (const c of streamZip(entries)) parts.push(c);
  return Buffer.concat(parts);
}

const buf = (s: string): StreamZipEntry => {
  const b = Buffer.from(s);
  return { name: `f/${s}.txt`, size: b.length, crc: crc32(b), body: b };
};

test("el ZIP en flujo mide lo anunciado y lo abren unzip y el lector propio", async () => {
  const big = Buffer.alloc(300_000, "abc");
  const entries: StreamZipEntry[] = [
    buf("uno"),
    { name: "files/ñandú.bin", size: big.length, crc: crc32(big), body: async function* () { for (let i = 0; i < big.length; i += 65536) yield big.subarray(i, i + 65536); } },
    buf("tres"),
  ];
  const zip = await collect(entries);
  assert.equal(zip.length, streamZipSize(entries));
  const file = path.join(dir, "a.zip");
  writeFileSync(file, zip);
  assert.match(execFileSync("unzip", ["-t", file]).toString(), /No errors detected/);
  const z = await ZipFile.open(file);
  try {
    assert.deepEqual(z.entries.map((e) => e.name), ["f/uno.txt", "files/ñandú.bin", "f/tres.txt"]);
    assert.equal((await z.readAll(z.find("f/uno.txt")!, 100)).toString(), "uno");
    assert.ok((await z.readAll(z.find("files/ñandú.bin")!, 1e6)).equals(big));
  } finally {
    await z.close();
  }
});

test("una entrada comprimida se abre igual, ocupa menos y conserva su tamaño y su CRC", async () => {
  const data = Buffer.from(JSON.stringify(Array.from({ length: 5000 }, (_, i) => ({ ref: `t${i}`, title: `Tarea ${i * 7919}` }))));
  const packed = await deflatedEntry("project.json", data);
  assert.deepEqual([packed.size, packed.crc], [data.length, crc32(data)]);
  assert.ok(packed.deflatedSize! < data.length / 3, String(packed.deflatedSize));
  const entries = [buf("uno"), packed, buf("dos")];
  const zip = await collect(entries);
  assert.equal(zip.length, streamZipSize(entries));
  const file = path.join(dir, "comprimida.zip");
  writeFileSync(file, zip);
  assert.match(execFileSync("unzip", ["-t", file]).toString(), /No errors detected/);
  const z = await ZipFile.open(file);
  try {
    const e = z.find("project.json")!;
    assert.deepEqual([e.method, e.size, e.compressedSize, z.find("f/dos.txt")!.method], [8, data.length, packed.deflatedSize, 0]);
    assert.ok((await z.readAll(e, 1e7)).equals(data));
    assert.equal((await z.readAll(z.find("f/dos.txt")!, 100)).toString(), "dos");
    // El tope de quien la lee cuenta lo descomprimido, no lo que ocupa.
    await assert.rejects(z.readAll(e, packed.deflatedSize! + 1), /demasiado grande/);
  } finally {
    await z.close();
  }
  await assert.rejects(collect([{ ...packed, deflatedSize: packed.deflatedSize! + 1 }]), /ha cambiado/);
});

test("lo que no ganaría nada, o se comprime tanto que el lector lo tomaría por una bomba, va sin comprimir", async () => {
  const tiny = await deflatedEntry("a", Buffer.from("x"));
  const same = await deflatedEntry("b", Buffer.alloc(20_000_000, "a"));
  assert.deepEqual([tiny.deflatedSize, same.deflatedSize], [undefined, undefined]);
  const file = path.join(dir, "bomba-no.zip");
  writeFileSync(file, await collect([tiny, same, await deflatedEntry("c", Buffer.alloc(0))]));
  const z = await ZipFile.open(file);
  assert.deepEqual(z.entries.map((e) => [e.name, e.size]), [["a", 1], ["b", 20_000_000], ["c", 0]]);
  await z.close();
});

test("una entrada que no cuadra con lo declarado corta el flujo", async () => {
  const b = Buffer.from("hola");
  await assert.rejects(collect([{ name: "a", size: 10, crc: crc32(b), body: b }]), /ha cambiado/);
  await assert.rejects(collect([{ name: "a", size: 4, crc: 123, body: b }]), /ha cambiado/);
  await assert.rejects(collect([{ name: "a", size: 2, crc: 0, body: async function* () { yield b; } }]), /ha crecido/);
});

test("buscar una entrada por su nombre no recorre el directorio entero (50.000 ficheros: de ~8 s a milisegundos)", async () => {
  const entries = Array.from({ length: 30_000 }, (_, i) => buf(String(i)));
  const file = path.join(dir, "muchas.zip");
  writeFileSync(file, await collect(entries));
  const z = await ZipFile.open(file);
  try {
    const names = entries.map((e) => e.name);
    const found = assertFast(300, () => names.filter((n) => z.find(n)?.name === n).length, "buscar 30.000 entradas");
    assert.equal(found, names.length);
    assert.equal(z.find("f/no-existe.txt"), undefined);
    assert.equal((await z.readAll(z.find("f/29999.txt")!, 100)).toString(), "29999");
  } finally {
    await z.close();
  }
});

test("el lector rechaza nombres peligrosos, duplicados, cifrado y CRC erróneo", async () => {
  for (const bad of ["../x", "/etc/passwd", "a/../../b", "a\\b", "C:/x", "a//b", "", "a/./b"]) assert.equal(isSafeEntryName(bad), false, bad);
  for (const good of ["manifest.json", "files/" + "a".repeat(64)]) assert.equal(isSafeEntryName(good), true);

  const open = async (name: string, zip: Buffer) => {
    const f = path.join(dir, name);
    writeFileSync(f, zip);
    return ZipFile.open(f);
  };
  await assert.rejects(open("slip.zip", await collect([buf("x")]).then((z) => Buffer.from(z.toString("latin1").replace(/f\/x\.txt/g, "../x.tx"), "latin1"))), ZipReadError);
  await assert.rejects(open("dup.zip", await collect([{ ...buf("x"), name: "a" }, { ...buf("y"), name: "A" }])), /repetida/);
  await assert.rejects(open("junk.zip", Buffer.from("esto no es un zip")), /no es un ZIP/);

  const ok = await collect([buf("dato")]);
  const flipped = Buffer.from(ok);
  flipped[30 + "f/dato.txt".length] = flipped[30 + "f/dato.txt".length]! ^ 0xff; // un byte del contenido
  const z = await open("crc.zip", flipped);
  await assert.rejects(z.readAll(z.entries[0]!, 100), /CRC/);
  await z.close();
  const enc = Buffer.from(ok);
  enc.writeUInt16LE(1, 6); // bit 0 de la cabecera local no se mira, pero sí el del directorio central
  const cd = enc.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
  enc.writeUInt16LE(1, cd + 8);
  await assert.rejects(open("enc.zip", enc), /cifrado/);
});

test("el lector descomprime deflate y no se fía del tamaño declarado", async () => {
  const data = Buffer.from("x".repeat(5000));
  const comp = deflateRawSync(data);
  const name = Buffer.from("d.txt");
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(8, 8); local.writeUInt32LE(crc32(data), 14); local.writeUInt32LE(comp.length, 18); local.writeUInt32LE(data.length, 22); local.writeUInt16LE(name.length, 26);
  const mk = (declared: number) => {
    const cen = Buffer.alloc(46);
    cen.writeUInt32LE(0x02014b50, 0); cen.writeUInt16LE(8, 10); cen.writeUInt32LE(crc32(data), 16); cen.writeUInt32LE(comp.length, 20); cen.writeUInt32LE(declared, 24); cen.writeUInt16LE(name.length, 28);
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(1, 8); end.writeUInt16LE(1, 10); end.writeUInt32LE(46 + name.length, 12); end.writeUInt32LE(30 + name.length + comp.length, 16);
    return Buffer.concat([local, name, comp, cen, name, end]);
  };
  const f = path.join(dir, "defl.zip");
  writeFileSync(f, mk(data.length));
  const z = await ZipFile.open(f);
  assert.ok((await z.readAll(z.entries[0]!, 1e6)).equals(data));
  await z.close();
  // Declara menos de lo que realmente se descomprime: se corta.
  writeFileSync(f, mk(100));
  const z2 = await ZipFile.open(f);
  await assert.rejects(z2.readAll(z2.entries[0]!, 1e6), /mayor de lo declarado/);
  await z2.close();
});

/** ZIP de una sola entrada deflate con los datos comprimidos `comp` (de `data`), declarando `declared` bytes. */
function deflateZip(data: Buffer, comp: Buffer, declared: number): Buffer {
  const name = Buffer.from("grande.txt");
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(8, 8); local.writeUInt32LE(crc32(data), 14); local.writeUInt32LE(comp.length, 18); local.writeUInt32LE(declared, 22); local.writeUInt16LE(name.length, 26);
  const cen = Buffer.alloc(46);
  cen.writeUInt32LE(0x02014b50, 0); cen.writeUInt16LE(8, 10); cen.writeUInt32LE(crc32(data), 16); cen.writeUInt32LE(comp.length, 20); cen.writeUInt32LE(declared, 24); cen.writeUInt16LE(name.length, 28);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(1, 8); end.writeUInt16LE(1, 10); end.writeUInt32LE(46 + name.length, 12); end.writeUInt32LE(30 + name.length + comp.length, 16);
  return Buffer.concat([local, name, comp, cen, name, end]);
}

/** Falla (en lugar de colgarse) si `p` no termina en `ms`. */
async function within<T>(p: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([p, new Promise<never>((_, rej) => (timer = setTimeout(() => rej(new Error(`colgado: más de ${ms} ms`)), ms)))]);
  } finally {
    clearTimeout(timer);
  }
}

test("el lector no se cuelga con datos deflate dañados ni con una entrada que se infla más de lo declarado", { timeout: 20_000 }, async () => {
  // Varios MB comprimidos: el descompresor se llena y el lector tiene que esperar a que pida más ('drain').
  const data = Buffer.from(Array.from({ length: 600_000 }, (_, i) => `l${(i * 2654435761) % 1000003}\n`).join(""));
  const comp = deflateRawSync(data);
  assert.ok(comp.length > 1024 * 1024);
  const read = async (zip: Buffer) => {
    const f = path.join(dir, "colgado.zip");
    writeFileSync(f, zip);
    const z = await ZipFile.open(f);
    try {
      return await within(z.readAll(z.entries[0]!, 100 * 1024 * 1024), 5000);
    } finally {
      await z.close();
    }
  };
  assert.ok((await read(deflateZip(data, comp, data.length))).equals(data), "sin daños, se lee entero");
  // Bytes basura a mitad: error del descompresor mientras el lector espera.
  const bad = Buffer.from(comp);
  const mid = Math.floor(comp.length / 2);
  for (let i = mid; i < mid + 2000; i++) bad[i] = (i * 31) & 0xff;
  const started = Date.now();
  await assert.rejects(read(deflateZip(data, bad, data.length)), ZipReadError);
  // Declara mucho menos de lo que se descomprime: el lector corta en cuanto lo supera.
  await assert.rejects(read(deflateZip(data, comp, 100_000)), /mayor de lo declarado/);
  assert.ok(Date.now() - started < 5000, "fallan rápido");
});

test("upgrade: identidad en la versión 1 y rechazo de versiones futuras o inválidas", () => {
  const manifest = { format: EXPORT_FORMAT, formatVersion: 1, appVersion: "1", exportedAt: new Date().toISOString(), options: { attachments: false, scope: "board" }, counts: {}, checksums: {} } as ExportManifest;
  const data = { a: 1 };
  const out = upgrade(manifest, data);
  assert.equal(out.data, data);
  assert.equal(out.manifest.formatVersion, EXPORT_FORMAT_VERSION);
  assert.throws(() => assertSupportedVersion({ formatVersion: EXPORT_FORMAT_VERSION + 1 }), /más reciente/);
  assert.throws(() => assertSupportedVersion({ formatVersion: 0 }), /no es válida/);
  assert.throws(() => assertSupportedVersion({ formatVersion: Number.NaN }), /no es válida/);
  // Con un destino futuro y sin paso de mejora, se rechaza en lugar de importar a ciegas.
  assert.throws(() => upgrade(manifest, data, 2), /tan antigua/);
});

test("menciones y tope de importación", () => {
  assert.equal(mapMentions("hola @[Ana](user:abc1) y @[Luis](user:z9)", (n, id) => `<${n}:${id}>`), "hola <Ana:abc1> y <Luis:z9>");
  assert.equal(mapMentions("sin menciones", () => "x"), "sin menciones");
  assert.equal(importMaxBytes(undefined), 500 * 1024 * 1024);
  assert.equal(importMaxBytes("50"), 50 * 1024 * 1024);
  assert.equal(importMaxBytes("0"), 500 * 1024 * 1024);
  assert.equal(importMaxBytes("abc"), 500 * 1024 * 1024);
});

test("el lector rechaza un directorio central desproporcionado para su número de entradas", async () => {
  // 5 MB de «directorio central» para una sola entrada: no se reserva memoria, se rechaza.
  const body = Buffer.alloc(5 * 1024 * 1024);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(1, 8);
  eocd.writeUInt16LE(1, 10);
  eocd.writeUInt32LE(body.length, 12);
  eocd.writeUInt32LE(0, 16);
  const file = path.join(dir, "cd-enorme.zip");
  writeFileSync(file, Buffer.concat([body, eocd]));
  await assert.rejects(ZipFile.open(file), /Directorio central no válido/);
});

test("resumen de importación: el email no se repite", () => {
  assert.equal(personLine({ name: "", email: "desconocido@example.com" }), "desconocido@example.com");
  assert.equal(personLine({ name: "Desconocido@Example.com", email: "desconocido@example.com" }), "desconocido@example.com");
  assert.equal(personLine({ name: "Ana", email: "ana@example.com" }), "Ana · ana@example.com");
  assert.equal(personLine({ name: "Ana", email: "" }), "Ana");
});

test("ronda 71: el detalle técnico del error de importar sale en el idioma de quien importa", async () => {
  const { ArchiveError, zipDetail } = await import("../src/lib/project-export/errors");
  const { makeT } = await import("../src/i18n/core");
  const en = makeT("en");
  const es = makeT("es");
  const dup = new ArchiveError("El archivo tiene datos repetidos.", { k: "project.json repite una columna: {value}", p: { value: "c1" } });
  assert.equal(dup.message, "El archivo tiene datos repetidos. (project.json repite una columna: c1)");
  assert.equal(dup.text(es), dup.message);
  assert.equal(dup.text(en), "The file has duplicated data. (project.json has a duplicate column: c1)");
  assert.equal(new ArchiveError("El archivo está dañado.", zipDetail("«a.png» está incompleto.")).text(en), "The file is damaged. (“a.png” is incomplete.)");
  assert.equal(new ArchiveError("El archivo no es un ZIP válido.", zipDetail("Entrada repetida: x/y")).text(en), "The file is not a valid ZIP. (Repeated entry: x/y)");
  assert.equal(new ArchiveError("El archivo no es un ZIP válido.", zipDetail("ZIP64 no admitido.")).text(en), "The file is not a valid ZIP. (ZIP64 is not supported.)");
  // Un detalle de texto (un nombre) se muestra tal cual.
  assert.equal(new ArchiveError("El archivo contiene una entrada inesperada.", "raro.bin").text(en), "The file contains an unexpected entry. (raro.bin)");
});
