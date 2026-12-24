// Lo usan el tablero (components/board/useLostAccess.ts) y las demás páginas del proyecto (components/project/AccessWatch.tsx).

/** Espera entre las dos preguntas. */
const CONFIRM_MS = 1000;

/** ¿Dice el servidor, claramente, que no hay acceso? Sin red, un error o una respuesta que no es la suya: no se sabe, y es no. */
async function denied(projectId: string): Promise<boolean> {
  try {
    const res = await fetch(`/api/projects/${projectId}/access`, { cache: "no-store" });
    if (!res.ok) return false;
    const body = (await res.json()) as { access?: unknown } | null;
    return body?.access === false;
  } catch {
    return false;
  }
}

/**
 * ¿Ha perdido la persona el acceso al proyecto? Solo si el servidor lo dice dos veces seguidas: un corte de red, un
 * reinicio o un 404 o 5xx pasajero no cuentan, y tampoco un cambio de miembros a medias (quitar y volver a poner).
 */
export async function accessDenied(projectId: string, waitMs = CONFIRM_MS): Promise<boolean> {
  if (!(await denied(projectId))) return false;
  await new Promise((resolve) => setTimeout(resolve, waitMs));
  return denied(projectId);
}
