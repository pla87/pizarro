import "server-only";
import os from "node:os";
import { cache } from "react";
import { clockJump, clockWentBack, forwardLimit, parseClockJumps, withJump, type ClockJump, type ClockSample } from "./clock-watch-core";
import { db } from "./db";
import { logEvent } from "./log";
import { invalidateMemo, memo } from "./memo";

// El reloj del servidor da un salto (se queda sin pila, un cambio a mano, una máquina virtual restaurada): los avisos, las
// copias y los plazos salen a otra hora y lo guardado entretanto queda con una fecha que no es. Pizarro lo aguanta, pero
// quien lo administra no se enteraba. Se compara cada minuto con el tiempo que lleva encendido el equipo, que no depende
// del reloj, y sale un aviso en Administración hasta que alguien lo quite.

const JUMPS_KEY = "clockJumps";
const JUMPS_MEMO = "clockJumps";
const CHECK_MS = 60_000;

const sample = (): ClockSample => ({ wall: Date.now(), up: os.uptime() * 1000 });

/** Anota un salto para el aviso y en Logs. Con varios procesos, solo el primero. */
export async function recordClockJump(jump: ClockJump): Promise<void> {
  const row = await db.appState.findUnique({ where: { key: JUMPS_KEY }, select: { value: true } });
  const next = withJump(parseClockJumps(row?.value), jump);
  if (!next) return;
  const value = JSON.stringify(next);
  await db.appState.upsert({ where: { key: JUMPS_KEY }, create: { key: JUMPS_KEY, value }, update: { value } });
  invalidateMemo(JUMPS_MEMO);
  logEvent({ level: "warn", category: "system", action: "system.clockJump", label: { k: "El reloj del servidor ha dado un salto: tocaban las {from} y marca las {to} (UTC)", p: { from: utcText(jump.from), to: utcText(jump.to) } }, details: { ...jump } });
}

/** «2026-12-24 13:05». */
const utcText = (iso: string): string => iso.slice(0, 16).replace("T", " ");

/** Lo más reciente que han anotado las tareas de fondo (cada hora): la última hora que Pizarro vio en el reloj. */
export async function lastSeenTime(): Promise<number | null> {
  const { _max } = await db.jobRun.aggregate({ _max: { lastStartedAt: true, lastFinishedAt: true } });
  const times = [_max.lastStartedAt, _max.lastFinishedAt].flatMap((d) => (d ? [d.getTime()] : []));
  return times.length ? Math.max(...times) : null;
}

/** Vigila el reloj, una vez por proceso; nunca lanza. */
export function startClockWatch(): void {
  const g = globalThis as unknown as { __pzClockWatch?: boolean };
  if (g.__pzClockWatch) return;
  g.__pzClockWatch = true;
  const limit = forwardLimit(os.release());
  const note = (jump: ClockJump | null) => void (jump && recordClockJump(jump).catch((err) => console.error("[clock]", err)));
  let last = sample();
  // Antes de la primera pasada del mantenimiento, que vuelve a escribir esas fechas.
  void lastSeenTime().then((seen) => note(clockWentBack(seen, sample())), (err) => console.error("[clock]", err));
  setInterval(() => {
    const now = sample();
    note(clockJump(last, now, limit));
    last = now;
  }, CHECK_MS).unref?.();
}

/** Los saltos que un administrador aún no ha quitado (el punto del menú y el aviso de Administración). */
export const getClockJumps = cache(() =>
  memo(JUMPS_MEMO, async () => parseClockJumps((await db.appState.findUnique({ where: { key: JUMPS_KEY }, select: { value: true } }))?.value)),
);

/** Quita el aviso; otro salto vuelve a avisar. */
export async function dismissClockJumps(): Promise<void> {
  await db.appState.deleteMany({ where: { key: JUMPS_KEY } });
  invalidateMemo(JUMPS_MEMO);
}
