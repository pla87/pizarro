import "server-only";
import { visibleProjectsWhere } from "./access";
import { db } from "./db";
import type { PersonDuties } from "./person-duties-text";
import type { CurrentUser } from "./session";

/**
 * Columnas «Asignación a persona» e informes semanales activos que dependen de `userId` (de un proyecto o de todos). Los
 * nombres, solo de los proyectos que `viewer` ve; de los demás, que hay algo. Sin `projectId`, también en cuántos proyectos
 * privados es la última persona activa (sin nombres: quien administra puede no verlos).
 */
export async function personDuties(viewer: CurrentUser, userId: string, projectId?: string): Promise<PersonDuties> {
  const person = await db.user.findUnique({ where: { id: userId }, select: { email: true } });
  if (!person) return { columns: [], reports: [], scheduled: [], hidden: false };
  const inScope = projectId ? { projectId } : {};
  const byProject = [{ project: { position: "asc" as const } }, { projectId: "asc" as const }];
  const [columns, schedules, visible, alone] = await Promise.all([
    // Solo rol NONE: con otro rol la persona guardada no asigna (isAssignColumn).
    db.column.findMany({ where: { ...inScope, assigneeId: userId, role: "NONE" }, orderBy: [...byProject, { position: "asc" }], select: { name: true, projectId: true, project: { select: { name: true } } } }),
    db.reportSchedule.findMany({
      where: { ...inScope, enabled: true, OR: [{ recipient: { equals: person.email, mode: "insensitive" } }, { createdById: userId }] },
      orderBy: byProject, select: { projectId: true, recipient: true, project: { select: { name: true } } },
    }),
    db.project.findMany({ where: visibleProjectsWhere(viewer), select: { id: true } }),
    projectId ? 0 : db.project.count({ where: { isPrivate: true, members: { some: { userId }, none: { userId: { not: userId }, user: { active: true } } } } }),
  ]);
  const seen = new Set(visible.map((p) => p.id));
  const mine = (s: { recipient: string }) => s.recipient.toLowerCase() === person.email.toLowerCase();
  const shown = schedules.filter((s) => seen.has(s.projectId));
  return {
    columns: columns.filter((c) => seen.has(c.projectId)).map((c) => ({ column: c.name, project: c.project.name })),
    reports: shown.filter(mine).map((s) => s.project.name),
    scheduled: shown.filter((s) => !mine(s)).map((s) => s.project.name),
    ...(alone ? { alone } : {}),
    hidden: [...columns, ...schedules].some((x) => !seen.has(x.projectId)),
  };
}
