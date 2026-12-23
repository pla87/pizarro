// Redirección opcional al dominio canónico (CANONICAL_REDIRECT=1): quien entra por otra dirección (p. ej. la
// *.up.railway.app tras poner un dominio propio) pasa a APP_URL, conservando ruta y consulta. Parte pura para poder probarla.

import { envFlag } from "./env-flag";

const INTERNAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "0.0.0.0"]);

/**
 * Devuelve la URL a la que redirigir (308) o null si no hay que hacerlo. Solo GET/HEAD de páginas: las acciones (POST),
 * la API y las comprobaciones de salud no se tocan, ni las peticiones internas (localhost, sin cabecera Host).
 */
export function canonicalRedirect(opts: { enabled: string | undefined; appUrl: string | undefined; host: string | null; forwardedHost?: string | null; method: string; pathname: string; search: string }): string | null {
  // Detrás de un proxy, el host que ve el navegador es el reenviado (el primer valor); `Host` suele ser el interno.
  const effectiveHost = opts.forwardedHost?.split(",")[0]?.trim() || opts.host;
  if (!envFlag(opts.enabled) || !opts.appUrl || !effectiveHost) return null;
  if (opts.method !== "GET" && opts.method !== "HEAD") return null;
  if (opts.pathname.startsWith("/api/")) return null;
  let app: URL;
  try {
    app = new URL(opts.appUrl);
  } catch {
    return null;
  }
  if (app.protocol !== "https:" && app.protocol !== "http:") return null;
  // Sin el puerto por defecto («dominio:443» es el mismo sitio; con él redirigía a la misma dirección sin fin) ni el punto final.
  const host = effectiveHost.trim().toLowerCase().replace(app.protocol === "https:" ? /:443$/ : /:80$/, "").replace(/\.(?=$|:\d+$)/, "");
  if (host === app.host.toLowerCase()) return null;
  const hostname = host.replace(/:\d+$/, "");
  if (INTERNAL_HOSTS.has(hostname)) return null;
  return `${app.origin}${opts.pathname}${opts.search}`;
}
