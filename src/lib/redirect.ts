import { taskIdFromHash } from "@/lib/task-link";

/** Solo rutas internas: evita redirecciones abiertas (//, \\, tabuladores, etc.). */
export function safeNextPath(next: string): string {
  if (!next.startsWith("/") || /[\x00-\x1f\\]/.test(next)) return "/";
  try {
    const url = new URL(next, "http://internal.invalid");
    // Tras normalizar, «/.//x», «/a/..//x» o «/%2e//x» quedan en «//x», que el navegador lee como otro dominio.
    if (url.origin !== "http://internal.invalid" || /^\/[/\\]/.test(url.pathname)) return "/";
    // Del fragmento solo sobrevive `#task=<id>` (la tarea abierta en el tablero): lo demás se descarta.
    return url.pathname + url.search + (taskIdFromHash(url.hash) ? url.hash : "");
  } catch {
    return "/";
  }
}

/** La pantalla de acceso, que lleva después a `next` (validado aquí; la portada no hace falta decirla). */
export function loginUrl(next: string, error?: string): string {
  const query = error ? [`error=${error}`] : [];
  const to = safeNextPath(next);
  if (to !== "/") query.push(`next=${encodeURIComponent(to)}`);
  return query.length ? `/login?${query.join("&")}` : "/login";
}
