import "server-only";
import { describeAction } from "./action-context";
import { sendProjectAddedMail } from "./auth-mail";
import { lockProjectFor } from "./access";
import { db } from "./db";
import { AppError } from "./errors";
import { appUrl, emailEnabled, sendMailInBackground } from "./mail";
import { clearAccessRequestNotices } from "./notify";
import { rateLimit, rateLimitReached } from "./rate-limit";
import type { CurrentUser } from "./session";
import { invitePendingFrom } from "./user-entered";
import * as v from "./validation";

/**
 * Añade a una persona como miembro de un proyecto (la lógica de `addProjectMember` y de aprobar una petición de acceso):
 * un administrador en un proyecto de equipo se marca también como elegido (AdminProjectPick), el email de «te han
 * añadido» sale solo a quien entra ahora (con sus topes) y el registro lleva su etiqueta. Quien llama ya comprobó que
 * `user` puede hacerlo. Borra, en la misma transacción, su petición de acceso pendiente. `taskId` hace que el enlace del
 * email abra esa tarea. Quien llama revalida las páginas.
 */
export const REQUEST_ALREADY_RESOLVED = "Otra persona ya ha resuelto esta petición.";

export async function addMemberToProject(
  user: CurrentUser,
  project: { id: string; name: string; isPrivate: boolean },
  userId: string,
  opts: { taskId?: string | null; requestId?: string } = {},
) {
  const target = await db.user.findFirst({
    where: { id: v.id.parse(userId), active: true },
    select: { id: true, name: true, email: true, locale: true, role: true, emailNotices: true, notifyAdminEmail: true, mustChangePassword: true, googleSub: true, _count: { select: { sessions: true, knownDevices: true } } },
  });
  if (!target) throw new AppError("Usuario no válido.");
  const created = await db.$transaction(async (tx) => {
    // Con el proyecto bloqueado (lockProjectFor). Una petición la aprueba cualquiera que vea el proyecto; añadir, quien lo gestiona.
    project = await lockProjectFor(tx, user, project.id, { manage: !opts.requestId });
    const pick = !project.isPrivate && target.role === "ADMIN";
    // Al aprobar una petición: solo si sigue pendiente (otra persona la pudo rechazar a la vez).
    if (opts.requestId) {
      const { count: pending } = await tx.projectAccessRequest.deleteMany({ where: { id: opts.requestId, rejectedAt: null } });
      if (!pending) throw new AppError(REQUEST_ALREADY_RESOLVED);
    }
    const { count } = await tx.projectMember.createMany({ data: [{ projectId: project.id, userId: target.id }], skipDuplicates: true });
    if (pick) await tx.adminProjectPick.createMany({ data: [{ projectId: project.id, userId: target.id }], skipDuplicates: true });
    // Una petición de acceso pendiente de esta persona ya no tiene objeto (se añada por donde se añada).
    await tx.projectAccessRequest.deleteMany({ where: { projectId: project.id, userId: target.id } });
    // …y los avisos de «pide acceso» que tenían los aprobadores (ya no hay nada que resolver).
    await clearAccessRequestNotices(tx, project.id, target.id);
    return count === 1;
  });
  const link = `${appUrl()}/p/${project.id}`;
  const mailLink = opts.taskId ? `${link}?task=${encodeURIComponent(opts.taskId)}` : link;
  // Solo a quien entra ahora (no al repetir la asignación ni al asignarse uno mismo), con email y con esos avisos
  // activos. El tope por persona que añade evita usar la lista de miembros para mandar correo en masa; el de cada
  // pareja (quien añade, persona, proyecto), que añadir, quitar y volver a añadir repita el email: uno al día.
  const pairKey = `project-added-mail:${user.id}:${target.id}:${project.id}`;
  const emailed = created && target.id !== user.id && target.emailNotices && target.notifyAdminEmail && emailEnabled()
    && !rateLimitReached(pairKey, 1)
    && rateLimit(`project-added-mail:${user.id}`, 40, 60 * 60_000)
    && rateLimit(pairKey, 1, 24 * 60 * 60_000);
  if (emailed) sendMailInBackground("aviso de proyecto añadido", () => sendProjectAddedMail(target, user.name, project.name, mailLink));
  describeAction(project.isPrivate ? "Añadió a «{name}» al proyecto privado «{project}»{mail}" : "Añadió a «{name}» al proyecto «{project}»{mail}", {
    name: target.name,
    project: project.name,
    mail: emailed ? { k: " (avisado por email)" } : "",
  });
  // Quien aún no ha aceptado su invitación no puede abrir el tablero: a un administrador (el único que gestiona las
  // invitaciones) se le dice si su invitación sigue valiendo o ha caducado, para darle un enlace de invitación nuevo.
  // Con cuándo se emitió: vale 72 horas desde entonces (al crear la cuenta, reenviarla o generar un enlace nuevo), no
  // desde que se le añade al proyecto; sin la fecha de emisión, «vale hasta las 21:53» a las 17:53 parecía un error.
  if (user.role === "ADMIN" && invitePendingFrom(target)) {
    const token = await db.authToken.findFirst({ where: { userId: target.id, purpose: "INVITE", expiresAt: { gt: new Date() } }, select: { expiresAt: true, createdAt: true } });
    return { link, emailed, invite: { userId: target.id, expiresAt: token?.expiresAt.toISOString() ?? null, issuedAt: token?.createdAt.toISOString() ?? null } };
  }
  return { link, emailed, invite: null };
}
