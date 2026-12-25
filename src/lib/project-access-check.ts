// Lo usan el tablero (components/board/useLostAccess.ts) y las demás páginas del proyecto (components/project/AccessWatch.tsx).

/** Espera entre las dos preguntas. */
const CONFIRM_MS = 1000;

/** Lo que se ha perdido: el acceso al proyecto o la sesión entera (cerrada desde otro sitio, cuenta desactivada o borrada). */
type Lost = "access" | "session";

/** ¿Dice el servidor, claramente, que no hay acceso o que no hay sesión? Sin red, un error o una respuesta que no es la suya: no se sabe, y es null. */
async function ask(projectId: string): Promise<Lost | null> {
  try {
    const res = await fetch(`/api/projects/${projectId}/access`, { cache: "no-store" });
    if (res.status === 401) return "session";
    if (!res.ok) return null;
    const body = (await res.json()) as { access?: unknown } | null;
    return body?.access === false ? "access" : null;
  } catch {
    return null;
  }
}

/**
 * ¿Ha perdido la persona el acceso al proyecto, o la sesión? Solo si el servidor lo dice dos veces seguidas: un corte de
 * red, un reinicio o un 404 o 5xx pasajero no cuentan, y tampoco un cambio de miembros a medias (quitar y volver a poner).
 */
export async function whatIsLost(projectId: string, waitMs = CONFIRM_MS): Promise<Lost | null> {
  const lost = await ask(projectId);
  if (!lost) return null;
  await new Promise((resolve) => setTimeout(resolve, waitMs));
  return (await ask(projectId)) === lost ? lost : null;
}

/** ¿Ha terminado la sesión? Para las páginas sin proyecto («Mis tareas»): sin sesión se contesta 401 antes de mirar cuál es. */
export async function sessionEnded(waitMs = CONFIRM_MS): Promise<boolean> {
  return (await whatIsLost("-", waitMs)) === "session";
}
