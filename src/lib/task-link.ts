/** Ruta del tablero con una tarea abierta: la URL que se comparte y que abre cada pestaña (`/p/<proyecto>?task=<tarea>`). */
export const taskPath = (projectId: string, taskId: string): string => `/p/${projectId}?task=${taskId}`;
