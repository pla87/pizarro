import "server-only";
import { db } from "./db";
import { jobRunView, SKIP_PREFIX, type JobRunInfo } from "./job-run";
import { connectPgClient } from "./pg-connect";

// Tareas de fondo: un solo proceso a la vez (bloqueo consultivo de Postgres) y la última ejecución de cada
// una guardada en la tabla JobRun, para que los reinicios y los despliegues solapados no las repitan.

// Las claves de los bloqueos están todas en advisory-locks.ts (para que no se repitan).

type LockResult<T> = { ran: true; value: T } | { ran: false };

/**
 * Ejecuta `fn` solo si este proceso consigue el bloqueo `key` (pg_try_advisory_lock) en una conexión propia,
 * abierta mientras dura `fn`; si otro proceso lo tiene, devuelve { ran: false } sin esperar. Si el proceso
 * muere, Postgres suelta el bloqueo al cerrarse la conexión. Los errores de `fn` se propagan.
 */
export async function withAdvisoryLock<T>(key: number, fn: () => Promise<T>, opts: { url?: string; connectTimeoutMs?: number } = {}): Promise<LockResult<T>> {
  // Con tope para conectar y keepalive (pg-connect.ts): si la base no contesta, la pasada falla y la siguiente lo
  // vuelve a intentar, en vez de quedarse esperando para siempre. `opts`: solo para pruebas.
  const client = await connectPgClient(opts.url ?? process.env.DATABASE_URL ?? "", { label: "jobs", connectTimeoutMs: opts.connectTimeoutMs });
  try {
    // Que PostgreSQL detecte en ~1,5 min una conexión cuyo proceso desapareció sin cerrarla (máquina caída, red cortada):
    // con el keepalive del sistema (unas 2 h) el bloqueo seguía cogido y la instancia nueva se saltaba el mantenimiento,
    // el correo programado y las copias. Un pooler que no lo admita no impide seguir.
    await client.query("SET tcp_keepalives_idle = 60; SET tcp_keepalives_interval = 10; SET tcp_keepalives_count = 3").catch(() => {});
    const { rows } = await client.query<{ ok: boolean }>("SELECT pg_try_advisory_lock($1) AS ok", [key]);
    if (!rows[0]?.ok) return { ran: false };
    try {
      return { ran: true, value: await fn() };
    } finally {
      await client.query("SELECT pg_advisory_unlock($1)", [key]).catch(() => {});
    }
  } finally {
    await client.end().catch(() => {});
  }
}

export interface JobDef {
  /** Nombre fijo (clave de JobRun). */
  name: string;
  run: () => Promise<unknown>;
  /**
   * Si se indica, no se repite hasta que pase este tiempo desde el último arranque (guardado en JobRun). Un arranque que
   * falló no cuenta (se reintenta en la pasada siguiente), ni el que quedó sin terminar hace más de 30 minutos (un
   * despliegue o una caída lo cortó: la pasada va con candado, así que ya no puede seguir en marcha).
   */
  everyMs?: number;
}

type JobOutcome = "ok" | "error" | "skipped";

/**
 * Lo que devuelve una tarea que ha terminado bien sin hacer nada a propósito (p. ej. la copia diaria cuando ya hay una
 * copia reciente): el motivo, una clave fija que Administración → Copias de seguridad traduce («Omitida: ya hay una copia
 * de las últimas 23 h»).
 * Se guarda en JobRun.lastError con el prefijo «skip:» y lastOk = true (sin columna nueva; ver job-run.ts).
 */
export interface JobSkip { skipped: string }

const isSkip = (v: unknown): v is JobSkip => typeof v === "object" && v !== null && typeof (v as JobSkip).skipped === "string";

const MAX_ERROR_CHARS = 500;

/** Un arranque sin final más viejo que esto se da por interrumpido: la pasada va con candado y no dura tanto. */
const INTERRUPTED_AFTER_MS = 30 * 60_000;

/** Ejecuta una tarea y anota en JobRun cuándo empezó y cómo terminó; nunca lanza. */
export async function runJob(job: JobDef, now: Date = new Date()): Promise<JobOutcome> {
  let previousStart: Date | null = null;
  try {
    const last = await db.jobRun.findUnique({ where: { name: job.name }, select: { lastStartedAt: true, lastFinishedAt: true } });
    previousStart = last?.lastStartedAt ?? null;
    // Arranque sin final (después del último final, o sin ninguno) y viejo: lo cortó un despliegue o una caída. No cuenta
    // como ejecutada, o la tarea se saltaría everyMs enteras (p. ej. 23 h la copia diaria).
    if (previousStart && (!last?.lastFinishedAt || last.lastFinishedAt < previousStart) && now.getTime() - previousStart.getTime() > INTERRUPTED_AFTER_MS) previousStart = null;
    // Un arranque en el futuro (el reloj iba adelantado) no cuenta: la tarea se saltaba hasta que llegara esa fecha.
    if (previousStart && previousStart.getTime() > now.getTime() + 60 * 60_000) previousStart = null;
    if (job.everyMs && previousStart && now.getTime() - previousStart.getTime() < job.everyMs) return "skipped";
    await db.jobRun.upsert({ where: { name: job.name }, create: { name: job.name, lastStartedAt: now }, update: { lastStartedAt: now } });
  } catch (err) {
    console.error(`[jobs] ${job.name}: no se pudo anotar el inicio`, err);
    return "error";
  }
  let error: string | null = null;
  let skipped: string | null = null;
  try {
    const value = await job.run();
    if (isSkip(value)) skipped = value.skipped;
  } catch (err) {
    console.error(`[jobs] ${job.name}`, err);
    error = (err instanceof Error ? err.message : String(err)).slice(0, MAX_ERROR_CHARS) || "Error";
  }
  try {
    await db.jobRun.update({ where: { name: job.name }, data: { lastFinishedAt: new Date(), lastOk: error === null, lastError: error ?? (skipped ? SKIP_PREFIX + skipped : null), // Si falla, el arranque no cuenta: se reintenta en la pasada siguiente, no a las 23 h.
        ...(error !== null && job.everyMs ? { lastStartedAt: previousStart } : {}) } });
  } catch (err) {
    console.error(`[jobs] ${job.name}: no se pudo anotar el final`, err);
  }
  return error === null ? "ok" : "error";
}

export type { JobRunInfo };

/** Estado de todas las tareas (Administración → Copias de seguridad). */
export async function listJobRuns(): Promise<JobRunInfo[]> {
  return (await db.jobRun.findMany({ orderBy: { name: "asc" } })).map(jobRunView);
}
