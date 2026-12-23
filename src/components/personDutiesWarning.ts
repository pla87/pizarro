import { getPersonDuties } from "@/actions/projects";
import type { T } from "@/i18n/shared";
import { dutiesWarning } from "@/lib/person-duties-text";

/**
 * El aviso para la confirmación de quitar, desactivar o borrar a alguien, o null. Si la consulta falla, null: solo
 * informa, y la acción dará su propio error.
 */
export async function personDutiesWarning(t: T, userId: string, projectId?: string, self = false): Promise<string | null> {
  const res = await getPersonDuties(userId, projectId).catch(() => null);
  return res?.ok ? dutiesWarning(t, res.data, self) : null;
}
