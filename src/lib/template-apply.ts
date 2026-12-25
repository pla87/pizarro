import "server-only";
// «Aplicar plantilla» a un proyecto que ya existe: se ejecuta el plan de template-apply-core.ts en una sola transacción
// (o todo o nada) y se guarda antes una instantánea de lo que había (ProjectTemplateChange, una por proyecto) para poder
// deshacerlo durante TEMPLATE_UNDO_HOURS. El deshacer normal (lib/undo.ts) no encaja: sus operaciones son de tareas y
// columnas, se aplican una a una (no en bloque) y no cubren tipos, etiquetas, tipos ocultos ni campos; por eso el cambio
// de plantilla tiene su propio «Deshacer el cambio de plantilla» en los ajustes, también de una sola transacción.
//
// Reglas que se cumplen siempre: nada que tenga tareas se borra (columnas, tipos y etiquetas se comprueban otra vez dentro
// de la transacción, ya bloqueados), las tareas no se pierden ni se crean, y los roles únicos no se repiten.
import type { Prisma } from "@/generated/prisma/client";
import { columnsLockName } from "./advisory-locks";
import { lockProject, touchProject } from "./caps";
import { assertProgramColumnsFit } from "./column-capacity";
import { markTemplateChangeSpent } from "./template-apply-rate";
import { EVERGREEN_COLUMN_ROLES, liveColumnRole, TEMPLATE_KINDS, UNIQUE_COLUMN_ROLES, type ColumnRoleValue } from "./constants";
import { db } from "./db";
import { EDIT_CONFLICT_CODE } from "./edit-conflict-core";
import { AppError } from "./errors";
import { lockKindScope } from "./kind-lock";
import { localizeGeneralKind } from "./kinds-localize";
import { POSITION_STEP } from "./positions";
import { normalizeTaskFields } from "./task-fields";
import { lastPositionIn, lockColumns, lockTaskRows, setTaskColumnPositions } from "./task-positions";
import {
  planAdd, planReplace, TEMPLATE_UNDO_HOURS,
  type AddPlan, type ApplyChoices, type ApplyMode, type ApplyTemplateShape, type ProjectShape, type ReplacePlan, shapeVersion,
} from "./template-apply-core";
import type { Locale } from "@/i18n/shared";
import { getT } from "@/i18n/server";
import type { ColumnRole } from "@/generated/prisma/client";
import { cutText } from "./graphemes";
import { labelKey } from "./name-spaces";
import { revokeUnsharedLinks } from "./share-out-core";
import { assignOnEnter, type AssignOnEnterResult } from "./column-assign";
import { dateToIso, isoToDate } from "./dates";

type Tx = Prisma.TransactionClient;
type Client = Tx | typeof db;

interface ColumnSnap { id: string; name: string; position: number; role: string; isDone: boolean; waitingDays: number | null; routineTargetColumnId: string | null; wipLimit: number | null; planCount?: number; assigneeId?: string | null; assignDueDays?: number | null; defaultKindId?: string | null }
interface KindSnap { id: string; name: string; color: string; position: number; titleTemplate: string; descriptionTemplate: string; subtaskTemplate: string[]; createdAt: string }
/**
 * Tarea que el cambio tocó: lo que tenía (columna, posición, tipo, fija) y adónde fue (null = no cambió eso). Si al unirse a
 * una columna «Asignación a persona» pasó a su persona: `a`/`d`, responsable y fecha límite que tenía; `ta`/`td`, los
 * que recibió (el deshacer solo los devuelve si siguen así).
 */
interface TaskSnap { id: string; c: string; p: number; k: string; e: boolean; ee: number; tc: string | null; tk: string | null; a?: string | null; d?: string | null; ta?: string; td?: string | null }

/** Lo que había antes del cambio y lo que creó (lo necesario para deshacerlo). */
interface TemplateChangeSnapshot {
  v: 1;
  columns: ColumnSnap[];
  createdColumns: string[];
  kinds: KindSnap[];
  createdKinds: string[];
  hidden: string[];
  labels: { id: string; name: string; color: string }[];
  createdLabels: string[];
  createdReleaseTemplates: string[];
  taskFields: string[];
  tasks: TaskSnap[];
  /** Project.templateKey de antes (el deshacer lo devuelve); las instantáneas anteriores a guardarlo no lo traen. */
  templateKey?: string | null;
  /**
   * Cómo lo dejó el cambio: deshacer solo devuelve lo que sigue así (lo que alguien haya cambiado después se queda). Las
   * instantáneas anteriores a guardarlo no lo traen: se devuelve todo.
   */
  after?: Pick<TemplateChangeSnapshot, "columns" | "hidden" | "taskFields" | "templateKey"> & { kinds: { id: string; position: number }[]; labels: string[] };
}

/** Lo que va junto en una columna: su rol y los ajustes de ese rol. Si alguien cambió algo de esto después, se queda todo. */
const ROLE_KEYS = ["role", "assigneeId", "assignDueDays", "waitingDays", "routineTargetColumnId"] as const;

/** Lo de antes, menos lo que alguien quitó después del cambio, más lo que añadió (campos y tipos ocultos). */
function mergeLater(before: readonly string[], after: readonly string[] | undefined, now: readonly string[]): string[] {
  if (!after) return [...before];
  const [was, is] = [new Set(after), new Set(now)];
  return [...new Set([...before.filter((x) => is.has(x) || !was.has(x)), ...now.filter((x) => !was.has(x))])];
}

/** Lo que una columna de plantilla dice por su nombre: su «Tipo por defecto» y, en «Rutinas», la columna de destino. */
type ByName = { columnId: string; defaultKind?: string | null; routineTarget?: string | null };

/**
 * Pone en cada columna lo que su plantilla dice por el nombre, ya con los tipos y las columnas creados. Lo usan crear un
 * proyecto con plantilla y «Aplicar plantilla».
 */
export async function setColumnsByName(tx: Tx, projectId: string, wanted: ByName[], locale: Locale): Promise<void> {
  await setColumnDefaultKinds(tx, projectId, wanted.map((w) => ({ columnId: w.columnId, kind: w.defaultKind })), locale);
  await setRoutineTargets(tx, projectId, wanted);
}

/** Destino de las rutinas, con las reglas de elegirlo a mano (setColumnRoutineTarget): ni terminada ni otra de rutinas. Si no hay ninguna que valga, se queda como estaba. */
async function setRoutineTargets(tx: Tx, projectId: string, wanted: ByName[]): Promise<void> {
  const list = wanted.filter((w) => w.routineTarget?.trim());
  if (!list.length) return;
  const columns = await tx.column.findMany({ where: { projectId }, orderBy: [{ position: "asc" }, { id: "asc" }], select: { id: true, name: true, role: true, isDone: true } });
  const routines = new Set(columns.filter((c) => c.role === "ROUTINES").map((c) => c.id));
  for (const w of list) {
    const target = columns.find((c) => labelKey(c.name) === labelKey(w.routineTarget!) && !c.isDone && !routines.has(c.id));
    if (target && routines.has(w.columnId)) await tx.column.update({ where: { id: w.columnId }, data: { routineTargetColumnId: target.id }, select: { id: true } });
  }
}

/**
 * «Tipo por defecto» de las columnas de una plantilla (por el nombre del tipo, sin distinguir mayúsculas): un tipo propio
 * del proyecto o, si no hay, uno general que el proyecto usa (por su nombre guardado o el traducido). Si no hay ninguno, la
 * columna se queda como estaba.
 */
async function setColumnDefaultKinds(tx: Tx, projectId: string, wanted: { columnId: string; kind: string | null | undefined }[], locale: Locale): Promise<void> {
  const list = wanted.filter((w): w is { columnId: string; kind: string } => !!w.kind?.trim());
  if (!list.length) return;
  const kinds = await tx.taskKind.findMany({
    where: { OR: [{ projectId }, { projectId: null, hiddenIn: { none: { projectId } } }] },
    orderBy: [{ projectId: { sort: "asc", nulls: "last" } }, { position: "asc" }, { createdAt: "asc" }],
    select: { id: true, name: true, projectId: true },
  });
  const key = (n: string) => n.trim().toLowerCase();
  const byName = new Map<string, string>();
  // Primero los propios (ganan a un general del mismo nombre); después los generales por su nombre y por el traducido.
  for (const k of kinds) if (!byName.has(key(k.name))) byName.set(key(k.name), k.id);
  for (const k of kinds) if (k.projectId === null && !byName.has(key(localizeGeneralKind(k, locale).name))) byName.set(key(localizeGeneralKind(k, locale).name), k.id);
  for (const w of list) {
    const kindId = byName.get(key(w.kind));
    if (kindId) await tx.column.update({ where: { id: w.columnId }, data: { defaultKindId: kindId }, select: { id: true } });
  }
}

/** Candados del cambio de plantilla y de su deshacer: columnas, tipos y la fila del proyecto (etiquetas), en este orden. */
async function lockStructure(tx: Tx, projectId: string): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${columnsLockName(projectId)}))`;
  await lockKindScope(tx, projectId);
  await lockProject(tx, projectId);
}

/** Estado actual del proyecto para el asistente (y para volver a planificar dentro de la transacción). */
export async function loadProjectShape(client: Client, projectId: string, locale: Locale): Promise<ProjectShape> {
  const project = await client.project.findUniqueOrThrow({ where: { id: projectId }, select: { taskFields: true } });
  const columns = await client.column.findMany({ where: { projectId }, orderBy: [{ position: "asc" }, { id: "asc" }], select: { id: true, name: true, role: true, isDone: true, wipLimit: true } });
  const columnCounts = await client.$queryRaw<{ columnId: string; active: number; archived: number }[]>`
    SELECT "columnId", count(*) FILTER (WHERE "archivedAt" IS NULL)::int AS active, count(*) FILTER (WHERE "archivedAt" IS NOT NULL)::int AS archived
    FROM "Task" WHERE "projectId" = ${projectId} GROUP BY "columnId"`;
  const kinds = await client.taskKind.findMany({
    where: { OR: [{ projectId: null }, { projectId }] },
    orderBy: [{ projectId: { sort: "asc", nulls: "first" } }, { position: "asc" }, { createdAt: "asc" }],
    select: { id: true, name: true, projectId: true },
  });
  const hidden = new Set((await client.projectHiddenKind.findMany({ where: { projectId }, select: { kindId: true } })).map((h) => h.kindId));
  const kindCounts = await client.$queryRaw<{ kindId: string; n: number }[]>`SELECT "kindId", count(*)::int AS n FROM "Task" WHERE "projectId" = ${projectId} GROUP BY "kindId"`;
  const labels = await client.label.findMany({ where: { projectId }, orderBy: { name: "asc" }, select: { id: true, name: true } });
  const labelCounts = await client.$queryRaw<{ labelId: string; n: number }[]>`
    SELECT tl."labelId", count(*)::int AS n FROM "TaskLabel" tl JOIN "Label" l ON l."id" = tl."labelId" WHERE l."projectId" = ${projectId} GROUP BY tl."labelId"`;
  const releaseTemplates = await client.projectReleaseTemplate.findMany({ where: { projectId }, select: { kind: true, name: true } });
  // Tareas fijas (pocas: solo caben en las columnas de release y de plan), para que el resumen diga cuáles pasan a normales.
  const evergreen = await client.task.findMany({ where: { projectId, evergreen: true }, orderBy: [{ position: "asc" }, { id: "asc" }], select: { id: true, title: true, columnId: true } });
  const byColumn = new Map(columnCounts.map((c) => [c.columnId, c]));
  const byKind = new Map(kindCounts.map((k) => [k.kindId, k.n]));
  const byLabel = new Map(labelCounts.map((l) => [l.labelId, l.n]));
  return {
    columns: columns.map((c) => ({ ...c, active: byColumn.get(c.id)?.active ?? 0, archived: byColumn.get(c.id)?.archived ?? 0 })),
    kinds: kinds.map((k) => ({
      id: k.id, name: k.name, label: k.projectId === null ? localizeGeneralKind(k, locale).name : k.name,
      general: k.projectId === null, hidden: hidden.has(k.id), tasks: byKind.get(k.id) ?? 0,
    })),
    labels: labels.map((l) => ({ ...l, tasks: byLabel.get(l.id) ?? 0 })),
    releaseTemplates,
    taskFields: normalizeTaskFields(project.taskFields),
    evergreen,
  };
}

/** Instantánea de lo que hay ahora (antes de tocar nada). */
async function takeSnapshot(tx: Tx, projectId: string): Promise<TemplateChangeSnapshot> {
  const columns = await tx.column.findMany({ where: { projectId }, select: { id: true, name: true, position: true, role: true, isDone: true, waitingDays: true, routineTargetColumnId: true, wipLimit: true, planCount: true, assigneeId: true, assignDueDays: true, defaultKindId: true } });
  const kinds = await tx.taskKind.findMany({ where: { projectId }, select: { id: true, name: true, color: true, position: true, titleTemplate: true, descriptionTemplate: true, subtaskTemplate: true, createdAt: true } });
  const hidden = await tx.projectHiddenKind.findMany({ where: { projectId }, select: { kindId: true } });
  const labels = await tx.label.findMany({ where: { projectId }, select: { id: true, name: true, color: true } });
  const project = await tx.project.findUniqueOrThrow({ where: { id: projectId }, select: { taskFields: true, templateKey: true } });
  return {
    v: 1,
    columns,
    createdColumns: [],
    kinds: kinds.map((k) => ({ ...k, createdAt: k.createdAt.toISOString() })),
    createdKinds: [],
    hidden: hidden.map((h) => h.kindId),
    labels,
    createdLabels: [],
    createdReleaseTemplates: [],
    taskFields: project.taskFields,
    tasks: [],
    templateKey: project.templateKey,
  };
}

/** Lo que se hizo, para el registro y el aviso. */
interface ApplyResult {
  mode: ApplyMode;
  movedTasks: number;
  retypedTasks: number;
  addedColumns: number;
  removedColumns: number;
  addedKinds: number;
  addedLabels: number;
  /** Tipos generales que vuelven a verse y tareas fijas que pasan a normales. */
  shownGenerals: number;
  unpinnedTasks: number;
  /** Tareas que han pasado a la persona de una columna «Asignación a persona» (para avisarla al terminar). */
  handedOver?: AssignOnEnterResult[];
}

/**
 * Aplica la plantilla al proyecto en una transacción, con la instantánea para deshacer. El plan se vuelve a calcular aquí,
 * con los datos ya bloqueados: lo que el asistente enseñó puede haber cambiado (otra persona movió tareas o creó columnas).
 */
export async function applyTemplateToProject(opts: {
  projectId: string; userId: string; locale: Locale; templateName: string; template: ApplyTemplateShape; mode: ApplyMode; choices?: Partial<ApplyChoices>;
  /** La plantilla que queda apuntada en el proyecto (Project.templateKey): al cambiarla siempre; al añadir, solo si no tenía. */
  templateKey?: string;
  /** Las columnas y los tipos sobre los que se vio el resumen (shapeVersion): si ya son otros, no se aplica. */
  seen?: string;
}): Promise<ApplyResult> {
  const { projectId, template, mode } = opts;
  return db.$transaction(async (tx) => {
    await lockStructure(tx, projectId);
    const shape = await loadProjectShape(tx, projectId, opts.locale);
    if (opts.seen !== undefined && opts.seen !== shapeVersion(shape)) {
      throw new AppError("Otra persona ha cambiado las columnas, los tipos o las etiquetas de este proyecto mientras tanto: revisa otra vez los cambios antes de aplicarlos.", 409, EDIT_CONFLICT_CODE);
    }
    const plan = mode === "ADD" ? planAdd(shape, template) : planReplace(shape, template, opts.choices);
    if (plan.errors.length) {
      const e = plan.errors[0]!;
      throw new AppError((await getT())(e.text, e.vars));
    }
    // Desde aquí el cambio ya se ejecuta: un error (aunque sea un aviso) gasta la reserva del límite (template-apply-rate.ts).
    try {
      const snap = await takeSnapshot(tx, projectId);
      const result = plan.mode === "ADD" ? await executeAdd(tx, projectId, plan, template, snap, opts.locale) : await executeReplace(tx, projectId, plan, template, shape, snap, opts.locale);
      await addCommon(tx, projectId, plan, snap);
      if (opts.templateKey && (mode === "REPLACE" || snap.templateKey == null) && opts.templateKey !== snap.templateKey) {
        await tx.project.update({ where: { id: projectId }, data: { templateKey: opts.templateKey }, select: { id: true } });
      }
      // Ninguna columna «Programa del curso» por encima del tope de sesiones (por el rol nuevo o por las tareas unidas).
      await assertProgramColumnsFit(tx, projectId, shape.columns);
      // «Compartir fuera»: una columna reutilizada que pasa a tener otro rol deja de compartir (su enlace se revoca y no
      // vuelve al deshacer el cambio de plantilla: el enlace solo se crea con «Generar web»).
      await revokeUnsharedLinks(tx, projectId);
      const left = await takeSnapshot(tx, projectId);
      snap.after = {
        columns: left.columns, hidden: left.hidden, taskFields: left.taskFields, templateKey: left.templateKey,
        kinds: left.kinds.map((k) => ({ id: k.id, position: k.position })), labels: left.labels.map((l) => l.id),
      };
      const data = { userId: opts.userId, templateName: cutText(opts.templateName, 200), mode, snapshot: snap as unknown as Prisma.InputJsonValue, createdAt: new Date() };
      await tx.projectTemplateChange.upsert({ where: { projectId }, create: { projectId, ...data }, update: data });
      return { ...result, addedLabels: plan.addLabels.length };
    } catch (err) {
      throw markTemplateChangeSpent(err);
    }
  }, { timeout: 120_000, maxWait: 15_000 });
}

/** Etiquetas, plantillas de release y campos: igual en los dos modos (en REPLACE, además, se quitan las etiquetas sin uso). */
async function addCommon(tx: Tx, projectId: string, plan: AddPlan | ReplacePlan, snap: TemplateChangeSnapshot): Promise<void> {
  if (plan.mode === "REPLACE" && plan.removeLabels.length) {
    // Solo las que siguen sin tareas (ya con la fila del proyecto bloqueada: nadie crea etiquetas a la vez).
    await tx.label.deleteMany({ where: { id: { in: plan.removeLabels }, projectId, tasks: { none: {} } } });
  }
  if (plan.addLabels.length) {
    const created = await tx.label.createManyAndReturn({ data: plan.addLabels.map((l) => ({ projectId, name: l.name, color: l.color })), skipDuplicates: true, select: { id: true } });
    snap.createdLabels = created.map((l) => l.id);
  }
  for (const kind of TEMPLATE_KINDS) {
    const list = plan.addReleaseTemplates.filter((r) => r.kind === kind);
    if (!list.length) continue;
    const last = await tx.projectReleaseTemplate.findFirst({ where: { projectId, kind }, orderBy: { position: "desc" }, select: { position: true } });
    const base = last?.position ?? 0;
    const created = await tx.projectReleaseTemplate.createManyAndReturn({
      data: list.map((r, i) => ({ projectId, kind, name: r.name, content: r.content, position: base + (i + 1) * POSITION_STEP })),
      select: { id: true },
    });
    snap.createdReleaseTemplates.push(...created.map((r) => r.id));
  }
  if (plan.addedFields.length) await tx.project.update({ where: { id: projectId }, data: { taskFields: plan.taskFields } });
}

/** Días de espera de una columna de la plantilla (solo con el rol «Esperando»). */
function waitingDaysOf(template: ApplyTemplateShape, c: { index: number; role: string }): number | null {
  return c.role === "WAITING" ? (template.columns[c.index]?.waitingDays ?? null) : null;
}

async function executeAdd(tx: Tx, projectId: string, plan: AddPlan, template: ApplyTemplateShape, snap: TemplateChangeSnapshot, locale: Locale): Promise<Omit<ApplyResult, "addedLabels">> {
  const byName: ByName[] = [];
  if (plan.addColumns.length) {
    const last = await tx.column.findFirst({ where: { projectId }, orderBy: { position: "desc" }, select: { position: true } });
    const base = last?.position ?? 0;
    const created = await tx.column.createManyAndReturn({
      data: plan.addColumns.map((c, i) => ({ projectId, name: c.name, role: c.role as ColumnRole, isDone: c.isDone, wipLimit: c.wipLimit, assignDueDays: c.role === "NONE" ? c.assignDueDays : null, waitingDays: waitingDaysOf(template, c), position: base + (i + 1) * POSITION_STEP })),
      select: { id: true, position: true },
    });
    snap.createdColumns = created.map((c) => c.id);
    // Su tipo por defecto y su destino, cuando ya existan los tipos de la plantilla (abajo). Por la posición: el orden de las filas
    // devueltas no está garantizado.
    const byPosition = new Map(created.map((c) => [c.position, c.id]));
    plan.addColumns.forEach((c, i) => {
      const columnId = byPosition.get(base + (i + 1) * POSITION_STEP);
      if (columnId) byName.push({ ...template.columns[c.index], columnId });
    });
  }
  if (plan.addKinds.length) {
    const last = await tx.taskKind.findFirst({ where: { projectId }, orderBy: { position: "desc" }, select: { position: true } });
    const base = last?.position ?? 0;
    const created = await tx.taskKind.createManyAndReturn({
      data: plan.addKinds.map((i, n) => {
        const k = template.kinds[i]!;
        return { projectId, name: k.name, color: k.color, titleTemplate: k.titleTemplate, descriptionTemplate: k.descriptionTemplate, subtaskTemplate: k.subtaskTemplate, position: base + (n + 1) * POSITION_STEP };
      }),
      select: { id: true },
    });
    snap.createdKinds = created.map((k) => k.id);
  }
  // Los generales que usa la plantilla vuelven a verse (la instantánea guarda los ocultos: el deshacer los vuelve a ocultar).
  if (plan.showGenerals.length) await tx.projectHiddenKind.deleteMany({ where: { projectId, kindId: { in: plan.showGenerals } } });
  await setColumnsByName(tx, projectId, byName, locale);
  return { mode: "ADD", movedTasks: 0, retypedTasks: 0, addedColumns: plan.addColumns.length, removedColumns: 0, addedKinds: plan.addKinds.length, shownGenerals: plan.showGenerals.length, unpinnedTasks: 0 };
}

async function executeReplace(tx: Tx, projectId: string, plan: ReplacePlan, template: ApplyTemplateShape, shape: ProjectShape, snap: TemplateChangeSnapshot, locale: Locale): Promise<Omit<ApplyResult, "addedLabels">> {
  const now = new Date();
  const tasks = new Map<string, TaskSnap>();
  const note = (rows: { id: string; columnId: string; position: number; kindId: string; evergreen: boolean; evergreenEvery: number }[]) => {
    for (const r of rows) if (!tasks.has(r.id)) tasks.set(r.id, { id: r.id, c: r.columnId, p: r.position, k: r.kindId, e: r.evergreen, ee: r.evergreenEvery, tc: null, tk: null });
  };
  const taskSelect = { id: true, columnId: true, position: true, kindId: true, evergreen: true, evergreenEvery: true } as const;
  const original = new Map(snap.columns.map((c) => [c.id, c]));

  // --- Columnas ------------------------------------------------------------------------------------------------------
  // Los roles únicos se quitan primero y se ponen al final: así ningún paso intermedio repite uno (índice único parcial).
  await tx.column.updateMany({ where: { projectId, role: { in: UNIQUE_COLUMN_ROLES as ColumnRole[] } }, data: { role: "NONE" } });
  const targetId: string[] = [];
  const created: string[] = [];
  for (const c of plan.columns) {
    if (c.reuse) targetId.push(c.reuse);
    else {
      const row = await tx.column.create({ data: { projectId, name: c.name, role: "NONE", isDone: c.isDone, wipLimit: c.wipLimit, assignDueDays: c.role === "NONE" ? c.assignDueDays : null, position: (c.index + 1) * POSITION_STEP }, select: { id: true } });
      targetId.push(row.id);
      created.push(row.id);
    }
  }
  snap.createdColumns = created;
  // Todas las columnas que reciben o ceden tareas se bloquean ya, una vez y en orden (lockColumns las ordena): «Mover a…»
  // toma columna → filas de tareas, y bloquear columnas dentro del bucle, con filas ya tomadas, podía cruzarse con él (40P01).
  await lockColumns(tx, [...targetId, ...plan.columns.flatMap((c) => c.absorb)]);
  await touchProject(tx, projectId);
  // Nombre, rol, orden y límite de cada columna final (antes de mover tareas: así los disparadores de la base de datos ven
  // ya el rol de su columna nueva); las conservadas, después y en su orden.
  const finals: { id: string; name?: string; isDone?: boolean; wipLimit?: number | null; assignDueDays?: number | null; waitingDays?: number; role: string; position: number }[] = [
    ...plan.columns.map((c, i) => ({
      id: targetId[i]!, name: c.name, isDone: c.isDone, ...(c.wipLimit !== null || !c.reuse ? { wipLimit: c.wipLimit } : {}),
      // «Asignación a persona»: el plazo de la plantilla si trae uno; la persona de la columna reutilizada se queda.
      ...(c.role === "NONE" && c.assignDueDays !== null ? { assignDueDays: c.assignDueDays } : {}),
      waitingDays: waitingDaysOf(template, c) ?? undefined,
      role: c.role, position: (i + 1) * POSITION_STEP,
    })),
    ...plan.kept.map((k, i) => ({ id: k.id, role: k.role, position: (plan.columns.length + i + 1) * POSITION_STEP })),
  ];
  for (const f of finals) {
    const before = original.get(f.id);
    const leaves = (role: string) => before?.role === role && f.role !== role;
    await tx.column.update({
      where: { id: f.id },
      data: {
        ...(f.name !== undefined ? { name: f.name } : {}),
        ...(f.isDone !== undefined ? { isDone: f.isDone } : {}),
        ...(f.wipLimit !== undefined ? { wipLimit: f.wipLimit } : {}),
        ...(f.assignDueDays !== undefined ? { assignDueDays: f.assignDueDays } : {}),
        waitingDays: f.waitingDays,
        // Con otro rol deja de ser «Asignación a persona» (es exclusivo con los demás roles), como al cambiarlo a mano.
        ...(f.role !== "NONE" ? { assigneeId: null, assignDueDays: null } : {}),
        role: f.role as ColumnRole,
        position: f.position,
        // Lo mismo que al cambiar el rol a mano (setColumnRole): el plazo de espera y el destino de rutinas son de su rol.
        ...(leaves("WAITING") ? { waitingDays: null } : {}),
        ...(leaves("ROUTINES") ? { routineTargetColumnId: null } : {}),
      },
    });
    // Una columna que pasa a «Esperando» cuenta la espera desde ahora (sin avisos de golpe por las tareas antiguas).
    if (f.role === "WAITING" && before?.role !== "WAITING") await tx.task.updateMany({ where: { columnId: f.id, archivedAt: null }, data: { columnEnteredAt: now, waitingNotifiedAt: null } });
  }
  // Tareas de las columnas que se unen a otra (archivadas incluidas): al final de la de destino, en su orden.
  let movedTasks = 0;
  const handedOver: AssignOnEnterResult[] = [];
  const order = new Map(shape.columns.map((c, i) => [c.id, i]));
  for (const [i, c] of plan.columns.entries()) {
    if (!c.absorb.length) continue;
    const target = targetId[i]!;
    const rows = await tx.task.findMany({ where: { projectId, columnId: { in: c.absorb } }, select: taskSelect });
    if (!rows.length) continue;
    rows.sort((a, b) => order.get(a.columnId)! - order.get(b.columnId)! || a.position - b.position || (a.id < b.id ? -1 : 1));
    await lockTaskRows(tx, rows.map((r) => r.id));
    note(rows);
    let pos = (await lastPositionIn(tx, target)) ?? 0;
    const moves = rows.map((r) => ({ id: r.id, position: (pos += POSITION_STEP) }));
    await setTaskColumnPositions(moves, target, { client: tx });
    // Las archivadas recuerdan de qué columna salieron (adónde vuelven al recuperarlas y qué dice «Archivadas»): la que
    // se quita ya no existe, así que pasan a ser de la columna a la que se ha unido (si no, volverían a la primera).
    await tx.task.updateMany({ where: { id: { in: rows.map((r) => r.id) }, archivedAt: { not: null }, archivedFromColumnId: { in: c.absorb } }, data: { archivedFromColumnId: target } });
    for (const r of rows) tasks.get(r.id)!.tc = target;
    // Entran en la columna: si es «Asignación a persona», pasan a su persona (como al moverlas allí a mano).
    const assigned = await assignOnEnter(tx, target, rows.map((r) => r.id));
    if (assigned) {
      const dated = new Set(assigned.dated);
      for (const b of assigned.before) {
        Object.assign(tasks.get(b.id)!, { a: b.assigneeId, d: b.dueDate, ta: assigned.rule.assigneeId, td: dated.has(b.id) ? assigned.dueDate : b.dueDate });
      }
      handedOver.push(assigned);
    }
    movedTasks += c.incoming;
  }
  // Columnas que se quitan: solo si de verdad están vacías (nunca se borra nada con tareas).
  const remove = [...plan.columns.flatMap((c) => c.absorb), ...plan.dropColumns];
  if (remove.length) {
    if (await tx.task.count({ where: { columnId: { in: remove } } })) throw new AppError("Los datos han cambiado mientras tanto. Recarga e inténtalo de nuevo.");
    await tx.column.deleteMany({ where: { id: { in: remove }, projectId } });
  }
  // Las tareas fijas solo existen en la columna de release y en las de plan de trabajo para IA (EVERGREEN_COLUMN_ROLES):
  // las que se quedan en otra columna pasan a normales.
  const stray = await tx.task.findMany({ where: { projectId, evergreen: true, column: { role: { notIn: [...EVERGREEN_COLUMN_ROLES] } } }, select: taskSelect });
  if (stray.length) {
    note(stray);
    await tx.task.updateMany({ where: { id: { in: stray.map((t) => t.id) } }, data: { evergreen: false, evergreenEvery: 1 } });
  }

  // --- Tipos ---------------------------------------------------------------------------------------------------------
  const newKind = new Map<number, string>();
  for (const [i, t] of plan.kindTargets.entries()) {
    if (!("create" in t)) continue;
    const k = template.kinds[i]!;
    const row = await tx.taskKind.create({
      data: { projectId, name: k.name, color: k.color, titleTemplate: k.titleTemplate, descriptionTemplate: k.descriptionTemplate, subtaskTemplate: k.subtaskTemplate, position: (i + 1) * POSITION_STEP },
      select: { id: true },
    });
    newKind.set(i, row.id);
  }
  snap.createdKinds = [...newKind.values()];
  if (plan.showGenerals.length) await tx.projectHiddenKind.deleteMany({ where: { projectId, kindId: { in: plan.showGenerals } } });
  let retypedTasks = 0;
  for (const m of plan.kindMoves) {
    const to = m.to ?? newKind.get(m.toNew!)!;
    const rows = await tx.task.findMany({ where: { projectId, kindId: m.from }, select: taskSelect });
    if (!rows.length) continue;
    await lockTaskRows(tx, rows.map((r) => r.id));
    note(rows);
    await tx.task.updateMany({ where: { id: { in: rows.map((r) => r.id) } }, data: { kindId: to, updatedAt: now } });
    for (const r of rows) tasks.get(r.id)!.tk = to;
    retypedTasks += rows.length;
  }
  // Tipos propios que se quitan: solo los que ya no tiene ninguna tarea.
  if (plan.dropKinds.length) await tx.taskKind.deleteMany({ where: { id: { in: plan.dropKinds }, projectId, tasks: { none: {} } } });
  // Orden: los de la plantilla primero (en su orden) y después los demás propios, en el suyo.
  const templateIds = plan.kindTargets.map((t, i) => ("create" in t ? newKind.get(i)! : t.existing));
  const own = await tx.taskKind.findMany({ where: { projectId }, orderBy: [{ position: "asc" }, { createdAt: "asc" }], select: { id: true, position: true } });
  const ownIds = new Set(own.map((k) => k.id));
  const kindOrder = [...templateIds.filter((id) => ownIds.has(id)), ...own.map((k) => k.id).filter((id) => !templateIds.includes(id))];
  for (const [i, id] of [...new Set(kindOrder)].entries()) {
    const position = (i + 1) * POSITION_STEP;
    if (own.find((k) => k.id === id)!.position !== position) await tx.taskKind.update({ where: { id }, data: { position } });
  }
  // Generales que se ocultan: solo si el proyecto no tiene ninguna tarea de ese tipo.
  for (const kindId of plan.hideGenerals) {
    if (await tx.task.count({ where: { projectId, kindId } })) continue;
    await tx.projectHiddenKind.upsert({ where: { projectId_kindId: { projectId, kindId } }, create: { projectId, kindId }, update: {} });
  }
  await ensureUsableKind(tx, projectId);
  // Tipo por defecto y destino de cada columna de la plantilla que lo trae (las que no, conservan el suyo, como el límite).
  await setColumnsByName(tx, projectId, plan.columns.map((c, i) => ({ ...template.columns[c.index], columnId: targetId[i]! })), locale);

  snap.tasks = [...tasks.values()];
  return {
    mode: "REPLACE", movedTasks, retypedTasks, handedOver,
    addedColumns: created.length,
    removedColumns: remove.length,
    addedKinds: newKind.size,
    shownGenerals: plan.showGenerals.length,
    unpinnedTasks: stray.length,
  };
}

/** Siempre debe quedar algún tipo con el que crear tareas: si no, vuelve a verse el primer general. */
async function ensureUsableKind(tx: Tx, projectId: string): Promise<void> {
  const usable = await tx.taskKind.count({ where: { OR: [{ projectId }, { projectId: null, hiddenIn: { none: { projectId } } }] } });
  if (usable) return;
  const first = await tx.taskKind.findFirst({ where: { projectId: null }, orderBy: { position: "asc" }, select: { id: true } });
  if (first) await tx.projectHiddenKind.deleteMany({ where: { projectId, kindId: first.id } });
}

/** Último cambio de plantilla que aún se puede deshacer (o null). */
export async function undoableTemplateChange(projectId: string, now = new Date()) {
  const row = await db.projectTemplateChange.findUnique({
    where: { projectId },
    select: { id: true, templateName: true, mode: true, createdAt: true, user: { select: { name: true } } },
  });
  if (!row || row.createdAt.getTime() < now.getTime() - TEMPLATE_UNDO_HOURS * 3_600_000) return null;
  return { id: row.id, templateName: row.templateName, mode: row.mode as ApplyMode, createdAt: row.createdAt, userName: row.user?.name ?? null };
}

/** Lo que el deshacer tuvo que dejar porque ya tenía tareas (se avisa a quien deshace). */
interface UndoResult {
  templateName: string;
  keptColumns: number;
  keptKinds: number;
}

/**
 * Deshace el último cambio de plantilla: vuelven las columnas, tipos y etiquetas que quitó (con sus ids), las tareas que
 * movió vuelven a su columna, posición y tipo (solo si nadie las ha cambiado después), y se quita lo que creó, salvo lo
 * que entretanto haya recibido tareas. Los ajustes que alguien haya cambiado después (nombre, rol o límite de una columna,
 * orden, campos, tipos ocultos) y las columnas, tipos y etiquetas que haya borrado se quedan como están. Todo en una
 * transacción. `madeAt`: la fecha (ISO) del cambio que se veía; si el último ya es otro, no se deshace nada.
 */
export async function undoTemplateChange(projectId: string, now = new Date(), madeAt?: string): Promise<UndoResult> {
  return db.$transaction(async (tx) => {
    await lockStructure(tx, projectId);
    const row = await tx.projectTemplateChange.findUnique({ where: { projectId } });
    if (!row) throw new AppError("No hay ningún cambio de plantilla que deshacer.");
    // Otra persona ha aplicado otra plantilla con la página abierta: la pregunta hablaba de una y se deshacía la otra.
    if (madeAt !== undefined && madeAt !== row.createdAt.toISOString()) throw new AppError("Los datos han cambiado mientras tanto. Recarga e inténtalo de nuevo.", 409, EDIT_CONFLICT_CODE);
    if (row.createdAt.getTime() < now.getTime() - TEMPLATE_UNDO_HOURS * 3_600_000) {
      throw new AppError((await getT())("Ya no se puede deshacer: han pasado más de {h} horas.", { h: TEMPLATE_UNDO_HOURS }));
    }
    const snap = row.snapshot as unknown as TemplateChangeSnapshot;

    // 1. Columnas: se apartan los roles únicos, vuelven las que se quitaron (con su id) y todas las de antes recuperan lo suyo.
    const later = snap.after;
    const before = (await takeSnapshot(tx, projectId)).columns;
    const nowCols = new Map(before.map((c) => [c.id, c]));
    const leftCols = new Map((later?.columns ?? []).map((c) => [c.id, c]));
    // Estaba tras el cambio y ya no está: alguien la borró después, así que no vuelve.
    const snapCols = snap.columns.filter((c) => nowCols.has(c.id) || !leftCols.has(c.id));
    const roleKept = new Set([...leftCols].flatMap(([id, was]) => { const now = nowCols.get(id); return now && ROLE_KEYS.some((k) => (now[k] ?? null) !== (was[k] ?? null)) ? [id] : []; }));
    // Un rol único que alguien dio después se queda en su columna: la que lo tenía antes vuelve «Sin rol».
    const uniqueKept = new Set(before.filter((c) => (roleKept.has(c.id) || (later && !leftCols.has(c.id))) && (UNIQUE_COLUMN_ROLES as readonly string[]).includes(c.role)).map((c) => c.role));
    // Alguien cambió el orden después: se queda el suyo, y las que vuelven se intercalan por su posición.
    const orderKept = [...leftCols].some(([id, was]) => nowCols.has(id) && nowCols.get(id)!.position !== was.position);
    await tx.column.updateMany({ where: { projectId, role: { in: UNIQUE_COLUMN_ROLES as ColumnRole[] } }, data: { role: "NONE" } });
    const present = new Set(before.map((c) => c.id));
    const missingCols = snapCols.filter((c) => !present.has(c.id));
    if (missingCols.length) {
      await tx.column.createMany({ data: missingCols.map((c) => ({ id: c.id, projectId, name: c.name, position: c.position, role: "NONE" as const, isDone: c.isDone, waitingDays: c.waitingDays, wipLimit: c.wipLimit, planCount: c.planCount })) });
    }
    // Las de antes, como estaban (nombre, orden, rol, límites), antes de devolverles sus tareas: así los disparadores de la
    // base de datos ven ya su rol. Las creadas por el cambio no tienen ya ningún rol único (se apartaron arriba).
    const allIds = new Set([...present, ...missingCols.map((c) => c.id)]);
    for (const c of snapCols) {
      const [now, was] = [nowCols.get(c.id), leftCols.get(c.id)];
      /** Lo de antes si sigue como lo dejó el cambio; si alguien lo tocó después, lo de ahora (undefined: no se escribe). */
      const back = <K extends "name" | "isDone" | "wipLimit" | "planCount">(k: K): ColumnSnap[K] | undefined => (now && was && now[k] !== was[k] ? undefined : c[k]);
      const role = liveColumnRole(c.role as ColumnRoleValue);
      await tx.column.update({
        where: { id: c.id },
        data: {
          name: back("name"), isDone: back("isDone"), wipLimit: back("wipLimit"), planCount: back("planCount"), ...(orderKept && now ? {} : { position: c.position }),
          ...(roleKept.has(c.id)
            ? { role: now!.role as ColumnRole }
            : {
                role: (uniqueKept.has(role) ? "NONE" : role) as ColumnRole, waitingDays: c.waitingDays,
                // La persona de una columna «Asignación a persona» (si aún existe) y su plazo; instantáneas antiguas no los traen.
                ...(c.assigneeId !== undefined ? { assigneeId: c.assigneeId && (await tx.user.count({ where: { id: c.assigneeId } })) ? c.assigneeId : null, assignDueDays: c.assignDueDays ?? null } : {}),
                routineTargetColumnId: c.routineTargetColumnId && allIds.has(c.routineTargetColumnId) ? c.routineTargetColumnId : null,
              }),
        },
      });
    }
    // 2. Tipos propios quitados (si nadie ha creado otro con el mismo nombre) y etiquetas quitadas.
    const kindsNow = await tx.taskKind.findMany({ where: { OR: [{ projectId }, { projectId: null }] }, select: { id: true, name: true, position: true } });
    const leftKinds = new Map((later?.kinds ?? []).map((k) => [k.id, k.position]));
    const kindOrderKept = kindsNow.some((k) => leftKinds.has(k.id) && leftKinds.get(k.id) !== k.position);
    const kindIds = new Set(kindsNow.map((k) => k.id));
    const kindNames = new Set(kindsNow.filter((k) => !snap.createdKinds.includes(k.id)).map((k) => k.name.toLowerCase()));
    for (const k of snap.kinds) {
      if (kindIds.has(k.id) || leftKinds.has(k.id) || kindNames.has(k.name.toLowerCase())) continue;
      await tx.taskKind.create({ data: { id: k.id, projectId, name: k.name, color: k.color, position: k.position, titleTemplate: k.titleTemplate, descriptionTemplate: k.descriptionTemplate, subtaskTemplate: k.subtaskTemplate, createdAt: new Date(k.createdAt) } });
      kindIds.add(k.id);
    }
    // Primero fuera las que creó el cambio y nadie usa: las de antes se comparan con las que se quedan (ver labelKey).
    if (snap.createdLabels.length) await tx.label.deleteMany({ where: { id: { in: snap.createdLabels }, projectId, tasks: { none: {} } } });
    const labelsNow = await tx.label.findMany({ where: { projectId }, select: { id: true, name: true } });
    const labelIds = new Set(labelsNow.map((l) => l.id));
    const labelNames = new Set(labelsNow.map((l) => labelKey(l.name)));
    const leftLabels = new Set(later?.labels ?? []);
    const missingLabels = snap.labels.filter((l) => !labelIds.has(l.id) && !leftLabels.has(l.id) && !labelNames.has(labelKey(l.name)));
    if (missingLabels.length) await tx.label.createMany({ data: missingLabels.map((l) => ({ ...l, projectId })), skipDuplicates: true });
    // Tipo por defecto de cada columna de antes, ya con sus tipos de vuelta (si el tipo ya no existe, sin él). Las
    // instantáneas anteriores a guardarlo no lo traen: se deja como esté.
    for (const c of snapCols) {
      if (c.defaultKindId === undefined) continue;
      if (leftCols.has(c.id) && (nowCols.get(c.id)?.defaultKindId ?? null) !== (leftCols.get(c.id)!.defaultKindId ?? null)) continue;
      await tx.column.update({ where: { id: c.id }, data: { defaultKindId: c.defaultKindId && kindIds.has(c.defaultKindId) ? c.defaultKindId : null }, select: { id: true } });
    }

    // 3. Tareas: vuelven a su columna, posición, tipo y marca de fija, solo si siguen donde las dejó el cambio.
    if (snap.tasks.length) {
      const current = await tx.task.findMany({ where: { id: { in: snap.tasks.map((t) => t.id) }, projectId }, select: { id: true, columnId: true, kindId: true, evergreen: true } });
      const byId = new Map(current.map((t) => [t.id, t]));
      const upd: { id: string; col: string | null; pos: number | null; kind: string | null; ev: boolean | null; eve: number | null }[] = [];
      for (const s of snap.tasks) {
        const cur = byId.get(s.id);
        if (!cur) continue;
        const col = s.tc && cur.columnId === s.tc && allIds.has(s.c) ? s.c : null;
        const kind = s.tk && cur.kindId === s.tk && kindIds.has(s.k) ? s.k : null;
        const ev = s.e && !cur.evergreen ? true : null;
        if (col || kind || ev) upd.push({ id: s.id, col, pos: col ? s.p : null, kind, ev, eve: ev ? s.ee : null });
      }
      if (upd.length) {
        await lockColumns(tx, [...new Set(upd.flatMap((u) => (u.col ? [u.col] : [])))]);
        await lockTaskRows(tx, upd.map((u) => u.id));
        // Una archivada que el cambio pasó a otra columna recordaba esa como origen (executeReplace): vuelve a recordar la
        // suya. En el SET, t."columnId" es el valor de antes de esta orden.
        await tx.$executeRaw`
          UPDATE "Task" AS t SET
            "columnId" = COALESCE(m."col", t."columnId"), "position" = COALESCE(m."pos", t."position"),
            "kindId" = COALESCE(m."kind", t."kindId"), "evergreen" = COALESCE(m."ev", t."evergreen"),
            "archivedFromColumnId" = CASE WHEN m."col" IS NOT NULL AND t."archivedFromColumnId" = t."columnId" THEN m."col" ELSE t."archivedFromColumnId" END,
            "evergreenEvery" = COALESCE(m."eve", t."evergreenEvery"), "updatedAt" = ${now}
          FROM unnest(${upd.map((u) => u.id)}::text[], ${upd.map((u) => u.col)}::text[], ${upd.map((u) => u.pos)}::float8[],
                      ${upd.map((u) => u.kind)}::text[], ${upd.map((u) => u.ev)}::boolean[], ${upd.map((u) => u.eve)}::int4[])
            AS m("id", "col", "pos", "kind", "ev", "eve")
          WHERE t."id" = m."id" AND t."projectId" = ${projectId}`;
      }
    }

    // 3b. Responsable y fecha límite de las que pasaron a la persona de una columna «Asignación a persona»: vuelven, solo si
    // nadie los ha cambiado después (siguen con los que recibieron).
    const handed = snap.tasks.filter((s) => s.ta !== undefined);
    if (handed.length) {
      const now = await tx.task.findMany({ where: { id: { in: handed.map((s) => s.id) }, projectId }, select: { id: true, assigneeId: true, dueDate: true } });
      const byId = new Map(now.map((t) => [t.id, t]));
      const existing = new Set((await tx.user.findMany({ where: { id: { in: handed.flatMap((s) => (s.a ? [s.a] : [])) } }, select: { id: true } })).map((u) => u.id));
      for (const s of handed) {
        const cur = byId.get(s.id);
        if (!cur) continue;
        const data: { assigneeId?: string | null; dueDate?: Date | null } = {};
        if (cur.assigneeId === s.ta && s.a !== s.ta) data.assigneeId = s.a && existing.has(s.a) ? s.a : null;
        if (s.td !== s.d && dateToIso(cur.dueDate) === s.td) data.dueDate = s.d ? isoToDate(s.d) : null;
        if (Object.keys(data).length) await tx.task.update({ where: { id: s.id }, data, select: { id: true } });
      }
    }

    // 4. Lo que creó el cambio, si sigue sin tareas; lo que ya tiene alguna se queda.
    if (snap.createdColumns.length) await tx.column.deleteMany({ where: { id: { in: snap.createdColumns }, projectId, tasks: { none: {} } } });
    const keptColumns = await tx.column.count({ where: { id: { in: snap.createdColumns }, projectId } });
    if (snap.createdKinds.length) await tx.taskKind.deleteMany({ where: { id: { in: snap.createdKinds }, projectId, tasks: { none: {} } } });
    const keptKinds = await tx.taskKind.count({ where: { id: { in: snap.createdKinds }, projectId } });
    if (snap.createdReleaseTemplates.length) await tx.projectReleaseTemplate.deleteMany({ where: { id: { in: snap.createdReleaseTemplates }, projectId } });

    // 5. Las columnas que quedan de después (con tareas nuevas), al final y sin repetir un rol único de las de antes.
    const after = await tx.column.findMany({ where: { projectId }, orderBy: [{ position: "asc" }, { id: "asc" }], select: { id: true, role: true, position: true } });
    const snapIds = new Set(snap.columns.map((c) => c.id));
    const snapRoles = new Set<string>(after.filter((c) => snapIds.has(c.id)).map((c) => c.role));
    const roleBefore = new Map(before.map((c) => [c.id, c.role as ColumnRole]));
    let pos = Math.max(0, ...after.filter((c) => snapIds.has(c.id)).map((c) => c.position));
    for (const c of after.filter((x) => !snapIds.has(x.id))) {
      const role = roleBefore.get(c.id) ?? "NONE";
      const clash = (UNIQUE_COLUMN_ROLES as readonly string[]).includes(role) && snapRoles.has(role);
      await tx.column.update({ where: { id: c.id }, data: { position: orderKept ? c.position : (pos += POSITION_STEP), role: clash ? "NONE" : role } });
    }

    // Con el orden de otra persona, una columna que vuelve puede caer en la misma posición que otra: se renumeran.
    const placed = await tx.column.findMany({ where: { projectId }, orderBy: [{ position: "asc" }, { id: "asc" }], select: { id: true, position: true } });
    if (new Set(placed.map((c) => c.position)).size < placed.length) {
      for (const [i, c] of placed.entries()) await tx.column.update({ where: { id: c.id }, data: { position: (i + 1) * POSITION_STEP }, select: { id: true } });
    }

    // 6. Orden de los tipos propios, tipos generales ocultos y campos.
    const ownNow = new Set((await tx.taskKind.findMany({ where: { projectId }, select: { id: true } })).map((k) => k.id));
    for (const k of snap.kinds) if (ownNow.has(k.id) && !(kindOrderKept && leftKinds.has(k.id))) await tx.taskKind.update({ where: { id: k.id }, data: { position: k.position } });
    const hiddenNow = new Set((await tx.projectHiddenKind.findMany({ where: { projectId }, select: { kindId: true } })).map((h) => h.kindId));
    const hiddenWant = new Set(mergeLater(snap.hidden, later?.hidden, [...hiddenNow]));
    const unhide = [...hiddenNow].filter((id) => !hiddenWant.has(id));
    if (unhide.length) await tx.projectHiddenKind.deleteMany({ where: { projectId, kindId: { in: unhide } } });
    for (const kindId of hiddenWant) {
      if (hiddenNow.has(kindId) || !kindIds.has(kindId) || (await tx.task.count({ where: { projectId, kindId } }))) continue;
      await tx.projectHiddenKind.create({ data: { projectId, kindId } });
    }
    await ensureUsableKind(tx, projectId);
    const project = await tx.project.findUniqueOrThrow({ where: { id: projectId }, select: { taskFields: true, templateKey: true } });
    const keyKept = !!later && project.templateKey !== later.templateKey;
    const budget = await tx.column.count({ where: { projectId, role: "BUDGET" } });
    await tx.project.update({
      where: { id: projectId },
      // La plantilla apuntada de antes, si la instantánea la trae (las anteriores a guardarla no: se deja como esté).
      data: { taskFields: normalizeTaskFields([...mergeLater(snap.taskFields, later?.taskFields, project.taskFields), ...(budget ? ["cost"] : [])]), ...(snap.templateKey !== undefined && !keyKept ? { templateKey: snap.templateKey } : {}) },
    });
    // Las tareas fijas fuera de la columna de release o de las de plan para IA pasan a normales (la marca devuelta solo vale allí).
    await tx.task.updateMany({ where: { projectId, evergreen: true, column: { role: { notIn: [...EVERGREEN_COLUMN_ROLES] } } }, data: { evergreen: false, evergreenEvery: 1 } });

    // «Compartir fuera»: lo mismo al deshacer (una columna que vuelve a otro rol deja de compartir).
    await revokeUnsharedLinks(tx, projectId);
    await tx.projectTemplateChange.delete({ where: { id: row.id } });
    return { templateName: row.templateName, keptColumns, keptKinds };
  }, { timeout: 120_000, maxWait: 15_000 });
}
