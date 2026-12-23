import "server-only";
import { db } from "./db";
import { cleanAppShortName, DEFAULT_APP_ICON, parseAppIcon, type AppIconAccent } from "./app-icon-core";

/** Administración → Ajustes → «Icono de la app»: tema de color del icono de esta instalación (AppState). */
export const APP_ICON_KEY = "instance.appIcon";

// Memoria de proceso con vida corta, como los ajustes de la instalación (instance.ts): la piden el layout de cada página y
// el manifiesto. En globalThis para que la invalidación al guardar llegue a todas las copias del módulo (rutas, acciones).
const TTL_MS = 30_000;
// Si la consulta falla, el último valor leído (o el de fábrica) también se guarda unos segundos: sin esto, cada petición de favicon
// (la pide el navegador por pestaña y por página) reintentaría la consulta a una base que no responde.
export const FAILURE_TTL_MS = 10_000;
const cache = ((globalThis as unknown as { __pzAppIcon?: { value: { value: AppIconAccent; at: number; ttl?: number } | null } }).__pzAppIcon ??= { value: null });

/** Tema del icono de la app (con caché). Sin elegir, el azul de siempre; si la base de datos falla, el último leído. */
export async function getAppIcon(now: number = Date.now()): Promise<AppIconAccent> {
  const cached = cache.value;
  if (cached && now - cached.at < (cached.ttl ?? TTL_MS)) return cached.value;
  try {
    const row = await db.appState.findUnique({ where: { key: APP_ICON_KEY }, select: { value: true } });
    const value = parseAppIcon(row?.value) ?? DEFAULT_APP_ICON;
    cache.value = { value, at: now };
    return value;
  } catch {
    const value = cached?.value ?? DEFAULT_APP_ICON;
    cache.value = { value, at: now, ttl: FAILURE_TTL_MS };
    return value;
  }
}

export async function setAppIcon(accent: AppIconAccent): Promise<void> {
  await db.appState.upsert({ where: { key: APP_ICON_KEY }, create: { key: APP_ICON_KEY, value: accent }, update: { value: accent } });
  cache.value = null;
}

/** Etiqueta propia bajo el icono de la app (vacía o sin fila: el nombre de la organización, recortado si no cabe). */
export const APP_SHORT_NAME_KEY = "instance.appShortName";

const shortCache = ((globalThis as unknown as { __pzAppShortName?: { value: { value: string; at: number; ttl?: number } | null } }).__pzAppShortName ??= { value: null });

/** Etiqueta propia bajo el icono (con caché y ante un fallo de la base de datos, como el color). */
export async function getAppShortName(now: number = Date.now()): Promise<string> {
  const cached = shortCache.value;
  if (cached && now - cached.at < (cached.ttl ?? TTL_MS)) return cached.value;
  try {
    const row = await db.appState.findUnique({ where: { key: APP_SHORT_NAME_KEY }, select: { value: true } });
    const value = cleanAppShortName(row?.value ?? "");
    shortCache.value = { value, at: now };
    return value;
  } catch {
    const value = cached?.value ?? "";
    shortCache.value = { value, at: now, ttl: FAILURE_TTL_MS };
    return value;
  }
}

export async function setAppShortName(label: string): Promise<void> {
  const value = cleanAppShortName(label);
  if (value) await db.appState.upsert({ where: { key: APP_SHORT_NAME_KEY }, create: { key: APP_SHORT_NAME_KEY, value }, update: { value } });
  else await db.appState.deleteMany({ where: { key: APP_SHORT_NAME_KEY } });
  shortCache.value = null;
}
