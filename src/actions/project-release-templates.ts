"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { assertProjectAccess } from "@/lib/access";
import { runAction } from "@/lib/action";
import { describeAction, noteProject } from "@/lib/action-context";
import { templateKindLog } from "@/lib/template-log";
import { lockProject } from "@/lib/caps";
import { MAX_RELEASE_TEMPLATES_PER_KIND, MAX_TEMPLATE, TEMPLATE_KINDS, type TemplateKindValue } from "@/lib/constants";
import { onlySent } from "@/lib/changed-fields";
import { assertFieldsSeen } from "@/lib/edit-conflict";
import { db } from "@/lib/db";
import { AppError, notFound } from "@/lib/errors";
import { POSITION_STEP } from "@/lib/positions";
import { requireUser } from "@/lib/session";
import * as v from "@/lib/validation";

const templateSchema = z.object({
  name: v.name.max(60, "Máximo 60 caracteres."),
  content: z.string().max(MAX_TEMPLATE, "La plantilla es demasiado larga."),
});

/**
 * Cabeceras y pies de release del proyecto (y, con PLAN_HEADER y PLAN_FOOTER, los del plan de trabajo para IA). Los gestiona cualquiera con acceso al proyecto (miembros y administradores
 * que lo ven); «Generar release» los ofrece tras las plantillas del usuario.
 */
export async function createProjectReleaseTemplate(projectId: string, kind: TemplateKindValue, input: { name: string; content: string }, requestKey?: string) {
  return runAction({ name: "projectReleaseTemplates.create", args: [projectId, kind, input], once: requestKey }, async () => {
    const user = await requireUser();
    const k = z.enum(TEMPLATE_KINDS).parse(kind);
    const data = templateSchema.parse(input);
    const pid = v.id.parse(projectId);
    await assertProjectAccess(user, pid);
    const project = { id: pid };
    const created = await db.$transaction(async (tx) => {
      // Con el proyecto bloqueado, dos altas a la vez no pueden pasarse del tope.
      await lockProject(tx, project.id);
      if ((await tx.projectReleaseTemplate.count({ where: { projectId: project.id, kind: k } })) >= MAX_RELEASE_TEMPLATES_PER_KIND) {
        throw new AppError("Máximo 20 plantillas de este tipo en el proyecto.");
      }
      const last = await tx.projectReleaseTemplate.findFirst({ where: { projectId: project.id, kind: k }, orderBy: { position: "desc" }, select: { position: true } });
      return tx.projectReleaseTemplate.create({
        data: { projectId: project.id, kind: k, ...data, position: (last?.position ?? 0) + POSITION_STEP },
        select: { id: true, name: true, content: true },
      });
    });
    describeAction("Creó la plantilla «{name}» del proyecto ({kind})", { name: created.name, kind: templateKindLog(k) });
    revalidatePath(`/p/${project.id}`, "layout");
    return created;
  });
}

async function accessibleTemplate(templateId: string) {
  const user = await requireUser();
  const t = await db.projectReleaseTemplate.findUnique({ where: { id: v.id.parse(templateId) }, select: { id: true, projectId: true, kind: true, name: true } });
  if (!t) throw notFound();
  // assertProjectAccess responde «no encontrado» si el proyecto no es visible para el usuario.
  await assertProjectAccess(user, t.projectId);
  noteProject(t.projectId);
  return t;
}

/** `seen`: cómo estaban los campos que vienen al abrir el formulario (seenFields); si otra persona los ha cambiado, se avisa. */
export async function updateProjectReleaseTemplate(templateId: string, input: { name?: string; content?: string }, seen?: Record<string, string>) {
  return runAction({ name: "projectReleaseTemplates.update", args: [templateId, input] }, async () => {
    // Solo los campos que vienen: los que no se han tocado se quedan como estén (los cambia cualquiera del proyecto).
    const data = onlySent(templateSchema.partial().parse(input), input);
    const t = await accessibleTemplate(templateId);
    await db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 FROM "ProjectReleaseTemplate" WHERE "id" = ${t.id} FOR UPDATE`;
      assertFieldsSeen(seen, data, (await tx.projectReleaseTemplate.findUnique({ where: { id: t.id } })) ?? {});
      await tx.projectReleaseTemplate.update({ where: { id: t.id }, data });
    });
    if (data.name !== undefined && data.name !== t.name) describeAction("Editó la plantilla «{from}» del proyecto (ahora «{to}»)", { from: t.name, to: data.name });
    else describeAction("Editó la plantilla «{name}» del proyecto ({kind})", { name: t.name, kind: templateKindLog(t.kind) });
    revalidatePath(`/p/${t.projectId}`, "layout");
  });
}

/** Sube (-1) o baja (+1) una plantilla dentro de su tipo; ese orden es el que ve el equipo en «Generar release». */
export async function moveProjectReleaseTemplate(templateId: string, direction: number) {
  return runAction({ name: "projectReleaseTemplates.move", args: [templateId, direction] }, async () => {
    const dir = z.union([z.literal(-1), z.literal(1)]).parse(direction);
    const t = await accessibleTemplate(templateId);
    // Con el proyecto bloqueado: dos movimientos a la vez no se pisan ni se cruzan (40P01).
    const target = await db.$transaction(async (tx) => {
      await lockProject(tx, t.projectId);
      const list = await tx.projectReleaseTemplate.findMany({ where: { projectId: t.projectId, kind: t.kind }, orderBy: [{ position: "asc" }, { createdAt: "asc" }], select: { id: true } });
      const idx = list.findIndex((x) => x.id === t.id);
      const to = idx + dir;
      if (idx < 0 || to < 0 || to >= list.length) return null;
      [list[idx], list[to]] = [list[to]!, list[idx]!];
      // Se renumera la lista entera: el orden queda fijo aunque hubiera posiciones repetidas.
      for (const [i, x] of list.entries()) await tx.projectReleaseTemplate.update({ where: { id: x.id }, data: { position: (i + 1) * POSITION_STEP } });
      return to;
    });
    if (target === null) {
      describeAction(dir < 0 ? "La plantilla «{name}» del proyecto ya era la primera de la lista" : "La plantilla «{name}» del proyecto ya era la última de la lista", { name: t.name });
      return;
    }
    describeAction("Movió la plantilla «{name}» del proyecto a la posición {n}", { name: t.name, n: target + 1 });
    revalidatePath(`/p/${t.projectId}`, "layout");
  });
}

export async function deleteProjectReleaseTemplate(templateId: string) {
  return runAction({ name: "projectReleaseTemplates.delete", args: [templateId] }, async () => {
    const t = await accessibleTemplate(templateId);
    await db.projectReleaseTemplate.delete({ where: { id: t.id } });
    describeAction("Borró la plantilla «{name}» del proyecto ({kind})", { name: t.name, kind: templateKindLog(t.kind) });
    revalidatePath(`/p/${t.projectId}`, "layout");
  });
}
