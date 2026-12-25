"use server";

import { revalidatePath } from "next/cache";
import { visibleProjectsWhere } from "@/lib/access";
import { runAction } from "@/lib/action";
import { describeAction } from "@/lib/action-context";
import { MAX_RELEASE_TEMPLATES_PER_KIND, PALETTE, TEMPLATE_KINDS } from "@/lib/constants";
import { db } from "@/lib/db";
import { EDIT_CONFLICT_CODE, EDIT_CONFLICT_MESSAGE } from "@/lib/edit-conflict-core";
import { AppError, notFound } from "@/lib/errors";
import { uniqueLabels } from "@/lib/name-spaces";
import { POSITION_STEP } from "@/lib/positions";
import { COLUMN_ORDER } from "@/lib/task-positions";
import { templateInputSchema, type TemplateInput } from "@/lib/project-templates";
import { MAX_TEMPLATE_COLUMNS, MAX_TEMPLATES } from "@/lib/project-templates-core";
import { canonicalTemplate } from "@/lib/builtin-templates";
import { isUntouchedEnglish } from "@/lib/builtin-templates-en";
import { lockTemplates, resetBuiltinTemplate, restoreBuiltinTemplates } from "@/lib/template-store";
import { requireAdmin } from "@/lib/session";
import { normalizeTaskFields } from "@/lib/task-fields";
import * as v from "@/lib/validation";
import { getT } from "@/i18n/server";
import { cutText } from "@/lib/graphemes";

/**
 * Crea (sin templateId) o actualiza una plantilla. `since`: la versión (`updatedAt`) de la plantilla que se abrió; si
 * otro administrador la guardó, restableció o recuperó después, no se pisa (código `edit_conflict`).
 */
export async function saveTemplate(input: TemplateInput, templateId?: string | null, since?: string, requestKey?: string) {
  return runAction({ name: "templates.saveTemplate", args: [input, templateId], once: requestKey }, async () => {
    await requireAdmin();
    const parsed = templateInputSchema.parse(input);
    // En inglés, una de serie sin tocar se edita con sus textos en inglés: guardarla igual no la convierte en modificada.
    const builtinKey = templateId ? (await db.projectTemplate.findUnique({ where: { id: v.id.parse(templateId) }, select: { builtinKey: true } }))?.builtinKey : null;
    const data = isUntouchedEnglish(parsed, builtinKey) ? canonicalTemplate(builtinKey!)! : parsed;
    const row = { name: data.name, description: data.description, columns: data.columns, kinds: data.kinds, hiddenGeneralKinds: data.hiddenGeneralKinds, hideAllGeneralKinds: data.hideAllGeneralKinds, labels: data.labels, taskFields: data.taskFields, releaseTemplates: data.releaseTemplates };
    if (templateId) {
      const id = v.id.parse(templateId);
      const sinceDate = since === undefined ? null : new Date(typeof since === "string" ? since : NaN);
      if (sinceDate && Number.isNaN(sinceDate.getTime())) throw new AppError("Datos no válidos.");
      // Comprobar y escribir en una sola sentencia: dos guardados casi a la vez no pasan los dos.
      const { count } = await db.projectTemplate.updateMany({ where: sinceDate ? { id, updatedAt: sinceDate } : { id }, data: row });
      if (!count) {
        if (!(await db.projectTemplate.count({ where: { id } }))) throw notFound();
        throw new AppError(EDIT_CONFLICT_MESSAGE, 409, EDIT_CONFLICT_CODE);
      }
      describeAction("Modificó la plantilla de proyecto «{name}»", { name: data.name });
      revalidatePath("/admin/templates");
      const saved = await db.projectTemplate.findUnique({ where: { id }, select: { updatedAt: true } });
      return { id, version: saved?.updatedAt.toISOString() };
    }
    // Recuento y alta con un candado común: dos altas a la vez no pasan del máximo.
    const created = await db.$transaction(async (tx) => {
      await lockTemplates(tx);
      if ((await tx.projectTemplate.count()) >= MAX_TEMPLATES) {
        const t = await getT();
        throw new AppError(t("Máximo {n} plantillas.", { n: MAX_TEMPLATES }));
      }
      const last = await tx.projectTemplate.findFirst({ orderBy: { position: "desc" }, select: { position: true } });
      return tx.projectTemplate.create({ data: { ...row, position: (last?.position ?? 0) + POSITION_STEP }, select: { id: true, updatedAt: true } });
    });
    describeAction("Creó la plantilla de proyecto «{name}»", { name: data.name });
    revalidatePath("/admin/templates");
    return { id: created.id, version: created.updatedAt.toISOString() };
  });
}

export async function deleteTemplate(templateId: string) {
  return runAction({ name: "templates.deleteTemplate", args: [templateId] }, async () => {
    await requireAdmin();
    const id = v.id.parse(templateId);
    // El nombre se lee antes de borrar, para dejarlo en Logs.
    const before = await db.projectTemplate.findUnique({ where: { id }, select: { name: true } });
    const { count } = await db.projectTemplate.deleteMany({ where: { id } });
    if (!count) throw notFound();
    describeAction("Borró la plantilla de proyecto «{name}»", { name: before?.name ?? "" });
    revalidatePath("/admin/templates");
  });
}

/** Restablece una plantilla de serie a su contenido original. */
export async function resetTemplate(templateId: string) {
  return runAction({ name: "templates.resetTemplate", args: [templateId] }, async () => {
    await requireAdmin();
    const id = v.id.parse(templateId);
    const before = await db.projectTemplate.findUnique({ where: { id }, select: { name: true } });
    if (!(await resetBuiltinTemplate(db, id))) throw notFound();
    describeAction("Restableció la plantilla de proyecto «{name}»", { name: before?.name ?? "" });
    revalidatePath("/admin/templates");
  });
}

/**
 * Recrea las plantillas de serie que se borraron, hasta el máximo de plantillas. Devuelve cuántas recuperó y cuántas no
 * cabían; si faltaba alguna y no cabe ninguna, falla con el mismo error que crear una.
 */
export async function restoreDefaultTemplates() {
  return runAction({ name: "templates.restoreDefaultTemplates" }, async () => {
    await requireAdmin();
    const res = await db.$transaction(async (tx) => {
      await lockTemplates(tx);
      return restoreBuiltinTemplates(tx);
    });
    if (!res.restored && res.left) {
      const t = await getT();
      throw new AppError(t("Máximo {n} plantillas.", { n: MAX_TEMPLATES }));
    }
    describeAction("Recuperó las plantillas de serie borradas: {n}", { n: res.restored });
    revalidatePath("/admin/templates");
    return res;
  });
}

/** Datos de una plantilla a partir de un proyecto visible: columnas, tipos propios, generales ocultos y etiquetas. */
export async function templateFromProject(projectId: string) {
  return runAction({ name: "templates.templateFromProject", args: [projectId] }, async (): Promise<TemplateInput> => {
    const user = await requireAdmin();
    const project = await db.project.findFirst({
      where: { id: v.id.parse(projectId), ...visibleProjectsWhere(user) },
      select: {
        name: true,
        description: true,
        columns: { orderBy: COLUMN_ORDER, select: { name: true, role: true, isDone: true, wipLimit: true, assignDueDays: true, waitingDays: true, routineTarget: { select: { name: true } }, defaultKind: { select: { name: true } } } },
        kinds: { orderBy: [{ position: "asc" }, { createdAt: "asc" }], select: { name: true, color: true, titleTemplate: true, descriptionTemplate: true, subtaskTemplate: true } },
        hiddenKinds: { select: { kind: { select: { name: true } } } },
        labels: { orderBy: { name: "asc" }, select: { name: true, color: true } },
        taskFields: true,
        releaseTemplates: { orderBy: [{ position: "asc" }, { createdAt: "asc" }], select: { kind: true, name: true, content: true } },
      },
    });
    if (!project) throw notFound();
    const palette: readonly string[] = PALETTE;
    // En el idioma de quien la crea (es el nombre propuesto en el formulario).
    const t = await getT();
    return {
      name: cutText(t("Plantilla de {name}", { name: project.name }), 80),
      description: "",
      // «Asignación a persona»: el plazo sí, la persona no (las columnas de plantilla no tienen persona).
      // El tipo por defecto, por su nombre (el guardado, también el de un general), y el destino de las rutinas, por el suyo.
      columns: project.columns.slice(0, MAX_TEMPLATE_COLUMNS).map(({ assignDueDays, waitingDays, routineTarget, defaultKind, ...c }) => ({
        ...c,
        ...(c.role === "NONE" && assignDueDays != null ? { assignDueDays } : {}),
        ...(c.role === "WAITING" && waitingDays != null ? { waitingDays } : {}),
        ...(c.role === "ROUTINES" && routineTarget ? { routineTarget: routineTarget.name } : {}),
        ...(defaultKind ? { defaultKind: defaultKind.name } : {}),
      })),
      kinds: project.kinds.map((k) => ({ ...k, color: k.color.toLowerCase() })),
      hiddenGeneralKinds: project.hiddenKinds.map((h) => h.kind.name),
      labels: uniqueLabels(project.labels).map((l) => ({ name: l.name, color: (palette.includes(l.color) ? l.color : PALETTE[0]) as (typeof PALETTE)[number] })),
      taskFields: normalizeTaskFields(project.taskFields),
      // Máximo 20 de cada tipo (el tope de la plantilla, igual que el del proyecto).
      releaseTemplates: TEMPLATE_KINDS.flatMap((kind) => project.releaseTemplates.filter((r) => r.kind === kind).slice(0, MAX_RELEASE_TEMPLATES_PER_KIND).map((r) => ({ ...r, kind }))),
    };
  });
}
