"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { runAction } from "@/lib/action";
import { describeAction } from "@/lib/action-context";
import { andList, tasksN, type Label } from "@/lib/undo-label";
import { AppError, notFound } from "@/lib/errors";
import { MAX_USERS } from "@/lib/limits";
import { randomBytes } from "node:crypto";
import { sendEmailChangedMail, sendGoogleUnlinkedMail, sendInviteMail, sendPasswordResetMail, sendProjectInviteMail, sendTwoFactorChangedMail } from "@/lib/auth-mail";
import { findManageableProject, visibleProjectsWhere } from "@/lib/access";
import { lockTasksAssigned } from "@/lib/task-positions";
import { inviteProjectId, nameFromEmail } from "@/lib/project-invite";
import { issueAuthToken } from "@/lib/auth-token";
import { appUrl, emailEnabled, sendMailInBackground } from "@/lib/mail";
import { logMailError } from "@/lib/mask-email";
import { hashPassword } from "@/lib/password";
import { rateLimit } from "@/lib/rate-limit";
import { retargetReportSchedules } from "@/lib/report-recipient";
import { eraseUser } from "@/lib/user-delete";
import { HAS_ENTERED, invitePendingFrom } from "@/lib/user-entered";
import { disconnectGoogleAccount } from "@/lib/google";
import { ADMINS_LOCK_NAME } from "@/lib/advisory-locks";
import { requireAdmin, type CurrentUser } from "@/lib/session";
import { clearTwoFactor } from "@/lib/two-factor";
import * as v from "@/lib/validation";
import { isReservedName } from "@/lib/reserved-names";
import { getT } from "@/i18n/server";
import { getInstanceSettings } from "@/lib/instance";
import { revokeUser } from "@/lib/revoke";
import { publishChange } from "@/lib/realtime";

const createSchema = z.object({
  name: v.personName,
  email: v.email,
  role: z.enum(["ADMIN", "MEMBER"]),
  /** Idioma de su interfaz y de la invitación; sin indicar, el de la instalación. */
  locale: z.enum(["ES", "EN"]).optional(),
});

/**
 * Lanza si ya hay MAX_USERS usuarios activos (sin la variable no hay tope y no hace nada). Dentro de una transacción toma
 * antes un candado común a altas y reactivaciones (pg_advisory_xact_lock), para que dos a la vez no puedan pasarse del tope.
 */
async function assertUserSlot(client: Prisma.TransactionClient | typeof db): Promise<void> {
  if (MAX_USERS === null) return;
  if (client !== db) await client.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('pz:max-users'))::text`;
  if ((await client.user.count({ where: { active: true } })) >= MAX_USERS) {
    const t = await getT();
    throw new AppError(t("Se ha alcanzado el máximo de {n} usuarios activos.", { n: MAX_USERS }));
  }
}

/**
 * Alta de usuario: siempre como invitación (enlace de un solo uso, 72 h, para elegir su contraseña), igual que «Invitar
 * por email» de un proyecto. Con email configurado se le envía; sin email, o si el envío falla (la cuenta ya está
 * creada), se devuelve el enlace para que el administrador se lo pase por otro canal. El administrador nunca conoce
 * la contraseña.
 */
export async function createUser(input: z.input<typeof createSchema>, requestKey?: string) {
  return runAction({ name: "users.createUser", args: [{ name: input.name, email: input.email, role: input.role, locale: input.locale }], once: requestKey }, async () => {
    const admin = await requireAdmin();
    const data = createSchema.parse(input);
    const created = await insertUser(data);
    revalidatePath("/admin/users");
    const token = await issueAuthToken(created.id, "INVITE");
    const link = `${appUrl()}/reset/${token}`;
    let mailFailed = false;
    if (emailEnabled()) {
      try {
        await sendInviteMail(created, link, admin.name);
        describeAction("Dio de alta a «{name}»{how}", { name: created.name, how: { k: " (invitación por email)" } });
        return { name: created.name, emailed: true, mailFailed, link: null };
      } catch (err) {
        logMailError("[users] invitación", err);
        mailFailed = true;
      }
    }
    // El enlace no se registra: solo que hay que pasarlo a mano.
    describeAction("Dio de alta a «{name}»{how}", { name: created.name, how: mailFailed ? { k: " (falló el email; queda el enlace para pasarlo a mano)" } : { k: " (con enlace, sin email)" } });
    return { name: created.name, emailed: false, mailFailed, link: link as string | null };
  });
}

/**
 * Alta común de «Nuevo usuario» y de «Invitar por email» (un proyecto): tope de usuarios activos, email libre y una
 * contraseña provisional aleatoria que nadie conoce (la persona elige la suya con la invitación). Con `projectId`, la
 * cuenta entra ya en ese proyecto.
 */
async function insertUser(data: { name: string; email: string; role: "ADMIN" | "MEMBER"; locale?: "ES" | "EN" }, projectId?: string) {
  const locale = data.locale ?? ((await getInstanceSettings()).locale === "en" ? "EN" : "ES");
  await assertUserSlot(db);
  if (await db.user.count({ where: { email: data.email } })) throw new AppError("Ya existe un usuario con ese email.");
  const passwordHash = await hashPassword(randomBytes(32).toString("base64url"));
  // El recuento se repite dentro de la transacción, con el candado: dos altas a la vez no pasan del tope.
  return db.$transaction(async (tx) => {
    await assertUserSlot(tx);
    const user = await tx.user.create({
      data: { name: data.name, email: data.email, role: data.role, locale, mustChangePassword: true, passwordHash },
      select: { id: true, name: true, email: true, locale: true },
    });
    if (projectId) await tx.projectMember.create({ data: { projectId, userId: user.id } });
    return user;
  }).catch((err: unknown) => {
    // Dos altas a la vez con el mismo email: el mismo aviso que cuando ya existía, no uno genérico.
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") throw new AppError("Ya existe un usuario con ese email.");
    throw err;
  });
}

/**
 * «Invitar por email» en los miembros de un proyecto (solo administradores, que son quienes crean cuentas): da de alta a
 * una persona sin cuenta como invitación (enlace de un solo uso, 72 h, para elegir su contraseña), la añade al proyecto y,
 * al elegir la contraseña, la lleva a su tablero (el enlace guarda el proyecto). Con email configurado se le envía; con o
 * sin email, se devuelve el enlace para «Copiar enlace». El nombre sale del email y el idioma es el de quien invita; la
 * persona cambia ambos en su perfil.
 */
export async function inviteToProject(projectId: string, email: string, requestKey?: string) {
  return runAction({ name: "users.inviteToProject", args: [projectId], once: requestKey }, async () => {
    const admin = await requireAdmin();
    const project = await findManageableProject(admin, projectId);
    if (!rateLimit(`project-invite:${admin.id}`, 20, 60 * 60_000)) throw new AppError("Demasiados intentos. Espera unos minutos.");
    const address = v.email.parse(email);
    const existing = await db.user.findUnique({ where: { email: address }, select: { active: true } });
    if (existing && !existing.active) throw new AppError("Hay una cuenta desactivada con ese email: actívala en Administración → Usuarios.");
    if (existing) throw new AppError("Ya hay una cuenta con ese email: añádela con «Añadir miembro…».");
    // En el idioma de quien invita (no en el de la instalación): el email, la pantalla de elegir la contraseña y, después,
    // su interfaz. Lo cambia ella en su perfil.
    const created = await insertUser({ name: v.name.parse(nameFromEmail(address)), email: address, role: "MEMBER", locale: admin.locale }, project.id);
    const token = await issueAuthToken(created.id, "INVITE", { projectId: project.id });
    const link = `${appUrl()}/reset/${token}`;
    let emailed = false;
    let mailFailed = false;
    if (emailEnabled()) {
      try {
        await sendProjectInviteMail(created, link, admin.name, project.name);
        emailed = true;
      } catch (err) {
        logMailError("[users] invitación a un proyecto", err);
        mailFailed = true;
      }
    }
    // El enlace no se registra: solo quién, a qué proyecto y por dónde.
    describeAction(project.isPrivate ? "Invitó a «{name}» al proyecto privado «{project}»{how}" : "Invitó a «{name}» al proyecto «{project}»{how}", {
      name: created.name,
      project: project.name,
      how: emailed ? { k: " (por email)" } : mailFailed ? { k: " (falló el email; queda el enlace para pasarlo a mano)" } : { k: " (con enlace, sin email)" },
    });
    revalidatePath("/", "layout");
    return { userId: created.id, name: created.name, link, emailed, mailFailed };
  });
}

/** ¿Invitación pendiente? Debe elegir contraseña y nunca ha entrado (invitePendingFrom, user-entered.ts). */
async function invitePending(userId: string, client: Prisma.TransactionClient | typeof db = db): Promise<boolean> {
  const user = await client.user.findUnique({
    where: { id: userId },
    select: { mustChangePassword: true, googleSub: true, _count: { select: { sessions: true, knownDevices: true } } },
  });
  return !!user && invitePendingFrom(user);
}

/**
 * Proyecto al que lleva una invitación reenviada: `here` (el proyecto desde cuyos ajustes se reenvía, si la persona es
 * miembro: al aceptar entra en ese tablero), si no el de la última invitación (si la persona aún está en él) o, si ya no
 * queda ninguna (caducó y el mantenimiento la borró), su único proyecto. Con varios, o sin ninguno, la invitación genérica.
 * Un privado que no ve quien la reenvía no cuenta: el enlace que recibe lleva dentro el proyecto.
 */
async function inviteProject(admin: CurrentUser, userId: string, here?: string): Promise<{ id: string; name: string } | null> {
  const project = visibleProjectsWhere(admin);
  if (here) {
    const member = await db.projectMember.findFirst({ where: { projectId: here, userId, project }, select: { project: { select: { id: true, name: true } } } });
    if (member) return member.project;
  }
  const pending = await db.authToken.findFirst({ where: { userId, purpose: "INVITE" }, orderBy: { createdAt: "desc" }, select: { data: true } });
  if (pending) {
    const projectId = inviteProjectId(pending.data);
    const member = projectId && (await db.projectMember.findFirst({ where: { projectId, userId, project }, select: { project: { select: { id: true, name: true } } } }));
    return member ? member.project : null;
  }
  const members = await db.projectMember.findMany({ where: { userId, project }, select: { project: { select: { id: true, name: true } } }, take: 2 });
  return members.length === 1 ? members[0]!.project : null;
}

/**
 * «Reenviar invitación» (Administración → Usuarios y miembros del proyecto): enlace nuevo (72 h) por email; el anterior
 * deja de valer. Si el envío falla, se devuelve el enlace con `mailFailed` para pasarlo a mano. Solo para quien aún no
 * ha entrado. Con `projectId` (Ajustes del proyecto), la invitación lleva a ese proyecto si la persona es miembro.
 */
export async function resendInvite(userId: string, projectId?: string) {
  return runAction({ name: "users.resendInvite", args: [userId, projectId] }, async () => {
    const admin = await requireAdmin();
    if (!rateLimit(`resend-invite:${admin.id}`, 20, 15 * 60_000)) throw new AppError("Demasiados intentos. Espera unos minutos.");
    if (!emailEnabled()) throw new AppError("El envío de emails no está configurado.");
    const user = await db.user.findUnique({ where: { id: v.id.parse(userId) }, select: { id: true, name: true, email: true, locale: true, active: true } });
    if (!user) throw notFound();
    if (!user.active) throw new AppError("La cuenta está desactivada: actívala antes de reenviar la invitación.");
    if (!(await invitePending(user.id))) throw new AppError("Esta persona ya ha entrado alguna vez: usa «Forzar cambio de contraseña».");
    const project = await inviteProject(admin, user.id, projectId === undefined ? undefined : v.id.parse(projectId));
    // issueAuthToken borra antes la invitación pendiente: solo vale el enlace nuevo.
    const token = await issueAuthToken(user.id, "INVITE", project ? { projectId: project.id } : undefined);
    const link = `${appUrl()}/reset/${token}`;
    let mailFailed = false;
    try {
      if (project) await sendProjectInviteMail(user, link, admin.name, project.name);
      else await sendInviteMail(user, link, admin.name);
    } catch (err) {
      // El enlace anterior ya no vale: el nuevo se devuelve para pasarlo a mano (como al invitar con el email caído).
      logMailError("[users] reenviar invitación", err);
      mailFailed = true;
    }
    describeAction("Reenvió la invitación a «{name}»{how}", { name: user.name, how: mailFailed ? { k: " (falló el email; queda el enlace para pasarlo a mano)" } : "" });
    // El enlace nuevo, para «Copiar enlace» (como al invitar); no se registra.
    return { link, mailFailed };
  });
}

/**
 * «Generar enlace de invitación nuevo» (miembros del proyecto y Administración → Usuarios, sin email configurado; la
 * interfaz pide confirmación porque el enlace que ya se pasó deja de valer): como
 * «Reenviar invitación», emite un enlace nuevo (72 h, al mismo proyecto) y el anterior deja de valer, pero no lo envía:
 * lo devuelve para que el administrador se lo pase por otro canal. Solo para quien aún no ha entrado. El enlace no se
 * registra: solo quién lo generó y para quién.
 */
export async function generateInviteLink(userId: string, projectId?: string) {
  return runAction({ name: "users.generateInviteLink", args: [userId, projectId] }, async () => {
    const admin = await requireAdmin();
    // El mismo tope que «Reenviar invitación» (las dos emiten enlaces de invitación).
    if (!rateLimit(`resend-invite:${admin.id}`, 20, 15 * 60_000)) throw new AppError("Demasiados intentos. Espera unos minutos.");
    const user = await db.user.findUnique({ where: { id: v.id.parse(userId) }, select: { id: true, name: true, active: true } });
    if (!user) throw notFound();
    if (!user.active) throw new AppError("La cuenta está desactivada: actívala antes de generar otro enlace de invitación.");
    if (!(await invitePending(user.id))) throw new AppError("Esta persona ya ha entrado alguna vez: usa «Forzar cambio de contraseña».");
    const project = await inviteProject(admin, user.id, projectId === undefined ? undefined : v.id.parse(projectId));
    // issueAuthToken borra antes la invitación pendiente: solo vale el enlace nuevo.
    const token = await issueAuthToken(user.id, "INVITE", project ? { projectId: project.id } : undefined);
    describeAction("Generó un enlace de invitación nuevo para «{name}» (sin enviarlo; el anterior deja de valer)", { name: user.name });
    return { link: `${appUrl()}/reset/${token}` };
  });
}

const userFields = {
  name: v.name,
  email: v.email,
  role: z.enum(["ADMIN", "MEMBER"]),
  active: z.boolean(),
};

const updateSchema = z.object({
  ...userFields,
  /**
   * Los valores que vio quien edita (los de la lista al abrir «Editar»). Solo se aplican los campos que ha cambiado; si
   * alguno de esos ha cambiado mientras tanto (otro administrador ha desactivado a la persona, le ha cambiado el email…),
   * se rechaza. Sin ellos (un navegador con la versión anterior) no se sabe qué ha cambiado: también se rechaza.
   */
  expected: z.object({ name: z.string().max(200), email: z.string().max(200), role: userFields.role, active: z.boolean() }).optional(),
});

const STALE_USER = "Los datos han cambiado mientras tanto: recarga la página.";

export async function updateUser(userId: string, input: z.input<typeof updateSchema>) {
  return runAction({ name: "users.updateUser", args: [userId, input] }, async () => {
    const admin = await requireAdmin();
    const { expected, ...wanted } = updateSchema.parse(input);
    const id = v.id.parse(userId);
    if (!expected) throw new AppError(STALE_USER, 409);
    if (id === admin.id && (wanted.role !== "ADMIN" || !wanted.active)) {
      throw new AppError("No puedes quitarte el rol de administrador ni desactivarte a ti mismo.");
    }
    const keys = ["name", "email", "role", "active"] as const;
    const changed = new Set(keys.filter((k) => wanted[k] !== expected[k]));
    // El propio email, desde «Mi perfil» (pide la contraseña y confirma la dirección nueva): aquí lo cambiaría una sesión
    // robada sin contraseña, y una errata dejaría al administrador sin poder restablecerla.
    if (id === admin.id && changed.has("email")) throw new AppError("Para cambiar tu email usa «Mi perfil».");
    // Solo al cambiar el nombre: los que ya existen se pueden seguir guardando tal cual.
    if (changed.has("name") && isReservedName(wanted.name)) throw new AppError("Ese nombre está reservado porque podría confundirse con un mensaje de Pizarro. Elige otro.");
    const unassigned = { count: 0, projectIds: [] as string[] };
    const { user, data, pending } = await db.$transaction(async (tx) => {
      // Candados en orden fijo: plazas de usuarios (reactivar), administradores (quitar uno) y la fila de la persona.
      // Así dos administradores que la editan a la vez van en fila y el segundo compara con lo que dejó el primero;
      // «Borrar mi cuenta» (eraseUser) toma también pz:admins antes de borrar la fila.
      if (changed.has("active") && wanted.active) await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('pz:max-users'))::text`;
      if ((changed.has("role") && wanted.role !== "ADMIN") || (changed.has("active") && !wanted.active)) {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${ADMINS_LOCK_NAME}))::text`;
      }
      // Si puede perder el acceso a proyectos, antes sus tarjetas (ver lockTasksAssigned); quien le asigna una a la vez espera a su fila (lockAssignable).
      if (changed.has("role") && wanted.role !== "ADMIN") await lockTasksAssigned(tx, { userId: id });
      // NO KEY UPDATE: no bloquea crear sesiones ni dispositivos de la persona (sus claves foráneas solo piden KEY SHARE).
      await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${id} FOR NO KEY UPDATE`;
      const user = await tx.user.findUnique({ where: { id }, select: { id: true, name: true, email: true, locale: true, role: true, active: true } });
      if (!user) throw notFound();
      // Un campo cambiado aquí que otro ha cambiado entretanto (salvo al mismo valor): se rechaza, no se pisa.
      if ([...changed].some((k) => user[k] !== expected[k] && user[k] !== wanted[k])) throw new AppError(STALE_USER, 409);
      // Los que no se han tocado se quedan como están ahora (no como estaban al abrir el formulario).
      const data = { name: changed.has("name") ? wanted.name : user.name, email: changed.has("email") ? wanted.email : user.email, role: changed.has("role") ? wanted.role : user.role, active: changed.has("active") ? wanted.active : user.active };
      // Reactivar ocupa una plaza (ver assertUserSlot; el candado ya está tomado).
      if (data.active && !user.active) await assertUserSlot(tx);
      if (data.email !== user.email && (await tx.user.count({ where: { email: data.email, id: { not: user.id } } }))) {
        throw new AppError("Ya existe un usuario con ese email.");
      }
      // Quitar un administrador activo, con el mismo candado que «Borrar mi cuenta» (eraseUser): si quien lo hace acaba de
      // borrarse a la vez, no se queda la instalación sin ninguno. Como allí, solo cuenta quien ya ha entrado alguna vez.
      if (user.role === "ADMIN" && user.active && (data.role !== "ADMIN" || !data.active)) {
        if ((await tx.user.count({ where: { id: { not: user.id }, role: "ADMIN", active: true, ...HAS_ENTERED } })) === 0) throw new AppError("Debe quedar al menos un administrador activo.");
      }
      const emailChanged = data.email !== user.email;
      const pending = await invitePending(user.id, tx);
      // Con otro email, la cuenta de Google vinculada deja de valer (era la de la dirección anterior).
      await tx.user.update({ where: { id: user.id }, data: emailChanged ? { ...data, googleSub: null } : data });
      // Y los enlaces pendientes enviados a la dirección anterior (invitación, restablecer, confirmar) ya no sirven.
      // Al desactivar, ningún enlace pendiente debe «revivir» si se reactiva antes de que caduque.
      if (emailChanged || !data.active) await tx.authToken.deleteMany({ where: { userId: user.id, purpose: { in: ["INVITE", "PASSWORD_RESET", "PASSWORD_CHANGE", "EMAIL_CHANGE"] } } });
      // Los informes semanales que iban a su dirección anterior pasan a la nueva.
      if (emailChanged) await retargetReportSchedules(tx, user.email, data.email);
      // Al cambiar de rol, la asignación a proyectos de equipo se traduce, así no se pierde ni se gana acceso por el
      // cambio: un admin nuevo sigue asignado (ProjectMember) y además los tiene elegidos (AdminProjectPick); quien deja de
      // serlo pasa a estar asignado a los que tenía elegidos. Se lee aquí, con la fila bloqueada: lo que haya cambiado
      // otro administrador mientras tanto también cuenta.
      if (data.role !== user.role && data.role === "ADMIN") {
        const rows = await tx.projectMember.findMany({ where: { userId: user.id, project: { isPrivate: false } }, select: { projectId: true } });
        await tx.adminProjectPick.createMany({ data: rows.map((r) => ({ projectId: r.projectId, userId: user.id })), skipDuplicates: true });
        // Ya abre cualquier proyecto de equipo: lo que tuviera pedido no espera a nadie.
        await tx.projectAccessRequest.deleteMany({ where: { userId: user.id, project: { isPrivate: false } } });
      } else if (data.role !== user.role) {
        const rows = await tx.adminProjectPick.findMany({ where: { userId: user.id }, select: { projectId: true } });
        await tx.projectMember.createMany({ data: rows.map((r) => ({ projectId: r.projectId, userId: user.id })), skipDuplicates: true });
        await tx.adminProjectPick.deleteMany({ where: { userId: user.id } });
        // Como al quitar a alguien de un proyecto (removeProjectMember): las tarjetas que tenga asignadas en proyectos
        // que deja de ver (de equipo que no había elegido; y, por si acaso, privados de los que no es miembro) quedan sin asignar.
        const where = { assigneeId: user.id, project: { members: { none: { userId: user.id } } } };
        const affected = await tx.task.findMany({ where, distinct: ["projectId"], select: { projectId: true } });
        if (affected.length) {
          unassigned.count = (await tx.task.updateMany({ where, data: { assigneeId: null } })).count;
          unassigned.projectIds = affected.map((a) => a.projectId);
        }
      }
      // Al desactivar o cambiar de rol se cierran sus sesiones.
      // Y los accesos a medio completar: al reactivar no deben «revivir», y con otro rol cambia si se exige el segundo paso.
      if (data.active !== user.active || data.role !== user.role) {
        await tx.session.deleteMany({ where: { userId: user.id } });
        await tx.loginChallenge.deleteMany({ where: { userId: user.id, kind: { in: ["LOGIN", "SETUP"] } } });
      }
      return { user, data, pending };
    });
    // Aviso a la dirección antigua: si alguien se hiciera con la cuenta, el dueño se entera. A quien aún no ha entrado, no:
    // casi siempre se corrige una errata, y la dirección mal escrita es de otra persona (se le contaría la buena).
    if (data.email !== user.email && !pending && emailEnabled()) {
      sendMailInBackground("aviso de email cambiado por un administrador", () => sendEmailChangedMail(user, user.email, data.email));
    }
    // Cualquier canal en vivo (SSE, presencia) del usuario se corta si se ha desactivado o ha cambiado de rol.
    if (data.active !== user.active || data.role !== user.role) revokeUser(user.id);
    // Los tableros abiertos de los proyectos con tarjetas desasignadas se refrescan.
    for (const projectId of unassigned.projectIds) publishChange({ projectId, userId: admin.id, action: "users.updateUser" });
    // Lo que cambió de verdad (lo que el formulario mandaba igual que estaba no cuenta); sin el email, como el resto de
    // mensajes de cuenta: el registro lo ven todos los administradores.
    const changes: Label[] = [];
    if (data.name !== user.name) changes.push({ k: "nombre (antes «{from}»)", p: { from: user.name } });
    if (data.email !== user.email) changes.push({ k: "email" });
    if (data.role !== user.role) {
      if (data.role === "ADMIN") changes.push({ k: "ahora es administrador" });
      else if (unassigned.count) changes.push({ k: "ya no es administrador (sin asignar en proyectos que ya no ve: {count})", p: { count: tasksN(unassigned.count) } });
      else changes.push({ k: "ya no es administrador" });
    }
    if (data.active !== user.active) changes.push(data.active ? { k: "cuenta reactivada" } : { k: "cuenta desactivada" });
    if (changes.length) describeAction("Editó a «{name}»: {changes}", { name: data.name, changes: andList(changes) }, unassigned.count ? { unassigned: unassigned.count } : {});
    else describeAction("Guardó a «{name}» sin cambios", { name: data.name });
    revalidatePath("/admin/users");
    // Aún no ha entrado y su invitación ha dejado de valer (otro email, o la cuenta estaba desactivada): hay que enviarle otra.
    return { needsInvite: pending && data.active && (data.email !== user.email || !user.active) };
  });
}

/**
 * «Forzar cambio de contraseña»: el admin no escribe ninguna clave. La contraseña actual deja de valer (se sustituye
 * por el hash de un valor aleatorio que no se guarda ni se muestra: quien la conociera ya no puede entrar con ella),
 * la persona queda obligada a elegir una nueva, se cierran sus sesiones, se anulan sus enlaces pendientes y recibe un
 * enlace de restablecimiento (30 min) por email o el admin lo copia. Con Google (si lo tiene enlazado) sigue
 * pudiendo entrar, pero aterriza en «Elige una contraseña nueva» hasta elegirla.
 * Como la cuenta puede estar en manos de otro, también se corta lo que sigue funcionando sin sesión: el calendario
 * suscrito (su enlace deja de valer), Telegram y WhatsApp (los avisos dejan de llegar a ese chat o teléfono) y Google
 * Drive (como «Desconectar» en Mi perfil). Cambiar o restablecer uno mismo la contraseña no toca nada de esto.
 */
export async function forcePasswordChange(userId: string, opts?: { copyLink?: boolean }) {
  return runAction({ name: "users.forcePasswordChange", args: [userId, !!opts?.copyLink] }, async () => {
    const admin = await requireAdmin();
    if (!rateLimit(`force-password:${admin.id}`, 20, 15 * 60_000)) throw new AppError("Demasiados intentos. Espera unos minutos.");
    const user = await db.user.findUnique({ where: { id: v.id.parse(userId) }, select: { id: true, name: true, email: true, locale: true, active: true, mustChangePassword: true } });
    if (!user) throw notFound();
    // Con la cuenta desactivada no se puede entrar ni usar el enlace.
    if (!user.active) throw new AppError("La cuenta está desactivada: actívala antes de forzar el cambio de contraseña.");
    if (user.id === admin.id) throw new AppError("Para cambiar tu propia contraseña usa «Mi perfil».");
    // Una invitación sin aceptar aún no tiene contraseña: se reenvía la invitación (la interfaz ya no ofrece forzarlo).
    if (await invitePending(user.id)) throw new AppError("Esta persona aún no ha aceptado la invitación: reenvíasela en lugar de forzar el cambio.");
    // Sin email (o si el admin lo pide) el enlace no se envía: se le devuelve para que lo pase por otro canal.
    const showLink = !emailEnabled() || !!opts?.copyLink;
    // Ya se le había pedido y ese enlace aún valía: se dice, porque quizá lo tenga en la mano y deja de servir.
    const replaced = user.mustChangePassword && (await db.authToken.count({ where: { userId: user.id, purpose: "PASSWORD_RESET", usedAt: null, expiresAt: { gt: new Date() } } })) > 0;
    // Fuera de la transacción: bcrypt tarda (~0,1 s). El valor aleatorio se descarta enseguida.
    const passwordHash = await hashPassword(randomBytes(32).toString("base64url"));
    await db.$transaction([
      db.user.update({ where: { id: user.id }, data: { mustChangePassword: true, passwordHash } }),
      db.session.deleteMany({ where: { userId: user.id } }),
      // Los enlaces pendientes (un cambio de email pedido por quien conocía la contraseña, restablecimientos anteriores,
      // una invitación que pudo llegar a quien no debía) dejan de valer: el único válido será el que se genera ahora.
      db.authToken.deleteMany({ where: { userId: user.id, purpose: { in: ["INVITE", "PASSWORD_RESET", "PASSWORD_CHANGE", "EMAIL_CHANGE"] } } }),
      // También los accesos a medio completar (contraseña ya comprobada, falta el segundo paso o configurarlo).
      db.loginChallenge.deleteMany({ where: { userId: user.id, kind: { in: ["LOGIN", "SETUP"] } } }),
      // Lo que sigue funcionando sin sesión: el calendario suscrito, Telegram (con su enlace de conexión a medio usar),
      // WhatsApp y los avisos push de sus dispositivos.
      db.calendarFeed.deleteMany({ where: { userId: user.id } }),
      db.userChannel.deleteMany({ where: { userId: user.id } }),
      db.pushSubscription.deleteMany({ where: { userId: user.id } }),
      db.telegramLinkCode.deleteMany({ where: { userId: user.id } }),
    ]);
    // revokeUser también vacía la caché de los calendarios suscritos: el enlace deja de dar sus tareas al momento.
    revokeUser(user.id);
    // Google Drive, como «Desconectar» en Mi perfil (retira el permiso en Google y borra la conexión).
    await disconnectGoogleAccount(user.id);
    // El token nunca se registra: describeAction solo dice qué se hizo.
    if (showLink) {
      const token = await issueAuthToken(user.id, "PASSWORD_RESET");
      describeAction("Generó un enlace de restablecimiento de contraseña para «{name}»", { name: user.name });
      return { emailed: false, mailFailed: false, link: `${appUrl()}/reset/${token}` as string | null, replaced };
    }
    const link = `${appUrl()}/reset/${await issueAuthToken(user.id, "PASSWORD_RESET")}`;
    try {
      await sendPasswordResetMail(user, link);
    } catch (err) {
      // La contraseña ya no vale: se devuelve el enlace para pasarlo a mano, como al crear la cuenta.
      logMailError("[users] enlace de restablecimiento", err);
      describeAction("Forzó el cambio de contraseña de «{name}»{how}", { name: user.name, how: { k: " (falló el email; queda el enlace para pasarlo a mano)" } });
      return { emailed: false, mailFailed: true, link: link as string | null, replaced };
    }
    describeAction("Forzó el cambio de contraseña de «{name}» y le envió el enlace por email", { name: user.name });
    return { emailed: true, mailFailed: false, link: null as string | null, replaced };
  });
}

/**
 * Restablece la verificación en dos pasos de otra persona (perdió el móvil y los códigos): borra método, secreto,
 * códigos de recuperación y dispositivos recordados. Un administrador tendrá que configurarla de nuevo para entrar con contraseña.
 */
export async function resetUserTwoFactor(userId: string) {
  return runAction({ name: "users.resetUserTwoFactor", args: [userId] }, async () => {
    const admin = await requireAdmin();
    const user = await db.user.findUnique({ where: { id: v.id.parse(userId) }, select: { id: true, name: true, email: true, locale: true, twoFactorMethod: true } });
    if (!user) throw notFound();
    if (user.id === admin.id) throw new AppError("Para cambiar tu propia verificación usa «Mi perfil».");
    if (!user.twoFactorMethod) throw new AppError("Esa persona no tiene activada la verificación en dos pasos.");
    await clearTwoFactor(user.id);
    describeAction("Restableció la verificación en dos pasos de «{name}»", { name: user.name });
    if (emailEnabled()) sendMailInBackground("aviso de verificación en dos pasos restablecida", () => sendTwoFactorChangedMail(user, "reset"));
    revalidatePath("/admin/users");
  });
}

/**
 * Desvincula la cuenta de Google del acceso (googleSub = null) y cierra sus sesiones. No toca la conexión con
 * Drive (Docs/Sheets), que es independiente. Queda marcada (googleRelinkBlocked): entrar con Google por email NO la
 * vuelve a enlazar hasta que la persona entre con su contraseña o un admin pulse «Permitir Google» (allowGoogleRelink).
 */
export async function unlinkGoogle(userId: string) {
  return runAction({ name: "users.unlinkGoogle", args: [userId] }, async () => {
    const admin = await requireAdmin();
    if (admin.id === userId) throw new AppError("No puedes desvincular tu propia cuenta de Google desde aquí.");
    const user = await db.user.findUnique({ where: { id: v.id.parse(userId) }, select: { id: true, name: true, email: true, locale: true, googleSub: true } });
    if (!user) throw notFound();
    if (!user.googleSub) throw new AppError("Esa persona no tiene una cuenta de Google vinculada.");
    await db.$transaction([
      db.user.update({ where: { id: user.id }, data: { googleSub: null, googleRelinkBlocked: true } }),
      db.session.deleteMany({ where: { userId: user.id } }),
      // Un acceso con Google a medio completar (falta el segundo paso) tampoco debe poder terminarse.
      db.loginChallenge.deleteMany({ where: { userId: user.id, kind: { in: ["LOGIN", "SETUP"] } } }),
    ]);
    // Solo el acceso con Google: Drive, el calendario suscrito y los canales siguen como estaban (el diálogo lo dice).
    revokeUser(user.id);
    describeAction("Desvinculó la cuenta de Google de «{name}» (no se vuelve a enlazar sola)", { name: user.name });
    if (emailEnabled()) sendMailInBackground("aviso de Google desvinculado", () => sendGoogleUnlinkedMail(user));
    revalidatePath("/admin/users");
  });
}

/** Quita el bloqueo de re-enlazado de Google: el próximo acceso con Google por email vuelve a vincular la cuenta. */
export async function allowGoogleRelink(userId: string) {
  return runAction({ name: "users.allowGoogleRelink", args: [userId] }, async () => {
    await requireAdmin();
    const user = await db.user.findUnique({ where: { id: v.id.parse(userId) }, select: { id: true, name: true, googleRelinkBlocked: true } });
    if (!user) throw notFound();
    if (!user.googleRelinkBlocked) throw new AppError("Esa persona no tiene Google bloqueado.");
    await db.user.update({ where: { id: user.id }, data: { googleRelinkBlocked: false } });
    describeAction("Permitió de nuevo el acceso con Google a «{name}»", { name: user.name });
    revalidatePath("/admin/users");
  });
}

/**
 * Borra un usuario. Sus proyectos privados de los que es el único miembro pasan a ser proyectos de equipo, sin miembros
 * (los ven los administradores), salvo los que se pidan borrar en `deleteProjects` (con tareas, releases y adjuntos). En
 * los privados con más miembros simplemente deja de serlo. En los proyectos compartidos sus tareas y comentarios se
 * conservan sin autor. El borrado es el mismo que «Borrar mi cuenta» (eraseUser, user-delete.ts).
 */
export async function deleteUser(userId: string, deleteProjects: string[] = []) {
  return runAction({ name: "users.deleteUser", args: [userId, deleteProjects] }, async () => {
    const admin = await requireAdmin();
    const user = await db.user.findUnique({ where: { id: v.id.parse(userId) }, select: { id: true, name: true } });
    if (!user) throw notFound();
    if (user.id === admin.id) throw new AppError("No puedes borrarte a ti mismo.");
    const ids = z.array(v.id).max(1000).parse(deleteProjects);
    const { toTeam, deleted } = await eraseUser(user.id, { self: false, deleteProjects: ids, actor: { id: admin.id, name: admin.name } });
    // Los nombres de los proyectos privados no van al registro: los administradores no los veían.
    describeAction("Borró el usuario «{name}»{deleted}{toTeam}", {
      name: user.name,
      deleted: !deleted.length ? "" : deleted.length === 1 ? { k: " y su proyecto privado" } : { k: " y sus {n} proyectos privados", p: { n: deleted.length } },
      toTeam: !toTeam.length ? "" : toTeam.length === 1 ? { k: "; su proyecto privado pasa a ser de equipo" } : { k: "; sus {n} proyectos privados pasan a ser de equipo", p: { n: toTeam.length } },
    });
    revalidatePath("/", "layout");
  });
}
