// Estado de la conexión con el servidor (solo navegador) y refresco seguro de la página.
//
// `router.refresh()` de Next pide la página al servidor (RSC). Si no la consigue (sin red, servidor caído o
// reiniciándose), Next «cae» a una navegación completa del navegador: la página se sustituye por la de error de Chrome
// (chrome-error://chromewebdata/) y se pierde todo lo escrito. Por eso ningún refresco que pueda ocurrir sin red llama a
// `router.refresh()` directamente: pasa por `safeRefresh`, que antes comprueba que el servidor responde (`/api/health`).
// Si no responde, no refresca: lo deja pendiente, marca «sin conexión» (aviso persistente, ver ConnectionNotice) y lo
// vuelve a intentar al volver la red (evento `online`) o cada cierto tiempo, cada vez más espaciado.

import { pageIsBusy } from "./leave-guard";

/** Mensaje de una acción que no llegó al servidor (sin red o servidor caído). */
export const OFFLINE_MESSAGE = "Sin conexión: no se ha guardado";

/** ¿El fallo es de red (la petición no llegó a tener respuesta)? */
export function isNetworkError(err: unknown): boolean {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return true;
  if (!(err instanceof TypeError)) return false;
  // Chrome: «Failed to fetch»; Firefox: «NetworkError when attempting to fetch resource.»; Safari: «Load failed».
  return /failed to fetch|networkerror|load failed|network ?error|network connection/i.test(err.message);
}

/**
 * Mensaje para el `catch` de un `fetch` del navegador. Sin red → `offline`. Un error del propio navegador o de leer la
 * respuesta («Failed to fetch», «Unexpected token '<'…» de una página de error HTML) → `fallback`. Solo se muestra el
 * texto de un `Error` normal, el que lanza el propio código con su mensaje ya traducido.
 */
export function fetchErrorMessage(err: unknown, offline: string, fallback: string): string {
  if (isNetworkError(err)) return offline;
  return err instanceof Error && err.constructor === Error && err.message ? err.message : fallback;
}

/** ¿Es el aviso de «sin conexión» (en español o ya traducido)? */
export function isOfflineMessage(message: string, t: (s: string) => string): boolean {
  return message === OFFLINE_MESSAGE || message === t(OFFLINE_MESSAGE);
}

/**
 * Un sondeo correcto (o un mensaje del canal en vivo: reportServerHeard) vale unos instantes: varios refrescos seguidos no
 * repiten la comprobación. 3 s cubren el refresco que provoca un aviso del canal (200 ms de agrupación y hasta 2 s de espera
 * al azar con un cambio de otra persona, remoteChange.ts).
 */
const PROBE_FRESH_MS = 3000;
const PROBE_TIMEOUT_MS = 8000;
/** Reintentos mientras no hay conexión: 2 s, 4 s, 8 s… hasta 30 s. */
const RETRY_MIN_MS = 2000;
const RETRY_MAX_MS = 30_000;

let offline = false;
let lastOkAt = -Infinity;
/** El servidor responde pero su base de datos no: el canal en vivo sigue abierto y no dice nada de si se puede pedir la página. */
let dbDown = false;
let probing: Promise<boolean> | null = null;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let retryDelay = RETRY_MIN_MS;
const listeners = new Set<() => void>();
/** Refrescos que no se pudieron hacer: se hacen al volver la conexión (uno por clave). */
const pending = new Map<unknown, () => void>();
let installed = false;

function install(): void {
  if (installed || typeof window === "undefined") return;
  installed = true;
  window.addEventListener("online", () => void checkNow());
  window.addEventListener("offline", () => goOffline());
}

function emit(): void {
  for (const l of [...listeners]) l();
}

function goOffline(): void {
  lastOkAt = -Infinity;
  if (!offline) {
    offline = true;
    emit();
  }
  scheduleRetry();
}

function goOnline(): void {
  if (retryTimer) clearTimeout(retryTimer);
  retryTimer = null;
  retryDelay = RETRY_MIN_MS;
  const wasOffline = offline;
  offline = false;
  if (wasOffline) emit();
  const queued = [...pending.values()];
  pending.clear();
  for (const fn of queued) fn();
}

function scheduleRetry(): void {
  if (retryTimer) return;
  const delay = retryDelay;
  retryDelay = Math.min(RETRY_MAX_MS, retryDelay * 2);
  retryTimer = setTimeout(() => {
    retryTimer = null;
    void checkNow();
  }, delay);
}

/** Comprueba ya si el servidor responde y actualiza el estado (y hace los refrescos pendientes si vuelve). */
async function checkNow(): Promise<boolean> {
  const ok = await probeServer();
  if (ok) goOnline();
  else goOffline();
  return ok;
}

/**
 * ¿Responde el servidor? Sin red (navigator.onLine) ni se intenta. Un 503 de la propia aplicación por otro motivo
 * (carpeta de subidas; una versión anterior también por el disco casi lleno) cuenta como que responde: la página se puede
 * pedir. Mientras se apaga (`shutting_down`), sin base de datos (`database`: la página acabaría en «Algo ha fallado») o si
 * responde un proxy con otro error (502/504), no.
 */
export function probeServer(): Promise<boolean> {
  if (typeof window === "undefined") return Promise.resolve(false);
  if (navigator.onLine === false) return Promise.resolve(false);
  if (performance.now() - lastOkAt < PROBE_FRESH_MS) return Promise.resolve(true);
  probing ??= (async () => {
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), PROBE_TIMEOUT_MS);
    try {
      const res = await fetch("/api/health", { cache: "no-store", signal: abort.signal });
      let ok = res.ok;
      if (res.status === 503) {
        const body = (await res.json().catch(() => null)) as { reason?: unknown } | null;
        dbDown = body?.reason === "database";
        ok = !!body && !dbDown && body.reason !== "shutting_down";
      }
      if (ok) {
        lastOkAt = performance.now();
        dbDown = false;
      }
      return ok;
    } catch {
      return false;
    } finally {
      clearTimeout(timer);
      probing = null;
    }
  })();
  return probing;
}

/** El servidor acaba de fallar en una petición: el último «responde» ya no vale y el próximo refresco vuelve a preguntar. */
export function doubtServer(): void {
  lastOkAt = -Infinity;
}

/** Una acción no llegó al servidor: «sin conexión» ya (sin esperar a un sondeo) y reintentos hasta que vuelva. */
export function reportOffline(): void {
  install();
  goOffline();
}

/**
 * Pide `refresh` cuando haya conexión: si el servidor responde, ahora; si no, queda pendiente (uno por `key`) hasta que
 * vuelva. `true` si se hizo ahora.
 */
export async function safeRefresh(refresh: () => void, key: unknown = refresh): Promise<boolean> {
  install();
  if (!(await probeServer())) {
    pending.set(key, refresh);
    goOffline();
    return false;
  }
  pending.delete(key);
  if (offline) goOnline();
  refresh();
  return true;
}

/** Peticiones de página del router de Next (abrir un enlace, `router.refresh()`): llevan `RSC` y no son precargas. */
function isPageRequest(init: RequestInit | undefined): boolean {
  const h = init?.headers as Record<string, string> | undefined;
  return !!h && h["rsc"] === "1" && !Object.keys(h).some((k) => k.startsWith("next-router-prefetch") || k.startsWith("next-router-segment-prefetch"));
}

/** Evento de window con el que cualquier código cliente pide mostrar el aviso de versión nueva (VersionWatcher). */
export const NEW_VERSION_EVENT = "pz:new-version";
/** La compilación de esta página, como la escribe Next en la cabecera de las suyas (deploymentId, next.config.ts). */
const OWN_BUILD = (process.env.NEXT_PUBLIC_BUILD_ID ?? "").replace(/[^a-zA-Z0-9_-]/g, "-");
const BUILD_HEADER = "x-nextjs-deployment-id";
const BUSY_POLL_MS = 1000;

/** ¿Es la página que ya se ve (un refresco) y no otra que se abre? */
function isRefresh(input: RequestInfo | URL): boolean {
  const url = new URL(typeof input === "string" || input instanceof URL ? input : input.url, window.location.href);
  url.searchParams.delete("_rsc");
  const here = new URL(window.location.href);
  return url.pathname === here.pathname && url.searchParams.toString() === here.searchParams.toString();
}

/** Evento de window: la sesión ha caducado y la página, con algo a medias, no se va sola al acceso (aviso en ConnectionNotice). */
export const SESSION_LOST_EVENT = "pz:session-lost";

/** ¿La respuesta a un refresco manda a la pantalla de acceso (sin sesión)? La redirección va dentro de lo que se lee, o ya seguida. */
function toLogin(res: Response, text: string): boolean {
  if (res.redirected) return new URL(res.url).pathname === "/login";
  return /NEXT_REDIRECT;[a-z]+;\/login[?;]/.test(text);
}

/** ¿Trae la página un fallo del servidor (una fila de error con su número)? Pintarla la cambiaría por «Algo ha fallado». */
const failedPage = (text: string) => /(?:^|\n)[0-9a-f]+:E\{"digest":"\d/.test(text);
/** Entre dos intentos de una página que falla: lo que tarda /api/health en enterarse de que la base no responde (HEALTH_CACHE_MS). */
const FAILED_PAGE_WAIT_MS = 2000;

/** Espera a que no haya nada a medias en la página (una sola espera para todos los refrescos), tras avisar con `event`. */
let freeing: Promise<void> | null = null;
function untilFree(busy: () => boolean, event: string): Promise<void> {
  freeing ??= new Promise<void>((resolve) => {
    window.dispatchEvent(new Event(event));
    const timer = setInterval(() => {
      if (busy()) return;
      clearInterval(timer);
      freeing = null;
      resolve();
    }, BUSY_POLL_MS);
  });
  return freeing;
}

/** Respuestas del proxy de delante mientras el servidor no está (no las da la aplicación a una petición de página). */
const GATEWAY_ERRORS = new Set([502, 503, 504]);

/**
 * La red puede caer con la página ya pedida: el sondeo de `safeRefresh` no lo evita, y Next cambiaba la página por la de error
 * del navegador (con lo escrito dentro). Una petición de página que no llega espera a que el servidor responda y se repite;
 * mientras, se sigue viendo la página, con el aviso «Sin conexión». Si el servidor responde y aun así falla tres veces, sigue
 * como antes.
 *
 * Y si la página que se refresca la sirve ya otra compilación (el servidor se ha actualizado), Next la recarga entera: con
 * un diálogo abierto o algo a medio escribir se perdía. Entonces sale «Hay una versión nueva» y el refresco espera a que
 * no haya nada a medias. Igual si la sesión ha caducado y el refresco lleva a la pantalla de acceso («Sesión caducada», con
 * el botón para entrar), y si la página llega con un fallo del servidor (la base se cayó un momento): se vuelve a pedir en vez
 * de cambiar lo escrito por «Algo ha fallado». Devuelve la función que lo quita.
 */
export function installPageRetry(target: { fetch: typeof fetch } = window, own: { build: string; busy: () => boolean; failedWaitMs?: number } = { build: OWN_BUILD, busy: pageIsBusy }): () => void {
  install();
  const original = target.fetch;
  const retrying: typeof fetch = async (input, init) => {
    if (!isPageRequest(init)) return original.call(target, input, init);
    for (let left = 2; ; ) {
      const refresh = isRefresh(input);
      if (refresh && freeing) await freeing;
      let res: Response | null = null;
      let failure: unknown;
      try {
        res = await original.call(target, input, init);
        if (!GATEWAY_ERRORS.has(res.status)) {
          if (!refresh || !own.busy()) return res;
          const build = res.headers.get(BUILD_HEADER);
          const newVersion = !!own.build && !!build && build !== own.build;
          const text = newVersion ? "" : await res.clone().text().catch(() => "");
          const event = newVersion ? NEW_VERSION_EVENT : toLogin(res, text) ? SESSION_LOST_EVENT : null;
          if (event) {
            await res.body?.cancel(); // la conexión no se queda ocupada mientras
            await untilFree(own.busy, event);
            continue;
          }
          if (!failedPage(text)) return res;
          await new Promise((resolve) => setTimeout(resolve, own.failedWaitMs ?? FAILED_PAGE_WAIT_MS));
        }
      } catch (err) {
        if (init?.signal?.aborted || !isNetworkError(err)) throw err;
        failure = err;
      }
      lastOkAt = -Infinity; // el último sondeo ya no vale: se pregunta otra vez
      if (await probeServer()) {
        if (left-- > 0) continue;
        if (res) return res;
        throw failure;
      }
      left = 2;
      await new Promise<void>((resolve) => {
        refreshWhenOnline(resolve, {});
        goOffline();
      });
    }
  };
  target.fetch = retrying;
  return () => {
    if (target.fetch === retrying) target.fetch = original;
  };
}

/** Deja un refresco pendiente para cuando vuelva la conexión (sin intentarlo ahora). */
export function refreshWhenOnline(refresh: () => void, key: unknown = refresh): void {
  install();
  pending.set(key, refresh);
}

/** Olvida un refresco pendiente (p. ej. el componente que lo pidió ya no está). */
function forgetRefresh(key: unknown): void {
  pending.delete(key);
}

/**
 * Lectura que no debe quedarse sin respuesta si falla la red (el detalle de una tarea, su historial, la lista de un
 * diálogo): si la petición no llega al servidor, marca «sin conexión» y se repite sola al volver la conexión (las veces
 * que haga falta). Otro fallo va a `onError`; sin él, se lanza (queda en los logs como cualquier promesa sin atender).
 * Antes esas lecturas no tenían `.catch`: sin red el diálogo se quedaba cargando para siempre, también al volver la red.
 * Devuelve la función que la cancela (al desmontar).
 */
export function loadWhenOnline<T>(load: () => Promise<T>, onResult: (value: T) => void, onError?: (err: unknown) => void): () => void {
  let alive = true;
  const key = {};
  const attempt = () => {
    if (!alive) return;
    load().then(
      (value) => {
        if (!alive) return;
        reportReachable();
        onResult(value);
      },
      (err: unknown) => {
        if (!alive) return;
        if (isNetworkError(err)) {
          reportOffline();
          refreshWhenOnline(attempt, key);
        } else if (onError) onError(err);
        else throw err;
      },
    );
  };
  attempt();
  return () => {
    alive = false;
    forgetRefresh(key);
  };
}

/**
 * Código que se carga aparte (`import()` de un diálogo). Sin red, o con el servidor caído, no se rechaza: espera y se
 * vuelve a pedir al volver la conexión. Antes el fallo (ChunkLoadError) llegaba a la pantalla de error, que lo tomaba por
 * una versión nueva y recargaba la página sin red: la página de error del navegador. Además, `React.lazy` (next/dynamic)
 * guarda el fallo para siempre. Si el servidor responde, se prueba otra vez (un corte de un instante) y, si tampoco
 * llega, sí es una versión nueva: se rechaza (la pantalla de error recarga la página).
 */
export function importWhenOnline<T>(load: () => Promise<T>): Promise<T> {
  let retried = false;
  return new Promise<T>((resolve, reject) => {
    const attempt = () => {
      load().then(resolve, async (err: unknown) => {
        if (await probeServer()) {
          if (retried) return reject(err);
          retried = true;
          return attempt();
        }
        reportOffline();
        refreshWhenOnline(attempt);
      });
    };
    attempt();
  });
}

/**
 * ¿Ha pedido el navegador ahorrar datos (`navigator.connection.saveData`: «Ahorro de datos» de Chrome en Android, o la
 * cabecera `Save-Data`)? Entonces no se precarga nada por adelantado (diálogos en reposo, enlaces al pasar el ratón, el
 * detalle de la tarea al hacer clic): solo se descarga lo que se abre. Fuera del navegador, o sin la API (Firefox,
 * Safari), false.
 */
export function saveDataOn(nav: unknown = typeof navigator === "undefined" ? undefined : navigator): boolean {
  return (nav as { connection?: { saveData?: unknown } } | undefined)?.connection?.saveData === true;
}

/**
 * Ha llegado un mensaje del canal en vivo del tablero: el servidor responde, igual que con un sondeo correcto (el refresco
 * que provoca el aviso no vuelve a pedir /api/health). Al apagarse, el servidor cierra los canales antes de dejar de servir
 * páginas, así que un mensaje recibido vale lo mismo que un sondeo. Si se daba por perdida la conexión, ha vuelto.
 */
export function reportServerHeard(): void {
  if (dbDown) return;
  lastOkAt = performance.now();
  if (offline) goOnline();
}

/** Una petición acaba de llegar al servidor: si se daba por perdida la conexión, ha vuelto. */
export function reportReachable(): void {
  if (!offline) return;
  if (dbDown) return void checkNow();
  lastOkAt = performance.now();
  goOnline();
}

export function isOffline(): boolean {
  return offline;
}

export function subscribeConnection(listener: () => void): () => void {
  install();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Solo para pruebas: vuelve al estado inicial. */
export function resetConnectionForTests(): void {
  offline = false;
  lastOkAt = -Infinity;
  dbDown = false;
  probing = null;
  if (retryTimer) clearTimeout(retryTimer);
  retryTimer = null;
  retryDelay = RETRY_MIN_MS;
  pending.clear();
  listeners.clear();
}
