/**
 * ¿Es de la app este `Origin`? Vale el de la dirección de la app (`appUrl`) o la cabecera Host de la petición, que el navegador
 * no deja falsear. X-Forwarded-Host no cuenta. Qué hacer si no hay `Origin` (o es `null`) lo decide quien llama: cambia de una
 * ruta a otra. Las rutas con sesión usan isSameOrigin (request.ts).
 */
export function originMatches(origin: string, host: string | null, appUrl?: string): boolean {
  const originHost = hostOf(origin);
  if (originHost === null) return false;
  return originHost === host || originHost === (appUrl ? hostOf(appUrl) : null);
}

function hostOf(url: string): string | null {
  try {
    return new URL(url).host;
  } catch {
    return null;
  }
}
