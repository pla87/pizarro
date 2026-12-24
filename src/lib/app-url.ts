// Dirección pública de la app (APP_URL): de ella salen los enlaces de los emails, las direcciones de Google, el webhook de
// Telegram, la cookie segura y la redirección canónica. Todo el servidor lee process.env.APP_URL; aquí se decide, en un
// solo sitio y al arrancar, qué vale cuando no está definida.
//
// En Railway la dirección pública no existe hasta que se genera el dominio (tras el primer despliegue), así que APP_URL
// no se podía rellenar en el orden de la guía. Railway inyecta RAILWAY_PUBLIC_DOMAIN (p. ej.
// pizarro-production.up.railway.app): sin APP_URL, se usa https://<ese dominio>. Igual en Render, que inyecta
// RENDER_EXTERNAL_URL (https://<servicio>.onrender.com), y en Fly.io, que inyecta FLY_APP_NAME (la app responde en
// https://<nombre>.fly.dev). Con un dominio propio hay que definir APP_URL (esas variables siguen siendo las de la
// plataforma). Lo usan también los scripts (dist/*.mjs).
import { envText } from "./env-flag";

type Env = Record<string, string | undefined>;

/** De dónde sale APP_URL: la variable, la dirección que da la plataforma (Railway, Render o Fly.io) o ninguno. */
export type AppUrlSource = "env" | "railway" | "render" | "fly" | "none";
type PlatformSource = "railway" | "render" | "fly";

/** Marca que deja applyAppUrlFallback para que los procesos hijos (y el diagnóstico) sepan que no la puso nadie. */
const SOURCE_VAR = "PIZARRO_APP_URL_SOURCE";

/** Marca de que APP_URL estaba puesta pero no se entendía (y se ha quitado): la señala el diagnóstico (configWarnings). */
export const APP_URL_INVALID_VAR = "PIZARRO_APP_URL_INVALID";

/** Un nombre de host (sin esquema, ruta, puerto ni espacios), con al menos un punto. */
const HOSTNAME = /^(?=.{1,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;
/** Nombre de una app de Fly.io: minúsculas, cifras y guiones. */
const FLY_APP = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

/** Variable de la que sale la dirección en cada plataforma y su nombre (para el log). */
const PLATFORM: Record<PlatformSource, { variable: string; name: string }> = {
  railway: { variable: "RAILWAY_PUBLIC_DOMAIN", name: "Railway" },
  render: { variable: "RENDER_EXTERNAL_URL", name: "Render" },
  fly: { variable: "FLY_APP_NAME", name: "Fly.io" },
};

const isPlatform = (v: string | undefined): v is PlatformSource => v === "railway" || v === "render" || v === "fly";

function hostname(raw: string | undefined): string | null {
  const h = raw?.trim().toLowerCase().replace(/\.$/, "");
  return h && HOSTNAME.test(h) ? h : null;
}

/** La dirección pública que da la plataforma en la que corre, si hay una válida. */
function platformUrl(env: Env): { url: string; source: PlatformSource } | null {
  const railway = hostname(env.RAILWAY_PUBLIC_DOMAIN);
  if (railway) return { url: `https://${railway}`, source: "railway" };
  // Render da la URL completa: solo vale https, sin ruta, consulta ni puerto.
  const render = /^https:\/\/([^/?#:\s]+)\/?$/i.exec(env.RENDER_EXTERNAL_URL?.trim() ?? "");
  const renderHost = render ? hostname(render[1]) : null;
  if (renderHost) return { url: `https://${renderHost}`, source: "render" };
  const fly = env.FLY_APP_NAME?.trim().toLowerCase();
  if (fly && FLY_APP.test(fly)) return { url: `https://${fly}.fly.dev`, source: "fly" };
  return null;
}

/** Con un servidor local (probar en el propio ordenador), sin esquema se entiende http. */
const LOCAL_HOST = /^(localhost|127(\.\d+){3}|\[::1\])(:|\/|$)/i;

/**
 * APP_URL tal como la escribe la gente (sin `https://`, en mayúsculas, con una sola barra, espacios, comillas, ruta o barra
 * final) en su forma útil: esquema, servidor y puerto. null si no se entiende o no es http(s). Sin arreglarla, los enlaces
 * de los emails y la vuelta de Google salían rotos, o la cookie de sesión sin `Secure`.
 */
export function normalizeAppUrl(raw: string | undefined): string | null {
  const v = envText(raw);
  if (!v) return null;
  const scheme = /^([a-z][a-z0-9+.-]*):\/+/i.exec(v);
  if (scheme && !/^https?$/i.test(scheme[1]!)) return null;
  const rest = scheme ? v.slice(scheme[0].length) : v;
  const proto = scheme ? scheme[1]!.toLowerCase() : LOCAL_HOST.test(rest) ? "http" : "https";
  try {
    const u = new URL(`${proto}://${rest}`);
    // Un nombre suelto («pizarro») solo vale con su esquema puesto (http://pizarro:3000, un servidor de la red de casa).
    return u.hostname && (scheme || u.hostname.includes(".") || LOCAL_HOST.test(u.hostname) || u.port) ? u.origin : null;
  } catch {
    return null;
  }
}

/** APP_URL que vale para este entorno y de dónde sale (sin tocar `env`). Una que no se entiende, como si no estuviera. */
export function resolveAppUrl(env: Env = process.env): { url: string | null; source: AppUrlSource } {
  const explicit = normalizeAppUrl(env.APP_URL);
  if (explicit) {
    const marked = env[SOURCE_VAR];
    return { url: explicit, source: isPlatform(marked) ? marked : "env" };
  }
  return platformUrl(env) ?? { url: null, source: "none" };
}

/**
 * Al arrancar (instrumentation.ts, dist/boot.mjs y los scripts de la línea de órdenes): si falta APP_URL y la plataforma
 * (Railway, Render o Fly.io) da su dirección pública, la fija en `env` para todo el proceso (y los que lance) y lo dice
 * una vez en el log con `log`. Una APP_URL escrita de otra forma queda en `env` ya arreglada (normalizeAppUrl), y una que
 * no se entiende se quita (con APP_URL_INVALID_VAR para el diagnóstico), diciéndolo. Devuelve de dónde sale APP_URL.
 */
export function applyAppUrlFallback(env: Env = process.env, log: ((message: string) => void) | null = (m) => console.log(m)): AppUrlSource {
  const { url, source } = resolveAppUrl(env);
  if (env.APP_URL?.trim() && !normalizeAppUrl(env.APP_URL)) {
    log?.("APP_URL no es una dirección válida (debe ser como https://pizarro.example.com): no se usa. Corrígela en las variables del servicio.");
    env[APP_URL_INVALID_VAR] = "1";
    delete env.APP_URL;
  } else if (source === "env" && url && env.APP_URL !== url) {
    // Una barra al final no se dice: vale igual.
    if (env.APP_URL !== `${url}/`) log?.(`APP_URL se lee como ${url}: corrígela en las variables del servicio.`);
    env.APP_URL = url;
  }
  if (isPlatform(source) && url && !env.APP_URL?.trim()) {
    env.APP_URL = url;
    env[SOURCE_VAR] = source;
    const p = PLATFORM[source];
    log?.(`APP_URL no está definida: se usa ${url} (${p.variable}, la dirección pública que da ${p.name}). Si usas un dominio propio, define APP_URL en las variables del servicio.`);
  }
  return source;
}
