// Aviso dentro de la página de cada cambio que llega por el canal en vivo del proyecto (ver Board.tsx): el tablero se
// refresca por su cuenta (entero, o solo las tarjetas cambiadas: livePatch.ts); los componentes que muestran algo que el refresco del tablero no trae (los comentarios del
// detalle abierto) lo escuchan para ponerse al día.

export const REMOTE_CHANGE_EVENT = "pz:remote-change";

export interface RemoteChange {
  /** Acción del servidor («tasks.addComment», «undo.undoLast»…). */
  action: string;
  /** Tarea afectada si fue solo una. */
  taskId: string | null;
  userId: string | null;
}

/** Reenvía a la página el aviso recibido por el canal (datos ya leídos del JSON). */
export function announceRemoteChange(data: unknown): void {
  if (!data || typeof data !== "object" || typeof window === "undefined") return;
  const d = data as Record<string, unknown>;
  const detail: RemoteChange = {
    action: typeof d.action === "string" ? d.action : "",
    taskId: typeof d.taskId === "string" ? d.taskId : null,
    userId: typeof d.userId === "string" ? d.userId : null,
  };
  window.dispatchEvent(new CustomEvent<RemoteChange>(REMOTE_CHANGE_EVENT, { detail }));
}

/** Acción con la que se avisa a la página de que se perdió algún aviso del canal (no se sabe cuál). */
const MISSED_ACTION = "live.missed";

/** Deshacer, rehacer o un aviso perdido: no dicen qué tarea tocan, así que puede ser cualquiera. */
const touchesAnyTask = (change: RemoteChange): boolean => !change.taskId && (/^undo\./.test(change.action) || change.action === MISSED_ACTION);

/** ¿El cambio puede haber tocado los comentarios de esta tarea? */
export function touchesComments(change: RemoteChange, taskId: string): boolean {
  return change.taskId === taskId ? /comment/i.test(change.action) : touchesAnyTask(change);
}

/** El canal ha dicho que se perdieron avisos (pestaña oculta, corte): lo abierto en la página también se pone al día. */
export const announceMissedChanges = (): void => announceRemoteChange({ action: MISSED_ACTION });

/**
 * ¿El cambio puede haber tocado las subtareas de esta tarea? Las suyas, cambiar el tipo (trae las de su plantilla), «Cerrar
 * sin guardar» y pegar en JSON.
 */
export function touchesSubtasks(change: RemoteChange, taskId: string): boolean {
  return change.taskId === taskId ? /subtask|changeTaskKind|restoreTaskSnapshot|pasteTaskJson/i.test(change.action) : touchesAnyTask(change);
}

/** Aviso del canal a la espera de decidir si refresca el tablero (`announced`: ya se reenvió a la página al llegar). */
export interface IncomingChange {
  cid: string | null;
  change: unknown;
  announced: boolean;
  /** `performance.now()` al llegar el aviso (se publica tras confirmar el cambio). */
  at?: number;
}

/**
 * Los avisos que llegaron antes de la última recarga completa pedida (`coveredBefore`) ya vienen en ella: el servidor
 * los publica tras confirmar el cambio, y esa recarga se pidió después. Evita el segundo refresco de Ctrl+Z (su aviso
 * `undo.*` llega sin `cid`, como uno ajeno, después de que la propia pestaña recargara).
 */
export function uncoveredChanges(queue: IncomingChange[], coveredBefore: number): IncomingChange[] {
  return queue.filter(({ at }) => at === undefined || !(at < coveredBefore));
}

/**
 * ¿Se reenvía a la página en cuanto llega? Si es de otra persona (o del sistema), sí: no puede ser de una acción de
 * esta pestaña, y esperar a que terminen las propias en vuelo (una subida puede durar minutos) dejaría el detalle abierto
 * sin sus comentarios. Los de la propia persona esperan a saber si son de una acción de aquí (por su id de cambio).
 */
export function announceOnArrival(change: unknown, currentUserId: string): boolean {
  const userId = change && typeof change === "object" ? (change as { userId?: unknown }).userId : undefined;
  return userId !== currentUserId;
}

/**
 * Decide la cola cuando no quedan acciones en vuelo: lo que no es de una acción propia refresca el tablero (`changes`:
 * esos avisos, para decidir si basta con pedir sus tarjetas, livePatch.ts) y, si no se reenvió al llegar, se reenvía
 * ahora. Retira de `own` los ids ya vistos.
 */
export function settleIncoming(queue: IncomingChange[], own: Set<string>, coveredBefore = 0): { announce: unknown[]; refresh: boolean; changes: unknown[] } {
  const foreign = queue.filter(({ cid }) => !cid || !own.has(cid));
  for (const { cid } of queue) if (cid) own.delete(cid);
  // Se reenvían todos a la página; solo los no cubiertos por una recarga posterior piden otra.
  const needRefresh = uncoveredChanges(foreign, coveredBefore);
  return { announce: foreign.filter((c) => !c.announced).map((c) => c.change), refresh: needRefresh.length > 0, changes: needRefresh.map((c) => c.change) };
}

/** Retardo máximo por defecto antes de refrescar el tablero por un cambio de otra persona (LIVE_REFRESH_JITTER_MS). */
export const DEFAULT_LIVE_REFRESH_JITTER_MS = 2_000;
/** Tope del retardo configurable: más allá, el tablero dejaría de parecer «en vivo». */
export const MAX_LIVE_REFRESH_JITTER_MS = 10_000;

/**
 * Retardo antes de refrescar el tablero por estos avisos (se calcula antes de settleIncoming, que retira los ids propios).
 * Un cambio de otra persona llega a la vez a todas las pestañas abiertas del proyecto, y todas pedían el tablero entero al
 * servidor en el mismo instante: cada una espera un tiempo al azar entre 0 y `maxMs`, así las peticiones se reparten. Si
 * todo es de la propia persona (desde otra pestaña), sin espera: lo acaba de hacer y quiere verlo ya. Los comentarios del
 * detalle abierto no esperan nunca: se reenvían a la página al llegar (announceOnArrival), sin pasar por aquí.
 */
export function foreignRefreshDelay(queue: IncomingChange[], own: Set<string>, maxMs: number, random: () => number = Math.random): number {
  const fromOthers = queue.some(({ cid, announced }) => announced && (!cid || !own.has(cid)));
  if (!fromOthers || !(maxMs > 0)) return 0;
  return Math.floor(Math.min(1, Math.max(0, random())) * Math.min(maxMs, MAX_LIVE_REFRESH_JITTER_MS));
}

/** Posición en el canal en vivo de un proyecto: proceso del servidor (`boot`) y número del último aviso visto. */
export interface LiveCursor {
  boot: string;
  seq: number;
}

/**
 * Saludo del servidor al (re)abrir el canal (`hello`, con su último aviso): ¿se perdió alguno mientras estuvo cerrado
 * (pestaña oculta, corte de red)? Avanza `cursor` hasta él. Sin posición previa (primera conexión sin dato de la página)
 * no se refresca, como antes; si el servidor se reinició (otro `boot`) no se puede saber y se refresca. Un saludo ilegible
 * cuenta como perdido si ya había posición.
 */
export function missedWhileClosed(cursor: { current: LiveCursor | null }, raw: string): boolean {
  const hello = parseCursor(raw);
  if (!hello) return cursor.current !== null;
  return advancePast(cursor, hello);
}

/**
 * `ping` periódico del servidor (cada 25 s), que lleva también su posición del proyecto (`{ at, boot, seq }`): ¿se perdió
 * algún aviso con el canal abierto? `true`: sí (otro `boot` o un número mayor que el último visto); avanza `cursor` como
 * el saludo, así un mismo hueco recarga una sola vez. `false`: la pestaña está al día. `null`: no se sabe (ping de un
 * servidor anterior, que solo manda la hora; ilegible; o sin posición previa, que se toma de este): entonces mandan los
 * plazos de siempre (lib/focus-refresh.ts).
 */
export function missedByPing(cursor: { current: LiveCursor | null }, raw: string): boolean | null {
  const ping = parseCursor(raw);
  if (!ping) return null;
  if (!cursor.current) {
    cursor.current = ping;
    return null;
  }
  return advancePast(cursor, ping);
}

/** `{ boot, seq }` de un mensaje del canal (saludo o ping); null si no los trae o no se puede leer. */
function parseCursor(raw: string): LiveCursor | null {
  try {
    const p = JSON.parse(raw) as { boot?: unknown; seq?: unknown } | null;
    if (p && typeof p === "object" && typeof p.boot === "string" && typeof p.seq === "number") return { boot: p.boot, seq: p.seq };
  } catch {
    // Ilegible.
  }
  return null;
}

/** Avanza `cursor` (con posición) hasta la del servidor; ¿había avisos sin ver? (otro `boot`: no se puede saber, sí). */
function advancePast(cursor: { current: LiveCursor | null }, server: LiveCursor): boolean {
  const prev = cursor.current;
  if (!prev) {
    cursor.current = server;
    return false;
  }
  if (prev.boot !== server.boot) {
    cursor.current = server;
    return true;
  }
  cursor.current = { boot: prev.boot, seq: Math.max(prev.seq, server.seq) };
  return server.seq > prev.seq;
}

/** Datos (de la página) más recientes que la posición: la posición avanza hasta ellos. */
export function advanceCursor(cursor: LiveCursor | null, seen: LiveCursor | undefined): LiveCursor | null {
  if (!seen) return cursor;
  if (!cursor || cursor.boot !== seen.boot) return seen;
  return seen.seq > cursor.seq ? seen : cursor;
}

/** Borrado o archivado de tareas que llega por el canal (quién y qué; `taskId` null si fueron varias). */
export interface Removal {
  kind: "deleted" | "archived";
  taskId: string | null;
  userId: string | null;
}

/** ¿El aviso es de borrar o archivar tareas? (para decir quién lo hizo si la tarea abierta desaparece). */
export function removalOf(change: unknown): Removal | null {
  if (!change || typeof change !== "object") return null;
  const c = change as { action?: unknown; taskId?: unknown; userId?: unknown };
  if (typeof c.action !== "string") return null;
  const kind = /^tasks\.delete(Task|Tasks)$/.test(c.action) ? "deleted" : /^tasks\.archive(Task|Tasks)$/.test(c.action) ? "archived" : null;
  if (!kind) return null;
  return { kind, taskId: typeof c.taskId === "string" ? c.taskId : null, userId: typeof c.userId === "string" ? c.userId : null };
}
