// Interruptores de las variables de entorno (AUTH_GOOGLE_ONLY, COOKIE_SECURE…). Módulo puro: lo usa también proxy.ts.

/** El valor sin los espacios ni las comillas que lo rodean (`docker --env-file` las deja dentro). No para secretos. */
export function envText(value: string | undefined): string {
  return (value ?? "").trim().replace(/^(["'])(.*)\1$/, "$2").trim();
}

/**
 * Sí o no, tal como lo escriben los paneles y los .env: «true», «TRUE», «1», «yes», con espacios o entre comillas (`docker
 * --env-file` las deja dentro del valor). undefined si está vacía o no se entiende (el diagnóstico la señala).
 */
export function envFlag(value: string | undefined): boolean | undefined {
  const v = envText(value).toLowerCase();
  if (!v) return undefined;
  if (["true", "1", "yes", "on", "si", "sí"].includes(v)) return true;
  if (["false", "0", "no", "off"].includes(v)) return false;
  return undefined;
}
