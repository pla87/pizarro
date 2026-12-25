// Qué errores de petición (onRequestError, src/instrumentation.ts) merecen una fila en Administración → Logs y a qué
// ritmo: una ráfaga no debe llenar los Logs y tapar lo que importa. La consola del servidor los lleva todos.
import { isNextNavigationSignal } from "@/lib/next-navigation-signal";
import { rateIp, rateLimit } from "@/lib/rate-limit";

const PER_IP = 10;
const PER_MINUTE = 60;
/** Con el cupo de todos gastado, los de cada pantalla que aún se anotan: que una falle sin parar no tapa a las demás. */
const PER_ROUTE = 3;

/** Quien pedía se fue a mitad (cerró la pestaña, perdió la red): no es un fallo de Pizarro. Un corte con un servicio externo («read ECONNRESET»), sí. */
export function clientWentAway(err: unknown): boolean {
  const e = err as { name?: unknown; message?: unknown } | null;
  return e?.name === "ResponseAborted" || (typeof e?.message === "string" && /^(aborted|Connection closed\.)$/.test(e.message));
}

/** ¿Se anota? «last»: es la última de este minuto, y el registro dice que las siguientes no se anotan. */
export function requestErrorRow(err: unknown, ip: string, route = ""): "no" | "yes" | "last" {
  const e = err as { digest?: string; message?: string } | null;
  if (clientWentAway(err) || isNextNavigationSignal(e?.digest, e?.message)) return "no";
  const fits = rateLimit(`request-errors:ip:${rateIp(ip)}`, PER_IP, 60_000)
    && (rateLimit("request-errors:all", PER_MINUTE, 60_000) || rateLimit(`request-errors:route:${route}`, PER_ROUTE, 60_000));
  if (!fits) {
    return rateLimit("request-errors:notice", 1, 60_000) ? "last" : "no";
  }
  return "yes";
}
