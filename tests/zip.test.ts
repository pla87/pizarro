// ZIP de adjuntos de una release: se prepara en flujo (primera pasada para el CRC) y se envía en flujo.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createReadStream, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { crc32 } from "node:zlib";
import { acquireZipSlot, planZipEntries, prepareZipPart, zipPartBody, zipPartResponse, type ZipEntry } from "../src/lib/release-zip";
import { streamZip } from "../src/lib/zip-stream";
import { esT } from "../src/i18n/shared";

const dir = mkdtempSync(path.join(tmpdir(), "pz-zip-"));

interface Parsed {
  name: string;
  size: number;
  crc: number;
  data: Buffer;
}

/** Lee el ZIP desde el final: EOCD → directorio central → cabeceras locales. */
function parseZip(zip: Buffer): Parsed[] {
  const eocd = zip.length - 22;
  assert.equal(zip.readUInt32LE(eocd), 0x06054b50);
  const count = zip.readUInt16LE(eocd + 10);
  assert.equal(zip.readUInt16LE(eocd + 8), count);
  let pos = zip.readUInt32LE(eocd + 16);
  assert.equal(pos + zip.readUInt32LE(eocd + 12), eocd);
  const out: Parsed[] = [];
  for (let i = 0; i < count; i++) {
    assert.equal(zip.readUInt32LE(pos), 0x02014b50);
    assert.equal(zip.readUInt16LE(pos + 8) & 0x0800, 0x0800);
    assert.equal(zip.readUInt16LE(pos + 10), 0); // almacenado
    const crc = zip.readUInt32LE(pos + 16);
    const size = zip.readUInt32LE(pos + 20);
    assert.equal(zip.readUInt32LE(pos + 24), size);
    const nameLen = zip.readUInt16LE(pos + 28);
    const offset = zip.readUInt32LE(pos + 42);
    const name = zip.toString("utf8", pos + 46, pos + 46 + nameLen);
    pos += 46 + nameLen;

    assert.equal(zip.readUInt32LE(offset), 0x04034b50);
    assert.equal(zip.readUInt32LE(offset + 14), crc);
    assert.equal(zip.readUInt32LE(offset + 18), size);
    const localNameLen = zip.readUInt16LE(offset + 26);
    assert.equal(zip.toString("utf8", offset + 30, offset + 30 + localNameLen), name);
    const start = offset + 30 + localNameLen + zip.readUInt16LE(offset + 28);
    out.push({ name, size, crc, data: zip.subarray(start, start + size) });
  }
  return out;
}

const files = [
  { name: "F1_captura.webp", data: Buffer.from("contenido uno") },
  { name: "C1_Vista_Árbol.webp", data: Buffer.from([0, 1, 2, 3, 255, 254]) },
];

/** Entradas que leen de disco en flujo, como las rutas de descarga. */
function diskEntries(list: { name: string; data: Buffer }[]): ZipEntry[] {
  return list.map((f, i) => {
    const file = path.join(dir, `e${i}-${Buffer.from(f.name).toString("hex")}`);
    writeFileSync(file, f.data);
    return { id: `a${i}`, name: f.name, size: f.data.length, open: () => createReadStream(file, { highWaterMark: 4 }) };
  });
}

/** Prepara el paquete con todas las entradas y lo descarga entero como haría la ruta. */
async function download(entries: ZipEntry[], now?: Date): Promise<{ zip: Buffer; bytes: number; files: number }> {
  const part = await prepareZipPart(entries, { items: entries.map((_, i) => i), bytes: 0, oversize: false });
  const release = acquireZipSlot(`zip-test-${Math.random()}`)!;
  const zip = Buffer.from(await new Response(zipPartBody(part, release, { now })).arrayBuffer());
  return { zip, bytes: part.bytes, files: part.entries.length };
}

test("ZIP: estructura, nombres UTF-8, tamaños, CRC y contenido; Content-Length exacto", async () => {
  const { zip, bytes } = await download(diskEntries(files), new Date(2026, 5, 15, 10, 20, 30));
  assert.equal(zip.length, bytes);
  const parsed = parseZip(zip);
  assert.equal(parsed.length, 2);
  parsed.forEach((p, i) => {
    assert.equal(p.name, files[i]!.name);
    assert.equal(p.size, files[i]!.data.length);
    assert.equal(p.crc, crc32(files[i]!.data));
    assert.deepEqual(p.data, files[i]!.data);
  });
});

test("ZIP: fecha DOS en la zona de la app (no en la del proceso) y ZIP vacío", async () => {
  const prev = process.env.APP_TIMEZONE;
  process.env.APP_TIMEZONE = "Europe/Madrid";
  try {
    // 08:20:30 UTC del 15 de junio = 10:20:30 en Madrid (verano), sea cual sea la zona del proceso.
    const { zip } = await download(diskEntries(files.slice(0, 1)), new Date(Date.UTC(2026, 5, 15, 8, 20, 30)));
    assert.equal(zip.readUInt16LE(10), (10 << 11) | (20 << 5) | 15);
    assert.equal(zip.readUInt16LE(12), ((2026 - 1980) << 9) | (6 << 5) | 15);
  } finally {
    if (prev === undefined) delete process.env.APP_TIMEZONE;
    else process.env.APP_TIMEZONE = prev;
  }
  // 23:30 UTC del 15 de enero = 00:30 del 16 en Madrid: también cambia el día.
  const late: Buffer[] = [];
  for await (const c of streamZip([{ name: "a.txt", size: 1, crc: crc32(Buffer.from("a")), body: Buffer.from("a") }], new Date(Date.UTC(2026, 0, 15, 23, 30, 0)), "Europe/Madrid")) late.push(c);
  const head = Buffer.concat(late);
  assert.equal(head.readUInt16LE(10), (0 << 11) | (30 << 5) | 0);
  assert.equal(head.readUInt16LE(12), ((2026 - 1980) << 9) | (1 << 5) | 16);
  const parts: Buffer[] = [];
  for await (const c of streamZip([])) parts.push(c);
  assert.equal(parseZip(Buffer.concat(parts)).length, 0);
});

test("ZIP: un fichero que ya no está en disco se omite; si cambió de tamaño vale el que tiene", async () => {
  const entries = diskEntries(files);
  const missing: ZipEntry = { id: "zz", name: "no.webp", size: 5, open: () => createReadStream(path.join(dir, "no-existe")) };
  const grown = { ...entries[1]!, size: 1 };
  const { zip, files: count } = await download([entries[0]!, missing, grown]);
  assert.equal(count, 2);
  assert.deepEqual(parseZip(zip).map((p) => [p.name, p.size]), [[files[0]!.name, files[0]!.data.length], [files[1]!.name, files[1]!.data.length]]);
});

test("ZIP: si un fichero cambia entre la medida y el envío, el flujo se corta con error y suelta el hueco", async () => {
  const file = path.join(dir, "cambia.bin");
  writeFileSync(file, "antes");
  const entries: ZipEntry[] = [{ id: "c1", name: "cambia.bin", size: 5, open: () => createReadStream(file) }];
  const part = await prepareZipPart(entries, { items: [0], bytes: 0, oversize: false });
  writeFileSync(file, "despu");
  const user = `zip-test-change`;
  const release = acquireZipSlot(user)!;
  await assert.rejects(new Response(zipPartBody(part, release)).arrayBuffer());
  const again = acquireZipSlot(user);
  assert.ok(again, "hueco libre tras el error");
  again();
});

test("ZIP: si se aborta la petición mientras se mide, deja de leer y el paquete queda vacío", async () => {
  const ac = new AbortController();
  ac.abort();
  const part = await prepareZipPart(diskEntries(files), { items: [0, 1], bytes: 0, oversize: false }, ac.signal);
  assert.deepEqual(part, { entries: [], bytes: 0 });
});

test("ZIP: lo abre python zipfile (si hay python3)", async (t) => {
  const file = path.join(dir, "t.zip");
  writeFileSync(file, (await download(diskEntries(files))).zip);
  let out: string;
  try {
    out = execFileSync(
      "python3",
      ["-I", "-c", "import sys,zipfile\nz=zipfile.ZipFile(sys.argv[1])\nassert z.testzip() is None\nprint('|'.join(i.filename+':'+str(len(z.read(i))) for i in z.infolist()))", file],
      { encoding: "utf8" },
    ).trim();
  } catch {
    return t.skip("python3 no disponible");
  }
  assert.equal(out, `F1_captura.webp:13|C1_Vista_Árbol.webp:6`);
});

test("zipPartResponse: el hueco dura hasta que se envía el ZIP y se suelta en el momento si algo falla antes", async () => {
  const userId = `zip-resp-${Math.random()}`;
  const free = () => {
    const slot = acquireZipSlot(userId);
    slot?.();
    return slot !== null;
  };
  const entry = (open: ZipEntry["open"]): ZipEntry => ({ id: "a", name: "año.txt", size: 4, open });
  const good = entry(async function* () { yield Buffer.from("hola"); });
  const events: string[] = [];
  const send = (e: ZipEntry, over: Partial<Parameters<typeof zipPartResponse>[1]> = {}) => zipPartResponse(esT, {
    userId, entries: [e], packages: planZipEntries([e], 10), part: 1, signal: new AbortController().signal,
    onStart: () => events.push("start"), onReady: async ({ files }) => { events.push(`ready ${files}`); return "R1 año.zip"; }, onEnd: (o) => events.push(o), ...over,
  });

  const res = await send(good);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("content-disposition"), `attachment; filename="R1 a_o.zip"; filename*=UTF-8''R1%20a%C3%B1o.zip`);
  assert.equal(free(), false, "preparado pero sin enviar: el hueco sigue ocupado");
  assert.equal((await send(good)).status, 429, "otro a la vez, no");
  const bytes = (await res.arrayBuffer()).byteLength;
  assert.equal(String(bytes), res.headers.get("content-length"));
  assert.deepEqual(events, ["start", "ready 1", "ok"], "el rechazado ni empieza");
  assert.ok(free());

  assert.equal((await send(good, { part: 2 })).status, 404, "no hay paquete 2");
  assert.equal((await send(entry(() => { throw new Error("no está"); }))).status, 404, "el fichero ya no está");
  assert.ok(free());
  await assert.rejects(send(good, { onReady: async () => { throw new Error("fallo"); } }), /fallo/);
  assert.ok(free(), "un fallo al anotarlo o al ponerle nombre no deja el hueco ocupado");
});
