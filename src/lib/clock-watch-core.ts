// Saltos del reloj del servidor (clock-watch.ts), sin base de datos para poder probarlos.

/** Una diferencia menor es un ajuste corriente del reloj (sincronizarse por internet), no un salto. */
export const CLOCK_JUMP_MS = 10 * 60_000;
/** Recién encendido, un equipo sin pila arranca con una hora antigua hasta que se sincroniza: aún no cuenta. */
export const CLOCK_BOOT_MS = 10 * 60_000;
/** Cuánto falta para fiarse del reloj de un equipo que lleva encendido `up`: su primera comprobación espera ese rato. */
export const bootCheckWait = (up: number): number => (up < CLOCK_BOOT_MS ? CLOCK_BOOT_MS - up + 1_000 : 0);
/** Saltos que recuerda el aviso: el del reloj que se fue y el de cuando se corrigió, y alguno más. */
const CLOCK_JUMPS_KEPT = 3;

/** Hora del reloj y tiempo que lleva encendido el equipo (que no cambia al mover el reloj), a la vez, en milisegundos. */
export interface ClockSample { wall: number; up: number }

/** Un salto: de la hora que tocaba a la que dio el reloj (ISO). */
export interface ClockJump { from: string; to: string }

/**
 * Hacia delante hace falta más en un equipo que se suspende: en Docker Desktop y WSL, la máquina virtual se para con el
 * ordenador y al despertar pone la hora de golpe; dejar el portátil cerrado un fin de semana no es un salto.
 */
export function forwardLimit(kernelRelease: string): number {
  return /linuxkit|microsoft|orbstack/i.test(kernelRelease) ? 7 * 24 * 60 * 60_000 : CLOCK_JUMP_MS;
}

/** El salto entre dos muestras seguidas, o null si el reloj ha avanzado como debía. */
export function clockJump(prev: ClockSample, now: ClockSample, forwardMs: number = CLOCK_JUMP_MS): ClockJump | null {
  const expected = prev.wall + (now.up - prev.up);
  return jumpBetween(expected, now, forwardMs);
}

/**
 * Al arrancar: si lo último que anotó Pizarro (`lastSeen`) es posterior a la hora de ahora, el reloj ha ido hacia atrás
 * mientras estaba parado. Hacia delante no se puede saber: estar parado mucho tiempo es normal.
 */
export function clockWentBack(lastSeen: number | null, now: ClockSample): ClockJump | null {
  return lastSeen === null || lastSeen <= now.wall ? null : jumpBetween(lastSeen, now, CLOCK_JUMP_MS);
}

function jumpBetween(expected: number, now: ClockSample, forwardMs: number): ClockJump | null {
  const moved = now.wall - expected;
  if (now.up < CLOCK_BOOT_MS || (moved > 0 ? moved < forwardMs : -moved < CLOCK_JUMP_MS)) return null;
  return { from: new Date(expected).toISOString(), to: new Date(now.wall).toISOString() };
}

/** Los saltos guardados en AppState; vacío si no hay o no se entienden. */
export function parseClockJumps(value: string | null | undefined): ClockJump[] {
  try {
    const list: unknown = JSON.parse(value ?? "[]");
    if (!Array.isArray(list)) return [];
    return list.filter((j): j is ClockJump => !!j && Number.isFinite(Date.parse(j.from)) && Number.isFinite(Date.parse(j.to))).map(({ from, to }) => ({ from, to }));
  } catch {
    return [];
  }
}

/** La lista sin los de `seen`. */
export function withoutJumps(jumps: ClockJump[], seen: ClockJump[]): ClockJump[] {
  return jumps.filter((j) => !seen.some((s) => s.from === j.from && s.to === j.to));
}

/** La lista con un salto más, o null si es el que ya anotó otro proceso del mismo servidor. */
export function withJump(jumps: ClockJump[], jump: ClockJump): ClockJump[] | null {
  const near = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) < CLOCK_JUMP_MS / 2;
  if (jumps.some((j) => near(j.from, jump.from) && near(j.to, jump.to))) return null;
  return [...jumps, jump].slice(-CLOCK_JUMPS_KEPT);
}
