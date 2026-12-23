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
export function visibleProjectsWhere(user: Pick<CurrentUser, "id" | "role">): Prisma.ProjectWhereInput {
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
export function workingProjectsWhere(user: Pick<CurrentUser, "id" | "role">): Prisma.ProjectWhereInput {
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
  const found = await db.project.findFirst({ where: { id: projectId, ...visibleProjectsWhere(user) }, select: { isPrivate: true } });
  if (!found) throw notFound();
  noteProject(projectId, found.isPrivate);
}

/**
 * Se vuelve a mirar el acceso cuando ya ha llegado el archivo: recibirlo puede tardar minutos. Toda ruta que lee un cuerpo
 * lo llama después de leerlo: la cuenta sigue activa, sin cambio de contraseña forzado (se fuerza cuando puede estar en otras
 * manos) y con acceso al proyecto. Lo que ya no existe se deja pasar: lo dice, con su propio mensaje, el alta. Devuelve el
 * rol de ahora.
 */
export async function assertStillAllowed(user: CurrentUser, projectId?: string): Promise<CurrentUser["role"]> {
  const now = await db.user.findFirst({ where: { id: user.id, active: true }, select: { role: true, mustChangePassword: true } });
  if (!now) throw new AppError("Sesión caducada. Vuelve a iniciar sesión.", 401);
  if (now.mustChangePassword) throw new AppError("Debes elegir una contraseña nueva antes de continuar.", 403);
  if (projectId && (await db.project.count({ where: { id: projectId } }))) await assertProjectAccess({ ...user, role: now.role }, projectId);
  return now.role;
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
 * Cuáles de esas personas pueden tener tareas del proyecto, con sus filas (persona y pertenencia) bloqueadas hasta el final
 * de la transacción: quitar a alguien, hacer el proyecto privado, cambiarle el rol o desactivarlo espera, o se espera a que
 * termine. Toda alta o cambio de responsable pasa por aquí (o por assertAssignable): con lo leído antes de la transacción,
 * quien acababa de perder el acceso se quedaba con la tarjeta.
 * Orden de los bloqueos: proyecto → columnas → tarjetas → esto (sin tocar aquí el proyecto, que un alta ya tiene cuando pide
 * la columna). Quien quita el acceso bloquea antes las tarjetas de esas personas (lockTasksAssigned).
 */
export async function lockAssignable(tx: Prisma.TransactionClient, projectId: string, userIds: readonly (string | null | undefined)[]): Promise<Set<string>> {
  const ids = [...new Set(userIds.filter((id): id is string => !!id))];
  if (!ids.length) return new Set();
  await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ANY(${ids}::text[]) ORDER BY "id" FOR SHARE`;
  await tx.$queryRaw`SELECT "userId" FROM "ProjectMember" WHERE "projectId" = ${projectId} AND "userId" = ANY(${ids}::text[]) ORDER BY "userId" FOR KEY SHARE`;
  // Ya bloqueadas: hacer el proyecto privado bloquea a los administradores que dejan de verlo (setProjectVisibility).
  const project = await tx.project.findUnique({ where: { id: projectId }, select: { isPrivate: true } });
  if (!project) return new Set();
  return new Set((await tx.user.findMany({ where: { id: { in: ids }, active: true, ...projectUsersWhere(project, projectId) }, select: { id: true } })).map((u) => u.id));
}

/**
 * Bloquea el proyecto y vuelve a comprobar, con el rol de ahora, que la persona lo ve (y, con `manage`, que lo gestiona:
 * findManageableProject). Va al principio de toda transacción que cambia los miembros o la visibilidad; lo que se decida en
 * ella sale de esta lectura, no de la de antes.
 */
export async function lockProjectFor(tx: Prisma.TransactionClient, user: CurrentUser, projectId: string, opts: { manage?: boolean } = {}): Promise<{ id: string; name: string; isPrivate: boolean }> {
  await tx.$queryRaw`SELECT "id" FROM "Project" WHERE "id" = ${projectId} FOR NO KEY UPDATE`;
  const now = await tx.user.findUnique({ where: { id: user.id }, select: { role: true, active: true } });
  const project = now?.active ? await tx.project.findFirst({ where: { id: projectId, ...visibleProjectsWhere({ ...user, role: now.role }) }, select: { id: true, name: true, isPrivate: true } }) : null;
  if (!now || !project) throw notFound();
  if (opts.manage && now.role !== "ADMIN" && !project.isPrivate) throw forbidden();
  return project;
}

/** Lanza error si el usuario no puede ser asignado a tareas del proyecto. Con `tx`, dentro de la transacción que asigna (lockAssignable). */
export async function assertAssignable(projectId: string, userId: string, tx?: Prisma.TransactionClient): Promise<void> {
  if (tx) {
    if (!(await lockAssignable(tx, projectId, [userId])).has(userId)) throw notFound();
    return;
  }
  const project = await db.project.findUnique({ where: { id: projectId }, select: { isPrivate: true } });
  // Privado: solo sus miembros. Equipo: miembros asignados y administradores.
  if (!project || !(await db.user.count({ where: { id: userId, active: true, ...projectUsersWhere(project, projectId) } }))) throw notFound();
}

/** Las tareas archivadas son de solo lectura: solo se recuperan (restoreTask) o se borran. */
export async function assertNotArchived(taskId: string): Promise<void> {
  const task = await db.task.findUnique({ where: { id: taskId }, select: { archivedAt: true } });
  if (task) assertNotArchivedRow(task);
}
