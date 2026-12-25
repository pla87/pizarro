import { getPersonDuties } from "@/actions/projects";
import type { T } from "@/i18n/shared";
import type { useConfirm } from "./ui/ConfirmDialog";
import { dutiesWarning } from "@/lib/person-duties-text";

/**
 * El aviso para la confirmación de quitar, desactivar o borrar a alguien, o null si no lleva nada a su cargo. Si la consulta
 * falla se dice que no se ha podido comprobar (antes seguía sin preguntar, como si no llevara nada).
 */
export async function personDutiesWarning(t: T, userId: string, projectId?: string, self = false): Promise<string | null> {
  return dutiesResultWarning(t, await getPersonDuties(userId, projectId).catch(() => null), self);
}

/** `knownAlone`: proyectos privados de los que ya se avisa aparte (al borrar a alguien, aquellos en los que es el único miembro). */
export function dutiesResultWarning(t: T, res: Awaited<ReturnType<typeof getPersonDuties>> | null, self: boolean, knownAlone = 0): string | null {
  if (!res?.ok) return t("No se ha podido comprobar qué depende de esta persona (columnas asignadas, tareas o avisos). Puedes seguir o cancelar e intentarlo de nuevo.");
  return dutiesWarning(t, { ...res.data, alone: Math.max(0, (res.data.alone ?? 0) - knownAlone) }, self);
}

/**
 * La pregunta antes de quitar a alguien de un proyecto, la misma en Ajustes → Miembros y en Administración → Proyectos: qué pasa
 * con su acceso y sus tarjetas y, si lo hay, qué depende de la persona. `admin`: administrador de uno de equipo (lo sigue viendo).
 */
export async function confirmRemoveMember(t: T, confirm: ReturnType<typeof useConfirm>, person: { id: string; name: string; admin?: boolean }, project: { id: string; name: string }): Promise<boolean> {
  const names = { name: person.name, project: project.name };
  const message = person.admin
    ? t("¿Quitar a {name} de los miembros de «{project}»? Como es administrador, lo sigue viendo y conserva sus tarjetas.", names)
    : t("¿Quitar a {name} de «{project}»? Dejará de verlo y sus tarjetas quedarán sin asignar.", names);
  const warning = await personDutiesWarning(t, person.id, project.id);
  return confirm({ title: t("Quitar del proyecto"), message: warning ? `${message}\n\n${warning}` : message, confirmLabel: t("Quitar"), danger: true });
}
