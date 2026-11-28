/** Ruta del tablero con una tarea abierta: la URL que se comparte y que abre cada pestaña (`/p/<proyecto>?task=<tarea>`). */
export const taskPath = (projectId: string, taskId: string): string => `/p/${projectId}?task=${taskId}`;

/** Tarea que lleva un fragmento `#task=<id>` (la dirección con la tarea abierta en el tablero); `null` si no es uno válido. */
export function taskIdFromHash(hash: string): string | null {
  const m = /^#task=([A-Za-z0-9_-]{1,40})$/.exec(hash);
  return m ? m[1]! : null;
}
