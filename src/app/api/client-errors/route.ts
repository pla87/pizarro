import { z } from "zod";
import { logEvent } from "@/lib/log";
import { isNextNavigationSignal } from "@/lib/next-navigation-signal";
import { redactPath } from "@/lib/redact-path";
import { maskSecretPaths } from "@/lib/secret-path";
import { rateIp, rateLimit } from "@/lib/rate-limit";
import { BodyTooLargeError, declaredLength, readBodyLimited } from "@/lib/upload-slots";
import { clientIp, isSameOrigin } from "@/lib/request";
import { getCurrentUser } from "@/lib/session";

export const runtime = "nodejs";

const schema = z.object({
  source: z.enum(["error-boundary", "global-error", "window", "promise"]),
  message: z.string().max(2000),
  digest: z.string().max(200).optional(),
  stack: z.string().max(4000).optional(),
  path: z.string().max(500).optional(),
});

const ANON_MAX_BODY = 8_192;

/** Errores del navegador (pantalla «Algo ha fallado», excepciones no capturadas) → Administración → Logs. */
export async function POST(req: Request) {
  if (!isSameOrigin(req)) return new Response(null, { status: 403 });
  const ip = clientIp(req.headers);
  // Límite grueso por IP antes de consultar la sesión: una avalancha de cookies basura no debe llegar a la base de datos.
  if (!rateLimit(`client-errors:ip:${rateIp(ip)}`, 60, 60_000)) return new Response(null, { status: 429 });
  // Sin sesión también se acepta (la pantalla de acceso, la verificación en dos pasos o una sesión caducada fallan sin ella
  // y su error es justo el que hay que ver), con un límite más estricto por IP y un cuerpo más pequeño.
  const user = await getCurrentUser().catch(() => null);
  if (!rateLimit(`client-errors:${user ? "u" : "anon"}:${rateIp(ip)}`, user ? 20 : 10, 60_000)) return new Response(null, { status: 429 });
  // Y un tope global sin sesión (muchas IP distintas no deben llenar los logs), antes de leer el cuerpo.
  if (!user && !rateLimit("client-errors:anon:all", 120, 60_000)) return new Response(null, { status: 429 });
  const max = user ? 16_384 : ANON_MAX_BODY;
  const declared = declaredLength(req.headers);
  if (declared !== null && declared > max) return new Response(null, { status: 413 });
  // Sin Content-Length (cuerpo por trozos) también hay tope: se deja de leer al pasar de `max` bytes.
  let raw = "";
  try {
    raw = await readBodyLimited(req, max, "text");
  } catch (err) {
    if (err instanceof BodyTooLargeError) return new Response(null, { status: 413 });
  }
  let body: unknown = null;
  try {
    body = JSON.parse(raw);
  } catch {}
  const parsed = schema.safeParse(body);
  if (!parsed.success) return new Response(null, { status: 400 });
  const e = parsed.data;
  // Redirección o «no encontrado» de Next con la página a medio enviar (navegadores con una versión anterior del código
  // que aún lo envían): no es un fallo.
  if (isNextNavigationSignal(e.digest, e.message)) return new Response(null, { status: 204 });
  const path = e.path ? redactPath(e.path) : undefined;
  logEvent({
    level: "error",
    category: "client",
    action: `client.${e.source}`,
    // Frase llana («Error en el navegador en /p/…»); el texto técnico va en los detalles (`error`), donde también lo busca
    // el buscador de Logs (logWhere).
    label: {
      k: user ? (path ? "Error en el navegador en {path}" : "Error en el navegador") : path ? "Error en el navegador (sin sesión) en {path}" : "Error en el navegador (sin sesión)",
      ...(path ? { p: { path } } : {}),
    },
    userId: user?.id ?? null,
    userName: user?.name ?? null,
    // Con el proyecto de la dirección: el fallo dentro de un privado solo lo ve en Logs quien ve ese proyecto.
    projectId: /^\/p\/([a-z0-9]+)/i.exec(path ?? "")?.[1] ?? null,
    path: path ?? null,
    ip,
    details: { error: maskSecretPaths(e.message), anonymous: !user, digest: e.digest, stack: e.stack, userAgent: req.headers.get("user-agent")?.slice(0, 300) },
  });
  return new Response(null, { status: 204 });
}
