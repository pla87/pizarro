"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { assertProjectAccess } from "@/lib/access";
import { runAction } from "@/lib/action";
import { describeAction } from "@/lib/action-context";
import { db } from "@/lib/db";
import { retryDeadlock } from "@/lib/deadlock";
import { assertKindNamesSeen, lockKindScope } from "@/lib/kind-lock";
import { AppError, notFound } from "@/lib/errors";
import { requireUser } from "@/lib/session";
import * as v from "@/lib/validation";
import { getT } from "@/i18n/server";
import { sameText } from "@/lib/same-text";

/**
 * Activa o desactiva un tipo general en un proyecto. Al desactivarlo, sus tareas del proyecto
 * pasan al tipo `replacementId` (obligatorio si hay alguna). Siempre debe quedar algún tipo usable. `names`: cómo se llamaban
 * los dos en la pantalla, por id (assertKindNamesSeen).
 */
export async function setGeneralKindEnabled(projectId: string, kindId: string, enabled: boolean, replacementId: string | null, names?: Record<string, string>) {
  return runAction({ name: "projectKinds.setGeneralKindEnabled", args: [projectId, kindId, enabled, replacementId] }, async () => {
    const user = await requireUser();
    const pid = v.id.parse(projectId);
    const kid = v.id.parse(kindId);
    const on = z.boolean().parse(enabled);
    await assertProjectAccess(user, pid);
    const kind = await db.taskKind.findFirst({ where: { id: kid, projectId: null }, select: { id: true, name: true } });
    if (!kind) throw notFound();

    if (on) {
      // (Ronda 80) Un general con el nombre de un tipo propio del proyecto se ocultó al crearlo (kinds.ts): activarlo
      // dejaría dos tipos con el mismo nombre.
      if (await db.taskKind.count({ where: { projectId: pid, name: sameText(kind.name) } })) {
        throw new AppError("Este proyecto ya tiene un tipo con ese nombre: cámbiale el nombre antes de activar el general.");
      }
      await db.projectHiddenKind.deleteMany({ where: { projectId: pid, kindId: kid } });
      describeAction("Activó el tipo general «{name}» en el proyecto", { name: kind.name });
    } else {
      // Recuento, cambio de tipo y ocultación van juntos con el candado de los tipos del proyecto: si dos personas
      // ocultan a la vez los dos últimos tipos visibles, la segunda espera, ve que ya solo queda el suyo y se rechaza.
      const moved = await retryDeadlock(() => db.$transaction(async (tx) => {
        await lockKindScope(tx, pid);
        // Tipos que seguirían disponibles en el proyecto.
        const remaining = await tx.taskKind.findMany({
          where: { id: { not: kid }, OR: [{ projectId: null, hiddenIn: { none: { projectId: pid } } }, { projectId: pid }] },
          select: { id: true, name: true },
        });
        if (remaining.length === 0) throw new AppError("El proyecto debe tener al menos un tipo de tarea.");
        // El tipo y sus tareas (en orden de id), bloqueados antes de contarlas, como al borrar un tipo (kinds.ts): quien crea
        // a la vez una tarea con él espera, y no se cruza con las acciones en bloque (40P01).
        await tx.$queryRaw`SELECT "id" FROM "TaskKind" WHERE "id" = ${kid} FOR UPDATE`;
        await tx.$queryRaw`SELECT "id" FROM "Task" WHERE "projectId" = ${pid} AND "kindId" = ${kid} ORDER BY "id" FOR NO KEY UPDATE`;
        const inUse = await tx.task.count({ where: { projectId: pid, kindId: kid } });
        let target: string | null = null;
        if (inUse > 0) {
          target = replacementId ? v.id.parse(replacementId) : null;
          if (!target || !remaining.some((k) => k.id === target)) {
            const t = await getT();
            throw new AppError(inUse === 1 ? t("Hay 1 tarea de tipo «{kind}»: elige a qué tipo pasa.", { kind: kind.name }) : t("Hay {n} tareas de tipo «{kind}»: elige a qué tipo pasan.", { n: inUse, kind: kind.name }));
          }
          await assertKindNamesSeen(tx, [kid, target], names);
          await tx.task.updateMany({ where: { projectId: pid, kindId: kid }, data: { kindId: target } });
        }
        await tx.projectHiddenKind.upsert({
          where: { projectId_kindId: { projectId: pid, kindId: kid } },
          create: { projectId: pid, kindId: kid },
          update: {},
        });
        return target ? { n: inUse, to: remaining.find((k) => k.id === target)!.name } : null;
      }));
      if (!moved) describeAction("Desactivó el tipo general «{name}» en el proyecto", { name: kind.name });
      else describeAction(moved.n === 1 ? "Desactivó el tipo general «{name}» en el proyecto y pasó su tarea a «{to}»" : "Desactivó el tipo general «{name}» en el proyecto y pasó sus {n} tareas a «{to}»", { name: kind.name, to: moved.to, n: moved.n });
    }
    revalidatePath(`/p/${pid}`, "layout");
  });
}
