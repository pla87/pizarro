import "server-only";
import { randomUUID } from "node:crypto";

// Avisos en tiempo (casi) real: cada cambio en un proyecto se anuncia a las pestañas que lo
// tienen abierto (/api/projects/[id]/events) y estas se refrescan. En memoria: una sola instancia.

interface ProjectChange {
  projectId: string;
  userId: string | null;
  action: string;
  /** Tarea afectada si la acción tocó solo una (el detalle abierto refresca sus comentarios); null si varias o ninguna. */
  taskId?: string | null;
  /**
   * Todas las tarjetas que cambió (como mucho LIVE_PATCH_MAX; sin la lista si fueron más): las demás pestañas piden
   * solo esas en vez del tablero entero (components/board/livePatch.ts).
   */
  taskIds?: string[];
  /** Cambió además algo que esas tarjetas no traen (posiciones de otras, etiquetas): se recarga el tablero entero. */
  full?: boolean;
  at: number;
  /** Número de orden del cambio en este proceso (crece siempre): ver `liveCursor`. */
  seq: number;
  /** Id único del cambio: quien lo hizo lo recibe en el resultado de su acción y no se refresca por su propio aviso. */
  cid: string;
}

type Listener = (change: ProjectChange) => void;
const channels = (globalThis as unknown as { __pzRealtime?: Map<string, Set<Listener>> }).__pzRealtime ??= new Map();

/**
 * Último aviso de cada proyecto, para saber al (re)abrir un canal si se perdió alguno mientras estuvo cerrado (la pestaña
 * oculta cierra el suyo). `boot` cambia al reiniciar el servidor: entonces no se puede saber y se refresca siempre.
 */
const live = (globalThis as unknown as { __pzLive?: { boot: string; seq: number; last: Map<string, number> } }).__pzLive ??= { boot: randomUUID().slice(0, 8), seq: 0, last: new Map() };

/** Posición del canal de un proyecto: identificador del proceso y número del último aviso publicado en él (0 si ninguno). */
export function liveCursor(projectId: string): { boot: string; seq: number } {
  return { boot: live.boot, seq: live.last.get(projectId) ?? 0 };
}

export function subscribeProject(projectId: string, listener: Listener): () => void {
  let set = channels.get(projectId);
  if (!set) channels.set(projectId, (set = new Set()));
  set.add(listener);
  return () => {
    set.delete(listener);
    if (set.size === 0) channels.delete(projectId);
  };
}

/** Anuncia un cambio y devuelve su id (aunque no haya nadie escuchando: la acción lo necesita para su resultado). */
export function publishChange(change: Omit<ProjectChange, "at" | "cid" | "seq">): string {
  const cid = randomUUID();
  const seq = ++live.seq;
  live.last.set(change.projectId, seq);
  const set = channels.get(change.projectId);
  if (!set) return cid;
  const full = { ...change, at: Date.now(), seq, cid };
  for (const l of set) {
    try {
      l(full);
    } catch {
      // Un oyente roto (pestaña cerrada) no afecta al resto.
    }
  }
  return cid;
}

// --- Avisos sin leer ---------------------------------------------------------------
// Un aviso que se crea, se lee o se retira se les dice a todas las pestañas de esa persona (el canal del tablero o el de las
// demás páginas), para que pongan al día el contador de «Avisos»: no llega con ningún cambio del tablero.

const unreadListeners = (globalThis as unknown as { __pzUnread?: Map<string, Set<() => void>> }).__pzUnread ??= new Map();

export function subscribeUnread(userId: string, listener: () => void): () => void {
  const set = unreadListeners.get(userId) ?? new Set();
  unreadListeners.set(userId, set.add(listener));
  return () => {
    set.delete(listener);
    if (!set.size) unreadListeners.delete(userId);
  };
}

/** Ha cambiado cuántos avisos sin leer tienen estas personas. */
export function publishUnread(userIds: Iterable<string>): void {
  for (const id of new Set(userIds)) for (const listener of unreadListeners.get(id) ?? []) listener();
}

// --- Registro de conexiones abiertas ----------------------------------------------
// Para poder cortar los canales SSE de quien pierde el acceso (desactivado, sesiones borradas,
// sacado de un proyecto) sin esperar a que cierre la pestaña. En memoria, como el resto.

/** Máximo de canales SSE simultáneos por usuario (varias pestañas/proyectos; frena abusos). */
export const MAX_STREAMS_PER_USER = 10;

interface OpenStream {
  userId: string;
  projectId: string;
  sessionId: string;
  /** Cierra el canal; el navegador intentará reconectar y se encontrará con un 401/404 si ya no tiene acceso. */
  close: () => void;
}

const streams = (globalThis as unknown as { __pzStreams?: Set<OpenStream> }).__pzStreams ??= new Set();

/** Registra un canal abierto. Devuelve null si el usuario ya tiene el máximo de canales. */
export function registerStream(stream: OpenStream): (() => void) | null {
  let n = 0;
  for (const s of streams) if (s.userId === stream.userId) n++;
  if (n >= MAX_STREAMS_PER_USER) return null;
  streams.add(stream);
  return () => void streams.delete(stream);
}

/**
 * Canal de las páginas que no son el tablero (api/access-events): no es de un proyecto, solo avisa cuando la persona pierde
 * el acceso a alguno. Aparte de los del tablero: ni ocupa uno de sus huecos ni cuenta como tenerlo abierto.
 */
interface AccessStream {
  userId: string;
  sessionId: string;
  close: () => void;
  /** Ha cambiado quién ve ese proyecto (o se ha borrado). */
  changed: (projectId: string) => void;
}

const accessStreams = (globalThis as unknown as { __pzAccessStreams?: Set<AccessStream> }).__pzAccessStreams ??= new Set();

/** Registra un canal de acceso. Devuelve null si la persona ya tiene el máximo (MAX_STREAMS_PER_USER, contados aparte). */
export function registerAccessStream(stream: AccessStream): (() => void) | null {
  if (accessStreamCount(stream.userId) >= MAX_STREAMS_PER_USER) return null;
  accessStreams.add(stream);
  return () => void accessStreams.delete(stream);
}

/** Número de canales de acceso abiertos de una persona. */
export function accessStreamCount(userId: string): number {
  return [...accessStreams].filter((s) => s.userId === userId).length;
}

function closeWhere<S extends { close: () => void }>(match: (s: S) => boolean, from: Set<S>): number {
  let closed = 0;
  for (const s of [...from]) {
    if (!match(s)) continue;
    from.delete(s);
    try {
      s.close();
    } catch {
      // Ya cerrado.
    }
    closed++;
  }
  return closed;
}

/** Cierra todos los canales de un usuario (desactivado, rol cambiado, contraseña restablecida, borrado). */
export function revokeUserStreams(userId: string): number {
  closeWhere((s) => s.userId === userId, accessStreams);
  return closeWhere((s) => s.userId === userId, streams);
}

/** Cierra los canales de una sesión concreta (cierre de sesión en un dispositivo). */
export function revokeSessionStreams(sessionId: string): number {
  closeWhere((s) => s.sessionId === sessionId, accessStreams);
  return closeWhere((s) => s.sessionId === sessionId, streams);
}

/** Cierra todos los canales de un proyecto: quien siga teniendo acceso reconecta solo, el resto recibe 404. */
export function revokeProjectStreams(projectId: string): number {
  for (const s of accessStreams) s.changed(projectId);
  return closeWhere((s) => s.projectId === projectId, streams);
}

/** Cierra todos los canales (apagado del servidor): los navegadores reconectan solos a la instancia nueva. */
export function closeAllStreams(): number {
  closeWhere(() => true, accessStreams);
  return closeWhere(() => true, streams);
}

/** Número de canales abiertos (para pruebas y diagnóstico). */
export function openStreamCount(userId?: string): number {
  let n = 0;
  for (const s of streams) if (!userId || s.userId === userId) n++;
  return n;
}
