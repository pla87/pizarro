// Escritor ZIP en flujo y sin ZIP64: se emite entrada a entrada sin juntar el ZIP en memoria. Las entradas van sin
// comprimir, salvo las que llegan ya comprimidas (deflatedEntry). Cada una declara de antemano su tamaño y su CRC-32 (el
// exportador de proyectos ya recorre los ficheros una vez para calcular su huella), así que no hacen falta descriptores
// de datos y cualquier lector lo abre.
import { promisify } from "node:util";
import { crc32, deflateRaw } from "node:zlib";
import { appTimeZone } from "./format";
import { ZIP_MAX_RATIO } from "./zip-read";

export interface StreamZipEntry {
  /** Ruta dentro del ZIP (UTF-8, sin «..» ni barras iniciales). */
  name: string;
  size: number;
  /** CRC-32 del contenido (sin signo). */
  crc: number;
  /** Contenido: en memoria o como flujo; debe producir exactamente `size` bytes con ese CRC. */
  body: Buffer | (() => AsyncIterable<Buffer | Uint8Array>);
  /** `body` ya viene comprimido (deflate) y ocupa esto; `size` y `crc` son los del contenido sin comprimir. */
  deflatedSize?: number;
}

/**
 * Entrada con `content` comprimido, para datos que ya están en memoria: el original se puede soltar. Se queda sin comprimir
 * si no ocuparía menos o si se comprime tanto que el lector (también el de versiones anteriores) la daría por una bomba.
 */
export async function deflatedEntry(name: string, content: Buffer): Promise<StreamZipEntry> {
  const entry = { name, size: content.length, crc: crc32(content) };
  const deflated = await promisify(deflateRaw)(content);
  if (deflated.length >= content.length || content.length > deflated.length * ZIP_MAX_RATIO) return { ...entry, body: content };
  return { ...entry, body: deflated, deflatedSize: deflated.length };
}

const ZIP_LIMIT = 0xffffffff;
const ZIP_MAX_ENTRIES = 0xffff;

/** Sello DOS (hora local sin zona) en la zona de la app, no en la del proceso (UTC en el contenedor). */
function dosDateTime(date: Date, timeZone: string): { time: number; date: number } {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
    second: "numeric",
  }).formatToParts(date);
  const part = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  const year = Math.min(Math.max(part("year"), 1980), 2107);
  return {
    time: (part("hour") << 11) | (part("minute") << 5) | (part("second") >> 1),
    date: ((year - 1980) << 9) | (part("month") << 5) | part("day"),
  };
}

const LOCAL = 30;
const CENTRAL = 46;
const END = 22;

/** Bytes que ocupará el ZIP entero (para la cabecera Content-Length); lanza si no cabe sin ZIP64. */
export function streamZipSize(entries: Pick<StreamZipEntry, "name" | "size" | "deflatedSize">[]): number {
  if (entries.length > ZIP_MAX_ENTRIES) throw new Error("Demasiados ficheros para un ZIP sin ZIP64.");
  let total = END;
  for (const e of entries) total += LOCAL + CENTRAL + 2 * Buffer.byteLength(e.name, "utf8") + (e.deflatedSize ?? e.size);
  if (total > ZIP_LIMIT) throw new Error("El ZIP supera los 4 GB.");
  return total;
}

/** Genera el ZIP por trozos. Si una entrada no cuadra con lo declarado (tamaño o CRC), lanza: el flujo queda cortado. */
export async function* streamZip(entries: StreamZipEntry[], now = new Date(), timeZone = appTimeZone()): AsyncGenerator<Buffer> {
  streamZipSize(entries);
  const stamp = dosDateTime(now, timeZone);
  const central: Buffer[] = [];
  let offset = 0;
  for (const e of entries) {
    const name = Buffer.from(e.name, "utf8");
    const method = e.deflatedSize === undefined ? 0 : 8; // almacenado o deflate
    const stored = e.deflatedSize ?? e.size;
    const local = Buffer.alloc(LOCAL);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6); // bit 11: nombre en UTF-8
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(stamp.time, 10);
    local.writeUInt16LE(stamp.date, 12);
    local.writeUInt32LE(e.crc >>> 0, 14);
    local.writeUInt32LE(stored, 18);
    local.writeUInt32LE(e.size, 22);
    local.writeUInt16LE(name.length, 26);
    const entry = Buffer.alloc(CENTRAL);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(20, 4);
    entry.writeUInt16LE(20, 6);
    entry.writeUInt16LE(0x0800, 8);
    entry.writeUInt16LE(method, 10);
    entry.writeUInt16LE(stamp.time, 12);
    entry.writeUInt16LE(stamp.date, 14);
    entry.writeUInt32LE(e.crc >>> 0, 16);
    entry.writeUInt32LE(stored, 20);
    entry.writeUInt32LE(e.size, 24);
    entry.writeUInt16LE(name.length, 28);
    entry.writeUInt32LE(offset, 42);
    central.push(entry, name);
    yield local;
    yield name;
    let written = 0;
    let crc = 0;
    if (Buffer.isBuffer(e.body)) {
      written = e.body.length;
      crc = crc32(e.body);
      if (written) yield e.body;
    } else {
      for await (const chunk of e.body()) {
        const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength);
        written += buf.length;
        crc = crc32(buf, crc);
        if (written > stored) throw new Error(`«${e.name}» ha crecido mientras se exportaba.`);
        yield buf;
      }
    }
    // El CRC es del contenido: el de una entrada comprimida lo comprueba quien la abre.
    if (written !== stored || (method === 0 && crc >>> 0 !== e.crc >>> 0)) throw new Error(`«${e.name}» ha cambiado mientras se exportaba.`);
    offset += LOCAL + name.length + stored;
  }
  const centralBuf = Buffer.concat(central);
  yield centralBuf;
  const end = Buffer.alloc(END);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralBuf.length, 12);
  end.writeUInt32LE(offset, 16);
  yield end;
}
