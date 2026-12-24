import "server-only";
import { deliverAssignedNotices } from "./assigned-notices";
import { deliverDueNotices } from "./due-notices";
import { retryNoticeEmails } from "./notify";
import { isShuttingDown } from "./shutdown";

// Avisos guardados a la espera de salir. Todo está en la base: lo que un reinicio dejó a medias sale en la primera pasada.

/** Cada cuánto se mira si hay algo que enviar (un aviso de fecha sale entre 5 y 6 min después del último cambio). */
const NOTICE_POLL_MS = 60_000;

const JOBS: { name: string; run: () => Promise<unknown> }[] = [
  { name: "due-notices", run: () => deliverDueNotices() },
  // Lo normal es que salgan antes, por su propio temporizador; aquí, los de antes de un reinicio.
  { name: "assigned-notices", run: () => deliverAssignedNotices() },
  { name: "notice-emails", run: () => retryNoticeEmails() },
];

/** Arranca el planificador una sola vez por proceso; nunca lanza. Cada trabajo va por su cuenta: uno lento no retrasa a los demás. */
export function startNoticeScheduler(): void {
  const g = globalThis as unknown as { __pzNoticeScheduler?: boolean };
  if (g.__pzNoticeScheduler) return;
  g.__pzNoticeScheduler = true;
  const running = new Set<string>();
  setInterval(() => {
    if (isShuttingDown()) return;
    for (const { name, run } of JOBS) {
      if (running.has(name)) continue;
      running.add(name);
      run().catch((err) => console.error(`[${name}]`, err)).finally(() => running.delete(name));
    }
  }, NOTICE_POLL_MS).unref?.();
}
