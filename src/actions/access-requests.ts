"use server";

import { revalidatePath } from "next/cache";
import { describeAction, noteOutsider, noteProject } from "@/lib/action-context";
import { runAction } from "@/lib/action";
import { lockProjectFor, visibleProjectsWhere } from "@/lib/access";
import { db } from "@/lib/db";
import { AppError, notFound } from "@/lib/errors";
import { addMemberToProject, REQUEST_ALREADY_RESOLVED } from "@/lib/project-member-add";
import { ACCESS_REQUEST_RENEW_MS, clearAccessRequestNotices, notifyAccessApproved, notifyAccessRequested } from "@/lib/notify";
import { rateLimit } from "@/lib/rate-limit";
import { isRowId } from "@/lib/row-id";
import { requireUser } from "@/lib/session";
import * as v from "@/lib/validation";

/**
 * Pide acceso a un proyecto que existe y que la persona no ve (la pantalla «No tienes acceso»). Una petición por persona y
 * proyecto: pedir otra vez la renueva (fecha nueva). `taskId`: la tarea del enlace, solo para que el email de «te han
 * añadido» lleve a ella. No dice nada del proyecto: solo que se ha pedido. Avisa a quienes pueden aprobarla (campana, email
 * y push, `notifyAccessRequested`), salvo si es una renovación de una petición de hace menos de 24 h o si se rechazó hace menos de 24 h (no repetir avisos).
 */
export async function requestProjectAccess(projectId: string, taskId?: string | null) {
  return runAction({ name: "accessRequests.requestProjectAccess", args: [projectId, taskId] }, async () => {
    const user = await requireUser();
    if (!isRowId(projectId)) throw notFound();
    if (!rateLimit(`access-request:${user.id}`, 3, 60 * 60_000)) throw new AppError("Demasiadas peticiones. Espera un rato antes de pedir otra vez.");
    const project = await db.project.findUnique({ where: { id: projectId }, select: { id: true, name: true, isPrivate: true } });
    if (!project) throw notFound();
    if (await db.project.count({ where: { id: project.id, ...visibleProjectsWhere(user) } })) throw new AppError("Ya tienes acceso a este proyecto.");
    // En Logs, la petición a un privado se oculta a quien no lo ve (con su nombre); y quien pide no aparece como presente
    // en ese tablero.
    noteProject(project.id, project.isPrivate);
    noteOutsider();
    const task = typeof taskId === "string" && isRowId(taskId) ? taskId : null;
    const recent = (d: Date | null | undefined) => !!d && Date.now() - d.getTime() < ACCESS_REQUEST_RENEW_MS;
    const silent = await db.$transaction(async (tx) => {
      // Si justo entonces la añaden, no queda una petición pendiente de quien ya ha entrado; y dos peticiones a la vez (doble
      // clic, dos pestañas) van en fila: la segunda ya ve la primera y no repite los avisos.
      await tx.$queryRaw`SELECT "id" FROM "Project" WHERE "id" = ${project.id} FOR NO KEY UPDATE`;
      if (await tx.project.count({ where: { id: project.id, ...visibleProjectsWhere(user) } })) throw new AppError("Ya tienes acceso a este proyecto.");
      const previous = await tx.projectAccessRequest.findUnique({ where: { projectId_userId: { projectId: project.id, userId: user.id } }, select: { createdAt: true, rejectedAt: true } });
      await tx.projectAccessRequest.upsert({
        where: { projectId_userId: { projectId: project.id, userId: user.id } },
        create: { projectId: project.id, userId: user.id, taskId: task },
        update: { taskId: task, createdAt: new Date(), rejectedAt: null },
      });
      return recent(previous?.createdAt) || recent(previous?.rejectedAt);
    });
    // Sin repetir: los avisos de una petición anterior de esta persona se retiran antes de crear los nuevos. Un fallo al
    // avisar no deshace la petición (ya guardada) ni la da por fallida.
    if (!silent) {
      await clearAccessRequestNotices(db, project.id, user.id).catch((err) => console.error("[access] limpiar avisos", err));
      await notifyAccessRequested({ requesterId: user.id, projectId: project.id, taskId: task }).catch((err) => console.error("[access] avisar", err));
    }
    describeAction("Pidió acceso al proyecto «{project}»", { project: project.name });
    revalidatePath("/", "layout");
    return { requested: true as const };
  });
}

/** Carga una petición que `user` puede resolver (404 si no existe o no es de un proyecto suyo: no se distingue). */
async function resolvable(user: Awaited<ReturnType<typeof requireUser>>, id: string) {
  const request = await db.projectAccessRequest.findFirst({
    where: { id: v.id.parse(id), project: visibleProjectsWhere(user), userId: { not: user.id }, rejectedAt: null },
    select: { id: true, projectId: true, userId: true, taskId: true, project: { select: { id: true, name: true, isPrivate: true } }, user: { select: { name: true, active: true } } },
  });
  if (!request) throw notFound();
  noteProject(request.project.id, request.project.isPrivate);
  return request;
}

/**
 * Aprueba una petición: la persona pasa a ser miembro del proyecto (como `addProjectMember`, con su email de «te han
 * añadido», que lleva a la tarea si la petición venía de un enlace) y la petición se borra. Pueden los miembros y, en un
 * proyecto de equipo, los administradores. Si la persona ya no está activa, la petición se descarta con un mensaje.
 */
export async function approveAccessRequest(requestId: string) {
  return runAction({ name: "accessRequests.approveAccessRequest", args: [requestId] }, async () => {
    const user = await requireUser();
    const request = await resolvable(user, requestId);
    if (!request.user.active) {
      await db.$transaction(async (tx) => {
        await tx.projectAccessRequest.deleteMany({ where: { id: request.id } });
        await clearAccessRequestNotices(tx, request.projectId, request.userId);
      });
      revalidatePath("/", "layout");
      throw new AppError("Esa persona ya no está activa: se ha descartado su petición.");
    }
    const taskId = request.taskId && (await db.task.count({ where: { id: request.taskId, projectId: request.projectId } })) ? request.taskId : null;
    // Borra la petición en la misma transacción que añade al miembro (addMemberToProject).
    await addMemberToProject(user, request.project, request.userId, { taskId, requestId: request.id });
    // La persona ya es miembro: un fallo al avisarla no convierte la aprobación en un error.
    await notifyAccessApproved({ approverId: user.id, userId: request.userId, projectId: request.projectId, taskId }).catch((err) => console.error("[access] avisar aprobación", err));
    revalidatePath("/", "layout");
    return { projectName: request.project.name, userName: request.user.name };
  });
}

/** Rechaza una petición: se conserva con `rejectedAt` (ya no es pendiente), sin avisar a quien la hizo. Mismos permisos que aprobar. */
export async function rejectAccessRequest(requestId: string) {
  return runAction({ name: "accessRequests.rejectAccessRequest", args: [requestId] }, async () => {
    const user = await requireUser();
    const request = await resolvable(user, requestId);
    await db.$transaction(async (tx) => {
      await lockProjectFor(tx, user, request.projectId);
      // Si otra persona la acaba de aprobar, la petición ya no está: no se dice «rechazada» de quien ya ha entrado.
      const { count } = await tx.projectAccessRequest.updateMany({ where: { id: request.id, rejectedAt: null }, data: { rejectedAt: new Date() } });
      if (!count) throw new AppError(REQUEST_ALREADY_RESOLVED);
      await clearAccessRequestNotices(tx, request.projectId, request.userId);
    });
    describeAction("Rechazó la petición de acceso de «{name}» al proyecto «{project}»", { name: request.user.name, project: request.project.name });
    revalidatePath("/", "layout");
    return { projectName: request.project.name, userName: request.user.name };
  });
}
