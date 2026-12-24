import "server-only";
import { Prisma } from "@/generated/prisma/client";
import { addDaysIso, daysBetween, dateToIso, isoToDate, todayIso } from "./dates";
import { db } from "./db";
import { appTimeZone, loadBoardTask, loadBoardTasksByIds } from "./board";
import { nextOccurrenceDue } from "./recurrence-date";
import { POSITION_STEP } from "./positions";
import { lastPositionIn, lockColumns } from "./task-positions";
import { addUndo } from "./undo";
import { needOwnRefresh, noteTasks } from "./action-context";
import { getT } from "@/i18n/server";
import { MAX_ACTIVE_TASKS_PER_PROJECT } from "./constants";
import { columnRoomProblem } from "./column-capacity";
import { lockAssignable } from "./access";
import type { AssigneeChange } from "./assigned-notices";
import { columnAssignment, notifyAssigned, type ColumnAssignment } from "./column-assign";
import { logError, logEvent } from "./log";
import { mentionsToPlain } from "./mentions";
import { splitReleaseCode } from "./release";
import { copyAttachmentsBatch } from "./attachment-copy";
import { attachmentRefIds, remapAttachmentRefs } from "./attachment-refs";
import type { BoardTask } from "./types";

/**
 * Título sin los códigos que le antepusieron las releases en las que ha salido (uno por release): si la columna «En
 * producción» no cuenta como terminada, la siguiente nace más tarde, al terminarla, y con el código daba «R2T1: R1T1: …».
 */
function withoutReleaseCodes(title: string, releases: number): string {
  let rest = title;
  for (let i = 0; i < releases; i++) {
    const code = splitReleaseCode(rest);
    if (!code) break;
    rest = code.rest.replace(/^: /, "");
  }
  return rest || title;
}

/** Apariciones por transacción al crear muchas a la vez (cada transacción, muy por debajo de su tope de 5 s). */
const SPAWN_BATCH = 100;

type RoutineSource = { projectId: string; columnId: string; routineColumnId: string | null; column: { role: string } };

/**
 * Columna ROUTINES de la que cuelga cada tarea recurrente (en la que está o la última en la que estuvo) y columna
 * donde nace su siguiente aparición: la destino configurada (si sigue valiendo: ni terminada ni de rutinas) o, por defecto, la propia columna de rutinas
 * (salvo que cuente como terminada: entonces se sigue la regla general). null si no viene de una rutina.
 * Una sola consulta para todo el lote.
 */
async function routineColumnsOf(sources: RoutineSource[]): Promise<(src: RoutineSource) => { columnId: string; targetId: string } | null> {
  const idOf = (src: RoutineSource) => (src.column.role === "ROUTINES" ? src.columnId : src.routineColumnId);
  const ids = [...new Set(sources.map(idOf).filter((id): id is string => !!id))];
  const cols = ids.length
    ? await db.column.findMany({ where: { id: { in: ids }, role: "ROUTINES" }, select: { id: true, projectId: true, isDone: true, routineTargetColumnId: true } })
    : [];
  const byId = new Map(cols.map((c) => [c.id, c]));
  // El destino configurado puede haber dejado de valer después de elegirlo (se marcó como terminada o pasó a «Rutinas»,
  // que setColumnRoutineTarget solo rechaza al elegirlo): entonces la aparición no puede nacer ahí (nacería ya hecha) y
  // se aplica la regla por defecto, como si no hubiera destino.
  const targetIds = [...new Set(cols.map((c) => c.routineTargetColumnId).filter((id): id is string => !!id))];
  const validTargets = new Set(
    targetIds.length
      ? (await db.column.findMany({ where: { id: { in: targetIds }, isDone: false, role: { not: "ROUTINES" } }, select: { id: true } })).map((c) => c.id)
      : [],
  );
  return (src) => {
    const id = idOf(src);
    const col = id ? byId.get(id) : undefined;
    if (!col || col.projectId !== src.projectId) return null;
    if (col.routineTargetColumnId && validTargets.has(col.routineTargetColumnId)) return { columnId: col.id, targetId: col.routineTargetColumnId };
    return col.isDone ? null : { columnId: col.id, targetId: col.id };
  };
}

/**
 * Imágenes y enlaces de la descripción (`![…](/api/attachments/<id>)`) que apuntan a adjuntos de la aparición anterior:
 * la siguiente lleva su propia copia de esos adjuntos (solo de los citados: los demás adjuntos no pasan) y su
 * descripción apunta a ellas. Si no, borrar la anterior (o ese adjunto) dejaba la imagen rota en la nueva. Lo que no cabe
 * (tope de la tarea, cuotas, disco) conserva la referencia a la anterior y queda anotado en el registro. Para todo el
 * lote a la vez: una lectura de los adjuntos, una transacción para las filas y un UPDATE para las descripciones (sin
 * ninguna consulta si ninguna descripción cita adjuntos).
 */
async function copyDescriptionAttachments(spawned: { src: { id: string; projectId: string; title: string; description: string }; id: string }[]): Promise<void> {
  const requests = spawned
    .map(({ src, id }) => ({ src, fromTaskId: src.id, toTaskId: id, attachmentIds: attachmentRefIds(src.description) }))
    .filter((r) => r.attachmentIds.length > 0);
  if (!requests.length) return;
  const results = await copyAttachmentsBatch(requests, "al crear la siguiente aparición de una tarea repetida");
  const ids: string[] = [];
  const before: string[] = [];
  const after: string[] = [];
  requests.forEach((r, i) => {
    const res = results[i]!;
    const description = remapAttachmentRefs(r.src.description, res.ids);
    if (description !== r.src.description) {
      ids.push(r.toTaskId);
      before.push(r.src.description);
      after.push(description);
    }
    if (res.skipped.length) {
      logEvent({
        level: "warn", category: "system", action: "recurrence.attachmentsSkipped",
        label: {
          k: res.skipped.length === 1
            ? "La siguiente aparición de «{title}» no lleva copia de un adjunto de su descripción: sigue apuntando a los de la anterior"
            : "La siguiente aparición de «{title}» no lleva copia de {n} adjuntos de su descripción: sigue apuntando a los de la anterior",
          p: { title: r.src.title, n: res.skipped.length },
        },
        projectId: r.src.projectId,
        details: { taskId: r.toTaskId, fromTaskId: r.fromTaskId, skipped: res.skipped.map((s) => ({ name: s.name, size: s.size, reason: s.reason })) },
      });
    }
  });
  // Solo si nadie la ha cambiado entretanto (la descripción sigue siendo la copiada).
  if (ids.length) await db.$executeRaw`UPDATE "Task" AS t SET "description" = d.a FROM unnest(${ids}::text[], ${before}::text[], ${after}::text[]) AS d(id, b, a) WHERE t."id" = d.id AND t."description" = d.b`;
}

interface SpawnOptions {
  asDone?: boolean;
  /** Se rellena con las tareas cuya siguiente aparición no se ha podido crear. */
  missed?: { id: string; title: string }[];
}

/**
 * Crea la siguiente aparición de las tareas recurrentes que se acaban de terminar (movidas a una columna
 * «terminada») o archivar. Es idempotente: `recurrenceFromId` es único, así que de cada tarea solo sale una
 * siguiente, aunque se mueva varias veces, se archive después de terminarla o dos personas lo hagan a la vez.
 *
 * La nueva copia lleva los mismos campos (subtareas sin marcar; sin comentarios ni historial; el entregable solo si no
 * ha vencido, y de los adjuntos solo copia de los que cita la descripción: copyDescriptionAttachments),
 * la misma repetición y la fecha límite que marca la regla. Va al final de la primera columna no terminada
 * o, si la tarea no estaba en una terminada (p. ej. se archivó desde «En curso»), de su misma columna.
 * Deshacer la acción que la provocó quita también la copia (operación inversa anotada aquí).
 * `titles` (taskId → título) sustituye al guardado: el despliegue de una release antepone un código al título
 * y la siguiente aparición debe nacer con el original.
 * `asDone`: las tareas cuentan como terminadas aunque su columna no lo sea (el despliegue de una release con destino
 * «Archivar» las archiva desde la columna de la release): la siguiente va a la primera columna no terminada, como al
 * terminarlas, y no a la de la release (que entraría en la próxima release sin hacerse).
 *
 * Lo que no depende de cada tarea (columnas de rutina, primera columna abierta, tope de tareas, roles de las columnas,
 * responsables) se lee una vez para todo el lote; cada tarea conserva su transacción corta (columna bloqueada, tope de
 * sesiones de un «Programa del curso», idempotencia por `recurrenceFromId`). `actorId` null: sin nadie de la app que la
 * cree (lo hecho desde «Compartir fuera» sin responsable ni autor de la web activos): la siguiente nace sin autor.
 * Un grupo que no se puede crear ni al segundo intento se anota en Logs y en `missed`, sin parar a los demás.
 */
export async function spawnRecurrences(taskIds: string[], actorId: string | null, titles?: Map<string, string>, opts: SpawnOptions = {}): Promise<BoardTask[]> {
  if (!taskIds.length) return [];
  const sources = await db.task.findMany({
    where: { id: { in: taskIds }, recurrence: { not: "NONE" }, recurrenceNext: null },
    orderBy: [{ column: { position: "asc" } }, { position: "asc" }],
    select: {
      id: true, projectId: true, columnId: true, title: true, description: true, kindId: true, color: true, linkUrl: true,
      assigneeId: true, dueDate: true, startDate: true, cost: true, estimatedHours: true, priority: true, client: true, deliverableId: true, recurrence: true, recurrenceDay: true,
      routineColumnId: true,
      deliverable: { select: { dueDate: true } },
      column: { select: { isDone: true, role: true } },
      labels: { select: { labelId: true } },
      _count: { select: { releases: true } },
      subtasks: { orderBy: [{ position: "asc" }, { id: "asc" }], select: { title: true, position: true } },
    },
  });
  if (!sources.length) return [];
  const today = todayIso(appTimeZone());
  const created: string[] = [];
  const projectIds = [...new Set(sources.map((s) => s.projectId))];
  const [routineOf, openCols, activeCounts] = await Promise.all([
    routineColumnsOf(sources),
    // Primera columna no terminada de cada proyecto (la primera por posición de cada uno).
    db.column.findMany({ where: { projectId: { in: projectIds }, isDone: false }, orderBy: [{ projectId: "asc" }, { position: "asc" }], distinct: ["projectId"], select: { id: true, projectId: true } }),
    // Tareas activas por proyecto: se cuentan una vez y se suman las que van naciendo (antes, un COUNT por tarea).
    db.task.groupBy({ by: ["projectId"], where: { projectId: { in: projectIds }, archivedAt: null }, _count: { _all: true } }),
  ]);
  const firstOpen = new Map(openCols.map((c) => [c.projectId, c.id]));
  const active = new Map(activeCounts.map((r) => [r.projectId, r._count._all]));
  const plan = sources.map((src) => {
    const routine = routineOf(src);
    // Rutinas: si la tarea vive (o vivió) en una columna ROUTINES, la siguiente aparición va a su columna destino.
    const columnId = routine ? routine.targetId : src.column.isDone || opts.asDone ? (firstOpen.get(src.projectId) ?? src.columnId) : src.columnId;
    return { src, routine, columnId };
  });
  // Solo las columnas «Programa del curso» tienen tope de sesiones: las demás van en lote. Leído fuera de la transacción,
  // solo sirve para repartir: el tope lo deciden createOne y createMany con la columna bloqueada (una columna puede pasar
  // a PROGRAM entre esta lectura y el alta).
  const targetCols = await db.column.findMany({
    where: { id: { in: [...new Set(plan.map((p) => p.columnId))] } },
    select: { id: true, projectId: true, role: true, assigneeId: true, assignDueDays: true },
  });
  const programCols = new Set(targetCols.filter((c) => c.role === "PROGRAM").map((c) => c.id));

  // Columnas «Asignación a persona» de destino: la aparición nace de su persona (fecha no hace falta: siempre lleva la de
  // la regla de repetición). Se lee en la transacción que la crea (`fresh`), solo en las que asignan: en columnas normales,
  // ninguna consulta más.
  const assignCols = new Set(targetCols.filter((c) => c.assigneeId).map((c) => c.id));
  const assignRules = new Map<string, ColumnAssignment | null>();

  /** Centinela de createMany: una columna del lote es ya «Programa del curso» (se repite una a una). */
  const PROGRAM_SINCE_READ = new Error("program-column");

  type Item = (typeof plan)[number] & { data: Omit<Prisma.TaskCreateManyInput, "position"> };

  /**
   * Lo que pudo cambiar desde que se leyó la tarea, ya dentro de la transacción: quién puede seguir siendo responsable (o la
   * persona de la columna), las etiquetas que siguen existiendo, el tipo y el entregable. Con lo leído fuera, borrar a la vez
   * una etiqueta o un tipo hacía fallar el alta cuando la tarjeta ya estaba en «Hecho», y la serie se cortaba.
   */
  const fresh = async (tx: Prisma.TransactionClient, items: Item[]): Promise<Item[]> => {
    for (const c of new Set(items.map((i) => i.columnId))) if (assignCols.has(c)) assignRules.set(c, await columnAssignment(tx, c));
    const can = new Map<string, Set<string>>();
    for (const p of new Set(items.map((i) => i.src.projectId))) can.set(p, await lockAssignable(tx, p, items.filter((i) => i.src.projectId === p).map((i) => i.src.assigneeId)));
    // KEY SHARE: quien borra una de estas filas termina antes (y ya no sale aquí) o espera a que nazca la aparición.
    const alive = async (table: "Label" | "TaskKind" | "Deliverable", ids: (string | null | undefined)[]) => {
      const wanted = [...new Set(ids.filter((id): id is string => !!id))].sort();
      return new Set(wanted.length ? (await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM ${Prisma.raw(`"${table}"`)} WHERE "id" = ANY(${wanted}::text[]) ORDER BY "id" FOR KEY SHARE`).map((x) => x.id) : []);
    };
    const labels = await alive("Label", items.flatMap((i) => i.src.labels.map((l) => l.labelId)));
    await alive("TaskKind", items.map((i) => i.data.kindId));
    const deliverables = await alive("Deliverable", items.map((i) => i.data.deliverableId));
    // Al borrar u ocultar un tipo, sus tareas pasan a otro: el que tenga ahora la que se ha terminado.
    const kindNow = new Map((await tx.task.findMany({ where: { id: { in: items.map((i) => i.src.id) } }, select: { id: true, kindId: true } })).map((x) => [x.id, x.kindId]));
    return items.map((i) => ({
      ...i,
      src: { ...i.src, labels: i.src.labels.filter((l) => labels.has(l.labelId)) },
      data: {
        ...i.data,
        kindId: kindNow.get(i.src.id) ?? i.data.kindId,
        deliverableId: i.data.deliverableId && deliverables.has(i.data.deliverableId) ? i.data.deliverableId : null,
        assigneeId: assignRules.get(i.columnId)?.assigneeId ?? (i.src.assigneeId && can.get(i.src.projectId)!.has(i.src.assigneeId) ? i.src.assigneeId : null),
      },
    }));
  };

  /** Una aparición en su propia transacción (columnas «Programa del curso», que tienen tope, y reintentos). */
  const createOne = async (item: Item): Promise<string | null> => {
    const { src, columnId } = item;
    try {
      // Al final de la columna, con la columna bloqueada (sin compartir posición con otra tarea).
      const next = await db.$transaction(async (tx) => {
        await lockColumns(tx, [columnId]);
        // Columna «Programa del curso» en el tope de sesiones: tampoco nace (igual que con el tope del proyecto). El rol se
        // lee aquí, con la columna bloqueada (no vale programCols, leído antes y fuera de la transacción).
        if (await columnRoomProblem(tx, columnId, 1)) return null;
        const last = await lastPositionIn(tx, columnId);
        const [now] = await fresh(tx, [item]);
        return tx.task.create({
          data: {
            ...now!.data,
            position: (last ?? 0) + POSITION_STEP,
            labels: { create: now!.src.labels.map((l) => ({ labelId: l.labelId })) },
            subtasks: { create: src.subtasks.map((s) => ({ title: s.title, position: s.position })) },
          },
          select: { id: true },
        });
      });
      if (!next) {
        logEvent({
          level: "warn", category: "system", action: "recurrence.skippedColumnLimit",
          label: { k: "No se creó la siguiente aparición de «{title}»: su columna tiene el máximo de sesiones", p: { title: src.title } },
          details: { taskId: src.id, projectId: src.projectId, columnId },
        });
        return null;
      }
      return next.id;
    } catch (err) {
      // Otra petición ya creó la siguiente aparición de esta tarea: nada que hacer.
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") return null;
      throw err;
    }
  };

  /**
   * Varias apariciones (de columnas sin tope de sesiones) en una transacción: las columnas bloqueadas, una posición
   * final por columna y tres INSERT para todas (tareas, etiquetas y subtareas), en el orden del lote. Si otra petición
   * ha creado a la vez la siguiente de alguna (índice único de `recurrenceFromId`), no se crea ninguna del grupo y se
   * repite una a una, que salta solo esa. Igual si alguna columna ha pasado a «Programa del curso» desde que se leyó
   * programCols: una a una, cada una con su comprobación del tope.
   */
  const createMany = async (batch: Item[]): Promise<(string | null)[]> => {
    try {
      return await db.$transaction(async (tx) => {
        const cols = [...new Set(batch.map((i) => i.columnId))];
        await lockColumns(tx, cols);
        if (await tx.column.count({ where: { id: { in: cols }, role: "PROGRAM" } })) throw PROGRAM_SINCE_READ;
        // Con la columna ya bloqueada, como en createOne: su persona es la de ahora, y las personas se bloquean después.
        const items = await fresh(tx, batch);
        const pos = new Map<string, number>();
        for (const c of cols) pos.set(c, (await lastPositionIn(tx, c)) ?? 0);
        const rows = await tx.task.createManyAndReturn({
          data: items.map((i) => {
            const position = pos.get(i.columnId)! + POSITION_STEP;
            pos.set(i.columnId, position);
            return { ...i.data, position };
          }),
          select: { id: true, recurrenceFromId: true },
        });
        const idOf = new Map(rows.map((r) => [r.recurrenceFromId, r.id]));
        const labels = items.flatMap((i) => i.src.labels.map((l) => ({ taskId: idOf.get(i.src.id)!, labelId: l.labelId })));
        if (labels.length) await tx.taskLabel.createMany({ data: labels });
        const subtasks = items.flatMap((i) => i.src.subtasks.map((s) => ({ taskId: idOf.get(i.src.id)!, title: s.title, position: s.position })));
        if (subtasks.length) await tx.subtask.createMany({ data: subtasks });
        return items.map((i) => idOf.get(i.src.id) ?? null);
      });
    } catch (err) {
      if (err !== PROGRAM_SINCE_READ && !(err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002")) throw err;
      const out: (string | null)[] = [];
      for (const item of batch) out.push(await createOne(item));
      return out;
    }
  };

  let pending: Item[] = [];
  const spawned: { src: Item["src"]; id: string }[] = [];
  const settle = (items: Item[], ids: (string | null)[]) => {
    ids.forEach((id, i) => {
      if (id) {
        created.push(id);
        spawned.push({ src: items[i]!.src, id });
        addUndo({ t: "task.remove", id, next: true });
      } else {
        // No nació: deja de contar para el tope del proyecto.
        const projectId = items[i]!.src.projectId;
        active.set(projectId, (active.get(projectId) ?? 1) - 1);
      }
    });
  };
  /**
   * El movimiento ya está guardado: un fallo aquí no puede darlo por fallido. Un choque pasajero (interbloqueo, base ocupada)
   * se arregla repitiendo, que no duplica nada (`recurrenceFromId` es único); si no, se anota y la serie se avisa.
   */
  const settleSafely = async (items: Item[], create: () => Promise<(string | null)[]>) => {
    let ids: (string | null)[];
    try {
      ids = await create();
    } catch {
      needOwnRefresh();
      try {
        ids = await create();
      } catch (err) {
        const titled = items.map((i) => ({ id: i.src.id, title: i.src.title }));
        opts.missed?.push(...titled);
        logMissed(titled, items[0]!.src.projectId, err);
        ids = items.map(() => null);
      }
    }
    settle(items, ids);
  };
  const flush = async () => {
    if (!pending.length) return;
    const items = pending;
    pending = [];
    await settleSafely(items, () => createMany(items));
  };

  for (const entry of plan) {
    const { src, routine, columnId } = entry;
    if (src.recurrence === "NONE") continue;
    // Proyecto en el tope de tareas activas: no nace la siguiente aparición (y mover la tarjeta no falla).
    if ((active.get(src.projectId) ?? 0) >= MAX_ACTIVE_TASKS_PER_PROJECT) {
      logEvent({
        level: "warn", category: "system", action: "recurrence.skippedCap",
        label: { k: "No se creó la siguiente aparición de «{title}»: el proyecto tiene el máximo de tareas activas", p: { title: src.title } },
        details: { taskId: src.id, projectId: src.projectId },
      });
      continue;
    }
    active.set(src.projectId, (active.get(src.projectId) ?? 0) + 1);
    const dueIso = nextOccurrenceDue(src.recurrence, src.recurrenceDay, dateToIso(src.dueDate), today);
    const dueDate = isoToDate(dueIso);
    // La fecha de inicio se desplaza los mismos días que la límite (sin límite no hay referencia: queda vacía).
    const oldDue = dateToIso(src.dueDate);
    const oldStart = dateToIso(src.startDate);
    const startDate = oldStart && oldDue && dueIso ? isoToDate(addDaysIso(oldStart, daysBetween(oldDue, dueIso))) : null;
    // El entregable se hereda mientras no haya vencido (hoy, en la zona de la app, aún vale): la siguiente aparición de una
    // tarea semanal no debe colgar de un entregable que ya pasó.
    const deliverableDue = dateToIso(src.deliverable?.dueDate);
    const deliverableId = deliverableDue && deliverableDue < today ? null : src.deliverableId;
    const item: Item = {
      ...entry,
      data: {
        projectId: src.projectId,
        columnId,
        title: titles?.get(src.id) ?? withoutReleaseCodes(src.title, src._count.releases),
        description: src.description,
        kindId: src.kindId,
        color: src.color,
        linkUrl: src.linkUrl,
        assigneeId: src.assigneeId,
        deliverableId,
        dueDate,
        startDate,
        cost: src.cost,
        costPaid: false,
        estimatedHours: src.estimatedHours,
        actualHours: null,
        priority: src.priority,
        client: src.client,
        recurrence: src.recurrence,
        recurrenceDay: src.recurrenceDay,
        recurrenceFromId: src.id,
        routineColumnId: routine?.columnId ?? null,
        createdById: actorId,
      },
    };
    if (programCols.has(columnId)) {
      // Con tope de sesiones, de una en una y en orden (lo pendiente antes).
      await flush();
      await settleSafely([item], async () => [await createOne(item)]);
    } else {
      pending.push(item);
      if (pending.length >= SPAWN_BATCH) await flush();
    }
  }
  await flush();
  // Las que una columna «Asignación a persona» ha dado a otra persona: un aviso por columna (como cualquier asignación).
  const handedOver = new Map<ColumnAssignment, AssigneeChange[]>();
  const columnOf = new Map(plan.map((p) => [p.src.id, p.columnId]));
  for (const { src, id } of spawned) {
    const rule = assignRules.get(columnOf.get(src.id)!);
    if (rule && rule.assigneeId !== src.assigneeId) (handedOver.get(rule) ?? handedOver.set(rule, []).get(rule)!).push({ taskId: id, from: null });
  }
  for (const [rule, rows] of handedOver) {
    await notifyAssigned(rule, rows, actorId).catch((err) => console.error("[recurrence] aviso de asignación", err));
  }
  // Las demás pestañas piden también las apariciones nuevas (canal en vivo; fuera de una acción no hace nada).
  noteTasks(created);
  // Las apariciones ya están guardadas: si copiar los adjuntos de la descripción falla, se anota y el movimiento sigue
  // siendo un éxito (las descripciones conservan la referencia a los de la anterior).
  await copyDescriptionAttachments(spawned).catch((err) =>
    logEvent({ level: "error", category: "system", action: "recurrence.attachmentsSkipped", label: { k: "No se copiaron los adjuntos de la descripción: {error}", p: { error: logError(err) } } }),
  );
  // En el orden en que nacieron; varias, con una sola lectura para todas (antes, una por tarea).
  if (created.length <= 1) return Promise.all(created.map((id) => loadBoardTask(id)));
  const byId = new Map((await loadBoardTasksByIds(created)).map((t) => [t.id, t]));
  return created.map((id) => byId.get(id)).filter((t): t is BoardTask => !!t);
}

function logMissed(tasks: { id: string; title: string }[], projectId: string, err: unknown): void {
  logEvent({
    level: "error", category: "system", action: "recurrence.failed",
    label: tasks.length === 1
      ? { k: "No se pudo crear la siguiente aparición de «{title}»: {error}", p: { title: tasks[0]!.title, error: logError(err) } }
      : { k: "No se pudo crear la siguiente aparición de {n} tareas que se repiten: {error}", p: { n: tasks.length, error: logError(err) } },
    projectId,
    details: { taskIds: tasks.map((x) => x.id) },
  });
}

/**
 * `spawnRecurrences` para una acción que ya ha guardado su cambio (terminar o archivar): nunca la da por fallida. Lo que no
 * se haya podido crear llega en `spawnNotice`, el aviso para quien la hizo. `pick`: filtro que también lee de la base.
 */
export async function spawnNext(
  taskIds: string[], actorId: string | null, opts: { titles?: Map<string, string>; asDone?: boolean; pick?: (ids: string[]) => Promise<string[]> } = {},
): Promise<{ spawned: BoardTask[]; spawnNotice?: string }> {
  let missed: { id: string; title: string }[] = [];
  const run = async () => spawnRecurrences(opts.pick ? await opts.pick(taskIds) : taskIds, actorId, opts.titles, { asDone: opts.asDone, missed });
  let spawned: BoardTask[] = [];
  try {
    spawned = await run();
  } catch {
    // Falló una lectura de antes o de después de crearlas: la segunda vez solo se crean las que falten.
    needOwnRefresh();
    missed = [];
    try {
      spawned = await run();
    } catch (err) {
      const left = await db.task.findMany({ where: { id: { in: opts.pick ? await opts.pick(taskIds) : taskIds }, recurrence: { not: "NONE" }, recurrenceNext: null }, select: { id: true, title: true, projectId: true } });
      if (left.length) logMissed(left, left[0]!.projectId, err);
      missed = left;
    }
  }
  if (!missed.length) return { spawned };
  const t = await getT();
  return {
    spawned,
    spawnNotice: missed.length === 1
      ? t("No se ha podido crear la siguiente aparición de «{title}». Devuelve la tarea a su columna y termínala otra vez para crearla.", { title: mentionsToPlain(opts.titles?.get(missed[0]!.id) ?? missed[0]!.title) })
      : t("No se ha podido crear la siguiente aparición de {n} tareas. Devuélvelas a su columna y termínalas otra vez para crearla.", { n: missed.length }),
  };
}
