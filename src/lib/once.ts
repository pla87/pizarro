import "server-only";

/**
 * Altas con clave de reintento, sin columna propia en la base: la misma persona repite la misma acción con la misma clave
 * (la conexión se cortó antes de la respuesta y volvió a pulsar, o un doble clic) y recibe el resultado de la primera en vez
 * de crear otra. En la memoria del proceso y durante unos minutos: cubre el reintento inmediato; tras un reinicio, no.
 * Las tareas, los comentarios y los archivos llevan la suya en la base (`clientRequestId`).
 */
const KEEP_MS = 10 * 60_000;
const MAX_ENTRIES = 1000;
const done = ((globalThis as unknown as { __pzOnce?: Map<string, { at: number; result: Promise<unknown> }> }).__pzOnce ??= new Map());

/** Ejecuta `fn` una sola vez por clave. Un fallo (`ok: false` o una excepción) no se guarda: el siguiente intento es de verdad. */
export async function once<R extends { ok: boolean }>(key: string, fn: () => Promise<R>, now = Date.now()): Promise<R> {
  // Por orden de llegada (Map): las caducadas están al principio.
  for (const [k, e] of done) {
    if (now - e.at < KEEP_MS && done.size <= MAX_ENTRIES) break;
    done.delete(k);
  }
  const found = done.get(key);
  if (found) return found.result as Promise<R>;
  const entry = { at: now, result: fn() as Promise<unknown> };
  done.set(key, entry);
  const forget = () => void (done.get(key) === entry && done.delete(key));
  try {
    const res = (await entry.result) as R;
    if (!res.ok) forget();
    return res;
  } catch (err) {
    forget();
    throw err;
  }
}
