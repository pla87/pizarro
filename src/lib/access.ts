import "server-only";
import { cache } from "react";
import type { Prisma } from "@/generated/prisma/client";
import { noteProject, noteTask } from "./action-context";
import { db } from "./db";
import { AppError, forbidden, notFound } from "./errors";
import { sortProjects, type ProjectOrderValue } from "./project-order";
import { isRowId } from "./row-id";
import type { CurrentUser } from "./session";

/**
 * Filtro Prisma con los proyectos a los que el usuario puede acceder. Un proyecto privado solo lo ven sus
 * miembros (tampoco los administradores). Los de equipo los ven sus usuarios asignados (ProjectMember) y
 * todos los administradores, estén o no entre los que han elegido para trabajar.
 */
export function visibleProjectsWhere(user: CurrentUser): Prisma.ProjectWhereInput {
  const member: Prisma.ProjectWhereInput = { members: { some: { userId: user.id } } };
  if (user.role === "ADMIN") return { OR: [{ isPrivate: false }, member] };
  return member;
}

/**
 * Proyectos en los que el usuario trabaja: los que salen en selectores, menús y filtros. Para quien no es
 * administrador son todos los accesibles; un administrador, solo los de equipo que ha elegido en su perfil
 * (AdminProjectPick) y los privados de los que es miembro. Asignar a un administrador a un proyecto de equipo
 * (ProjectMember) también lo marca como elegido; si después lo quita de sus proyectos, deja de salirle aunque siga asignado.
 */
export function workingProjectsWhere(user: CurrentUser): Prisma.ProjectWhereInput {
  if (user.role !== "ADMIN") return visibleProjectsWhere(user);
  return { OR: [{ isPrivate: false, adminPicks: { some: { userId: user.id } } }, { isPrivate: true, members: { some: { userId: user.id } } }] };
}

/** Usuarios que pueden ver y usar un proyecto: sus miembros y, si no es privado, también todos los administradores. */
export function projectUsersWhere(project: { isPrivate: boolean }, projectId: string): Prisma.UserWhereInput {
  const member: Prisma.UserWhereInput = { memberships: { some: { projectId } } };
  return project.isPrivate ? member : { OR: [{ role: "ADMIN" }, member] };
}

/**
 * Personas del proyecto para «Organizar por personas» (una columna cada una): sus miembros y, si es de equipo, los
 * administradores que lo tienen en «Proyectos en los que trabajo» (AdminProjectPick). Los demás administradores lo ven y
 * pueden ser responsables (projectUsersWhere), pero no tienen columna propia. Un administrador miembro cuenta como miembro.
 */
export function projectPeopleWhere(project: { isPrivate: boolean }, projectId: string): Prisma.UserWhereInput {
  const member: Prisma.UserWhereInput = { memberships: { some: { projectId } } };
  return project.isPrivate ? member : { OR: [member, { role: "ADMIN", projectPicks: { some: { projectId } } }] };
}

/**
 * Proyectos para menús y selectores, en el orden que el usuario ha elegido en su perfil (`projectOrder`: usados
 * recientemente o alfabético). Con `all`, todos los accesibles (p. ej. pantallas de administración).
 */
export async function listVisibleProjects(user: CurrentUser, opts?: { all?: boolean }) {
  return listProjectsCached(user.id, user.role, !!opts?.all, user.projectOrder, user.locale);
}

// Memoizado por petición: el layout y la página piden la misma lista.
const listProjectsCached = cache(async (userId: string, role: CurrentUser["role"], all: boolean, order: ProjectOrderValue, locale: CurrentUser["locale"]) => {
  const user = { id: userId, role } as CurrentUser;
  const rows = await db.project.findMany({
    where: all ? visibleProjectsWhere(user) : workingProjectsWhere(user),
    select: { id: true, name: true, isPrivate: true, visits: order === "RECENT" ? { where: { userId }, select: { visitedAt: true } } : false },
    orderBy: [{ position: "asc" }, { createdAt: "asc" }],
  });
  const ordered = sortProjects(rows.map((r) => ({ id: r.id, name: r.name, isPrivate: r.isPrivate, visitedAt: r.visits?.[0]?.visitedAt ?? null })), order, locale === "EN" ? "en" : "es");
  return ordered.map(({ id, name, isPrivate }) => ({ id, name, isPrivate }));
});

export async function assertProjectAccess(user: CurrentUser, projectId: string): Promise<void> {
  const found = await db.project.count({ where: { id: projectId, ...visibleProjectsWhere(user) } });
  if (!found) throw notFound();
  noteProject(projectId);
}

/**
 * Se vuelve a mirar el acceso cuando ya ha llegado el archivo: recibirlo puede tardar minutos. Lo que ya no existe se deja
 * pasar: lo dice, con su propio mensaje, el alta.
 */
export async function assertStillAllowed(user: CurrentUser, projectId: string | undefined): Promise<void> {
  const now = await db.user.findFirst({ where: { id: user.id, active: true }, select: { role: true } });
  if (!now) throw new AppError("Sesión caducada. Vuelve a iniciar sesión.", 401);
  if (projectId && (await db.project.count({ where: { id: projectId } }))) await assertProjectAccess({ ...user, role: now.role }, projectId);
}

/**
 * Proyecto sobre el que el usuario puede actuar (renombrar, borrar, cambiar miembros, invitar): los administradores
 * en cualquier proyecto que vean; el resto, solo en privados de los que son miembros (las
 * consultas ya filtran por visibilidad, así que un privado ajeno no existe para nadie).
 */
export async function findManageableProject(user: CurrentUser, projectId: string) {
  // Un id mal formado es «no encontrado» (404), no un ZodError que la ruta de exportar trataba como fallo (500).
  if (!isRowId(projectId)) throw notFound();
  const project = await db.project.findFirst({ where: { id: projectId, ...visibleProjectsWhere(user) }, select: { id: true, name: true, isPrivate: true } });
  if (!project) throw notFound();
  noteProject(project.id, project.isPrivate);
  if (user.role !== "ADMIN" && !project.isPrivate) throw forbidden();
  return project;
}

/** Devuelve el projectId de la tarea si el usuario puede verla. */
export async function assertTaskAccess(user: CurrentUser, taskId: string): Promise<{ projectId: string; columnId: string }> {
  return loadTaskWithAccess(user, taskId, {});
}

/**
 * Como assertTaskAccess, pero en la misma consulta trae además los campos de `select` (p. ej. archivedAt,
 * título o la columna actual): las acciones más usadas se ahorran así varias idas y vueltas a la base de datos.
 */
export async function loadTaskWithAccess<S extends Prisma.TaskSelect>(
  user: CurrentUser,
  taskId: string,
  select: S,
): Promise<Prisma.TaskGetPayload<{ select: S }> & { projectId: string; columnId: string }> {
  const task = (await db.task.findFirst({
    where: { id: taskId, project: visibleProjectsWhere(user) },
    select: { ...(select as Prisma.TaskSelect), projectId: true, columnId: true },
  })) as unknown as (Prisma.TaskGetPayload<{ select: S }> & { projectId: string; columnId: string }) | null;
  if (!task) throw notFound();
  noteProject(task.projectId);
  noteTask(taskId);
  return task;
}

/** Mismo error que assertNotArchived, con la fecha ya cargada. */
export function assertNotArchivedRow(task: { archivedAt: Date | null }): void {
  if (task.archivedAt) throw new AppError("La tarea está archivada. Restáurala para modificarla.");
}

/**
 * Lanza error si el usuario no puede ser asignado a tareas del proyecto. Con `tx` se repite dentro de la transacción que
 * asigna, con el proyecto bloqueado (quitar a alguien o hacerlo privado también lo bloquea, y desasigna sus tarjetas): si
 * no, quien acaba de perder el acceso se quedaba con la tarjeta. Llámalo antes de bloquear la tarea o la columna.
 */
export async function assertAssignable(projectId: string, userId: string, tx?: Prisma.TransactionClient): Promise<void> {
  const client = tx ?? db;
  if (tx) await tx.$queryRaw`SELECT "id" FROM "Project" WHERE "id" = ${projectId} FOR SHARE`;
  const user = await client.user.findFirst({ where: { id: userId, active: true }, select: { role: true, memberships: { where: { projectId }, select: { userId: true } } } });
  const project = await client.project.findUnique({ where: { id: projectId }, select: { isPrivate: true } });
  if (!user || !project) throw notFound();
  // Privado: solo sus miembros. Equipo: miembros asignados y administradores.
  if (user.memberships.length === 0 && (project.isPrivate || user.role !== "ADMIN")) throw notFound();
}

/** Las tareas archivadas son de solo lectura: solo se recuperan (restoreTask) o se borran. */
export async function assertNotArchived(taskId: string): Promise<void> {
  const task = await db.task.findUnique({ where: { id: taskId }, select: { archivedAt: true } });
  if (task) assertNotArchivedRow(task);
}
