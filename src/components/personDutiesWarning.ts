import { getPersonDuties } from "@/actions/projects";
import type { T } from "@/i18n/shared";
import { dutiesWarning } from "@/lib/person-duties-text";

/**
 * El aviso para la confirmación de quitar, desactivar o borrar a alguien, o null. Si la consulta falla, null: solo
 * informa, y la acción dará su propio error. `knownAlone`: proyectos privados de los que ya se avisa aparte (al borrar a
 * alguien, aquellos en los que es el único miembro).
 */
export async function personDutiesWarning(t: T, userId: string, projectId?: string, self = false, knownAlone = 0): Promise<string | null> {
  const res = await getPersonDuties(userId, projectId).catch(() => null);
  return res?.ok ? dutiesWarning(t, { ...res.data, alone: Math.max(0, (res.data.alone ?? 0) - knownAlone) }, self) : null;
}
