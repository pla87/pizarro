"use server";

import { rateLimit, rateLimitReached, rateLimitRetryAfterSec, releaseRateLimit } from "@/lib/rate-limit";
import { addMemberToProject } from "@/lib/project-member-add";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { actionContext, describeAction, noteProject, skipPublish } from "@/lib/action-context";
import { db } from "@/lib/db";
import { runAction } from "@/lib/action";
import { assertProjectAccess, findManageableProject, lockProjectFor, visibleProjectsWhere } from "@/lib/access";
import { lockTasksAssigned } from "@/lib/task-positions";
import { defaultColumns, PALETTE } from "@/lib/constants";
import { getLocale, getT } from "@/i18n/server";
import { AppError, forbidden, notFound } from "@/lib/errors";
import { POSITION_STEP } from "@/lib/positions";
import { localizeTemplate } from "@/lib/builtin-templates-en";
import { CUSTOM_TEMPLATE_KEY } from "@/lib/builtin-templates";
import { createExampleContent } from "@/lib/project-example-apply";
import { resolveExamples } from "@/lib/project-examples";
import { listStartTemplates } from "@/lib/template-store";
import { buildTemplateApplication, parseStoredTemplate, type TemplateData } from "@/lib/project-templates";
import { setColumnsByName } from "@/lib/template-apply";
import { requireUser } from "@/lib/session";
import { flushLogs } from "@/lib/log";
import { normalizeTaskFields, TASK_FIELDS } from "@/lib/task-fields";
import { purgeProject } from "@/lib/project-delete";
import { personDuties } from "@/lib/person-duties";
import { mergeToggles, onlySent } from "@/lib/changed-fields";
import { assertFieldsSeen } from "@/lib/edit-conflict";
import { inTurn } from "@/lib/in-turn";
import { sameName } from "@/lib/name-spaces";
import { textHash } from "@/lib/text-version";
import * as v from "@/lib/validation";
import { dateToIso, isoToDate } from "@/lib/dates";
import type { LabelOption } from "@/lib/types";
import { revokeProject } from "@/lib/revoke";
import { GOOGLE_SHARE_MODES, isDomainMode } from "@/lib/google-share";
import { googleWorkspaceDomain } from "@/lib/google-config";
import { assertDeliverableCapacity, assertDeliverableCreateRate, assertLabelCapacity, assertLabelCreateRate, assertLabelNameFree, lockProject } from "@/lib/caps";

/** Crea columnas, tipos propios, tipos generales ocultos y etiquetas de una plantilla en el proyecto (dentro de la transacción). */
async function applyTemplate(tx: Prisma.TransactionClient, projectId: string, template: TemplateData, locale: "es" | "en") {
  const general = await tx.taskKind.findMany({ where: { projectId: null }, orderBy: { position: "asc" }, select: { id: true, name: true } });
  const app = buildTemplateApplication(template, general, locale);
  const columns = await tx.column.createManyAndReturn({ data: app.columns.map(({ defaultKind: _k, routineTarget: _r, ...c }) => ({ ...c, projectId })), select: { id: true, position: true } });
  if (app.kinds.length) await tx.taskKind.createMany({ data: app.kinds.map((k) => ({ ...k, projectId })) });
  if (app.hiddenKindIds.length) await tx.projectHiddenKind.createMany({ data: app.hiddenKindIds.map((kindId) => ({ projectId, kindId })) });
  // «Tipo por defecto» y destino de las rutinas de cada columna, por su nombre, ya con todo creado y los generales ocultos.
  const byPosition = new Map(columns.map((c) => [c.position, c.id]));
  await setColumnsByName(tx, projectId, app.columns.flatMap((c) => (byPosition.has(c.position) ? [{ columnId: byPosition.get(c.position)!, ...c }] : [])), locale);
  if (app.labels.length) await tx.label.createMany({ data: app.labels.map((l) => ({ ...l, projectId })) });
  if (app.releaseTemplates.length) await tx.projectReleaseTemplate.createMany({ data: app.releaseTemplates.map((r) => ({ ...r, projectId })) });
  if (app.taskFields.length) await tx.project.update({ where: { id: projectId }, data: { taskFields: app.taskFields } });
}

/**
 * Plantillas para «Nuevo proyecto» → «Empezar con» (cualquier persona con sesión), en su idioma: las de serie de la
 * instalación (con o sin tarjetas de ejemplo) y las propias.
 */
export async function listProjectStarts() {
  return runAction({ name: "projects.listProjectStarts" }, async () => {
    await requireUser();
    return listStartTemplates(db, await getLocale());
  });
}

const PROJECTS_PER_HOUR = 10;

/**
 * Crea un proyecto. Con `templateId` parte de una plantilla, de serie o propia (en un proyecto privado, si no es
 * administrador). Con `withExamples` y una plantilla de serie, añade unas pocas tarjetas de muestra con la etiqueta
 * «Ejemplo». Sin plantilla, las columnas por defecto.
 */
export async function createProject(name: string, options?: { templateId?: string | null; isPrivate?: boolean; withExamples?: boolean }, requestKey?: string) {
  return runAction({ name: "projects.createProject", args: [name, options], once: requestKey }, async () => {
    const user = await requireUser();
    // Quien no es administrador solo puede crear proyectos privados.
    if (user.role !== "ADMIN" && !options?.isPrivate) throw forbidden();
    const rateKey = `project-create:${user.id}`;
    const tooMany = async () => {
      const t = await getT();
      return new AppError(t("Ya has creado {n} proyectos en la última hora. Vuelve a intentarlo dentro de {min} min.", { n: PROJECTS_PER_HOUR, min: Math.max(1, Math.ceil(rateLimitRetryAfterSec(rateKey) / 60)) }));
    };
    if (rateLimitReached(rateKey, PROJECTS_PER_HOUR)) throw await tooMany();
    const capped = user.role !== "ADMIN";
    const assertPrivateSlot = async (client: Prisma.TransactionClient | typeof db) => {
      if (capped && (await client.project.count({ where: { privateOwnerId: user.id } })) >= 100) throw new AppError("Has llegado al máximo de proyectos privados.");
    };
    await assertPrivateSlot(db);
    const projectName = v.name.parse(name);
    // Sin plantilla, las columnas por defecto salen en el idioma de quien crea el proyecto.
    const locale = await getLocale();
    const templateRow = options?.templateId
      ? await db.projectTemplate.findUnique({ where: { id: v.id.parse(options.templateId) } })
      : null;
    if (options?.templateId && !templateRow) throw new AppError("La plantilla ya no existe.");
    // Una plantilla de serie sin modificar se aplica en inglés a quien usa la interfaz en inglés.
    const stored = templateRow ? localizeTemplate(parseStoredTemplate(templateRow), templateRow.builtinKey, locale) : null;
    // Las tarjetas de ejemplo (de una plantilla de serie) añaden su etiqueta «Ejemplo» a la plantilla.
    const examples = options?.withExamples && stored && templateRow?.builtinKey ? resolveExamples(templateRow.builtinKey, stored, locale) : null;
    const template = examples ? examples.template : stored;
    const last = await db.project.findFirst({ orderBy: { position: "desc" }, select: { position: true } });
    // Se cuenta aquí, con todo comprobado, y se devuelve si no llega a crearse: solo gastan los proyectos creados.
    if (!rateLimit(rateKey, PROJECTS_PER_HOUR, 60 * 60_000)) throw await tooMany();
    const project = await db.$transaction(async (tx) => {
      // El recuento se repite con un candado por persona: dos altas a la vez no pasan del máximo de privados.
      if (capped) {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`pz:private-projects:${user.id}`}))::text`;
        await assertPrivateSlot(tx);
      }
      const created = await tx.project.create({
        data: {
          name: projectName,
          // La descripción de la plantilla (en su idioma): sin ella, el proyecto nuevo quedaba sin ninguna.
          ...(template?.description.trim() ? { description: template.description.trim() } : {}),
          // De qué plantilla sale: ordena los roles del menú de la columna (suggestedColumnRoles).
          ...(templateRow ? { templateKey: templateRow.builtinKey ?? CUSTOM_TEMPLATE_KEY } : {}),
          position: (last?.position ?? 0) + POSITION_STEP,
          isPrivate: !!options?.isPrivate,
          privateOwnerId: options?.isPrivate ? user.id : null,
          // Quien lo crea es su primer miembro (privado o de equipo; decisión del propietario, ronda 71). En uno de equipo,
          // el admin que lo crea además lo marca como proyecto en el que trabaja.
          members: { create: { userId: user.id } },
          ...(options?.isPrivate ? {} : { adminPicks: { create: { userId: user.id } } }),
          ...(template ? {} : { columns: { create: defaultColumns(locale).map((c, i) => ({ ...c, position: (i + 1) * POSITION_STEP })) } }),
        },
        select: { id: true },
      });
      if (template) await applyTemplate(tx, created.id, template, locale);
      if (examples) await createExampleContent(tx, created.id, examples, user.id);
      return created;
    }).catch((err: unknown) => {
      releaseRateLimit(rateKey);
      throw err;
    });
    // Plantilla traducible (los logs en inglés): una por combinación, para que cada idioma ordene la frase a su manera.
    const priv = !!options?.isPrivate;
    if (!template) describeAction(priv ? "Creó el proyecto privado «{name}»" : "Creó el proyecto «{name}»", { name: projectName });
    else {
      const k = examples
        ? priv ? "Creó el proyecto privado «{name}» con la plantilla «{template}» y tarjetas de ejemplo" : "Creó el proyecto «{name}» con la plantilla «{template}» y tarjetas de ejemplo"
        : priv ? "Creó el proyecto privado «{name}» con la plantilla «{template}»" : "Creó el proyecto «{name}» con la plantilla «{template}»";
      describeAction(k, { name: projectName, template: templateRow!.name });
    }
    noteProject(project.id);
    revalidatePath("/", "layout");
    return project;
  });
}

const PROJECT_TEXTS = ["name", "description"] as const;
type ProjectTexts = Partial<Record<(typeof PROJECT_TEXTS)[number], string>>;

/**
 * Solo se guardan los campos que vienen: los que no se han tocado se quedan como estén. `since`: huellas (`textHash`) de los
 * valores sobre los que se escribió. Si otra persona ha cambiado entretanto uno de los que vienen, no se guarda nada y
 * `conflict` trae lo que hay ahora; sin huella, no se compara.
 */
export async function updateProject(projectId: string, input: ProjectTexts, since?: ProjectTexts) {
  return runAction({ name: "projects.updateProject", args: [projectId, input] }, async (): Promise<{ conflict: ProjectTexts | null }> => {
    const user = await requireUser();
    const data = z.object({ name: v.name, description: z.string().max(2000) }).partial().parse(input);
    const seen = z.object({ name: z.string().max(16), description: z.string().max(16) }).partial().parse(since ?? {});
    const { id } = await findManageableProject(user, projectId);
    const { before, after, clash } = await db.$transaction(async (tx) => {
      // Con el proyecto bloqueado: de dos guardados a la vez del mismo campo, el segundo ya ve lo que puso el primero.
      await lockProjectFor(tx, user, id, { manage: true });
      const select = { name: true, description: true } as const;
      const before = await tx.project.findUniqueOrThrow({ where: { id }, select });
      const clash = PROJECT_TEXTS.filter((f) => data[f] !== undefined && data[f] !== before[f] && seen[f] !== undefined && seen[f] !== textHash(before[f]));
      return { before, clash, after: clash.length ? null : await tx.project.update({ where: { id }, data, select }) };
    });
    if (!after) {
      describeAction("No guardó los cambios del proyecto «{name}»: otra persona había cambiado lo mismo", { name: before.name });
      skipPublish();
      return { conflict: Object.fromEntries(clash.map((f) => [f, before[f]])) };
    }
    const { name, description } = after;
    const p = { from: before.name, name };
    if (name !== before.name && description !== before.description) describeAction("Cambió el nombre del proyecto «{from}» a «{name}» y su descripción", p);
    else if (name !== before.name) describeAction("Cambió el nombre del proyecto «{from}» a «{name}»", p);
    else if (description !== before.description) describeAction("Cambió la descripción del proyecto «{name}»", { name });
    revalidatePath("/", "layout");
    return { conflict: null };
  });
}

/**
 * Campos opcionales de las tareas que usa el proyecto (coste, horas, prioridad, cliente, fecha de inicio, enlace
 * externo). Desactivar uno solo lo oculta: los datos se conservan. El coste no se puede desactivar mientras el
 * proyecto tenga una columna con el rol «Presupuesto». `seen`: los que se veían activados al marcar; solo se aplica lo
 * que ha cambiado respecto a ellos, para no deshacer lo que otra persona ha activado o desactivado entretanto.
 */
export async function setTaskFields(projectId: string, fields: string[], seen?: string[]) {
  return runAction({ name: "projects.setTaskFields", args: [projectId, fields] }, async () => {
    const user = await requireUser();
    const list = z.array(z.enum(TASK_FIELDS)).max(TASK_FIELDS.length);
    const asked = list.parse(fields);
    const before = list.optional().parse(seen);
    const project = await findManageableProject(user, projectId);
    await db.$transaction(async (tx) => {
      // Con el proyecto bloqueado: darle a una columna el rol «Presupuesto» (que activa el coste) espera, y al revés.
      await lockProject(tx, project.id);
      const { taskFields } = await tx.project.findUniqueOrThrow({ where: { id: project.id }, select: { taskFields: true } });
      const wanted = normalizeTaskFields(before ? mergeToggles(taskFields, asked, before) : asked);
      if (!wanted.includes("cost") && (await tx.column.count({ where: { projectId: project.id, role: "BUDGET" } }))) {
        throw new AppError("El coste no se puede desactivar mientras el proyecto tenga una columna de presupuesto.");
      }
      await tx.project.update({ where: { id: project.id }, data: { taskFields: wanted } });
    });
    describeAction("Cambió los campos opcionales de las tareas");
    revalidatePath(`/p/${project.id}`, "layout");
  });
}

/**
 * Topes (MB) de adjuntos del proyecto, guardados juntos: el de un archivo, lo que pueden sumar los adjuntos de
 * una tarea y el tamaño de cada paquete ZIP de una release. Solo deben cumplir archivo ≤ tarea y archivo ≤ ZIP: el total
 * de una tarea puede superar el paquete porque el reparto en ZIP es por archivo (los de una tarea pueden ir en paquetes distintos).
 */
export async function setAttachmentLimits(projectId: string, fileMb: number | null, taskMb: number | null, zipMb: number | null) {
  return runAction({ name: "projects.setAttachmentLimits", args: [projectId, fileMb, taskMb, zipMb] }, async () => {
    const user = await requireUser();
    // `null`: no se ha tocado y se queda el que haya, aunque lo acabe de cambiar otra persona. Se comprueban como quedan los tres.
    const asked = { file: v.fileMaxMb.nullable().parse(fileMb), task: v.attachLimitMb.nullable().parse(taskMb), zip: v.attachLimitMb.nullable().parse(zipMb) };
    await findManageableProject(user, projectId);
    const { file, task, zip } = await db.$transaction(async (tx) => {
      await lockProject(tx, projectId);
      const now = await tx.project.findUniqueOrThrow({ where: { id: projectId }, select: { fileMaxMb: true, taskAttachMaxMb: true, releaseZipMaxMb: true } });
      const next = { file: asked.file ?? now.fileMaxMb, task: asked.task ?? now.taskAttachMaxMb, zip: asked.zip ?? now.releaseZipMaxMb };
      if (next.task < next.file) throw new AppError("El máximo de adjuntos de una tarea no puede ser menor que el de un archivo.");
      if (next.zip < next.file) throw new AppError("El paquete ZIP de una release no puede ser menor que el tamaño máximo de un adjunto.");
      await tx.project.update({ where: { id: projectId }, data: { fileMaxMb: next.file, taskAttachMaxMb: next.task, releaseZipMaxMb: next.zip } });
      return next;
    });
    describeAction("Cambió el máximo por archivo a {file} MB, el de adjuntos por tarea a {task} MB y el de cada ZIP de release a {zip} MB", { file, task, zip });
    revalidatePath(`/p/${projectId}/settings`);
  });
}

/**
 * Con quién se comparten los Docs/Sheets/Slides que se crean desde las tareas del proyecto. Los modos de dominio solo
 * existen en proyectos de equipo y con GOOGLE_WORKSPACE_DOMAIN configurado (se comprueba aquí, no solo en la pantalla).
 */
export async function setGoogleShareMode(projectId: string, mode: string) {
  return runAction({ name: "projects.setGoogleShareMode", args: [projectId, mode] }, async () => {
    const user = await requireUser();
    const parsed = z.enum(GOOGLE_SHARE_MODES).parse(mode);
    const project = await findManageableProject(user, projectId);
    if (isDomainMode(parsed)) {
      if (project.isPrivate) throw new AppError("Un proyecto privado no se puede compartir con todo el dominio.");
      if (!googleWorkspaceDomain()) throw new AppError("Compartir con el dominio requiere configurar el dominio de Workspace (Administración → Integraciones → Acceso con Google, o GOOGLE_WORKSPACE_DOMAIN en el servidor).");
    }
    await db.project.update({ where: { id: project.id }, data: { googleShareMode: parsed } });
    describeAction("Cambió cómo se comparten los documentos de Google");
    revalidatePath(`/p/${project.id}/settings`);
  });
}

/**
 * TEAM: lo ven los usuarios asignados (ProjectMember) y todos los administradores.
 * PRIVATE: solo sus miembros (quien lo marca como privado es el primero; ni el resto de administradores).
 * Al pasar a privado los usuarios asignados (ProjectMember) se CONSERVAN como miembros y quien lo marca pasa a serlo;
 * pierden el acceso los administradores que lo veían solo por haberlo elegido en su perfil (se quitan sus elecciones)
 * y se desasignan únicamente las tarjetas de esas personas; al pasar a equipo se conservan los miembros como asignados (los
 * administradores, además, con el proyecto elegido en «Proyectos en los que trabajo»).
 * Si ya estaba en ese modo, no cambia nada (los usuarios se gestionan con addProjectMember/removeProjectMember).
 */
export async function setProjectVisibility(projectId: string, mode: "TEAM" | "PRIVATE") {
  return runAction({ name: "projects.setProjectVisibility", args: [projectId, mode] }, async () => {
    const user = await requireUser();
    if (user.role !== "ADMIN") throw forbidden();
    const id = v.id.parse(projectId);
    const visibility = z.enum(["TEAM", "PRIVATE"]).parse(mode);
    const current = await findManageableProject(user, id);
    if ((visibility === "PRIVATE") === current.isPrivate) {
      describeAction(visibility === "TEAM" ? "La visibilidad del proyecto ya era de equipo" : "La visibilidad del proyecto ya era privada");
      return;
    }
    if (visibility === "PRIVATE") {
      await db.$transaction(async (tx) => {
        // Sigue siendo de equipo y visible para quien lo pide: dos administradores a la vez no se pisan.
        if ((await lockProjectFor(tx, user, id, { manage: true })).isPrivate) throw new AppError("Los datos han cambiado mientras tanto. Recarga e inténtalo de nuevo.");
        await lockTasksAssigned(tx, { projectId: id, notMembersNor: user.id });
        // Los administradores que dejan de verlo, bloqueados: quien les asigna una tarjeta a la vez espera y comprueba el acceso con lo que queda (lockAssignable).
        await tx.$queryRaw`SELECT u."id" FROM "User" u WHERE u."role" = 'ADMIN' AND NOT EXISTS (SELECT 1 FROM "ProjectMember" m WHERE m."projectId" = ${id} AND m."userId" = u."id") ORDER BY u."id" FOR NO KEY UPDATE`;
        await tx.project.update({ where: { id }, data: { isPrivate: true, privateOwnerId: user.id } });
        // Los miembros siguen; quien lo marca como privado entra si no lo era.
        await tx.projectMember.createMany({ data: [{ projectId: id, userId: user.id }], skipDuplicates: true });
        await tx.adminProjectPick.deleteMany({ where: { projectId: id } });
        // Las tarjetas asignadas a quien ya no tiene acceso (p. ej. un admin que solo lo veía por su elección) quedan sin asignar.
        const members = await tx.projectMember.findMany({ where: { projectId: id }, select: { userId: true } });
        await tx.task.updateMany({ where: { projectId: id, assigneeId: { not: null, notIn: members.map((m) => m.userId) } }, data: { assigneeId: null } });
      });
    } else {
      // Lo que se hizo mientras era privado y aún no se ha escrito en Logs queda marcado como tal.
      await flushLogs();
      await db.$transaction(async (tx) => {
        await lockProjectFor(tx, user, id, { manage: true });
        // Los miembros siguen asignados; los administradores, además, con el proyecto elegido.
        const admins = await tx.projectMember.findMany({ where: { projectId: id, user: { role: "ADMIN" } }, select: { userId: true } });
        await tx.project.update({ where: { id }, data: { isPrivate: false, privateOwnerId: null } });
        await tx.adminProjectPick.createMany({ data: admins.map((a) => ({ projectId: id, userId: a.userId })), skipDuplicates: true });
      });
    }
    revokeProject(id);
    describeAction(visibility === "TEAM" ? "Cambió la visibilidad del proyecto a equipo" : "Cambió la visibilidad del proyecto a privada");
    revalidatePath("/", "layout");
  });
}

export async function deleteProject(projectId: string, confirmName: string) {
  return runAction({ name: "projects.deleteProject", args: [projectId] }, async () => {
    const user = await requireUser();
    const project = await findManageableProject(user, projectId);
    // Se compara sin las diferencias de espacios: un nombre guardado con dos seguidos (o uno duro) se ve con uno.
    if (typeof confirmName !== "string" || !sameName(project.name, confirmName)) throw new AppError("El nombre no coincide.");
    await purgeProject(projectId);
    describeAction("Borró el proyecto «{name}»", { name: project.name });
    revalidatePath("/", "layout");
  });
}

// --- Usuarios asignados al proyecto -----------------------------------------------

/**
 * Asigna a un usuario activo al proyecto. En uno privado, cualquier miembro puede hacerlo; en uno de equipo, los
 * administradores. Un administrador asignado a uno de equipo queda además con el proyecto elegido (AdminProjectPick),
 * para que le salga en sus selectores. Si la persona no estaba ya en el proyecto (y no es quien la añade), recibe un email
 * con el enlace al tablero, salvo que haya desactivado los emails de administración o los avisos por email (los mismos que el
 * aviso «el proyecto pasa a ser de equipo», ver emailWanted en notify.ts). Devuelve ese enlace para
 * pasárselo por otro canal (botón «Copiar enlace»).
 */
export async function addProjectMember(projectId: string, userId: string) {
  return runAction({ name: "projects.addProjectMember", args: [projectId, userId] }, async () => {
    const user = await requireUser();
    const project = await findManageableProject(user, projectId);
    const res = await addMemberToProject(user, project, userId);
    revalidatePath("/", "layout");
    return res;
  });
}

/**
 * Lo que deja de funcionar si a esta persona se la desactiva o borra (sin `projectId`, solo administradores, o ella misma)
 * o se la quita de un proyecto. Solo informa.
 */
export async function getPersonDuties(userId: string, projectId?: string) {
  return runAction({ name: "projects.getPersonDuties", args: [userId, projectId] }, async () => {
    const user = await requireUser();
    const targetId = v.id.parse(userId);
    if (projectId === undefined) {
      if (user.role !== "ADMIN" && targetId !== user.id) throw forbidden();
      return personDuties(user, targetId);
    }
    const project = await findManageableProject(user, projectId);
    // Un administrador que sale de un proyecto de equipo lo sigue viendo: no deja de funcionar nada (removeProjectMember).
    if (!project.isPrivate && (await db.user.count({ where: { id: targetId, role: "ADMIN" } }))) return { columns: [], reports: [], scheduled: [], hidden: false };
    return personDuties(user, targetId, project.id);
  });
}

/**
 * Quita la asignación de un usuario al proyecto (o sale uno mismo, en privados). Un proyecto privado debe conservar
 * algún miembro activo: el último no puede salir, tiene que borrar el proyecto. Las tarjetas que tuviera
 * asignadas quedan sin asignar y se cortan sus conexiones en vivo al proyecto.
 */
export async function removeProjectMember(projectId: string, userId: string) {
  return runAction({ name: "projects.removeProjectMember", args: [projectId, userId] }, async () => {
    const user = await requireUser();
    const found = await findManageableProject(user, projectId);
    const targetId = v.id.parse(userId);
    const member = await db.projectMember.findUnique({
      where: { projectId_userId: { projectId: found.id, userId: targetId } },
      select: { user: { select: { name: true } } },
    });
    if (!member) throw notFound();
    const { project, keepsAccess } = await db.$transaction(async (tx) => {
      // Bloquea el proyecto y lo vuelve a leer: dos cambios a la vez no pueden dejar un privado sin nadie.
      const project = await lockProjectFor(tx, user, found.id, { manage: true });
      await lockTasksAssigned(tx, { projectId: found.id, userId: targetId });
      // Un administrador que deja de estar asignado a uno de equipo sigue viéndolo (y conserva su elección y sus tarjetas).
      const keepsAccess = !project.isPrivate && !!(await tx.user.count({ where: { id: targetId, role: "ADMIN" } }));
      if (project.isPrivate) {
        const others = await tx.projectMember.count({ where: { projectId: project.id, userId: { not: targetId }, user: { active: true } } });
        if (others === 0) throw new AppError("Eres el último miembro: no puedes salir del proyecto, bórralo si ya no lo necesitas.");
      }
      const { count } = await tx.projectMember.deleteMany({ where: { projectId: project.id, userId: targetId } });
      if (!count) throw notFound();
      if (!keepsAccess) await tx.task.updateMany({ where: { projectId: project.id, assigneeId: targetId }, data: { assigneeId: null } });
      return { project, keepsAccess };
    });
    // Quien sale deja de ver el tablero en vivo al momento (los demás se reconectan solos).
    if (!keepsAccess) revokeProject(project.id);
    describeAction(
      targetId === user.id
        ? project.isPrivate ? "Salió del proyecto privado «{project}»" : "Salió del proyecto «{project}»"
        : project.isPrivate ? "Quitó a «{name}» del proyecto privado «{project}»" : "Quitó a «{name}» del proyecto «{project}»",
      { project: project.name, name: member.user.name },
    );
    revalidatePath("/", "layout");
  });
}

/**
 * Proyectos de equipo en los que trabaja el administrador (salen en sus menús y selectores). Los privados de los
 * que es miembro aparecen siempre. Solo administradores; ids que no sean proyectos de equipo se ignoran. `seen`: los que
 * se veían elegidos al marcar; solo se aplica lo que ha cambiado (otra ventana u otro administrador pudo elegir otros).
 */
export async function setMyProjectPicks(projectIds: string[], seen?: string[]) {
  return runAction({ name: "projects.setMyProjectPicks", args: [projectIds] }, async () => {
    const user = await requireUser();
    if (user.role !== "ADMIN") throw forbidden();
    const list = z.array(v.id).max(500);
    const asked = list.parse(projectIds);
    const before = list.optional().parse(seen);
    // De una en una por persona: con doble clic, las dos borraban y volvían a crear las mismas filas y la segunda fallaba.
    const valid = await inTurn(`picks:${user.id}`, async () => {
      const now = before ? (await db.adminProjectPick.findMany({ where: { userId: user.id }, select: { projectId: true } })).map((p) => p.projectId) : [];
      const ids = [...new Set(before ? mergeToggles(now, asked, before) : asked)];
      const rows = await db.project.findMany({ where: { id: { in: ids }, isPrivate: false }, select: { id: true } });
      await db.$transaction([
        db.adminProjectPick.deleteMany({ where: { userId: user.id, projectId: { notIn: rows.map((p) => p.id) } } }),
        db.adminProjectPick.createMany({ data: rows.map((p) => ({ projectId: p.id, userId: user.id })), skipDuplicates: true }),
      ]);
      return rows;
    });
    describeAction("Eligió {n} proyecto(s) en los que trabaja", { n: valid.length });
    revalidatePath("/", "layout");
  });
}

/**
 * Añade o quita un proyecto de equipo a los proyectos de trabajo de un administrador. Solo administradores:
 * cada uno puede tocar los suyos y los de otros administradores activos. Idempotente.
 */
export async function setAdminProjectPick(projectId: string, adminId: string, picked: boolean) {
  return runAction({ name: "projects.setAdminProjectPick", args: [projectId, adminId, picked] }, async () => {
    const user = await requireUser();
    if (user.role !== "ADMIN") throw forbidden();
    const id = v.id.parse(projectId);
    const targetId = v.id.parse(adminId);
    const want = z.boolean().parse(picked);
    const project = await db.project.findFirst({ where: { id, isPrivate: false }, select: { id: true, name: true } });
    if (!project) throw notFound();
    const target = await db.user.findFirst({ where: { id: targetId, active: true, role: "ADMIN" }, select: { id: true, name: true } });
    if (!target) throw new AppError("Usuario no válido.");
    if (want) {
      await db.adminProjectPick.upsert({
        where: { projectId_userId: { projectId: project.id, userId: target.id } },
        create: { projectId: project.id, userId: target.id },
        update: {},
      });
    } else {
      await db.adminProjectPick.deleteMany({ where: { projectId: project.id, userId: target.id } });
    }
    describeAction(
      target.id === user.id
        ? want ? "Añadió «{project}» a los proyectos en los que trabaja (él mismo)" : "Quitó «{project}» de los proyectos en los que trabaja (él mismo)"
        : want ? "Añadió «{project}» a los proyectos en los que trabaja «{name}»" : "Quitó «{project}» de los proyectos en los que trabaja «{name}»",
      { project: project.name, name: target.name },
    );
    revalidatePath("/", "layout");
  });
}

// --- Etiquetas ---------------------------------------------------------------

const labelSchema = z.object({ name: v.name.max(40, "Máximo 40 caracteres."), color: z.enum(PALETTE) });

export async function createLabel(projectId: string, input: { name: string; color: string }, requestKey?: string) {
  return runAction({ name: "projects.createLabel", args: [projectId, input], once: requestKey }, async (): Promise<LabelOption> => {
    const user = await requireUser();
    await assertProjectAccess(user, v.id.parse(projectId));
    const data = labelSchema.parse(input);
    assertLabelCreateRate(user.id);
    await assertLabelNameFree(db, projectId, data.name);
    return db.$transaction(async (tx) => {
      await assertLabelCapacity(tx, projectId);
      // Otra vez con el proyecto bloqueado: dos altas a la vez con el mismo nombre.
      await assertLabelNameFree(tx, projectId, data.name);
      return tx.label.create({ data: { projectId, ...data }, select: { id: true, name: true, color: true } });
    }).then((created) => {
      describeAction("Creó la etiqueta «{name}»", { name: created.name });
      return created;
    });
  });
}

async function findLabel(labelId: string) {
  const user = await requireUser();
  const label = await db.label.findFirst({
    where: { id: v.id.parse(labelId), project: visibleProjectsWhere(user) },
    select: { id: true, projectId: true, name: true },
  });
  if (!label) throw notFound();
  noteProject(label.projectId);
  return label;
}

/**
 * Solo se guardan los campos que vienen; devuelve la etiqueta como ha quedado. `seen`: el nombre que tenía al abrirla; si otra
 * persona se lo ha cambiado entretanto, un nombre nuevo no pisa el suyo.
 */
export async function updateLabel(labelId: string, input: { name?: string; color?: string }, seen?: string) {
  return runAction({ name: "projects.updateLabel", args: [labelId, input] }, async (): Promise<LabelOption> => {
    const label = await findLabel(labelId);
    const data = onlySent(labelSchema.partial().parse(input), input);
    const saved = await db.$transaction(async (tx) => {
      await lockProject(tx, label.projectId);
      const now = await tx.label.findUnique({ where: { id: label.id }, select: { name: true } });
      if (!now) throw notFound();
      if (data.name !== undefined && seen !== undefined && now.name !== seen && now.name !== data.name) {
        throw new AppError((await getT())("Otra persona ha llamado «{name}» a esta etiqueta mientras la editabas. Recarga para verla.", { name: now.name }), 409);
      }
      // Con el nombre que ya tiene no se comprueba: dos que ya eran iguales salvo en mayúsculas se pueden recolorear.
      if (data.name !== undefined && data.name !== label.name) await assertLabelNameFree(tx, label.projectId, data.name, label.id);
      return tx.label.update({ where: { id: label.id }, data, select: { id: true, name: true, color: true } });
    });
    describeAction(data.name === undefined || label.name === data.name ? "Modificó la etiqueta «{name}»" : "Cambió el nombre de la etiqueta «{from}» a «{name}»", { from: label.name, name: saved.name });
    return saved;
  });
}

export async function deleteLabel(labelId: string) {
  return runAction({ name: "projects.deleteLabel", args: [labelId] }, async () => {
    const label = await findLabel(labelId);
    await db.label.delete({ where: { id: label.id } });
    describeAction("Borró la etiqueta «{name}»", { name: label.name });
  });
}

// --- Entregables ---------------------------------------------------------------

const deliverableSchema = z.object({
  name: v.name.max(120, "Máximo 120 caracteres."),
  description: z.string().max(2000).default(""),
  dueDate: v.dayIso.default(null),
});

export async function createDeliverable(projectId: string, input: z.input<typeof deliverableSchema>, requestKey?: string) {
  return runAction({ name: "projects.createDeliverable", args: [projectId, input], once: requestKey }, async () => {
    const user = await requireUser();
    await assertProjectAccess(user, v.id.parse(projectId));
    const data = deliverableSchema.parse(input);
    assertDeliverableCreateRate(user.id);
    const d = await db.$transaction(async (tx) => {
      await assertDeliverableCapacity(tx, projectId);
      const last = await tx.deliverable.findFirst({ where: { projectId }, orderBy: { position: "desc" }, select: { position: true } });
      return tx.deliverable.create({
        data: { projectId, name: data.name, description: data.description, dueDate: data.dueDate ? isoToDate(data.dueDate) : null, position: (last?.position ?? 0) + POSITION_STEP },
        select: { id: true, name: true, description: true, dueDate: true },
      });
    });
    describeAction("Creó el entregable «{name}»", { name: d.name });
    return { ...d, dueDate: dateToIso(d.dueDate) };
  });
}

async function findDeliverable(deliverableId: string) {
  const user = await requireUser();
  const d = await db.deliverable.findFirst({
    where: { id: v.id.parse(deliverableId), project: visibleProjectsWhere(user) },
    select: { id: true, projectId: true, name: true, dueDate: true },
  });
  if (!d) throw notFound();
  noteProject(d.projectId);
  return d;
}

/**
 * Solo se guardan los campos que vienen: los que no se han tocado se quedan como estén. Devuelve cómo queda. `seen`: cómo
 * estaban al abrir el formulario (seenFields; la fecha, "" si no tenía); si otra persona ha cambiado uno, se avisa.
 */
export async function updateDeliverable(deliverableId: string, input: Partial<z.input<typeof deliverableSchema>>, seen?: Record<string, string>) {
  return runAction({ name: "projects.updateDeliverable", args: [deliverableId, input] }, async () => {
    const d = await findDeliverable(deliverableId);
    const { dueDate, ...data } = onlySent(deliverableSchema.partial().parse(input), input);
    const select = { id: true, name: true, description: true, dueDate: true } as const;
    const row = await db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 FROM "Deliverable" WHERE "id" = ${d.id} FOR UPDATE`;
      const now = await tx.deliverable.findUnique({ where: { id: d.id }, select });
      assertFieldsSeen(seen, { ...data, ...(dueDate !== undefined ? { dueDate: dueDate ?? "" } : {}) }, { ...now, dueDate: dateToIso(now?.dueDate ?? null) ?? "" });
      return tx.deliverable.update({ where: { id: d.id }, data: { ...data, ...(dueDate !== undefined ? { dueDate: dueDate ? isoToDate(dueDate) : null } : {}) }, select });
    });
    describeAction("Modificó el entregable «{name}»", { name: row.name });
    return { ...row, dueDate: dateToIso(row.dueDate) };
  });
}

/**
 * Cambia solo la fecha objetivo de un entregable (arrastrarlo en el calendario); devuelve la anterior para poder deshacerlo.
 * `expected` (al deshacer): la fecha que se le puso; si ya tiene otra, alguien la cambió después y no se toca (`changed`).
 */
export async function moveDeliverable(deliverableId: string, dueDate: string | null, expected?: string) {
  return runAction({ name: "projects.moveDeliverable", args: [deliverableId, dueDate, expected] }, async (): Promise<{ from: string | null; changed?: true }> => {
    const d = await findDeliverable(deliverableId);
    // Sin fecha solo al deshacer: es como estaba si alguien se la quitó justo antes de moverlo.
    const day = dueDate === null ? null : v.dayIso.parse(dueDate);
    if (dueDate !== null && !day) throw new AppError("Fecha no válida.");
    const was = expected === undefined ? undefined : v.dayIso.parse(expected);
    const { count } = await db.deliverable.updateMany({ where: { id: d.id, ...(was ? { dueDate: isoToDate(was) } : {}) }, data: { dueDate: day ? isoToDate(day) : null } });
    if (!count) {
      const store = actionContext.getStore();
      if (store) store.noPublish = true;
      describeAction("Deshacer pendiente de confirmar: la fecha del entregable «{name}» cambió después", { name: d.name });
      return { from: dateToIso(d.dueDate), changed: true };
    }
    if (day) describeAction("Movió el entregable «{name}» al {day}", { name: d.name, day });
    else describeAction("Dejó sin fecha el entregable «{name}»", { name: d.name });
    return { from: dateToIso(d.dueDate) };
  });
}

/** Las tarjetas del entregable no se borran: quedan sin entregable. */
export async function deleteDeliverable(deliverableId: string) {
  return runAction({ name: "projects.deleteDeliverable", args: [deliverableId] }, async () => {
    const d = await findDeliverable(deliverableId);
    await db.deliverable.delete({ where: { id: d.id } });
    describeAction("Borró el entregable «{name}»", { name: d.name });
  });
}
