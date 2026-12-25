"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { assertProjectAccess, visibleProjectsWhere } from "@/lib/access";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { retryDeadlock } from "@/lib/deadlock";
import { runAction } from "@/lib/action";
import { describeAction } from "@/lib/action-context";
import { AppError, notFound } from "@/lib/errors";
import { MAX_DESCRIPTION } from "@/lib/constants";
import { POSITION_STEP } from "@/lib/positions";
import { requireAdmin, requireUser, type CurrentUser } from "@/lib/session";
import * as v from "@/lib/validation";
import { MAX_KIND_SUBTASKS, parseSubtaskLines } from "@/lib/kinds-special";
import { getT } from "@/i18n/server";
import { onlySent } from "@/lib/changed-fields";
import { assertFieldsSeen } from "@/lib/edit-conflict";
import { assertKindNamesSeen, lockKindScope } from "@/lib/kind-lock";
import { sameText } from "@/lib/same-text";

const kindSchema = z.object({
  name: v.name.max(40, "Máximo 40 caracteres."),
  color: v.hexColor,
  // Automatización opcional al elegir el tipo (vacío = ninguna).
  titleTemplate: z.string().trim().max(200, "Máximo 200 caracteres.").default(""),
  descriptionTemplate: z.string().trim().max(MAX_DESCRIPTION, "La descripción es demasiado larga.").default(""),
  // Subtareas que se añaden al crear una tarea de este tipo (sin vacías ni repetidas).
  subtaskTemplate: z
    .array(v.title.max(200, "Máximo 200 caracteres."))
    .max(MAX_KIND_SUBTASKS, "Máximo 50 subtareas.")
    .default([])
    .transform((list) => parseSubtaskLines(list.join("\n"))),
});
type KindInput = { name: string; color: string; titleTemplate?: string; descriptionTemplate?: string; subtaskTemplate?: string[] };
const MAX_KINDS = 30;

/**
 * Tipos de tarea. Los generales (projectId null) solo los gestionan los administradores;
 * los de un proyecto, cualquiera con acceso a ese proyecto. Cada tipo es una sección de la release.
 */
async function authorize(projectId: string | null): Promise<CurrentUser> {
  if (projectId === null) return requireAdmin();
  const user = await requireUser();
  await assertProjectAccess(user, projectId);
  return user;
}

/** Un tipo, con su ámbito, tras comprobar que se puede gestionar. */
async function loadKind(kindId: string) {
  await requireUser(); // antes de buscarlo: sin sesión, la respuesta es la misma exista o no
  const kind = await db.taskKind.findUnique({ where: { id: v.id.parse(kindId) }, select: { id: true, name: true, projectId: true } });
  if (!kind) throw notFound();
  return { ...kind, user: await authorize(kind.projectId) };
}

/**
 * Evita dos secciones con el mismo nombre en una release:
 * un tipo general no puede repetir el nombre de ningún otro tipo (general o de proyecto),
 * y uno de proyecto no puede repetir el de un general ni el de otro tipo de ese proyecto.
 *
 * Tipo general (Ronda 80): solo cuentan los tipos de los proyectos que ve quien lo crea o renombra. Un privado ajeno no
 * existe ni para un administrador, y rechazar el nombre le dejaba saber que en alguno había un tipo así. Devuelve esos
 * proyectos que no ve y ya tienen un tipo con ese nombre: allí el general queda oculto (`hideClashingGeneral`).
 */
async function assertUniqueName(name: string, projectId: string | null, exceptId: string | undefined, client: Prisma.TransactionClient | typeof db, user: CurrentUser): Promise<string[]> {
  const same = { name: sameText(name), ...(exceptId ? { id: { not: exceptId } } : {}) };
  const dup = await client.taskKind.findFirst({
    where: {
      ...same,
      ...(projectId === null ? { OR: [{ projectId: null }, { project: visibleProjectsWhere(user) }] } : { OR: [{ projectId: null }, { projectId }] }),
    },
    select: { projectId: true },
  });
  if (dup) {
    if (projectId === null && dup.projectId !== null) throw new AppError("Ya hay un tipo con ese nombre en algún proyecto.");
    if (projectId !== null && dup.projectId === null) throw new AppError("Ya existe un tipo general con ese nombre.");
    throw new AppError("Ya existe un tipo con ese nombre.");
  }
  if (projectId !== null) return [];
  const hidden = await client.taskKind.findMany({ where: { ...same, projectId: { not: null } }, select: { projectId: true } });
  return [...new Set(hidden.map((k) => k.projectId!))];
}

/**
 * Oculta el tipo general en los proyectos que ya tienen uno propio con su nombre (los que no ve quien lo gestiona, ver
 * assertUniqueName), para que allí no haya dos con el mismo nombre. Si en uno ya tiene tareas (al renombrar un general
 * en uso), se queda visible: un general oculto con tareas no se podría editar; las dos secciones de la release se llaman
 * igual y salen juntas.
 */
async function hideClashingGeneral(tx: Prisma.TransactionClient, kindId: string, projectIds: string[]) {
  for (const projectId of projectIds) {
    if (await tx.task.count({ where: { projectId, kindId } })) continue;
    await tx.projectHiddenKind.upsert({ where: { projectId_kindId: { projectId, kindId } }, create: { projectId, kindId }, update: {} });
  }
}

function revalidate(projectId: string | null) {
  revalidatePath(projectId ? `/p/${projectId}` : "/", "layout");
}

/** Crea un tipo general (sin projectId, solo admins) o exclusivo del proyecto indicado. */
export async function createKind(input: KindInput, projectId?: string | null) {
  return runAction({ name: "kinds.createKind", args: [input, projectId] }, async () => {
    const scope = projectId ? v.id.parse(projectId) : null;
    const user = await authorize(scope);
    const data = kindSchema.parse(input);
    const kind = await db.$transaction(async (tx) => {
      await lockKindScope(tx, scope);
      const clashing = await assertUniqueName(data.name, scope, undefined, tx, user);
      if ((await tx.taskKind.count({ where: { projectId: scope } })) >= MAX_KINDS) {
        const t = await getT();
        throw new AppError(t("Máximo {n} tipos de tarea.", { n: MAX_KINDS }));
      }
      const last = await tx.taskKind.findFirst({ where: { projectId: scope }, orderBy: { position: "desc" }, select: { position: true } });
      const created = await tx.taskKind.create({
        data: { ...data, projectId: scope, position: (last?.position ?? 0) + POSITION_STEP },
        select: { id: true, name: true, color: true, titleTemplate: true, descriptionTemplate: true, subtaskTemplate: true },
      });
      await hideClashingGeneral(tx, created.id, clashing);
      return created;
    });
    describeAction(scope ? "Creó el tipo «{name}» del proyecto" : "Creó el tipo general «{name}»", { name: kind.name });
    revalidate(scope);
    return kind;
  });
}

/**
 * Solo se guardan los campos que vienen: los que no se han tocado se quedan como estén. `seen`: cómo estaban al abrir el
 * formulario (seenFields); si otra persona ha cambiado uno de ellos, no se guarda nada y se avisa.
 */
export async function updateKind(kindId: string, input: Partial<KindInput>, seen?: Record<string, string>) {
  return runAction({ name: "kinds.updateKind", args: [kindId, input] }, async () => {
    const kind = await loadKind(kindId);
    const data = onlySent(kindSchema.partial().parse(input), input);
    await db.$transaction(async (tx) => {
      await lockKindScope(tx, kind.projectId);
      assertFieldsSeen(seen, data, (await tx.taskKind.findUnique({ where: { id: kind.id } })) ?? {});
      const clashing = data.name === undefined ? [] : await assertUniqueName(data.name, kind.projectId, kind.id, tx, kind.user);
      await tx.taskKind.update({ where: { id: kind.id }, data });
      await hideClashingGeneral(tx, kind.id, clashing);
    });
    if (data.name !== undefined && data.name !== kind.name) describeAction("Editó el tipo «{from}» (ahora «{to}»)", { from: kind.name, to: data.name });
    else describeAction("Editó el tipo «{name}»", { name: kind.name });
    revalidate(kind.projectId);
  });
}

/** Mueve el tipo una posición arriba (-1) o abajo (+1) dentro de su ámbito: cambia el orden de las secciones de la release. */
export async function moveKind(kindId: string, direction: number) {
  return runAction({ name: "kinds.moveKind", args: [kindId, direction] }, async () => {
    const kind = await loadKind(kindId);
    const dir = z.union([z.literal(-1), z.literal(1)]).parse(direction);
    // Lectura y escritura con el candado de los tipos: dos movimientos a la vez (o un borrado) no se pisan.
    const target = await db.$transaction(async (tx) => {
      await lockKindScope(tx, kind.projectId);
      const kinds = await tx.taskKind.findMany({ where: { projectId: kind.projectId }, orderBy: [{ position: "asc" }, { createdAt: "asc" }], select: { id: true } });
      const idx = kinds.findIndex((k) => k.id === kind.id);
      const to = idx + dir;
      if (idx < 0 || to < 0 || to >= kinds.length) return null;
      [kinds[idx], kinds[to]] = [kinds[to]!, kinds[idx]!];
      for (const [i, k] of kinds.entries()) await tx.taskKind.update({ where: { id: k.id }, data: { position: (i + 1) * POSITION_STEP } });
      return to;
    });
    if (target === null) {
      describeAction(dir < 0 ? "El tipo «{name}» ya era el primero de la lista" : "El tipo «{name}» ya era el último de la lista", { name: kind.name });
      return;
    }
    describeAction("Movió el tipo «{name}» a la posición {n}", { name: kind.name, n: target + 1 });
    revalidate(kind.projectId);
  });
}

/**
 * Con el candado de los tipos (dos a la vez no borran los dos últimos): al quitar este tipo, sigue habiendo alguno general
 * y ningún proyecto se queda sin ninguno que usar (con los demás generales desactivados y sin tipos propios). En un privado
 * que no ve quien borra un general no se dice nada (para esa persona no existe, y no podría arreglarlo): se activa allí el
 * de destino. Devuelve el general al que pasan las tareas que no ve si no ha elegido otro (el primero de la lista).
 */
async function assertKindsRemain(tx: Prisma.TransactionClient, kind: { id: string; projectId: string | null; user: CurrentUser }, replacementId: string | null): Promise<string | null> {
  await lockKindScope(tx, kind.projectId);
  if (kind.projectId !== null) {
    const { projectId } = kind;
    const left = await tx.taskKind.count({ where: { id: { not: kind.id }, OR: [{ projectId: null, hiddenIn: { none: { projectId } } }, { projectId }] } });
    if (!left) throw new AppError("El proyecto debe tener al menos un tipo de tarea.");
    return null;
  }
  const generals = await tx.taskKind.findMany({ where: { projectId: null, id: { not: kind.id } }, orderBy: [{ position: "asc" }, { createdAt: "asc" }], select: { id: true } });
  if (!generals.length) throw new AppError("Debe quedar al menos un tipo");
  const fallback = replacementId ?? generals[0]!.id;
  const stranded: Prisma.ProjectWhereInput = { kinds: { none: {} }, AND: generals.map((g) => ({ hiddenKinds: { some: { kindId: g.id } } })) };
  const seen = visibleProjectsWhere(kind.user);
  if (await tx.project.count({ where: { AND: [stranded, seen] } })) throw new AppError("Es el único tipo que usa algún proyecto: activa antes otro en ese proyecto.");
  const unseen = await tx.project.findMany({ where: { AND: [stranded, { NOT: seen }] }, select: { id: true } });
  if (unseen.length) await tx.projectHiddenKind.deleteMany({ where: { kindId: fallback, projectId: { in: unseen.map((p) => p.id) } } });
  return fallback;
}

/**
 * Borra un tipo pasando sus tareas a otro. El de destino de un tipo general debe ser general
 * (siempre queda al menos uno); el de un tipo de proyecto, general o de ese mismo proyecto.
 */
/**
 * `replacementId`: tipo al que pasan sus tareas; puede faltar si no tiene ninguna (si entretanto se creó alguna, se pide).
 * `names`: cómo se llamaban los dos en la pantalla, por id (assertKindNamesSeen).
 */
export async function deleteKind(kindId: string, replacementId: string | null, names?: Record<string, string>) {
  return runAction({ name: "kinds.deleteKind", args: [kindId, replacementId] }, async () => {
    const kind = await loadKind(kindId);
    const general = kind.projectId === null;
    // Un privado ajeno no existe ni para un administrador: ni se cuentan sus tareas ni salen en los mensajes.
    const seen = general ? visibleProjectsWhere(kind.user) : {};
    const chosen = replacementId ? v.id.parse(replacementId) : null;
    if (kind.id === chosen) throw new AppError("Elige otro tipo para las tareas.");
    const target = chosen ? await db.taskKind.findUnique({ where: { id: chosen }, select: { projectId: true, name: true } }) : null;
    if (chosen && (!target || (target.projectId !== null && target.projectId !== kind.projectId))) throw new AppError("El tipo de destino no es válido.");
    const moved = await retryDeadlock(() => db.$transaction(async (tx) => {
      const to = chosen ?? (await assertKindsRemain(tx, kind, null));
      if (chosen) await assertKindsRemain(tx, kind, target!.projectId === null ? chosen : null);
      await assertKindNamesSeen(tx, [kind.id, chosen], names);
      // El tipo, bloqueado: quien crea a la vez una tarea con él espera.
      await tx.$queryRaw`SELECT "id" FROM "TaskKind" WHERE "id" = ${kind.id} FOR UPDATE`;
      const count = await tx.task.count({ where: { kindId: kind.id, project: seen } });
      // Sin destino: solo si no tiene tareas (que esta persona pueda ver).
      if (!chosen && count) throw new AppError("Elige otro tipo para las tareas.");
      if (to && (await tx.task.count({ where: { kindId: kind.id } }))) {
        // Un tipo general oculto no puede recibir tareas de un proyecto que lo oculta (luego no se podrían editar ni duplicar).
        const withTasks: Prisma.ProjectWhereInput = { tasks: { some: { kindId: kind.id } } };
        if (await tx.projectHiddenKind.count({ where: { kindId: to, project: { AND: [withTasks, seen] } } })) throw new AppError("Ese tipo está oculto en un proyecto con tareas de este tipo: elige otro o actívalo antes en ese proyecto.");
        if (general) await tx.projectHiddenKind.deleteMany({ where: { kindId: to, project: { AND: [withTasks, { NOT: seen }] } } });
        // Sus tareas, en orden de id (sin cruzarse con las acciones en bloque, 40P01).
        await tx.$queryRaw`SELECT "id" FROM "Task" WHERE "kindId" = ${kind.id} ORDER BY "id" FOR NO KEY UPDATE`;
        await tx.task.updateMany({ where: { kindId: kind.id }, data: { kindId: to } });
      }
      await tx.taskKind.delete({ where: { id: kind.id } });
      return { count };
    }));
    if (moved.count === 0) describeAction("Borró el tipo «{name}»", { name: kind.name });
    else describeAction(moved.count === 1 ? "Borró el tipo «{name}» y pasó su tarea a «{to}»" : "Borró el tipo «{name}» y pasó sus {n} tareas a «{to}»", { name: kind.name, to: target?.name ?? "", n: moved.count });
    revalidate(kind.projectId);
  });
}
