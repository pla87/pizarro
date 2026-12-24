import "server-only";
import { actionContext } from "./action-context";
import { detached, isShuttingDown, trackInFlight } from "./shutdown";

/** Lo que cubre el temporizador; más allá, lo recoge la pasada de cada minuto (notice-scheduler.ts). */
const MAX_WAIT_MS = 60_000;

interface Timer { at: number; handle: ReturnType<typeof setTimeout> | null }

// En globalThis: las acciones y las rutas se compilan en paquetes distintos y basta con un temporizador por cola.
const timers = ((globalThis as unknown as { __pzNoticeTimers?: Map<string, Timer> }).__pzNoticeTimers ??= new Map());

/**
 * Temporizador de una cola de avisos guardada en la base, para que lo que espera unos segundos salga a su hora y no cuando
 * toque la pasada de cada minuto. Devuelve cómo programarlo para una hora (si ya hay otra antes, basta con ella): entonces
 * hace `sweep` y, si queda algo (`next`), se vuelve a programar. Si el proceso se reinicia no se pierde nada: está en la base.
 */
export function noticeTimer(name: string, sweep: () => Promise<unknown>, next: () => Promise<Date | null>): (at: Date) => void {
  const arm = (at: Date, minWaitMs = 0) => {
    const timer: Timer = timers.get(name) ?? { at: 0, handle: null };
    timers.set(name, timer);
    const wait = at.getTime() - Date.now();
    if (wait > MAX_WAIT_MS || isShuttingDown() || (timer.handle && timer.at <= at.getTime())) return;
    if (timer.handle) clearTimeout(timer.handle);
    timer.at = at.getTime();
    // Fuera de la acción que lo programa: ni su contexto (proyecto, topes) ni su trabajo en curso son de la pasada.
    timer.handle = actionContext.exit(() => detached(() => setTimeout(() => void run(timer), Math.max(wait, minWaitMs) + 50)));
    timer.handle.unref?.();
  };
  const run = async (timer: Timer) => {
    timer.handle = null;
    try {
      await trackInFlight(sweep);
      const at = await next();
      if (at) arm(at, 1_000);
    } catch (err) {
      console.error(`[${name}]`, err);
    }
  };
  return arm;
}
