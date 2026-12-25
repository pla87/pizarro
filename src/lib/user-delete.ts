import "server-only";
import { assignedLabel, encodeLabel } from "./undo-label";
import type { Prisma } from "@/generated/prisma/client";
import { ADMINS_LOCK_NAME } from "./advisory-locks";
import { db } from "./db";
import { retryDeadlock } from "./deadlock";
import { AppError, notFound } from "./errors";
import { revokeGoogleToken } from "./google";
import { logEvent } from "./log";
import { notifyProjectsToTeam } from "./notify";
import { pendingPurgeKey, purgeProject } from "./project-delete";
import { publishChange } from "./realtime";
import { revokeProject, revokeUser } from "./revoke";
import { shareRevokedExcerpt } from "./notification-text";
import { discardUserTransfers } from "./transfer-jobs";
import { discardUndo } from "./undo";
import { deletionBlockFor, deletionBlockMessage, type DeletionBlockInfo } from "./user-delete-core";
import { HAS_ENTERED } from "./user-entered";
import { getT } from "@/i18n/server";
import { sameText } from "./same-text";

// Borrado de una cuenta, el mismo para «Administración → Usuarios» y para «Mi perfil → Borrar mi cuenta».
//
// Lo que es de la persona cae con su fila (claves ajenas en cascada): sesiones, dispositivos recordados, códigos de
// recuperación, desafíos, enlaces pendientes, avisos que recibe y pendientes de enviar, seguimientos, plantillas,
// suscripción al calendario, Telegram y WhatsApp, conexión con Google, membresías y elecciones de proyectos.
// Lo que creó en proyectos compartidos se conserva sin autor (SetNull): tareas, comentarios, adjuntos, enlaces,
// documentos y releases; la pantalla lo muestra como «Usuario eliminado». El historial de las tareas guarda el nombre
// en texto (TaskEvent.userName): se vacía aquí y también se muestra como «Usuario eliminado».

/**
 * Proyectos privados en los que la persona es el único miembro activo: los demás, si los hay, están desactivados. Es la
 * misma cuenta que removeProjectMember (el último miembro activo no puede salir): al borrar la cuenta nadie activo
 * seguiría viéndolo, así que no puede quedarse privado.
 */
export const soloPrivateWhere = (userId: string): Prisma.ProjectWhereInput => ({
  isPrivate: true,
  members: { some: { userId }, none: { userId: { not: userId }, user: { active: true } } },
});

/**
 * Proyectos privados en los que la persona es el único miembro activo, por nombre. Al borrar la cuenta pasan a ser
 * proyectos de equipo (sin miembros: los ven los administradores) salvo que se pida borrarlos también (eraseUser).
 */
export async function soloPrivateProjects(userId: string): Promise<{ id: string; name: string }[]> {
  return db.project.findMany({ where: soloPrivateWhere(userId), orderBy: [{ name: "asc" }, { id: "asc" }], select: { id: true, name: true } });
}

/**
 * Lo mismo para todas las cuentas a la vez (Administración → Usuarios): de cada persona, los ids de los proyectos privados
 * en los que es el único miembro activo. Con un proyecto sin ningún miembro activo, cuenta para cada uno de sus miembros.
 */
export async function soloPrivateProjectIdsByUser(): Promise<Map<string, string[]>> {
  const privates = await db.project.findMany({ where: { isPrivate: true }, select: { id: true, members: { select: { userId: true, user: { select: { active: true } } } } } });
  const sole = new Map<string, string[]>();
  for (const p of privates) {
    const active = p.members.filter((m) => m.user.active);
    const candidates = active.length === 1 ? active : active.length === 0 ? p.members : [];
    for (const m of candidates) sole.set(m.userId, [...(sole.get(m.userId) ?? []), p.id]);
  }
  return sole;
}

/**
 * Sus proyectos privados, por nombre: los que puede exportar antes de borrar la cuenta (findManageableProject). Los de equipo
 * solo los exportan los administradores, y se quedan donde están.
 */
export async function exportablePrivateProjects(userId: string): Promise<{ id: string; name: string }[]> {
  return db.project.findMany({ where: { isPrivate: true, members: { some: { userId } } }, orderBy: [{ name: "asc" }, { id: "asc" }], select: { id: true, name: true } });
}

/**
 * ¿Se puede borrar esta cuenta? null si sí. Como administrador activo solo cuenta quien ya ha entrado alguna vez
 * (HAS_ENTERED, el criterio de «Invitación pendiente»): si los demás aún no han entrado, nadie podría administrar.
 */
export async function deletionBlock(userId: string, client: Prisma.TransactionClient | typeof db = db): Promise<DeletionBlockInfo | null> {
  const user = await client.user.findUnique({ where: { id: userId }, select: { role: true, active: true } });
  if (!user) throw notFound();
  // En fila: dentro de una transacción interactiva no se lanzan consultas a la vez (ver docs/handoff/GUARDAS.md, «Base de datos», aviso de pg).
  const users = await client.user.count({ where: { id: { not: userId } } });
  const others = { id: { not: userId }, role: "ADMIN" as const, active: true };
  const activeAdmins = await client.user.count({ where: { ...others, ...HAS_ENTERED } });
  // Sin ninguno que haya entrado, los que quedan (si quedan) tienen la invitación pendiente: con uno se le nombra.
  const pendingAdmins = user.role === "ADMIN" && user.active && activeAdmins === 0
    ? (await client.user.findMany({ where: others, orderBy: [{ name: "asc" }, { id: "asc" }], take: 2, select: { name: true } })).map((u) => u.name)
    : [];
  return deletionBlockFor(user, { users, activeAdmins, pendingAdmins });
}

/** El motivo, ya traducido, para un error. */
export async function deletionBlockError(block: DeletionBlockInfo): Promise<AppError> {
  const t = await getT();
  const { text, vars } = deletionBlockMessage(block);
  return new AppError(t(text, vars));
}

interface EraseResult {
  /** Proyectos privados de los que era el único miembro y que pasan a ser de equipo. */
  toTeam: { id: string; name: string }[];
  /** Los que se han borrado con la cuenta (pedidos en `deleteProjects`). */
  deleted: { id: string; name: string }[];
}

/**
 * Borra la cuenta. Bajo un candado común (pz:admins) se vuelve a comprobar que no es la última cuenta ni el último
 * administrador activo: dos administradores que se borran a la vez no dejan la instalación sin ninguno. Solo después de
 * esa comprobación, aún con el candado, se descartan su historial de deshacer y sus exportaciones (liberando los
 * ficheros que solo ellos retenían): si la baja no puede seguir, no se ha perdido nada.
 *
 * Proyectos privados de los que es el único miembro activo: en la misma transacción pasan a ser proyectos de equipo, sin
 * miembros (los ven los administradores, como un proyecto de equipo cuyo único miembro se ha ido; los miembros
 * desactivados que tuviera salen de él y sus tarjetas quedan sin asignar, como en removeProjectMember); queda anotado en el
 * registro de actividad. Los que vengan en `deleteProjects` (los que se le enseñaron a quien confirma) se borran después,
 * con todo lo que tienen, si siguen privados y sin miembros; si el borrado falla, quedan marcados y lo termina el
 * mantenimiento (purgePendingProjects): se pidió que desaparecieran, así que no pasan a ser de equipo ni los ve nadie. Los
 * privados con más miembros siguen privados, sin la persona. Los que pasan a ser de equipo se avisan a los demás
 * administradores activos (notifyProjectsToTeam). `self`: lo pide la propia persona (el mensaje va en primera
 * persona). `actor`: quién lo hace, para el registro.
 */
export async function eraseUser(userId: string, opts: { self: boolean; deleteProjects?: readonly string[]; actor?: { id: string; name: string } }): Promise<EraseResult> {
  const wanted = new Set(opts.deleteProjects ?? []);
  const google = await db.googleAccount.findUnique({ where: { userId }, select: { refreshTokenEnc: true } });
  const { solo, userName, reportsOff, scheduledOff, seenIn } = await retryDeadlock(() => db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${ADMINS_LOCK_NAME}))::text`;
    // Su fila, bloqueada desde ya: una importación o un «hacer privado» suyos a medias (la tienen cogida por la clave ajena)
    // terminan antes de mirar sus proyectos, y lo que empiece después falla. Si no, quedaba un privado sin nadie, invisible.
    await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${userId} FOR UPDATE`;
    const block = await deletionBlock(userId, tx);
    if (block) throw opts.self ? await deletionBlockError(block) : new AppError("Debe quedar al menos un administrador activo.");
    // Ya es seguro que se borra (nadie más puede borrar o degradar administradores mientras dure el candado): ahora
    // sí, sus entradas de deshacer y sus exportaciones, que caerían en cascada sin liberar sus ficheros.
    await discardUndo({ userId });
    await discardUserTransfers(userId);
    const user = await tx.user.findUniqueOrThrow({ where: { id: userId }, select: { name: true, email: true } });
    // Informes semanales que iban a su dirección (activados o no): se quitan. Sin la cuenta, esa dirección ya no es de nadie,
    // contaría como «externa» (reportRecipientAllowed la aceptaría si los programó un administrador) y seguiría a la vista
    // en los ajustes del proyecto. La baja que dio de otro informe tampoco conserva su dirección.
    const reportsOff = await tx.reportSchedule.findMany({ where: { enabled: true, recipient: sameText(user.email) }, select: { projectId: true } });
    // Los que programó para otra dirección tampoco saldrían (sin quien los configuró no se mandan): se apagan ya, para que en
    // Ajustes no figuren como activos hasta el día en que tocaba.
    const scheduledOff = await tx.reportSchedule.findMany({ where: { enabled: true, createdById: userId, NOT: { recipient: sameText(user.email) } }, select: { projectId: true } });
    await tx.reportSchedule.updateMany({ where: { projectId: { in: scheduledOff.map((r) => r.projectId) } }, data: { enabled: false } });
    // Dónde se le ve (miembro, responsable de tareas o de una columna): los tableros abiertos dejan de ofrecerle al terminar.
    const seenIn = await tx.project.findMany({ where: { OR: [{ members: { some: { userId } } }, { adminPicks: { some: { userId } } }, { tasks: { some: { assigneeId: userId, archivedAt: null } } }, { columns: { some: { assigneeId: userId } } }] }, select: { id: true } });
    await tx.reportSchedule.deleteMany({ where: { recipient: sameText(user.email) } });
    await tx.reportSchedule.updateMany({ where: { unsubscribedEmail: sameText(user.email) }, data: { unsubscribedEmail: null, unsubscribedAt: null } });
    await tx.$executeRaw`UPDATE "ReportSchedule" SET "earlierUnsubscribed" = ARRAY(SELECT e FROM unnest("earlierUnsubscribed") e WHERE lower(e) <> lower(${user.email})) WHERE cardinality("earlierUnsubscribed") > 0`;
    // Sus privados, bloqueados en orden de id antes de mirar cuáles se quedan sin nadie (como lockProjectFor al cambiar los
    // miembros): se decide con quien queda de verdad.
    await tx.$queryRaw`SELECT p."id" FROM "Project" p JOIN "ProjectMember" m ON m."projectId" = p."id" WHERE m."userId" = ${userId} AND p."isPrivate" ORDER BY p."id" FOR NO KEY UPDATE OF p`;
    const solo = await tx.project.findMany({ where: soloPrivateWhere(userId), orderBy: [{ name: "asc" }, { id: "asc" }], select: { id: true, name: true } });
    // Los demás miembros de esos proyectos están desactivados: salen, como si se les quitara del proyecto (sus tarjetas
    // quedan sin asignar). Así el proyecto queda sin miembros, igual que cuando la persona era la única.
    for (const p of solo) {
      const rest = await tx.projectMember.findMany({ where: { projectId: p.id, userId: { not: userId } }, select: { userId: true } });
      if (!rest.length) continue;
      await tx.projectMember.deleteMany({ where: { projectId: p.id, userId: { not: userId } } });
      await tx.task.updateMany({ where: { projectId: p.id, assigneeId: { in: rest.map((m) => m.userId) } }, data: { assigneeId: null } });
    }
    const toTeam = solo.filter((p) => !wanted.has(p.id)).map((p) => p.id);
    if (toTeam.length) await tx.project.updateMany({ where: { id: { in: toTeam } }, data: { isPrivate: false, privateOwnerId: null } });
    // Los que se borran con la cuenta, marcados aquí mismo: aunque el borrado falle o el servidor se apague, se hará.
    const marked = solo.filter((p) => wanted.has(p.id)).map((p) => ({ key: pendingPurgeKey(p.id), value: "" }));
    if (marked.length) await tx.appState.createMany({ data: marked, skipDuplicates: true });
    await tx.taskEvent.updateMany({ where: { userId }, data: { userName: "" } });
    // Las líneas «Asignó la tarea a {name}» de otras personas tampoco conservan su nombre, se llamara como se llamara
    // entonces: llevan su id (assignedLabel). Y lo mismo en lo guardado para deshacer un borrado (o rehacer), donde volvería
    // con la tarea; ahí también va el nombre de sus propias líneas.
    const gone = encodeLabel({ k: "Asignó la tarea a {name}", p: { name: { k: "Usuario eliminado" } } });
    const person = encodeLabel(assignedLabel("", userId)).slice(0, -'"name":""}}'.length);
    await tx.taskEvent.updateMany({ where: { label: { startsWith: person } }, data: { label: gone } });
    // Dentro del JSON guardado, la etiqueta es a su vez un texto entre comillas: se cambia entera, hasta sus comillas de cierre.
    const REST = String.raw`([^"\\]|\\.)*"`;
    const swaps = [
      { find: JSON.stringify(person).slice(0, -1), to: JSON.stringify(gone) },
      { find: `"userId": ${JSON.stringify(userId)}, "userName": "`, to: `"userId": ${JSON.stringify(userId)}, "userName": ""` },
    ];
    for (const { find, to } of swaps) {
      const [pattern, by] = [find.replace(/[\\^$.|?*+()[\]{}]/g, "\\$&") + REST, to.replaceAll("\\", "\\\\")];
      await tx.$executeRaw`UPDATE "UndoEntry" SET "ops" = regexp_replace("ops"::text, ${pattern}, ${by}, 'g')::jsonb, "events" = regexp_replace("events"::text, ${pattern}, ${by}, 'g')::jsonb WHERE strpos("ops"::text, ${find}) > 0 OR strpos("events"::text, ${find}) > 0`;
    }
    // Las líneas de antes de llevar el id solo se reconocen por el nombre. Si otra cuenta se llama igual, se dejan: no se
    // sabe de cuál de las dos hablan.
    if (!(await tx.user.count({ where: { id: { not: userId }, name: user.name } }))) {
      const old = encodeLabel({ k: "Asignó la tarea a {name}", p: { name: user.name } });
      await tx.taskEvent.updateMany({ where: { label: old }, data: { label: gone } });
      const [from, to] = [JSON.stringify(old), JSON.stringify(gone)];
      await tx.$executeRaw`UPDATE "UndoEntry" SET "ops" = replace("ops"::text, ${from}, ${to})::jsonb, "events" = replace("events"::text, ${from}, ${to})::jsonb WHERE strpos("ops"::text, ${from}) > 0 OR strpos("events"::text, ${from}) > 0`;
      // Y lo mismo en los avisos de otras personas que la nombran en su texto (quién revocó un enlace, quién dejó el informe
      // semanal) y en los títulos de deshacer de una columna «Asignación a persona».
      await tx.notification.updateMany({ where: { type: "REPORT_UNSUBSCRIBED", excerpt: user.name.slice(0, 200) }, data: { excerpt: "" } });
      const revoker = shareRevokedExcerpt(user.name, "");
      await tx.$executeRaw`UPDATE "Notification" SET "excerpt" = substr("excerpt", ${revoker.length}::int) WHERE "type" = 'SHARE_REVOKED' AND starts_with("excerpt", ${revoker})`;
      const named = `"name":${JSON.stringify(user.name)}`;
      await tx.$executeRaw`UPDATE "UndoEntry" SET "label" = replace("label", ${named}, '"name":{"k":"Usuario eliminado"}') WHERE strpos("label", ${named}) > 0 AND "label" LIKE '%persona%'`;
    }
    // «Compartir fuera»: quien generó la web no tiene clave ajena; sin la cuenta, ni el id ni su nombre (como en el historial).
    await tx.columnShare.updateMany({ where: { generatedById: userId }, data: { generatedById: null } });
    await tx.columnShare.updateMany({ where: { revokedById: userId }, data: { revokedById: null } });
    await tx.user.delete({ where: { id: userId } });
    return { solo, userName: user.name, reportsOff, scheduledOff, seenIn };
    // Con muchos ficheros que liberar, el descarte del deshacer puede tardar más que los 5 s por defecto.
  }, { timeout: 120_000 }));
  revokeUser(userId);
  for (const r of reportsOff) {
    logEvent({
      level: "warn", category: "notify", action: "report.scheduleDisabled", label: { k: "Informe semanal desactivado: se ha borrado la cuenta de su destinatario, «{name}»", p: { name: userName } },
      userId: opts.actor?.id ?? null, userName: opts.actor?.name ?? null, projectId: r.projectId, details: { deletedUserId: userId },
    });
  }
  for (const r of scheduledOff) {
    logEvent({
      level: "warn", category: "notify", action: "report.scheduleDisabled", label: { k: "Informe semanal desactivado: se ha borrado la cuenta de quien lo programó, «{name}»", p: { name: userName } },
      userId: opts.actor?.id ?? null, userName: opts.actor?.name ?? null, projectId: r.projectId, details: { deletedUserId: userId },
    });
  }
  // Los tableros abiertos de otras personas: ya no sale como responsable ni se le puede asignar o mencionar.
  for (const p of seenIn) publishChange({ projectId: p.id, userId: null, action: "users.eraseUser", full: true });
  // Ya sin la cuenta: que Google retire también el permiso de Drive que había dado.
  if (google) await revokeGoogleToken(google.refreshTokenEnc);
  const result: EraseResult = { toTeam: solo.filter((p) => !wanted.has(p.id)), deleted: [] };
  for (const p of solo.filter((x) => wanted.has(x.id))) {
    try {
      // Solo si sigue privado y sin miembros (nadie se ha unido entretanto).
      if (await db.project.count({ where: { id: p.id, isPrivate: true, members: { none: {} } } })) {
        await purgeProject(p.id);
        result.deleted.push(p);
      }
      await db.appState.deleteMany({ where: { key: pendingPurgeKey(p.id) } });
    } catch (err) {
      // La cuenta ya no existe: el fallo se registra en vez de devolver un error que diría que no se ha borrado. El proyecto
      // sigue privado y marcado: el mantenimiento lo vuelve a intentar cada hora.
      console.error("[users] no se pudo borrar un proyecto privado de la cuenta borrada", err);
      logEvent({ level: "error", category: "system", action: "users.privateProjectPurgeFailed", label: { k: "No se pudo borrar un proyecto privado de una cuenta borrada" }, projectId: p.id, details: { error: err instanceof Error ? err.message : String(err) } });
    }
  }
  for (const p of result.toTeam) {
    // Han cambiado quién lo ve (ahora, los administradores): fuera las cachés de acceso.
    revokeProject(p.id);
    logEvent({
      category: "action", action: "users.privateProjectToTeam",
      label: { k: "El proyecto privado «{project}» pasa a ser de equipo al borrarse la cuenta de «{name}», su único miembro activo: ahora lo ven los administradores", p: { project: p.name, name: userName } },
      userId: opts.actor?.id ?? null, userName: opts.actor?.name ?? null, projectId: p.id, details: { deletedUserId: userId },
    });
  }
  // Aviso en la campana (y por email o mensajería, si lo quieren) a los demás administradores activos, uno por proyecto.
  // Los borrados con la casilla no avisan. La cuenta ya está borrada: un fallo aquí solo se registra.
  if (result.toTeam.length) {
    await notifyProjectsToTeam(result.toTeam, userName, opts.self ? null : opts.actor?.id ?? null).catch((err) => {
      console.error("[users] no se pudo avisar a los administradores", err);
      logEvent({ level: "error", category: "notify", action: "notify.projectToTeamFailed", label: { k: "No se pudo avisar a los administradores de los proyectos que pasan a ser de equipo" }, details: { error: err instanceof Error ? err.message : String(err), projects: result.toTeam.map((p) => p.id) } });
    });
  }
  return result;
}
