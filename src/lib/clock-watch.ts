import "server-only";
import os from "node:os";
import { cache } from "react";
import { bootCheckWait, CLOCK_JUMP_MS, clockJump, clockWentBack, forwardLimit, parseClockJumps, withJump, withoutJumps, type ClockJump, type ClockSample } from "./clock-watch-core";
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

/**
 * El reloj ha vuelto atrás: lo que se dejó «para dentro de un momento» con la hora adelantada no saldría hasta que llegara
 * esa hora (días, o meses). Los avisos y emails en espera salen en la pasada siguiente, y las tareas de fondo dejan de
 * figurar en el futuro (si no, cada arranque volvía a ver el mismo salto).
 */
export async function settleFutureTimes(now: Date = new Date()): Promise<void> {
  const beyond = (ms: number) => ({ gt: new Date(now.getTime() + ms) });
  // Las esperas de verdad son de segundos o de 5 minutos; un reintento de email en curso se reserva 10.
  await db.pendingAssignedNotice.updateMany({ where: { sendAfter: beyond(6 * 60_000) }, data: { sendAfter: now, claimedAt: null } });
  await db.pendingDueNotice.updateMany({ where: { sendAfter: beyond(6 * 60_000) }, data: { sendAfter: now, claimedAt: null } });
  await db.notification.updateMany({ where: { emailRetryAt: beyond(CLOCK_JUMP_MS + 60_000) }, data: { emailRetryAt: now } });
  await db.jobRun.updateMany({ where: { lastStartedAt: beyond(0) }, data: { lastStartedAt: now } });
  await db.jobRun.updateMany({ where: { lastFinishedAt: beyond(0) }, data: { lastFinishedAt: now } });
}

/** Vigila el reloj, una vez por proceso; nunca lanza. */
export function startClockWatch(): void {
  const g = globalThis as unknown as { __pzClockWatch?: boolean };
  if (g.__pzClockWatch) return;
  g.__pzClockWatch = true;
  const limit = forwardLimit(os.release());
  const failed = (err: unknown) => console.error("[clock]", err);
  const note = async (jump: ClockJump | null) => {
    if (!jump) return;
    await recordClockJump(jump);
    if (jump.to < jump.from) await settleFutureTimes();
  };
  let last = sample();
  // Antes de la primera pasada del mantenimiento, que vuelve a escribir esas fechas.
  // Recién encendido, un equipo sin pila aún puede ponerse en hora: se mira pasado ese rato, con lo leído ahora.
  void lastSeenTime().then((seen) => {
    const check = () => note(clockWentBack(seen, sample())).catch(failed);
    const wait = bootCheckWait(last.up);
    if (!wait) return check();
    setTimeout(() => void check(), wait).unref?.();
  }, failed);
  setInterval(() => {
    const now = sample();
    void note(clockJump(last, now, limit)).catch(failed);
    last = now;
  }, CHECK_MS).unref?.();
}

/** Los saltos que un administrador aún no ha quitado (el punto del menú y el aviso de Administración). */
export const getClockJumps = cache(() =>
  memo(JUMPS_MEMO, async () => parseClockJumps((await db.appState.findUnique({ where: { key: JUMPS_KEY }, select: { value: true } }))?.value)),
);

/** Quita del aviso los saltos que se estaban viendo; otro (también el que llegó mientras tanto) sigue ahí. */
export async function dismissClockJumps(seen: ClockJump[]): Promise<void> {
  const row = await db.appState.findUnique({ where: { key: JUMPS_KEY }, select: { value: true } });
  const left = withoutJumps(parseClockJumps(row?.value), seen);
  if (left.length) await db.appState.updateMany({ where: { key: JUMPS_KEY }, data: { value: JSON.stringify(left) } });
  else await db.appState.deleteMany({ where: { key: JUMPS_KEY } });
  invalidateMemo(JUMPS_MEMO);
}
