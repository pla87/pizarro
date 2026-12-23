import { getPersonDuties } from "@/actions/projects";
import type { T } from "@/i18n/shared";
import { dutiesWarning } from "@/lib/person-duties-text";

/**
 * El aviso para la confirmación de quitar, desactivar o borrar a alguien, o null si no lleva nada a su cargo. Si la consulta
 * falla se dice que no se ha podido comprobar (antes seguía sin preguntar, como si no llevara nada). `knownAlone`: proyectos privados de los que ya se avisa aparte (al borrar a
 * alguien, aquellos en los que es el único miembro).
 */
export async function personDutiesWarning(t: T, userId: string, projectId?: string, self = false, knownAlone = 0): Promise<string | null> {
  const res = await getPersonDuties(userId, projectId).catch(() => null);
  if (!res?.ok) return t("No se ha podido comprobar qué depende de esta persona (columnas asignadas, tareas o avisos). Puedes seguir o cancelar e intentarlo de nuevo.");
  return dutiesWarning(t, { ...res.data, alone: Math.max(0, (res.data.alone ?? 0) - knownAlone) }, self);
}
