import "server-only";
import { crc32 } from "node:zlib";
import { streamZip, streamZipSize, type StreamZipEntry } from "./zip-stream";
import { zipPlanToken } from "./zip-token";
import { planPackages, zipEntryOverhead, type ZipPackage } from "./zip-plan";
import { DECLARED_LENGTH_HEADER } from "./response-length";
import { runQueue } from "./upload-queue";
import type { T } from "@/i18n/core";

/** Un fichero que puede ir en un ZIP de release: su tamaño ya está comprobado en disco. */
export interface ZipEntry {
  /** Id del adjunto (entra en el token de versión del plan). */
  id: string;
  name: string;
  size: number;
  /** Contenido en flujo (se lee dos veces: una para el CRC y otra al enviar). */
  open: () => AsyncIterable<Buffer | Uint8Array>;
}

/** Consultas de tamaño en disco a la vez al preparar un ZIP (antes, una tras otra: cientos de adjuntos tardaban). */
const ZIP_STAT_CONCURRENCY = 16;

/**
 * Entradas del ZIP con su tamaño en disco, en el mismo orden que `candidates`. `size` devuelve null si el fichero ya
 * no está: se omite en lugar de romper toda la descarga. Las consultas van en paralelo, como mucho 16 a la vez.
 */
export async function sizedZipEntries<C extends Omit<ZipEntry, "size">>(candidates: readonly C[], size: (c: C) => Promise<number | null>): Promise<ZipEntry[]> {
  const sizes = await runQueue(candidates, size, { concurrency: ZIP_STAT_CONCURRENCY });
  const entries: ZipEntry[] = [];
  for (const [i, r] of sizes.entries()) {
    if (r.status === "rejected") throw r.reason;
    const { id, name, open } = candidates[i]!;
    if (r.value !== null) entries.push({ id, name, size: r.value, open });
  }
  return entries;
}

/** Reparto de las entradas en paquetes de como mucho `maxMb` MB (un fichero mayor va solo y marcado). */
export function planZipEntries(entries: ZipEntry[], maxMb: number): ZipPackage[] {
  return planPackages(
    entries.map((e, index) => ({ index, size: e.size + zipEntryOverhead(e.name) })),
    maxMb * 1024 * 1024,
  );
}

/** Cuerpo JSON del modo «plan»: cuántos paquetes hay y qué pesa cada uno. */
export function zipPlanBody(packages: ZipPackage[], maxMb: number, entries: ZipEntry[]) {
  return { maxMb, v: zipPlanToken(entries, maxMb), parts: packages.map((p) => ({ files: p.items.length, bytes: p.bytes, oversize: p.oversize })) };
}

/** Un paquete listo para enviarse en flujo: sus entradas con tamaño y CRC ya medidos y lo que ocupará el ZIP. */
interface ZipPart {
  entries: StreamZipEntry[];
  /** Bytes exactos del ZIP (Content-Length). */
  bytes: number;
}

/** Lee una vez en flujo el contenido de una entrada para medir su tamaño real y su CRC-32; null si no se puede leer. */
async function measure(e: ZipEntry, signal?: AbortSignal): Promise<{ size: number; crc: number } | null> {
  try {
    let size = 0;
    let crc = 0;
    for await (const chunk of e.open()) {
      if (signal?.aborted) return null;
      size += chunk.byteLength;
      crc = crc32(chunk, crc);
    }
    return { size, crc: crc >>> 0 };
  } catch {
    // Fichero ausente en disco (o ilegible): se omite en lugar de romper toda la descarga.
    return null;
  }
}

/**
 * Prepara un paquete sin juntarlo en memoria: una primera pasada en flujo mide el tamaño y el CRC de cada fichero
 * (los que ya no están se omiten) y después `zipPartBody` lo envía en flujo. La memoria no depende del tamaño del paquete.
 * Si se aborta la petición (`signal`) mientras se mide, deja de leer y devuelve el paquete vacío.
 */
export async function prepareZipPart(entries: ZipEntry[], pkg: ZipPackage, signal?: AbortSignal): Promise<ZipPart> {
  const out: StreamZipEntry[] = [];
  for (const i of pkg.items) {
    if (signal?.aborted) return { entries: [], bytes: 0 };
    const e = entries[i]!;
    const m = await measure(e, signal);
    if (m) out.push({ name: e.name, size: m.size, crc: m.crc, body: e.open });
  }
  return { entries: out, bytes: out.length ? streamZipSize(out) : 0 };
}

// Cada paquete se lee dos veces del disco (CRC y envío) y su envío puede durar minutos: uno a la vez por persona y
// como mucho dos en todo el servidor, para que varias descargas en paralelo no saturen el disco ni la red.
const zipSlots = ((globalThis as unknown as { __pzZipSlots?: { users: Set<string>; active: number } }).__pzZipSlots ??= { users: new Set(), active: 0 });
const MAX_ZIPS_AT_ONCE = 2;

/**
 * ¿Pediría ahora un paquete y recibiría «Ya se está preparando otro ZIP»? Lo dice el plan, para que el navegador lo avise
 * antes de lanzar la descarga directa (que, si falla, solo sale como descarga fallida). Orientativo: el hueco se reserva
 * al pedir el paquete.
 */
export function zipSlotBusy(userId: string): boolean {
  return zipSlots.users.has(userId) || zipSlots.active >= MAX_ZIPS_AT_ONCE;
}

/** Reserva un hueco para preparar y enviar un ZIP; null si esa persona ya tiene uno en curso o el servidor está lleno. Llama a la función devuelta al terminar. */
export function acquireZipSlot(userId: string): (() => void) | null {
  if (zipSlots.users.has(userId) || zipSlots.active >= MAX_ZIPS_AT_ONCE) return null;
  zipSlots.users.add(userId);
  zipSlots.active++;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    zipSlots.users.delete(userId);
    zipSlots.active--;
  };
}

/** Tamaño de cada trozo con que se envía un ZIP que ya está en memoria. */
const ZIP_SEND_CHUNK = 1024 * 1024;
/** Por si la descarga ni termina ni se cancela (conexión abandonada sin aviso): el hueco se suelta igualmente. */
const ZIP_SEND_MAX_MS = 15 * 60 * 1000;
/**
 * Sin pedir ningún trozo durante este tiempo (el cliente no lee y el búfer del socket está lleno), se corta la respuesta
 * y se suelta el hueco: con solo 2 en el servidor, dos clientes que leen muy despacio bloqueaban todas las descargas ZIP
 * hasta 15 min. Como la ventana mínima de las subidas.
 */
const ZIP_SEND_IDLE_MS = 60 * 1000;

/** Cómo acabó el envío de un ZIP: entero, con un error (fichero cambiado, cliente que no lee, tope de tiempo) o cortado. */
export type ZipSendOutcome = "ok" | "error" | "aborted";

/**
 * Cuerpo de respuesta que entrega el ZIP según lo pide el cliente (un buffer, a trozos de 1 MB, o un flujo de trozos)
 * y suelta el hueco de acquireZipSlot al dar el último trozo, si falla, si se cancela la descarga o se aborta la
 * petición (o, como muy tarde, a los 15 min, o tras 60 s sin que el cliente lea nada, cortando la respuesta): mientras
 * se envía, el ZIP debe seguir contando como uno en curso. `release` recibe cómo acabó: "ok" solo si se envió entero.
 */
export function zipBodyStream(zip: Uint8Array | AsyncIterable<Uint8Array>, release: (outcome: ZipSendOutcome) => void, opts: { signal?: AbortSignal; chunk?: number; idleMs?: number } = {}): ReadableStream<Uint8Array> {
  const chunk = opts.chunk ?? ZIP_SEND_CHUNK;
  const idleMs = opts.idleMs ?? ZIP_SEND_IDLE_MS;
  let pos = 0;
  const iterator = zip instanceof Uint8Array ? null : zip[Symbol.asyncIterator]();
  const timer = setTimeout(() => {
    if (finished) return;
    stop("error");
    try {
      ctrl?.error(new Error("ZIP: tiempo máximo de envío"));
    } catch {
      // Ya cerrado.
    }
  }, ZIP_SEND_MAX_MS);
  timer.unref?.();
  let finished = false;
  let ctrl: ReadableStreamDefaultController<Uint8Array> | null = null;
  // Se arma al terminar cada trozo (y al empezar) y se desarma al pedir el siguiente: mientras se lee del disco no cuenta.
  let idle: ReturnType<typeof setTimeout> | null = null;
  const disarm = () => {
    if (idle) clearTimeout(idle);
    idle = null;
  };
  const arm = () => {
    disarm();
    if (finished) return;
    idle = setTimeout(() => {
      if (finished) return;
      stop("error");
      try {
        ctrl?.error(new Error("ZIP: el cliente no lee la descarga"));
      } catch {
        // Ya cerrado.
      }
    }, idleMs);
    idle.unref?.();
  };
  const done = (outcome: ZipSendOutcome) => {
    if (finished) return;
    finished = true;
    clearTimeout(timer);
    disarm();
    opts.signal?.removeEventListener("abort", onAbort);
    release(outcome);
  };
  // Descarga cancelada, petición abortada o corte por tiempo: además se cierra el fichero que se estuviera leyendo.
  const stop = (outcome: ZipSendOutcome) => {
    done(outcome);
    void iterator?.return?.()?.catch(() => {});
  };
  const onAbort = () => stop("aborted");
  if (opts.signal?.aborted) onAbort();
  else opts.signal?.addEventListener("abort", onAbort, { once: true });
  return new ReadableStream<Uint8Array>(
    {
      start(controller) {
        ctrl = controller;
        arm();
      },
      async pull(controller) {
        disarm();
        try {
          await pullChunk(controller);
        } finally {
          arm();
        }
      },
      cancel() {
        stop("aborted");
      },
    },
    // Sin cola: cada trozo se lee solo cuando el cliente pide el siguiente.
    { highWaterMark: 0 },
  );

  async function pullChunk(controller: ReadableStreamDefaultController<Uint8Array>) {
    if (iterator) {
      let next: IteratorResult<Uint8Array>;
      try {
        next = await iterator.next();
      } catch (err) {
        done("error");
        controller.error(err);
        return;
      }
      try {
        if (next.done) {
          done("ok");
          controller.close();
        } else controller.enqueue(next.value);
      } catch {
        // El flujo ya se canceló mientras se leía el trozo.
      }
      return;
    }
    const buf = zip as Uint8Array;
    const end = Math.min(pos + chunk, buf.length);
    if (end > pos) controller.enqueue(buf.subarray(pos, end));
    pos = end;
    if (pos >= buf.length) {
      done("ok");
      controller.close();
    }
  }
}

/** Cuerpo de respuesta de un paquete preparado con prepareZipPart: se escribe en flujo, fichero a fichero. */
export function zipPartBody(part: ZipPart, release: (outcome: ZipSendOutcome) => void, opts: { signal?: AbortSignal; now?: Date } = {}): ReadableStream<Uint8Array> {
  return zipBodyStream(streamZip(part.entries, opts.now), release, opts);
}

/**
 * Descarga de un paquete, común a las dos rutas de ZIP: reserva el hueco, prepara el paquete y lo envía en flujo. `onReady`
 * recibe lo que se va a enviar (para anotarlo en Logs) y da el nombre del fichero; `onStart` y `onEnd`, cuando empieza a
 * prepararse y cómo acaba el envío (el vale). Sin paquete con ese número o sin ficheros, 404; sin hueco libre, 429.
 *
 * El hueco se suelta al acabar de enviar el ZIP entero (o al cancelarse la descarga), no al terminar de prepararlo; si algo
 * falla antes de empezar a enviarlo, en el momento.
 */
export async function zipPartResponse(t: T, opts: {
  userId: string; entries: ZipEntry[]; packages: ZipPackage[]; part: number; signal: AbortSignal;
  onStart?: () => void; onReady: (sent: { files: number; bytes: number }) => Promise<string>; onEnd?: (outcome: ZipSendOutcome) => void;
}): Promise<Response> {
  const pkg = opts.packages[opts.part - 1];
  if (!pkg) return new Response(t("No encontrado"), { status: 404 });
  // Uno a la vez por persona y pocos en todo el servidor (cada paquete se lee dos veces del disco y se envía en flujo).
  const slot = acquireZipSlot(opts.userId);
  if (!slot) return new Response(t("Ya se está preparando otro ZIP. Inténtalo de nuevo en unos segundos."), { status: 429, headers: { "Retry-After": "5" } });
  try {
    opts.onStart?.();
    // Primera pasada en flujo: tamaño y CRC de cada fichero; el ZIP no se junta en memoria.
    const zip = await prepareZipPart(opts.entries, pkg, opts.signal);
    if (zip.entries.length === 0) {
      slot();
      return new Response(t("No hay adjuntos disponibles"), { status: 404 });
    }
    const name = await opts.onReady({ files: zip.entries.length, bytes: zip.bytes });
    const release = (outcome: ZipSendOutcome) => {
      slot();
      opts.onEnd?.(outcome);
    };
    return new Response(zipPartBody(zip, release, { signal: opts.signal }), {
      headers: {
        "Content-Type": "application/zip",
        "Content-Length": String(zip.bytes),
        // Next quita el Content-Length; con este vuelve a salir y el navegador enseña el progreso (lib/response-length.ts).
        [DECLARED_LENGTH_HEADER]: String(zip.bytes),
        "Content-Disposition": `attachment; filename="${name.replace(/[^\x20-\x7e]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(name)}`,
        "Cache-Control": "private, no-store",
        "X-Zip-Parts": String(opts.packages.length),
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (err) {
    slot();
    throw err;
  }
}

/**
 * Respuesta a HEAD de las rutas que sirven ZIP. Sin un HEAD propio, Next lo deriva de GET y lo ejecuta entero: reservaba
 * el hueco (uno por persona), marcaba el paquete en el vale y leía los ficheros, y el GET de verdad recibía «Ya se está
 * preparando otro ZIP». Se responde sin hacer nada.
 */
export function zipHeadResponse(allow: string): Response {
  return new Response(null, { status: 405, headers: { Allow: allow, "Cache-Control": "private, no-store" } });
}

/** Tope por petición: el plan tiene el suyo (se consulta al abrir cada release del histórico), los paquetes otro. */
export function zipRateKey(mode: ZipRequestMode, userId: string): { key: string; limit: number } {
  return mode.kind === "plan" ? { key: `release-zip-plan:${userId}`, limit: 60 } : { key: `release-zip-part:${userId}`, limit: 120 };
}

type ZipRequestMode = { kind: "plan" } | { kind: "part"; part: number; version: string };

/** Respuesta 409 cuando el token `?v=` ya no coincide con el reparto actual; null si coincide. */
export function zipVersionConflict(mode: ZipRequestMode, entries: ZipEntry[], maxMb: number, message: string): Response | null {
  if (mode.kind !== "part" || mode.version === zipPlanToken(entries, maxMb)) return null;
  return new Response(message, { status: 409, headers: { "Cache-Control": "private, no-store" } });
}

/** 400 cuando a un paquete le falta `?part=` o `?v=` (enlaces de antes de la v1.60, que pedían el primero sin token). */
export function zipPartRequired(t: T): Response {
  return new Response(t("Falta el paquete del ZIP o su versión (?part=N&v=…): descárgalo desde la página; si es de antes de actualizar Pizarro, recárgala."), {
    status: 400,
    headers: { "Cache-Control": "private, no-store" },
  });
}

/**
 * `?plan=1` pide el reparto; `?part=N&v=…` (N desde 1, `v` el token del plan) un paquete. Sin `part` o sin `v`,
 * "incomplete" (la ruta responde 400 con zipPartRequired); con un valor no válido, null.
 */
export function zipRequestMode(url: string): ZipRequestMode | { kind: "incomplete" } | null {
  const sp = new URL(url).searchParams;
  if (sp.get("plan") === "1") return { kind: "plan" };
  const raw = sp.get("part");
  const version = sp.get("v");
  if (raw === null || version === null) return { kind: "incomplete" };
  if (!/^[0-9a-f]{16}$/.test(version)) return null;
  const part = Number(raw);
  return Number.isInteger(part) && part >= 1 && part <= 1000 ? { kind: "part", part, version } : null;
}
