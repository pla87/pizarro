// Interruptores de las variables de entorno (AUTH_GOOGLE_ONLY, COOKIE_SECURE…). Módulo puro: lo usa también proxy.ts.

/**
 * Sí o no, tal como lo escriben los paneles y los .env: «true», «TRUE», «1», «yes», con espacios o entre comillas (`docker
 * --env-file` las deja dentro del valor). undefined si está vacía o no se entiende (el diagnóstico la señala).
 */
export function envFlag(value: string | undefined): boolean | undefined {
  const v = value?.trim().replace(/^(["'])(.*)\1$/, "$2").trim().toLowerCase();
  if (!v) return undefined;
  if (["true", "1", "yes", "on", "si", "sí"].includes(v)) return true;
  if (["false", "0", "no", "off"].includes(v)) return false;
  return undefined;
}
