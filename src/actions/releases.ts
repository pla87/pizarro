"use server";

import { after } from "next/server";
import { z } from "zod";
import { Prisma } from "@/generated/prisma/client";
import { describeAction, needOwnRefresh, noteProject, recordTaskEvent, skipTaskEvents } from "@/lib/action-context";
import { db } from "@/lib/db";
import { runAction } from "@/lib/action";
import { assertProjectAccess, visibleProjectsWhere } from "@/lib/access";
import { appTimeZone, listKinds } from "@/lib/board";
import { lockProject } from "@/lib/caps";
import { AppError } from "@/lib/errors";
import { POSITION_STEP } from "@/lib/positions";
import { spawnNext } from "@/lib/recurrence";
import { lastPositionIn, lockColumns, setTaskColumnPositions, TASK_ORDER } from "@/lib/task-positions";
import { computeReleaseCodes, RELEASE_CODE_RE, RELEASE_CONTENT_MAX, RELEASE_MAX_ATTACHMENT_TASKS, RELEASE_MAX_TASKS, releaseTooLong, titleWithReleaseCode, zonedDayRange } from "@/lib/release";
import { runReleaseAttachmentsJob, type PendingJob } from "@/lib/release-attachments";
import { nextReleaseNumber, retireReleaseNumber } from "@/lib/release-number";
import { requireUser } from "@/lib/session";
import { roundMb } from "@/lib/attachment-limit";
import { checkQuota } from "@/lib/quota";
import { getQuotaLimits } from "@/lib/quota-settings";
import { storageUsage } from "@/lib/storage-usage";
import { removeReleaseAttachmentFiles } from "@/lib/uploads";
import { addUndo, captureTasks } from "@/lib/undo";
import { tasksN } from "@/lib/undo-label";
import * as v from "@/lib/validation";
import { getLocale, getT } from "@/i18n/server";
import { intlLocale } from "@/i18n/core";
import { mentionsToPlain } from "@/lib/mentions";

// Mensajes propios en los topes de las listas: sin ellos, con más tareas el diálogo mostraba el error de zod en inglés
// («Too big: expected array…»). El diálogo ya no deja pasar de RELEASE_MAX_TASKS (ni desplegar con más de
// RELEASE_MAX_ATTACHMENT_TASKS con adjuntos); esto es para quien llame a la acción con más.
const releaseTaskIds = z.array(v.id).max(RELEASE_MAX_TASKS, "Una release admite como mucho 500 tareas: quita alguna de la selección.");

const deploySchema = z.object({
  projectId: v.id,
  title: v.title,
  // El tope (RELEASE_CONTENT_MAX) se comprueba después, con un mensaje que dice cuánto es y qué hacer (releaseTooLong).
  content: z.string().min(1, "El contenido está vacío."),
  taskIds: releaseTaskIds.min(1, "Elige alguna tarea para la release."),
  destination: z.enum(["IN_PRODUCTION", "ARCHIVE"]),
  /** Tareas con adjuntos y su código en el texto (F1, C2…), en el orden del diálogo. */
  attachments: z.array(z.object({ taskId: v.id, code: z.string().regex(RELEASE_CODE_RE) })).max(RELEASE_MAX_ATTACHMENT_TASKS, "Una release admite como mucho 200 tareas con adjuntos: quita alguna de la selección.").optional(),
  /** Número con el que se generaron los códigos (R32…): si otra persona desplegó antes, no coincide. */
  number: z.number().int().positive().optional(),
  /** Código de cada tarea en el texto: si se ha renombrado o reordenado un tipo entretanto, ya no serían los mismos. */
  codes: z.array(z.object({ taskId: v.id, code: z.string().regex(RELEASE_CODE_RE) })).max(RELEASE_MAX_TASKS, "Una release admite como mucho 500 tareas: quita alguna de la selección.").optional(),
  /**
   * Columna en la que estaba cada tarea al generar el texto (lo que vio quien despliega). Si otra persona ha movido
   * alguna entretanto (p. ej. de vuelta a «En progreso»), no se despliega: la sacaría a producción.
   */
  columns: z.array(z.object({ taskId: v.id, columnId: v.id })).max(RELEASE_MAX_TASKS, "Una release admite como mucho 500 tareas: quita alguna de la selección.").optional(),
  /**
   * Título de cada tarea con el que se generó el texto. Si otra persona ha renombrado alguna entretanto, no se despliega:
   * las notas llevarían el título viejo y el histórico de la release, el nuevo.
   */
  titles: z.array(z.object({ taskId: v.id, title: z.string().max(5000) })).max(RELEASE_MAX_TASKS, "Una release admite como mucho 500 tareas: quita alguna de la selección.").optional(),
  /**
   * Tipo de cada tarea con el que se generó el texto. Si otra persona ha cambiado alguno entretanto, no se despliega: el
   * código del título (F1, C2…) saldría del tipo nuevo y las notas y los adjuntos del histórico dirían el viejo.
   */
  kinds: z.array(z.object({ taskId: v.id, kindId: v.id })).max(RELEASE_MAX_TASKS, "Una release admite como mucho 500 tareas: quita alguna de la selección.").optional(),
});

/**
 * 409 si `missing` tareas de la release ya no están en el tablero, `moved` han cambiado de columna, `renamed` han
 * cambiado de título o `retyped` de tipo desde que se generó el texto: el texto no coincidiría con el histórico (o se
 * sacaría a producción una tarea que ya no toca).
 */
async function assertNoneMissing(missing: number, moved = 0, renamed = 0, retyped = 0) {
  if (missing <= 0 && moved <= 0 && renamed <= 0 && retyped <= 0) return;
  const t = await getT();
  if (missing > 0) {
    throw new AppError(
      missing === 1
        ? t("Una de las tareas ya no está en el tablero (archivada, borrada o movida a otro proyecto): vuelve a generar la release.")
        : t("{n} de las tareas ya no están en el tablero (archivadas, borradas o movidas a otro proyecto): vuelve a generar la release.", { n: missing }),
      409,
    );
  }
  if (moved > 0) {
    throw new AppError(
      moved === 1
        ? t("Una de las tareas se ha movido a otra columna mientras tanto: vuelve a generar la release.")
        : t("{n} de las tareas se han movido a otra columna mientras tanto: vuelve a generar la release.", { n: moved }),
      409,
    );
  }
  if (retyped > 0 && renamed <= 0) {
    throw new AppError(
      retyped === 1
        ? t("Una de las tareas ha cambiado de tipo mientras tanto: vuelve a generar la release.")
        : t("{n} de las tareas han cambiado de tipo mientras tanto: vuelve a generar la release.", { n: retyped }),
      409,
    );
  }
  throw new AppError(
    renamed === 1
      ? t("Una de las tareas ha cambiado de título mientras tanto: vuelve a generar la release.")
      : t("{n} de las tareas han cambiado de título mientras tanto: vuelve a generar la release.", { n: renamed }),
    409,
  );
}

/** Cuántas de las tareas leídas ya no tienen el valor (`field`) con el que se generó el texto. */
function changedCount<K extends "title" | "kindId" | "columnId">(rows: ({ id: string } & Record<K, string>)[], expected: Map<string, string> | null, field: K): number {
  if (!expected) return 0;
  return rows.filter((r) => expected.has(r.id) && expected.get(r.id) !== r[field]).length;
}

/**
 * Registra la release con el texto final editado y mueve las tarjetas incluidas
 * a la columna "En producción" (o las archiva).
 */
export async function deployRelease(input: z.input<typeof deploySchema>) {
  return runAction({ name: "releases.deployRelease", args: [input] }, async () => {
    const user = await requireUser();
    const data = deploySchema.parse(input);
    await assertProjectAccess(user, data.projectId);
    if (data.content.length > RELEASE_CONTENT_MAX) throw new AppError(releaseTooLong(await getT(), data.content.length, intlLocale(await getLocale())));
    // Cambia títulos (códigos de release), columnas y tareas fijas de muchas tarjetas: esta pestaña también recarga.
    needOwnRefresh();

    const tasks = await db.task.findMany({
      where: { id: { in: data.taskIds }, projectId: data.projectId, archivedAt: null },
      orderBy: [{ column: { position: "asc" } }, ...TASK_ORDER],
      select: { id: true, title: true, evergreen: true, kindId: true, columnId: true },
    });
    // El texto llega ya generado del cliente: si alguna tarea se ha archivado, borrado o movido de proyecto o de
    // columna mientras tanto, el histórico no coincidiría con lo que dice el texto. Se pide volver a generarlo.
    const expectedColumns = data.columns ? new Map(data.columns.map((c) => [c.taskId, c.columnId])) : null;
    const expectedTitles = data.titles ? new Map(data.titles.map((c) => [c.taskId, c.title])) : null;
    const expectedKinds = data.kinds ? new Map(data.kinds.map((c) => [c.taskId, c.kindId])) : null;
    await assertNoneMissing(new Set(data.taskIds).size - tasks.length, changedCount(tasks, expectedColumns, "columnId"), changedCount(tasks, expectedTitles, "title"), changedCount(tasks, expectedKinds, "kindId"));

    // Deshacer: dónde estaba cada tarea (solo las de este proyecto); la release del histórico se quita (ver más abajo).
    // La columna de destino se busca a la vez.
    const [undo, target] = await Promise.all([
      captureTasks(tasks.map((t) => t.id), ["columnId", "position", "archivedAt", "archivedFromColumnId", "evergreen", "title"]),
      data.destination === "IN_PRODUCTION"
        ? db.column.findFirst({ where: { projectId: data.projectId, role: "IN_PRODUCTION" }, select: { id: true, name: true, isDone: true } })
        : null,
    ]);
    // Los tipos, para los códigos (el orden y el tipo de cada tarea se toman dentro de la transacción, ver `ordered`).
    // Con los nombres guardados de los tipos, no los traducidos al idioma de quien despliega: el código va en el título
    // de las tareas y debe ser el mismo para todo el equipo (el diálogo usa `codeName`, ver localizeGeneralKind).
    const kinds = await listKinds(data.projectId);
    if (data.destination === "IN_PRODUCTION" && !target) {
      throw new AppError("No hay ninguna columna con el rol «En producción». Asígnalo en el menú de una columna o elige archivar.");
    }

    // Copias de adjuntos para el histórico: el trabajo se guarda con la release (si el servidor se reinicia a mitad, el arranque lo retoma).
    const job: PendingJob | null = data.attachments?.length
      ? { items: data.attachments, allowed: tasks.map((t) => t.id), projectId: data.projectId, userId: user.id, userName: user.name }
      : null;

    const refixed = new Set<string>();
    const result = await db.$transaction(async (tx) => {
      // Dos despliegues a la vez del mismo proyecto: el segundo espera aquí y ve el número del primero
      // (y recibe el aviso de abajo) en lugar de chocar con el índice único con un error genérico.
      await lockProject(tx, data.projectId);
      // La columna de destino se bloquea antes que las tareas, en el mismo orden que moveTask (columna → tarea).
      if (target) {
        await lockColumns(tx, [target.id]);
        // Con la columna ya bloqueada: si entretanto ha dejado de ser «En producción», las tareas no van a parar a una columna cualquiera.
        const now = await tx.column.findFirst({ where: { id: target.id, projectId: data.projectId, role: "IN_PRODUCTION" }, select: { isDone: true } });
        if (!now) throw new AppError("Los datos han cambiado mientras tanto. Recarga e inténtalo de nuevo.");
        target.isDone = now.isDone;
      }
      // Las tareas se leyeron fuera de la transacción: si alguien ha archivado (o borrado o movido) alguna entre
      // medias, la release la incluiría y la sacaría a producción sin quitarle archivedAt. Se bloquean aquí las que
      // siguen activas en el proyecto (un archivado en curso termina antes y deja de contar) y se repite el aviso. En
      // orden de id, como las acciones en bloque: dos transacciones que bloquean las mismas tareas no se cruzan (40P01).
      // También su columna, su título y su tipo: si otra persona ha movido, renombrado o cambiado de tipo alguna desde que
      // se generó el texto, no se despliega (con el título leído fuera, las notas dirían el viejo y el histórico el nuevo, o al revés).
      const ids = tasks.map((t) => t.id);
      const still = ids.length
        ? await tx.$queryRaw<{ id: string; columnId: string; title: string; kindId: string; evergreen: boolean }[]>`SELECT "id", "columnId", "title", "kindId", "evergreen" FROM "Task" WHERE "id" IN (${Prisma.join(ids)}) AND "projectId" = ${data.projectId} AND "archivedAt" IS NULL ORDER BY "id" FOR UPDATE`
        : [];
      await assertNoneMissing(ids.length - still.length, changedCount(still, expectedColumns, "columnId"), changedCount(still, expectedTitles, "title"), changedCount(still, expectedKinds, "kindId"));
      // Las que se acaban de fijar se quedan en su columna, y las que han dejado de serlo salen: lo de ahora, no lo leído antes.
      const evergreenNow = new Map(still.map((r) => [r.id, r.evergreen]));
      for (const t of tasks) {
        const fixed = evergreenNow.get(t.id) ?? t.evergreen;
        if (fixed !== t.evergreen) refixed.add(t.id);
        t.evergreen = fixed;
      }
      // Orden del diálogo y tipos de ahora (con la fila bloqueada) para que los códigos coincidan con los del texto.
      const kindNow = new Map(still.map((r) => [r.id, r.kindId]));
      const byId = new Map(tasks.map((t) => [t.id, t]));
      const ordered = [...new Set(data.taskIds)].map((id) => ({ id, kindId: kindNow.get(id) ?? byId.get(id)!.kindId }));
      // Títulos de ahora (con la fila bloqueada) para el histórico y el código: nunca los leídos antes del candado.
      const titleNow = new Map(still.map((r) => [r.id, r.title]));
      const titleOf = (t: { id: string; title: string }) => titleNow.get(t.id) ?? t.title;
      // Por encima también de las releases borradas del histórico (sus tareas conservan el código).
      const number = await nextReleaseNumber(tx, data.projectId);
      if (data.number && data.number !== number) {
        const t = await getT();
        throw new AppError(t("Mientras tanto se ha desplegado la release {prev}: vuelve a generar el texto para que los códigos lleven R{number}.", { prev: number - 1, number }));
      }
      // Los códigos de los títulos se calculan aquí, con los mismos datos y orden que el diálogo: los nombres de los
      // tipos tal como están guardados (a propósito, no traducidos al idioma de quien despliega, para que el código
      // sea el mismo para todo el equipo; el diálogo usa `codeName`) y las tareas en el orden de taskIds. Nunca se
      // usa texto del cliente (los códigos que envía para el ZIP solo nombran ficheros).
      const codes = computeReleaseCodes(kinds, ordered, number);
      if (data.codes?.some((c) => codes.has(c.taskId) && codes.get(c.taskId) !== c.code)) {
        throw new AppError("Los tipos de tarea han cambiado mientras tanto y los códigos del texto ya no coinciden: vuelve a generar la release.", 409);
      }
      // El nombre del tipo, también el de ahora: si otra persona acaba de borrar el que tenían, ya están en otro.
      const kindNames = new Map((await tx.taskKind.findMany({ where: { id: { in: [...new Set(ordered.map((t) => t.kindId))] } }, select: { id: true, name: true } })).map((k) => [k.id, k.name]));
      const kindNameOf = (t: { id: string; kindId: string }) => kindNames.get(kindNow.get(t.id) ?? t.kindId) ?? "";
      const release = await tx.release.create({
        data: {
          projectId: data.projectId,
          number,
          title: data.title,
          content: data.content,
          createdById: user.id,
          ...(job ? { attachmentsPending: job } : {}),
          tasks: { create: tasks.map((t) => ({ taskId: t.id, title: mentionsToPlain(titleOf(t)), kindName: kindNameOf(t) })) },
        },
        select: { id: true },
      });
      // Las tareas que salen (no las fijas) llevan el código de la release delante del título.
      const changed = tasks
        .filter((t) => !t.evergreen)
        .map((t) => [t.id, titleWithReleaseCode(titleOf(t), codes.get(t.id)!)] as const)
        .filter(([id, title]) => title !== titleNow.get(id));
      if (changed.length) {
        await tx.$executeRaw`
          UPDATE "Task" AS t SET "title" = m."title", "updatedAt" = ${new Date()}
          FROM unnest(${changed.map(([id]) => id)}::text[], ${changed.map(([, title]) => title)}::text[]) AS m("id", "title")
          WHERE t."id" = m."id"`;
      }
      const moved: { id: string; columnId: string; position: number }[] = [];
      if (target) {
        let pos = (await lastPositionIn(tx, target.id)) ?? 0;
        for (const t of tasks) {
          if (t.evergreen) continue; // las fijas se quedan en su columna
          pos += POSITION_STEP;
          moved.push({ id: t.id, columnId: target.id, position: pos });
        }
        // Una sola sentencia para todas (antes, un UPDATE por tarea: con 500 se acercaba al tope de 5 s de la transacción).
        await setTaskColumnPositions(moved, target.id, { client: tx });
      } else if (tasks.some((t) => !t.evergreen)) {
        // Se recuerda la columna de cada tarea para poder restaurarla en su sitio.
        await tx.$executeRaw`UPDATE "Task" SET "archivedAt" = ${new Date()}, "archivedFromColumnId" = "columnId" WHERE "id" IN (${Prisma.join(tasks.filter((t) => !t.evergreen).map((t) => t.id))})`;
      }
      return { releaseId: release.id, moved, archived: target ? [] : tasks.filter((t) => !t.evergreen).map((t) => t.id) };
    });
    // La que otra persona ha fijado (o soltado) justo entonces: deshacer no toca esa marca.
    addUndo(...undo.map((op) => (op.t === "task.set" && refixed.has(op.id) ? { ...op, data: { ...op.data, evergreen: undefined } } : op)), { t: "release.remove", id: result.releaseId });
    // Recurrentes que salen terminadas (columna terminada de destino o archivo): nace su siguiente aparición.
    const next = !target || target.isDone ? await spawnNext(tasks.filter((t) => !t.evergreen).map((t) => t.id), user.id, { titles: new Map(tasks.map((t) => [t.id, t.title])), asDone: !target }) : { spawned: [] };
    const fixed = tasks.filter((t) => t.evergreen).length;
    describeAction(
      "Desplegó la release «{title}» con {count}{archived}{fixed}",
      {
        title: data.title,
        count: tasksN(tasks.length),
        archived: data.destination === "ARCHIVE" ? { k: " (archivadas)" } : "",
        fixed: fixed ? (fixed === 1 ? { k: " (1 fija se queda)" } : { k: " ({n} fijas se quedan)", p: { n: fixed } }) : "",
      },
      { releaseId: result.releaseId, taskIds: tasks.map((t) => t.id) },
    );
    // Historial de cada tarea que sale (las fijas se quedan): una línea por tarea, guardadas de una vez al terminar la acción.
    skipTaskEvents();
    for (const t of tasks) {
      if (t.evergreen) continue;
      if (!target) recordTaskEvent(t.id, "archive", { k: "Archivó la tarea al desplegar la release «{title}»", p: { title: data.title } });
      else if (t.columnId !== target.id) recordTaskEvent(t.id, target.isDone ? "done" : "move", { k: "Movió la tarea a «{to}» al desplegar la release «{title}»", p: { to: target.name, title: data.title } });
    }
    // Copias compactas de los adjuntos para el histórico: tras responder (comprimir imágenes tarda), así el
    // despliegue no espera. El histórico las muestra unos segundos después; si algo falla queda en el registro.
    if (job) after(() => runReleaseAttachmentsJob(result.releaseId, job));
    // Las copias del histórico se guardan sin comprobar la cuota (un despliegue no debe fallar por ella) pero sí cuentan:
    // si con ellas el proyecto se pasa, se avisa para que libere espacio.
    const storageWarning = await releaseStorageWarning(data.projectId, job);
    return { ...result, ...next, ...(storageWarning ? { storageWarning } : {}) } as typeof result & Awaited<ReturnType<typeof spawnNext>> & { storageWarning?: { usedMb: number; limitMb: number } };
  });
}

const countSchema = z.object({ projectId: v.id, dayIso: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) });

/** Releases desplegadas en el proyecto durante el día local indicado (zona horaria de la app) y número de la siguiente. */
export async function countReleasesOn(input: z.input<typeof countSchema>) {
  return runAction({ name: "releases.countReleasesOn", args: [input] }, async (): Promise<{ today: number; nextNumber: number }> => {
    const user = await requireUser();
    const data = countSchema.parse(input);
    await assertProjectAccess(user, data.projectId);
    const { start, end } = zonedDayRange(data.dayIso, appTimeZone());
    const [today, nextNumber] = await Promise.all([
      db.release.count({ where: { projectId: data.projectId, deployedAt: { gte: start, lt: end } } }),
      nextReleaseNumber(db, data.projectId),
    ]);
    return { today, nextNumber };
  });
}

const detailsSchema = z.object({ projectId: v.id, taskIds: releaseTaskIds });

interface ReleaseTaskDetails {
  id: string;
  description: string;
  attachments: { id: string; originalName: string; isImage: boolean }[];
}

/** Descripción y adjuntos de las tareas elegidas, para incluirlos en el texto de la release. */
export async function getReleaseTaskDetails(input: z.input<typeof detailsSchema>) {
  return runAction({ name: "releases.getReleaseTaskDetails", args: [input] }, async (): Promise<ReleaseTaskDetails[]> => {
    const user = await requireUser();
    const data = detailsSchema.parse(input);
    await assertProjectAccess(user, data.projectId);
    describeAction("Generó el texto de una release con {count}", { count: tasksN(data.taskIds.length) });
    return db.task.findMany({
      where: { id: { in: data.taskIds }, projectId: data.projectId },
      select: {
        id: true,
        description: true,
        attachments: { orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: { id: true, originalName: true, isImage: true } },
      },
    });
  });
}

const releaseIdSchema = z.object({ releaseId: v.id });

/** Lo mismo si no existe que si es de un proyecto que no se ve. */
const NO_RELEASE = "La release no existe.";

/** Carga la release y comprueba que el usuario ve su proyecto. */
async function loadAccessibleRelease(user: Awaited<ReturnType<typeof requireUser>>, releaseId: string) {
  const release = await db.release.findFirst({ where: { id: releaseId, project: visibleProjectsWhere(user) }, select: { id: true, projectId: true, title: true, number: true } });
  if (!release) throw new AppError(NO_RELEASE);
  noteProject(release.projectId);
  return release;
}

/**
 * Texto de una release del histórico, al desplegarla: la página solo manda la cabecera de cada una (el texto puede pesar
 * hasta MAX_RELEASE_CONTENT y la página muestra hasta 200). El texto no cambia una vez desplegada.
 */
export async function getReleaseContent(releaseId: string) {
  return runAction({ name: "releases.getReleaseContent", args: [releaseId] }, async (): Promise<{ content: string }> => {
    const user = await requireUser();
    const { releaseId: id } = releaseIdSchema.parse({ releaseId });
    const release = await db.release.findFirst({ where: { id, project: visibleProjectsWhere(user) }, select: { projectId: true, content: true } });
    if (!release) throw new AppError(NO_RELEASE);
    noteProject(release.projectId);
    return { content: release.content };
  });
}

/** Borra la release del histórico con sus adjuntos (no se puede deshacer); las tareas no se tocan y su número no se reutiliza. */
export async function deleteRelease(releaseId: string) {
  return runAction({ name: "releases.deleteRelease", args: [releaseId] }, async () => {
    const user = await requireUser();
    const { releaseId: id } = releaseIdSchema.parse({ releaseId });
    // Otra persona la acaba de borrar (dos a la vez, o una pestaña sin refrescar): ya está borrada, que es lo que se
    // pedía; la lista la quita igual. Un id que no existe no dice nada de ningún proyecto.
    const release = await loadAccessibleRelease(user, id).catch((err) => {
      if (err instanceof AppError && err.message === NO_RELEASE) return null;
      throw err;
    });
    if (!release) {
      describeAction("No borró nada: la release ya no existía");
      return { id };
    }
    // Los ids se leen antes de borrar: las filas caen en cascada con la release.
    const ids = (await db.releaseAttachment.findMany({ where: { releaseId: id }, select: { id: true } })).map((a) => a.id);
    const deleted = await db.$transaction(async (tx) => {
      // Con el proyecto bloqueado, como el despliegue: uno a la vez no puede leer el número antes de que se retire.
      await lockProject(tx, release.projectId);
      // Si la borró otra persona mientras se esperaba el candado, no queda nada que hacer (ni número que retirar).
      if ((await tx.release.deleteMany({ where: { id } })).count === 0) return false;
      await retireReleaseNumber(tx, release.projectId, release.number);
      return true;
    });
    if (!deleted) {
      describeAction("No borró nada: la release ya no existía");
      return { id };
    }
    describeAction("Borró del histórico la release «{title}»", { title: release.title }, { releaseId: id });
    await removeReleaseAttachmentFiles(ids);
    return { id: release.id };
  });
}

/**
 * Borra solo los adjuntos de la release (filas y ficheros); el texto se conserva. Si aún se estaban copiando (justo
 * después de desplegarla), la copia se cancela: se quita el pendiente con la release bloqueada y la copia, que lo
 * comprueba antes de cada adjunto con el mismo bloqueo (createIfStillPending), no crea ninguno más.
 */
export async function deleteReleaseAttachments(releaseId: string) {
  return runAction({ name: "releases.deleteReleaseAttachments", args: [releaseId] }, async () => {
    const user = await requireUser();
    const { releaseId: id } = releaseIdSchema.parse({ releaseId });
    const release = await loadAccessibleRelease(user, id);
    const ids = await db.$transaction(async (tx) => {
      // El UPDATE bloquea la fila de la release aunque el pendiente ya fuera null.
      await tx.release.updateMany({ where: { id }, data: { attachmentsPending: Prisma.DbNull } });
      const rows = await tx.releaseAttachment.findMany({ where: { releaseId: id }, select: { id: true } });
      await tx.releaseAttachment.deleteMany({ where: { releaseId: id } });
      return rows.map((a) => a.id);
    });
    await removeReleaseAttachmentFiles(ids);
    describeAction("Quitó los adjuntos copiados de la release «{title}»: {n}", { title: release.title, n: ids.length }, { releaseId: id });
    return { id };
  });
}

/**
 * Aviso si el uso del proyecto, sumando las copias que se van a guardar (como mucho, el tamaño de los originales), supera
 * su cuota. `usedMb` es ese uso con las copias (antes salía sin ellas: «supera su cuota (0.6 de 1 MB)»).
 */
async function releaseStorageWarning(projectId: string, job: PendingJob | null): Promise<{ usedMb: number; limitMb: number } | null> {
  try {
    const limits = await getQuotaLimits(projectId);
    if (limits.project === null) return null;
    // Solo lo que se va a copiar: las tareas que entraron en la release (job.allowed) y de este proyecto, como en
    // copyAttachments (job.items lo manda el navegador y podía nombrar otras: el aviso sumaba sus adjuntos).
    const allowed = new Set(job?.allowed);
    const taskIds = job ? job.items.map((i) => i.taskId).filter((id) => allowed.has(id)) : [];
    const copies = taskIds.length ? (await db.taskAttachment.aggregate({ _sum: { size: true }, where: { taskId: { in: taskIds }, task: { projectId } } }))._sum.size ?? 0 : 0;
    const usage = await storageUsage(projectId, db, { total: false });
    const q = checkQuota(usage, copies, { project: limits.project, total: null });
    if (!q) return null;
    // Con un decimal; si al redondear no pasara de la cuota (1,04 MB de 1 MB → «1 de 1 MB»), una décima más.
    const used = roundMb(usage.project + copies);
    return { usedMb: used > q.limitMb ? used : Math.round((q.limitMb + 0.1) * 10) / 10, limitMb: q.limitMb };
  } catch {
    return null;
  }
}
