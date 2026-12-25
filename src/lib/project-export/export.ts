import "server-only";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { crc32 } from "node:zlib";
import { isShareColumn } from "../share-out-board";
import pkg from "../../../package.json";
import { Prisma } from "@/generated/prisma/client";
import { dateToIso, todayIso } from "../dates";
import { db } from "../db";
import { AppError } from "../errors";
import { appTimeZone } from "../format";
import { slugify } from "../search-accents";
import { attachmentPath, documentPath, releaseAttachmentStream } from "../uploads";
import { deflatedEntry, streamZipSize, type StreamZipEntry } from "../zip-stream";
import { withPerson } from "../undo-label";
import { remapAppLinks, remapAttachmentRefs, remapDocumentRefs } from "../attachment-refs";
import { mapMentions } from "./mentions";
import {
  EXPORT_EXTENSION, EXPORT_FORMAT, EXPORT_FORMAT_VERSION, LIMITS, projectDataSchema, TRASH_EXPORT_MAX,
  type ExportCounts, type ExportManifest, type ExportOptions, type ProjectExportData,
} from "./types";

/** Tope de project.json: se arma en memoria. */
const MAX_PROJECT_JSON_BYTES = 64 * 1024 * 1024;
/** Rechazo de entrada por la estimación: el tope más el 25 % de error que se le tolera, para no leer nada de un proyecto enorme. */
export const MAX_ESTIMATED_JSON_BYTES = Math.round(MAX_PROJECT_JSON_BYTES * 1.25);
const CHUNK = 400;

export interface ProjectExport {
  filename: string;
  manifest: ExportManifest;
  /** Entradas del ZIP en orden: manifest.json, project.json y files/<sha>. */
  entries: StreamZipEntry[];
  /** Bytes del ZIP completo. */
  size: number;
  /** Adjuntos que figuraban en la base de datos pero ya no estaban en disco (se omiten del archivo). */
  missingFiles: number;
}

/** Nombre apto para ficheros a partir del nombre del proyecto: minúsculas, sin acentos, con guiones. */
export function projectSlug(name: string): string {
  const slug = slugify(name).slice(0, 40).replace(/-+$/, "");
  return slug || "proyecto";
}

export const exportFileName = (projectName: string, now: Date = new Date(), timeZone?: string): string =>
  `pizarro-${projectSlug(projectName)}-${todayIso(timeZone, now).replace(/-/g, "")}${EXPORT_EXTENSION}`;

/** Refs de personas: «u1», «u2»… por orden de aparición. Los datos se rellenan al final. */
class UserRefs {
  private readonly ids = new Map<string, string>();
  ref(id: string | null | undefined): string | null {
    if (!id) return null;
    let r = this.ids.get(id);
    if (!r) {
      r = `u${this.ids.size + 1}`;
      this.ids.set(id, r);
    }
    return r;
  }
  entries(): [string, string][] {
    return [...this.ids];
  }
}

interface FileInfo {
  sha: string;
  size: number;
  crc: number;
  open: () => AsyncIterable<Buffer>;
}

/** SHA-256 y CRC-32 de un fichero en una sola pasada. */
async function hashSource(open: () => AsyncIterable<Buffer>): Promise<{ sha: string; size: number; crc: number }> {
  const h = createHash("sha256");
  let size = 0;
  let crc = 0;
  for await (const chunk of open()) {
    h.update(chunk);
    crc = crc32(chunk, crc);
    size += chunk.length;
  }
  return { sha: h.digest("hex"), size, crc };
}

/** Lee un fichero del disco por trozos (Buffer). */
const diskStream = (file: string) => () => createReadStream(file) as unknown as AsyncIterable<Buffer>;
/** El texto de una nota, como si fuera un fichero (de un solo trozo). */
const bufferStream = (buf: Buffer) => () => (async function* () { yield buf; })();

/** Registra un fichero y devuelve su huella; null si ya no está en disco. `tick` avisa de cada fichero examinado (progreso). */
async function addFile(files: Map<string, FileInfo>, open: () => AsyncIterable<Buffer>, exists: () => Promise<boolean>, tick?: () => void | Promise<void>): Promise<FileInfo | null> {
  await tick?.();
  let hashed: Omit<FileInfo, "open">;
  try {
    if (!(await exists())) return null;
    hashed = await hashSource(open);
  } catch {
    return null;
  }
  const prev = files.get(hashed.sha);
  if (prev) return prev;
  // El importador rechaza un archivo con más ficheros: mejor decirlo ahora que entregar uno que no se puede importar.
  if (files.size >= LIMITS.files) throw new AppError("El proyecto tiene más de 50.000 ficheros adjuntos distintos y el archivo no se podría importar. Expórtalo sin adjuntos o con «Solo el tablero».", 413);
  const info = { ...hashed, open };
  files.set(hashed.sha, info);
  return info;
}

const iso = (d: Date) => d.toISOString();
const isoOrNull = (d: Date | null | undefined) => (d ? d.toISOString() : null);

/**
 * Reúne el proyecto y arma el plan del ZIP (nada se escribe todavía: las entradas con ficheros se leen del disco al emitirlas).
 * Sin comprobar permisos: quien llama ya lo hizo. `exporter` decide qué emails salen: un administrador ve los de todos
 * (Administración → Usuarios); cualquier otra persona, solo el suyo, y el resto van vacíos (al importar, esas personas no
 * se emparejan: sus tareas quedan sin responsable y sus menciones como texto).
 */
export async function buildProjectExport(projectId: string, options: ExportOptions, exporter: ProjectExporter, now: Date = new Date(), onFile?: () => void | Promise<void>): Promise<ProjectExport> {
  // Todas las lecturas ven la misma foto de la base de datos (una edición simultánea no deja referencias colgadas), pero
  // la transacción solo dura lo que tardan las consultas: las huellas de los ficheros se calculan después, ya cerrada.
  // Abierta mientras se leían cientos de adjuntos, sus candados hacían esperar a una migración con ALTER TABLE "Task"
  // (y detrás de ella, a toda la aplicación) hasta que terminaba la exportación.
  const snapshot = await db.$transaction((tx) => readSnapshot(tx, projectId, options), { isolationLevel: "RepeatableRead", timeout: 10 * 60_000, maxWait: 60_000 });
  return assembleExport(snapshot, options, exporter, now, onFile);
}

/** Quién exporta: de ello depende qué emails lleva el archivo. */
interface ProjectExporter {
  userId: string;
  isAdmin: boolean;
}

/** Email de una persona en el archivo: el de todos para un administrador; si no, solo el de quien exporta. */
const exportedEmail = (exporter: ProjectExporter, user: { id: string; email: string }): string => (exporter.isAdmin || user.id === exporter.userId ? user.email : "");

/** Referencia que debería existir; si no, el archivo saldría roto y es mejor fallar con un mensaje claro. */
function must<T>(map: Map<string, T>, key: string): T {
  const v = map.get(key);
  if (v === undefined) throw new AppError("El proyecto cambió mientras se exportaba y el archivo habría quedado incompleto. Vuelve a intentarlo.", 409);
  return v;
}

export const tooBigForJson = () => new AppError("El proyecto es demasiado grande para exportarlo (el contenido supera 64 MB). Prueba con «Solo el tablero».", 413);

/**
 * Lee todas las filas que van en el archivo dentro de la transacción (una sola foto coherente), sin tocar el disco. Las
 * personas se buscan aquí también: todas las que el archivo podría nombrar (las de un adjunto cuyo fichero acabe
 * faltando sobran, pero solo salen las que el archivo cita).
 */
async function readSnapshot(db: Prisma.TransactionClient, projectId: string, options: ExportOptions) {
  const project = await db.project.findUnique({
    where: { id: projectId },
    select: {
      name: true, description: true, isPrivate: true, taskFields: true, aiPlanCount: true, releaseZipMaxMb: true, taskAttachMaxMb: true, fileMaxMb: true, googleShareMode: true, storageQuotaMb: true, programVersion: true, templateKey: true,
      reportSchedule: { select: { enabled: true, weekday: true, hour: true } },
      releaseTemplates: { orderBy: [{ kind: "asc" }, { position: "asc" }, { createdAt: "asc" }, { id: "asc" }], select: { kind: true, name: true, content: true, position: true, createdAt: true } },
      columns: { orderBy: [{ position: "asc" }, { id: "asc" }], select: { id: true, name: true, position: true, role: true, isDone: true, waitingDays: true, routineTargetColumnId: true, wipLimit: true, planCount: true, assigneeId: true, assignDueDays: true, defaultKindId: true, defaultKind: { select: { name: true } }, share: { select: { expiryDays: true } } } },
      kinds: { orderBy: [{ position: "asc" }, { createdAt: "asc" }, { id: "asc" }], select: { id: true, name: true, color: true, position: true, titleTemplate: true, descriptionTemplate: true, subtaskTemplate: true, createdAt: true } },
      hiddenKinds: { select: { kind: { select: { name: true } } } },
      labels: { orderBy: [{ name: "asc" }, { id: "asc" }], select: { id: true, name: true, color: true } },
      deliverables: { orderBy: [{ position: "asc" }, { createdAt: "asc" }, { id: "asc" }], select: { id: true, name: true, description: true, dueDate: true, position: true, createdAt: true } },
    },
  });
  if (!project) throw new AppError("No encontrado o sin acceso.", 404);
  const taskWhere: Prisma.TaskWhereInput = { projectId, ...(options.scope === "board" ? { archivedAt: null } : {}) };

  // Tareas en orden estable; el resto de su contenido se lee por lotes.
  const orderedIds = (
    await db.task.findMany({ where: taskWhere, orderBy: [{ column: { position: "asc" } }, { position: "asc" }, { createdAt: "asc" }, { id: "asc" }], select: { id: true } })
  ).map((t) => t.id);

  // Tipos: los del proyecto y los generales que usan sus tareas o que una columna tiene como «Tipo por defecto» (aunque
  // ninguna tarea lo use todavía: si no viajara, la columna lo perdería al importar en otra instalación).
  const usedKindIds = new Set((await db.task.groupBy({ by: ["kindId"], where: taskWhere })).map((g) => g.kindId));
  for (const c of project.columns) if (c.defaultKindId) usedKindIds.add(c.defaultKindId);
  const generalUsed = usedKindIds.size
    ? await db.taskKind.findMany({
        where: { id: { in: [...usedKindIds] }, projectId: null },
        orderBy: [{ position: "asc" }, { createdAt: "asc" }, { id: "asc" }],
        select: { id: true, name: true, color: true, position: true, titleTemplate: true, descriptionTemplate: true, subtaskTemplate: true, createdAt: true },
      })
    : [];

  // Contenido de las tareas por lotes, en el orden de orderedIds. Cota inferior del tamaño de project.json (los
  // caracteres de los textos, que en UTF-8 nunca pesan menos): si ya pasa del tope, falla sin leer más.
  const taskRows = [];
  let textChars = 0;
  for (let i = 0; i < orderedIds.length; i += CHUNK) {
    const ids = orderedIds.slice(i, i + CHUNK);
    const rows = await db.task.findMany({
      where: { id: { in: ids } },
      include: {
        labels: { select: { labelId: true } },
        subtasks: { orderBy: [{ position: "asc" }, { id: "asc" }] },
        followers: { orderBy: [{ createdAt: "asc" }, { userId: "asc" }] },
        comments: { orderBy: [{ createdAt: "asc" }, { id: "asc" }] },
        attachments: { orderBy: [{ createdAt: "asc" }, { id: "asc" }] },
        links: { orderBy: [{ createdAt: "asc" }, { id: "asc" }] },
      },
    });
    const byId = new Map(rows.map((r) => [r.id, r]));
    for (const r of rows) {
      textChars += r.title.length + r.description.length;
      for (const c of r.comments) textChars += c.body.length;
      for (const s of r.subtasks) textChars += s.title.length;
    }
    if (textChars > MAX_PROJECT_JSON_BYTES) throw tooBigForJson();
    for (const id of ids) {
      const t = byId.get(id);
      if (t) taskRows.push(t);
    }
  }

  // Releases con su contenido y adjuntos (solo con el histórico completo).
  const releaseRows = options.scope === "all"
    ? await db.release.findMany({
        where: { projectId },
        orderBy: [{ number: "asc" }],
        include: { tasks: { orderBy: { id: "asc" } }, attachments: { orderBy: [{ position: "asc" }, { id: "asc" }] } },
      })
    : [];

  // Documentación y su papelera. Los ficheros, solo con adjuntos; las notas (texto en la base, pocos KB) siempre: son texto
  // escrito en la app, como las descripciones.
  const documentRows = [];
  {
    const which: Prisma.ProjectDocumentWhereInput = options.attachments ? { projectId } : { projectId, noteContent: { not: null } };
    const live = await db.projectDocument.findMany({ where: { ...which, deletedAt: null }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] });
    // De la papelera, los borrados más recientes (los antiguos se purgan solos), en orden de creación como los demás.
    const trashed = (await db.projectDocument.findMany({ where: { ...which, deletedAt: { not: null } }, orderBy: [{ deletedAt: "desc" }, { id: "asc" }], take: TRASH_EXPORT_MAX }))
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id));
    documentRows.push(...live, ...trashed);
  }

  // Historial de cambios de las tareas exportadas (solo con el histórico completo).
  const eventRows = [];
  if (options.scope === "all") {
    const exported = new Set(orderedIds);
    let cursor: string | undefined;
    for (;;) {
      const rows = await db.taskEvent.findMany({
        where: { projectId },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        take: 5000,
        ...(cursor ? { skip: 1, cursor: { id: cursor } } : {}),
      });
      if (rows.length === 0) break;
      cursor = rows[rows.length - 1]!.id;
      for (const e of rows) if (exported.has(e.taskId)) eventRows.push(e);
      if (rows.length < 5000) break;
    }
  }

  // Personas que el archivo puede nombrar: autores, responsables, seguidores… y las citadas en los textos.
  const userIds = new Set<string>();
  const addUser = (id: string | null | undefined) => {
    if (id) userIds.add(id);
  };
  const addMentions = (text: string) => {
    mapMentions(text, (name, id) => { userIds.add(id); return name; });
  };
  for (const t of taskRows) {
    for (const id of [t.assigneeId, t.createdById, t.contentUpdatedById, ...t.followers.map((f) => f.userId), ...t.comments.map((c) => c.authorId), ...t.attachments.map((a) => a.createdById), ...t.links.map((l) => l.createdById)]) addUser(id);
    addMentions(t.title);
    addMentions(t.description);
    for (const c of t.comments) addMentions(c.body);
  }
  for (const r of releaseRows) addUser(r.createdById);
  // La persona de cada columna «Asignación a persona».
  for (const c of project.columns) addUser(c.assigneeId);
  for (const d of documentRows) {
    for (const id of [d.createdById, d.deletedById]) addUser(id);
    if (d.noteContent !== null) addMentions(d.noteContent);
  }
  for (const e of eventRows) addUser(e.userId);
  const userRows = userIds.size ? await db.user.findMany({ where: { id: { in: [...userIds] } }, select: { id: true, name: true, email: true } }) : [];

  return { projectId, project, orderedIds, generalUsed, taskRows, releaseRows, documentRows, eventRows, userRows };
}

type Snapshot = Awaited<ReturnType<typeof readSnapshot>>;

/**
 * Arma el archivo con la foto ya leída, fuera de la transacción: aquí se calcula la huella de cada fichero. Uno que haya
 * desaparecido del disco entretanto se omite y se cuenta en `missingFiles`, igual que uno que ya faltaba.
 */
async function assembleExport(snapshot: Snapshot, options: ExportOptions, exporter: ProjectExporter, now: Date, onFile?: () => void | Promise<void>): Promise<ProjectExport> {
  const { projectId, project, orderedIds, generalUsed, taskRows, releaseRows, documentRows, eventRows, userRows } = snapshot;
  const users = new UserRefs();
  // Antes de la lista de personas (userList): la persona de cada columna «Asignación a persona» también va en ella.
  const columnAssignee = new Map(project.columns.map((c) => [c.id, users.ref(c.assigneeId)]));
  const files = new Map<string, FileInfo>();
  let missingFiles = 0;

  // Refs de columnas, etiquetas, entregables y tareas (por orden).
  const columnRef = new Map(project.columns.map((c, i) => [c.id, `c${i + 1}`]));
  const labelRef = new Map(project.labels.map((l, i) => [l.id, `l${i + 1}`]));
  const deliverableRef = new Map(project.deliverables.map((d, i) => [d.id, `d${i + 1}`]));
  const taskRef = new Map(orderedIds.map((id, i) => [id, `t${i + 1}`]));

  const kindList = [...project.kinds.map((k) => ({ ...k, scope: "project" as const })), ...generalUsed.map((k) => ({ ...k, scope: "general" as const }))];
  const kindRef = new Map(kindList.map((k, i) => [k.id, `k${i + 1}`]));

  // Adjuntos exportados: id → ref (`a1`, `a2`…). Las imágenes de los textos (`/api/attachments/<id>`) se escriben con la
  // ref al final, como las menciones, y el importador las apunta a los adjuntos importados.
  const attachmentRefs = new Map<string, string>();
  const attachmentRef = (id: string) => {
    const r = `a${attachmentRefs.size + 1}`;
    attachmentRefs.set(id, r);
    return r;
  };

  // Tareas.
  const tasks: ProjectExportData["tasks"] = [];
  let commentCount = 0;
  let subtaskCount = 0;
  let commentSeq = 0;
  for (const t of taskRows) {
    const commentRefs = new Map(t.comments.map((c) => [c.id, `m${++commentSeq}`]));
    const attachments: ProjectExportData["tasks"][number]["attachments"] = [];
    if (options.attachments) {
      for (const a of t.attachments) {
        const file = attachmentPath(a.id, a.isImage ? "full" : "file");
        const info = await addFile(files, diskStream(file), async () => (await stat(file)).isFile(), onFile);
        if (!info) {
          missingFiles++;
          continue;
        }
        attachments.push({
          originalName: a.originalName, mimeType: a.mimeType, isImage: a.isImage, width: a.width, height: a.height, size: info.size,
          createdBy: users.ref(a.createdById), createdAt: iso(a.createdAt), file: info.sha, ref: attachmentRef(a.id),
        });
      }
    }
    commentCount += t.comments.length;
    subtaskCount += t.subtasks.length;
    tasks.push({
      ref: taskRef.get(t.id)!,
      title: t.title, // las menciones se reescriben al final, cuando se sabe qué personas existen
      description: t.description,
      columnRef: must(columnRef, t.columnId),
      kindRef: must(kindRef, t.kindId),
      color: t.color,
      linkUrl: t.linkUrl,
      position: t.position,
      assignee: users.ref(t.assigneeId),
      createdBy: users.ref(t.createdById),
      dueDate: dateToIso(t.dueDate),
      startDate: dateToIso(t.startDate),
      deliverableRef: t.deliverableId ? (deliverableRef.get(t.deliverableId) ?? null) : null,
      archivedAt: isoOrNull(t.archivedAt),
      archivedFromColumnRef: t.archivedFromColumnId ? (columnRef.get(t.archivedFromColumnId) ?? null) : null,
      columnEnteredAt: iso(t.columnEnteredAt),
      evergreen: t.evergreen,
      evergreenEvery: t.evergreenEvery,
      cost: t.cost ? t.cost.toFixed(2) : null,
      costPaid: t.costPaid,
      estimatedHours: t.estimatedHours ? t.estimatedHours.toFixed(2) : null,
      actualHours: t.actualHours ? t.actualHours.toFixed(2) : null,
      priority: t.priority,
      client: t.client,
      recurrence: t.recurrence,
      recurrenceDay: t.recurrenceDay,
      recurrenceFromRef: t.recurrenceFromId ? (taskRef.get(t.recurrenceFromId) ?? null) : null,
      blockedByRef: t.blockedById ? (taskRef.get(t.blockedById) ?? null) : null,
      routineColumnRef: t.routineColumnId ? (columnRef.get(t.routineColumnId) ?? null) : null,
      waitingNotifiedAt: isoOrNull(t.waitingNotifiedAt),
      contentUpdatedAt: isoOrNull(t.contentUpdatedAt),
      contentUpdatedByRef: users.ref(t.contentUpdatedById),
      createdAt: iso(t.createdAt),
      updatedAt: iso(t.updatedAt),
      labelRefs: t.labels.map((l) => labelRef.get(l.labelId)).filter((r): r is string => !!r).sort(),
      subtasks: t.subtasks.map((s) => ({ title: s.title, done: s.done, position: s.position })),
      followers: t.followers.map((f) => ({ user: users.ref(f.userId)!, muted: f.muted, createdAt: iso(f.createdAt) })),
      comments: t.comments.map((c) => ({
        ref: commentRefs.get(c.id)!,
        author: users.ref(c.authorId),
        authorName: c.authorId ? null : c.authorName,
        body: c.body,
        createdAt: iso(c.createdAt),
        editedAt: isoOrNull(c.editedAt),
        parentRef: c.parentId ? (commentRefs.get(c.parentId) ?? null) : null,
        deletedAt: isoOrNull(c.deletedAt),
      })),
      attachments,
      links: t.links.map((l) => ({
        kind: l.kind, title: l.title, url: l.url, createdBy: users.ref(l.createdById), createdAt: iso(l.createdAt),
        externalId: l.externalId, shareStatus: (l.shareStatus as "SHARED" | "PARTIAL" | "NOT_SHARED" | null) ?? null, shareFailed: l.shareFailed,
      })),
    });
  }

  // Releases con su contenido y adjuntos (solo con el histórico completo).
  const releases: ProjectExportData["releases"] = [];
  let releaseAttachmentCount = 0;
  for (const [i, r] of releaseRows.entries()) {
    const attachments: ProjectExportData["releases"][number]["attachments"] = [];
    if (options.attachments) {
      for (const a of r.attachments) {
        const open = () => releaseAttachmentStream(a.id);
        const info = await addFile(files, open, async () => true, onFile);
        if (!info) {
          missingFiles++;
          continue;
        }
        attachments.push({ fileName: a.fileName, size: info.size, isImage: a.isImage, position: a.position, createdAt: iso(a.createdAt), file: info.sha,
          // El adjunto del que es copia, aunque ya no exista: el texto de la release lo sigue citando.
          ...(a.sourceId ? { source: attachmentRefs.get(a.sourceId) ?? attachmentRef(a.sourceId) } : {}),
        });
      }
    }
    releaseAttachmentCount += attachments.length;
    releases.push({
      ref: `r${i + 1}`,
      number: r.number,
      title: r.title,
      content: r.content,
      createdBy: users.ref(r.createdById),
      deployedAt: iso(r.deployedAt),
      tasks: r.tasks.map((x) => ({ taskRef: x.taskId ? (taskRef.get(x.taskId) ?? null) : null, title: x.title, kindName: x.kindName })),
      attachments,
    });
  }

  // Personas citadas (las que ya no existen se omiten: sus refs quedan sin resolver y al importar salen como texto).
  const userById = new Map(userRows.map((u) => [u.id, u]));
  // Historial de cambios de las tareas (solo con el histórico completo). «Asignó la tarea a…» señala a la persona con su ref, si
  // ya va en el archivo por otra cosa (solo por esto no se añade a nadie).
  const events: ProjectExportData["events"] = eventRows.map((e) => ({
    taskRef: taskRef.get(e.taskId)!, user: users.ref(e.userId), userName: e.userName, code: e.code, label: withPerson(e.label, (id) => (userById.has(id) ? users.ref(id) : null)), createdAt: iso(e.createdAt),
  }));

  // Menciones: la de una persona que existe lleva su ref; la de una que ya no, queda como texto.
  // Documentos exportados: id → ref (`x1`, `x2`…). Las imágenes de Documentación (`/api/documents/<id>`) de los textos
  // (notas, descripciones, comentarios) se escriben con la ref y al importar apuntan al documento importado.
  const documentRefs = new Map(documentRows.map((d, i) => [d.id, `x${i + 1}`]));
  // Igual con los enlaces a sus documentos y tareas (los de «Copiar enlace»).
  const fixRefs = (text: string) => remapAppLinks(remapDocumentRefs(remapAttachmentRefs(text, attachmentRefs), documentRefs), { documents: documentRefs, tasks: taskRef }, { from: projectId });
  const fixMentions = (text: string) => fixRefs(mapMentions(text, (name, id) => (userById.has(id) ? `@[${name}](user:${users.ref(id)})` : `@${name}`)));
  for (const t of tasks) {
    t.title = fixMentions(t.title);
    t.description = fixMentions(t.description);
    for (const c of t.comments) c.body = fixMentions(c.body);
    if (t.linkUrl) t.linkUrl = fixRefs(t.linkUrl);
    for (const s of t.subtasks) s.title = fixRefs(s.title);
  }
  // Las imágenes y los enlaces del histórico de releases, los tipos, los entregables y el proyecto también apuntan a adjuntos, documentos y tareas.
  for (const r of releases) r.content = fixRefs(r.content);

  // Documentación y su papelera (con quién y cuándo borró cada documento): los ficheros solo con adjuntos, las notas siempre.
  // Una nota (texto en la base, sin fichero) viaja como un fichero .md más, marcada con `note`: una versión anterior que
  // no conoce la marca la importa como un Markdown subido. Su texto lleva las menciones y las imágenes con refs, como las
  // descripciones; las imágenes de la propia Documentación (`/api/documents/<id>`) con la ref del documento (`x3`).
  const documents: ProjectExportData["documents"] = [];
  const documentsTrash: NonNullable<ProjectExportData["documentsTrash"]> = [];
  for (const d of documentRows) {
    let info: FileInfo | null;
    if (d.noteContent !== null) {
      const body = Buffer.from(fixMentions(d.noteContent), "utf8");
      info = await addFile(files, bufferStream(body), async () => true, onFile);
    } else {
      const file = documentPath(d.id);
      info = await addFile(files, diskStream(file), async () => (await stat(file)).isFile(), onFile);
    }
    if (!info) {
      missingFiles++;
      continue;
    }
    const row = {
      ref: documentRefs.get(d.id)!, name: d.name, mimeType: d.mimeType, size: info.size, kind: d.kind, createdBy: users.ref(d.createdById), createdAt: iso(d.createdAt), updatedAt: iso(d.updatedAt), file: info.sha,
      ...(d.noteContent !== null ? { note: true, ...(d.noteAutoName ? { noteAutoName: true } : {}) } : {}),
      ...(d.pinnedAt && !d.deletedAt ? { pinnedAt: iso(d.pinnedAt) } : {}),
      ...(d.previousNames.length ? { previousNames: d.previousNames } : {}),
    };
    if (d.deletedAt) documentsTrash.push({ ...row, deletedAt: iso(d.deletedAt), deletedBy: users.ref(d.deletedById) });
    else documents.push(row);
  }
  const userList = users.entries().flatMap(([id, ref]) => {
    const u = userById.get(id);
    // Los emails ajenos solo si exporta un administrador (los demás no los ven en la aplicación). La clave se mantiene
    // (vacía) para que las versiones anteriores lean el archivo.
    return u ? [{ ref, name: u.name, email: exportedEmail(exporter, u) }] : [];
  });

  const data: ProjectExportData = {
    users: userList,
    project: {
      name: project.name,
      description: fixRefs(project.description),
      visibility: project.isPrivate ? "PRIVATE" : "TEAM",
      aiPlanCount: project.aiPlanCount,
      taskFields: project.taskFields as ProjectExportData["project"]["taskFields"],
      releaseZipMaxMb: project.releaseZipMaxMb,
      taskAttachMaxMb: project.taskAttachMaxMb,
      fileMaxMb: project.fileMaxMb,
      googleShareMode: (project.googleShareMode as ProjectExportData["project"]["googleShareMode"]) ?? null,
      storageQuotaMb: project.storageQuotaMb,
      programVersion: project.programVersion,
      ...(project.templateKey ? { templateKey: project.templateKey } : {}),
    },
    reportSchedule: project.reportSchedule,
    releaseTemplates: project.releaseTemplates.map((r) => ({ kind: r.kind, name: r.name, content: r.content, position: r.position, createdAt: iso(r.createdAt) })),
    columns: project.columns.map((c) => ({
      ref: columnRef.get(c.id)!, name: c.name, position: c.position, role: c.role, isDone: c.isDone, waitingDays: c.waitingDays,
      routineTargetRef: c.routineTargetColumnId ? (columnRef.get(c.routineTargetColumnId) ?? null) : null,
      wipLimit: c.wipLimit,
      planCount: c.planCount,
      assignee: columnAssignee.get(c.id) ?? null,
      assignDueDays: c.assignDueDays,
      // Tipo por defecto, por su nombre (al importar se empareja con los tipos del proyecto y los generales).
      defaultKindName: c.defaultKind?.name ?? null,
      // «Compartir fuera»: solo la marca y la caducidad; el enlace (ni su huella) nunca viaja.
      ...(c.share && isShareColumn(c) ? { shareOut: { expiryDays: c.share.expiryDays } } : {}),
    })),
    kinds: kindList.map((k) => ({
      ref: kindRef.get(k.id)!, name: k.name, color: k.color, position: k.position, titleTemplate: k.titleTemplate, descriptionTemplate: fixRefs(k.descriptionTemplate),
      subtaskTemplate: k.subtaskTemplate.map(fixRefs), scope: k.scope, createdAt: iso(k.createdAt),
    })),
    hiddenGeneralKinds: project.hiddenKinds.map((h) => h.kind.name).sort(),
    labels: project.labels.map((l) => ({ ref: labelRef.get(l.id)!, name: l.name, color: l.color })),
    deliverables: project.deliverables.map((d) => ({
      ref: deliverableRef.get(d.id)!, name: d.name, description: fixRefs(d.description), dueDate: dateToIso(d.dueDate), position: d.position, createdAt: iso(d.createdAt),
    })),
    tasks,
    releases,
    documents,
    documentsTrash,
    events,
  };
  // Lo que se escribe tiene que cumplir el esquema que exige el importador.
  projectDataSchema.parse(data);

  const projectJson = Buffer.from(JSON.stringify(data), "utf8");
  if (projectJson.length > MAX_PROJECT_JSON_BYTES) throw tooBigForJson();

  const counts: ExportCounts = {
    columns: data.columns.length, kinds: data.kinds.length, labels: data.labels.length, deliverables: data.deliverables.length,
    tasks: tasks.length, archivedTasks: tasks.filter((t) => t.archivedAt).length, subtasks: subtaskCount, comments: commentCount,
    taskAttachments: tasks.reduce((n, t) => n + t.attachments.length, 0), releases: releases.length, releaseAttachments: releaseAttachmentCount,
    documents: documents.length, trashedDocuments: documentsTrash.length, events: events.length, files: files.size,
  };
  const checksums: Record<string, string> = { "project.json": createHash("sha256").update(projectJson).digest("hex") };
  for (const f of [...files.values()].sort((a, b) => a.sha.localeCompare(b.sha))) checksums[`files/${f.sha}`] = f.sha;
  const manifest: ExportManifest = {
    format: EXPORT_FORMAT,
    formatVersion: EXPORT_FORMAT_VERSION,
    appVersion: pkg.version,
    exportedAt: now.toISOString(),
    options: { attachments: options.attachments, scope: options.scope },
    timeZone: appTimeZone(),
    counts,
    checksums,
  };
  const manifestJson = Buffer.from(JSON.stringify(manifest, null, 2), "utf8");
  const entries: StreamZipEntry[] = [
    // Los datos van comprimidos (los lee así cualquier versión que importe); los ficheros, tal cual: casi todos ya lo están.
    await deflatedEntry("manifest.json", manifestJson),
    await deflatedEntry("project.json", projectJson),
    ...[...files.values()].sort((a, b) => a.sha.localeCompare(b.sha)).map((f) => ({ name: `files/${f.sha}`, size: f.size, crc: f.crc, body: f.open })),
  ];
  let size: number;
  try {
    size = streamZipSize(entries);
  } catch {
    throw new AppError("El proyecto es demasiado grande para un único archivo (máximo 4 GB). Prueba sin adjuntos o con «Solo el tablero».", 413);
  }
  return { filename: exportFileName(project.name, now, appTimeZone()), manifest, entries, size, missingFiles };
}

interface ExportEstimate {
  tasks: number;
  archivedTasks: number;
  releases: number;
  documents: number;
  /** Adjuntos de tareas, releases y documentos, y su tamaño aproximado (según la base de datos). */
  attachments: number;
  bytes: number;
  /** Tamaño aproximado de lo demás (project.json y el envoltorio del ZIP) sin comprimir: lo que ocupa en memoria. */
  dataBytes: number;
  /** Lo que pesará más o menos el archivo: los adjuntos tal cual y los datos comprimidos. */
  zipBytes: number;
}

/**
 * Lo que ocupa en project.json cada fila sin contar sus textos (claves, fechas ISO, refs…), medido sobre el formato de
 * exportación; los textos se suman aparte con su tamaño real en UTF-8. Si el formato crece, la estimación se queda corta:
 * la prueba «la estimación del tamaño se parece al archivo» de tests/db/project-export.test.ts lo vigila.
 */
const ROW_BYTES = {
  task: 800, comment: 150, subtask: 45, follower: 70, link: 95, label: 8, attachment: 230, event: 115, release: 135,
  releaseTask: 45, releaseAttachment: 160, document: 250, kind: 260, releaseTemplate: 120, column: 210,
} as const;
/** Manifiesto, ajustes del proyecto, listas pequeñas (personas, entregables, etiquetas) y cabeceras del ZIP. */
const BASE_BYTES = 8 * 1024;
/** Las comillas, barras y saltos de línea de los textos ocupan el doble al escaparlos en JSON. */
const JSON_ESCAPE = 1.05;
/** A cuánto se quedan al comprimir (medido): lo fijo de cada fila se repite mucho; los textos de la gente, menos. */
const ROWS_DEFLATED = 0.1;
const TEXT_DEFLATED = 0.4;

/** Tamaño aproximado de project.json con una sola consulta: lo fijo de sus filas y sus textos, sin comprimir. */
async function estimateData(projectId: string, options: ExportOptions): Promise<{ rows: number; text: number }> {
  const all = options.scope === "all";
  const n = (sql: Prisma.Sql) => Prisma.sql`(${sql})::bigint`;
  const [r] = await db.$queryRaw<Record<string, bigint | number | null>[]>(Prisma.sql`
    WITH t AS (SELECT "id", "title", "description", "client", "linkUrl" FROM "Task" WHERE "projectId" = ${projectId} ${all ? Prisma.empty : Prisma.sql`AND "archivedAt" IS NULL`})
    SELECT
      ${n(Prisma.sql`SELECT count(*) FROM t`)} AS "task",
      ${n(Prisma.sql`SELECT coalesce(sum(octet_length("title") + octet_length("description") + coalesce(octet_length("client"), 0) + coalesce(octet_length("linkUrl"), 0)), 0) FROM t`)} AS "taskText",
      ${n(Prisma.sql`SELECT count(*) FROM "TaskComment" c JOIN t ON t."id" = c."taskId"`)} AS "comment",
      ${n(Prisma.sql`SELECT coalesce(sum(octet_length(c."body") + coalesce(octet_length(c."authorName"), 0)), 0) FROM "TaskComment" c JOIN t ON t."id" = c."taskId"`)} AS "commentText",
      ${n(Prisma.sql`SELECT count(*) FROM "Subtask" s JOIN t ON t."id" = s."taskId"`)} AS "subtask",
      ${n(Prisma.sql`SELECT coalesce(sum(octet_length(s."title")), 0) FROM "Subtask" s JOIN t ON t."id" = s."taskId"`)} AS "subtaskText",
      ${n(Prisma.sql`SELECT count(*) FROM "TaskFollower" x JOIN t ON t."id" = x."taskId"`)} AS "follower",
      ${n(Prisma.sql`SELECT count(*) FROM "TaskLabel" x JOIN t ON t."id" = x."taskId"`)} AS "label",
      ${n(Prisma.sql`SELECT count(*) FROM "TaskLink" x JOIN t ON t."id" = x."taskId"`)} AS "link",
      ${n(Prisma.sql`SELECT coalesce(sum(octet_length(x."title") + octet_length(x."url")), 0) FROM "TaskLink" x JOIN t ON t."id" = x."taskId"`)} AS "linkText",
      ${n(Prisma.sql`SELECT count(*) FROM "TaskKind" WHERE "projectId" = ${projectId}`)} AS "kind",
      ${n(Prisma.sql`SELECT coalesce(sum(octet_length("name") + octet_length("titleTemplate") + octet_length("descriptionTemplate") + octet_length(array_to_string("subtaskTemplate", ''))), 0) FROM "TaskKind" WHERE "projectId" = ${projectId}`)} AS "kindText",
      ${n(Prisma.sql`SELECT count(*) FROM "Column" WHERE "projectId" = ${projectId}`)} AS "column",
      ${n(Prisma.sql`SELECT count(*) FROM "ProjectReleaseTemplate" WHERE "projectId" = ${projectId}`)} AS "releaseTemplate",
      ${n(Prisma.sql`SELECT coalesce(sum(octet_length("name") + octet_length("content")), 0) FROM "ProjectReleaseTemplate" WHERE "projectId" = ${projectId}`)} AS "releaseTemplateText",
      ${all ? n(Prisma.sql`SELECT count(*) FROM "TaskEvent" WHERE "projectId" = ${projectId}`) : Prisma.sql`0`} AS "event",
      ${all ? n(Prisma.sql`SELECT coalesce(sum(octet_length("userName") + octet_length("label")), 0) FROM "TaskEvent" WHERE "projectId" = ${projectId}`) : Prisma.sql`0`} AS "eventText",
      ${all ? n(Prisma.sql`SELECT count(*) FROM "Release" WHERE "projectId" = ${projectId}`) : Prisma.sql`0`} AS "release",
      ${all ? n(Prisma.sql`SELECT coalesce(sum(octet_length("title") + octet_length("content")), 0) FROM "Release" WHERE "projectId" = ${projectId}`) : Prisma.sql`0`} AS "releaseText",
      ${all ? n(Prisma.sql`SELECT count(*) FROM "ReleaseTask" x JOIN "Release" r ON r."id" = x."releaseId" WHERE r."projectId" = ${projectId}`) : Prisma.sql`0`} AS "releaseTask",
      ${all ? n(Prisma.sql`SELECT coalesce(sum(octet_length(x."title") + octet_length(x."kindName")), 0) FROM "ReleaseTask" x JOIN "Release" r ON r."id" = x."releaseId" WHERE r."projectId" = ${projectId}`) : Prisma.sql`0`} AS "releaseTaskText"
  `);
  const v = (k: string) => Number(r?.[k] ?? 0);
  const rows = (Object.keys(ROW_BYTES) as (keyof typeof ROW_BYTES)[]).reduce((sum, k) => sum + v(k) * ROW_BYTES[k], 0);
  const text = ["taskText", "commentText", "subtaskText", "linkText", "kindText", "releaseTemplateText", "eventText", "releaseText", "releaseTaskText"].reduce((sum, k) => sum + v(k), 0);
  return { rows, text: text * JSON_ESCAPE };
}

/** Recuentos baratos (sin leer ficheros) para enseñar en el diálogo de exportar. */
export async function estimateProjectExport(projectId: string, options: ExportOptions): Promise<ExportEstimate> {
  const all = options.scope === "all";
  const taskWhere: Prisma.TaskWhereInput = { projectId, ...(all ? {} : { archivedAt: null }) };
  const [tasks, archivedTasks, releases, documents, ta, ra, da] = await Promise.all([
    db.task.count({ where: taskWhere }),
    all ? db.task.count({ where: { projectId, archivedAt: { not: null } } }) : 0,
    all ? db.release.count({ where: { projectId } }) : 0,
    db.projectDocument.count({ where: options.attachments ? { projectId } : { projectId, noteContent: { not: null } } }),
    options.attachments ? db.taskAttachment.aggregate({ _sum: { size: true }, _count: true, where: { task: taskWhere } }) : null,
    options.attachments && all ? db.releaseAttachment.aggregate({ _sum: { size: true }, _count: true, where: { release: { projectId } } }) : null,
    // Con la papelera, que también va en el archivo.
    db.projectDocument.aggregate({ _sum: { size: true }, _count: true, where: options.attachments ? { projectId } : { projectId, noteContent: { not: null } } }),
  ]);
  const parts = [ta, ra, da];
  // Las notas de Documentación van en el archivo (y pesan), pero no son adjuntos: con «Sin adjuntos» el diálogo decía
  // «y 1 adjuntos» por una nota. Solo cuentan los ficheros subidos.
  const docFiles = options.attachments ? await db.projectDocument.count({ where: { projectId, noteContent: null } }) : 0;
  const attachments = (ta?._count ?? 0) + (ra?._count ?? 0) + docFiles;
  // Los adjuntos también ocupan una entrada en project.json (nombre, tipo, huella…) y otra en el ZIP.
  const attachmentRows = (ta?._count ?? 0) * ROW_BYTES.attachment + (ra?._count ?? 0) * ROW_BYTES.releaseAttachment + (da?._count ?? 0) * ROW_BYTES.document;
  const bytes = parts.reduce((n, p) => n + (p?._sum.size ?? 0), 0);
  const { rows, text } = await estimateData(projectId, options);
  return {
    tasks, archivedTasks, releases, documents,
    attachments,
    bytes,
    dataBytes: Math.round(BASE_BYTES + rows + text + attachmentRows),
    zipBytes: Math.round(bytes + BASE_BYTES + rows * ROWS_DEFLATED + text * TEXT_DEFLATED + attachmentRows),
  };
}
