import { isFinal, type TransferJobView } from "./client";

// Aparte de useTransferJob (que usa React) para probarlo sin navegador.

const POLL_MS = 2000;
/** Consultas seguidas sin respuesta antes de decirlo: un corte breve o un reinicio del servidor no se enseñan. */
const FAILURES_TO_TELL = 3;

/** Por qué no se sabe cómo va el trabajo: no hay respuesta (se sigue intentando) o la sesión ha caducado (no se sigue). */
export type TransferTrouble = "offline" | "session";

export interface TransferPollState {
  job: TransferJobView | null;
  gone: boolean;
  trouble: TransferTrouble | null;
}

/**
 * Consulta un trabajo cada 2 s hasta que termina, deja de existir o caduca la sesión. Si la consulta falla, la repite cada
 * vez más despacio (hasta cada 32 s) y no se rinde: el trabajo sigue en el servidor. `retryNow` pregunta ya (al volver la
 * red); `stop` lo deja.
 */
export function pollJob(load: () => Promise<{ job: TransferJobView | null; gone: boolean }>, onState: (state: TransferPollState) => void): { retryNow: () => void; stop: () => void } {
  let stopped = false;
  let loading = false;
  let failures = 0;
  let job: TransferJobView | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const tick = async () => {
    clearTimeout(timer);
    loading = true;
    const got = await load().catch((err: unknown) => (err instanceof Error && err.message === "401" ? "session" as const : "offline" as const));
    loading = false;
    if (stopped) return;
    if (typeof got === "string") {
      failures++;
      stopped = got === "session";
      if (stopped || failures >= FAILURES_TO_TELL) onState({ job, gone: false, trouble: got });
    } else {
      failures = 0;
      job = got.job;
      stopped = got.gone || (!!job && isFinal(job.status));
      onState({ job, gone: got.gone, trouble: null });
    }
    if (!stopped) timer = setTimeout(tick, POLL_MS * Math.min(2 ** failures, 16));
  };
  void tick();
  return {
    retryNow: () => {
      if (!stopped && !loading && failures > 0) void tick();
    },
    stop: () => {
      stopped = true;
      clearTimeout(timer);
    },
  };
}
