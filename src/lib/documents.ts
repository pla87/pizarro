import "server-only";
import { Prisma } from "@/generated/prisma/client";
import { visibleProjectsWhere } from "./access";
import { db } from "./db";
import { DOCUMENT_TRASH_DAYS, DOCUMENTS_MAX_PER_PROJECT, NOTE_MAX_CHARS, NOTE_SEARCH_MIN_CHARS, noteBytes, sanitizeDocumentName, type DocumentKindName } from "./document-kind";
import { uploadWriteError } from "./disk-space";
import { effectiveFileMaxMb } from "./upload-size";
import { AppError, notFound } from "./errors";
import type { CurrentUser } from "./session";
import { quotaExceededFor } from "./storage-usage";
import type { QuotaExceeded } from "./quota";
import { noteProject } from "./action-context";
import { logEvent } from "./log";
import { newFileId, removeDocumentFiles, saveDocumentFile } from "./uploads";
import { foldedPattern, searchWords } from "./search-accents";
import { quotaError } from "./quota-message";
import { previousNamesAfter } from "./html-doc-links";
import { isDefaultNoteName, noteAutoTitle } from "./note-title";
import { notifyNoteMentions } from "./notify";
import { intlLocale } from "@/i18n/core";
import { getLocale, getT } from "@/i18n/server";

const DAY_MS = 24 * 60 * 60 * 1000;

export interface DocumentRow {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  kind: DocumentKindName;
  createdAt: string;
  createdByName: string | null;
  /** Nota escrita en la app (su texto está en la base, no en un fichero). */
  note: boolean;
  /** Fijado arriba en la lista («Notas generales»): cuándo; null si no. */
  pinnedAt: string | null;
  /** Cómo se llamó antes, si se ha renombrado (los enlaces que lo citan así siguen valiendo). */
  previousNames?: string[];
  /** Nota ya editada: cuándo se guardó su texto por última vez; null si no se ha editado, no se sabe o no es una nota. */
  changedAt: string | null;
}

const SELECT = {
  id: true, name: true, mimeType: true, size: true, kind: true, createdAt: true, updatedAt: true, noteVersion: true, pinnedAt: true, previousNames: true, createdBy: { select: { name: true } },
} as const;

type Row = { id: string; name: string; mimeType: string; size: number; kind: DocumentKindName; createdAt: Date; updatedAt: Date; noteVersion: number; pinnedAt: Date | null; previousNames: string[]; createdBy: { name: string } | null };

/**
 * Cuándo cambió el texto de una nota: `updatedAt`, que solo mueve guardarla (fijar, renombrar y la papelera la escriben con
 * la que tenía). Antes también la movían: si coincide con la hora en que se fijó, es la de fijarla y no se da ninguna.
 */
const noteChangedAt = (r: Row): string | null =>
  r.noteVersion > 0 && !(r.pinnedAt && Math.abs(r.updatedAt.getTime() - r.pinnedAt.getTime()) < 5_000) ? r.updatedAt.toISOString() : null;

const toDocumentRow = (r: Row, note: boolean): DocumentRow => ({
  id: r.id, name: r.name, mimeType: r.mimeType, size: r.size, kind: r.kind, createdAt: r.createdAt.toISOString(), createdByName: r.createdBy?.name ?? null,
  note, pinnedAt: r.pinnedAt?.toISOString() ?? null, changedAt: note ? noteChangedAt(r) : null,
  ...(r.previousNames.length ? { previousNames: r.previousNames } : {}),
});

/**
 * Cuáles de los documentos del proyecto son notas. Aparte y solo los ids: la lista no lee el texto de las notas (hasta
 * 200.000 caracteres cada una), y Prisma no sabe seleccionar «noteContent no es nulo» sin traer la columna.
 */
async function noteIdsOf(projectId: string, trashed: boolean): Promise<Set<string>> {
  const rows = await db.projectDocument.findMany({ where: { projectId, deletedAt: trashed ? { not: null } : null, noteContent: { not: null } }, select: { id: true } });
  return new Set(rows.map((r) => r.id));
}

/** Documentación del proyecto sin la papelera, la más reciente primero. Sin comprobar el acceso: solo para quien ya lo ha comprobado (p. ej. la página, que lee el proyecto antes). */
export async function listProjectDocumentsOf(projectId: string): Promise<DocumentRow[]> {
  const [rows, notes] = await Promise.all([
    db.projectDocument.findMany({ where: { projectId, deletedAt: null }, orderBy: { createdAt: "desc" }, take: DOCUMENTS_MAX_PER_PROJECT + 50, select: SELECT }),
    noteIdsOf(projectId, false),
  ]);
  return rows.map((r) => toDocumentRow(r, notes.has(r.id)));
}

export interface TrashedDocumentRow extends DocumentRow {
  deletedAt: string;
  deletedByName: string | null;
  /** Días enteros (redondeados hacia arriba) que faltan para que se purgue; 0 si es inminente. */
  daysLeft: number;
}

/** Cuándo se purga un documento enviado a la papelera en `deletedAt`. */
const trashPurgeAt = (deletedAt: Date): Date => new Date(deletedAt.getTime() + DOCUMENT_TRASH_DAYS * DAY_MS);

/** Días que faltan para la purga (redondeo hacia arriba, mínimo 0). */
export const trashDaysLeft = (deletedAt: Date, now: Date = new Date()): number =>
  Math.max(0, Math.ceil((trashPurgeAt(deletedAt).getTime() - now.getTime()) / DAY_MS));

/** Papelera del proyecto: lo borrado más reciente primero. Sin comprobar el acceso (ver listProjectDocumentsOf). */
export async function listTrashedDocumentsOf(projectId: string, now: Date = new Date()): Promise<TrashedDocumentRow[]> {
  const [rows, notes] = await Promise.all([
    db.projectDocument.findMany({
      where: { projectId, deletedAt: { not: null } },
      orderBy: { deletedAt: "desc" },
      take: DOCUMENTS_MAX_PER_PROJECT + 50,
      select: { ...SELECT, deletedAt: true, deletedBy: { select: { name: true } } },
    }),
    noteIdsOf(projectId, true),
  ]);
  return rows.map((r) => ({
    ...toDocumentRow(r, notes.has(r.id)),
    deletedAt: r.deletedAt!.toISOString(),
    deletedByName: r.deletedBy?.name ?? null,
    daysLeft: trashDaysLeft(r.deletedAt!, now),
  }));
}

/**
 * Un documento solo si su proyecto es visible para el usuario; si no, null (nunca se distingue «no existe» de «sin acceso»).
 * Incluye los de la papelera (`deletedAt` no nulo): se pueden previsualizar desde ella.
 */
export async function findDocumentForUser(user: CurrentUser, documentId: string) {
  return db.projectDocument.findFirst({
    where: { id: documentId, project: visibleProjectsWhere(user) },
    select: { id: true, name: true, mimeType: true, size: true, kind: true, projectId: true, deletedAt: true, updatedAt: true, noteVersion: true, pinnedAt: true, previousNames: true },
  });
}

/**
 * Como findDocumentForUser, con el texto de la nota (`noteContent`; null si es un documento subido). Aparte para que
 * renombrar, fijar o mandar a la papelera no lean hasta 200.000 caracteres: solo la ruta del documento y las notas.
 */
async function findDocumentWithNoteForUser(user: CurrentUser, documentId: string) {
  return db.projectDocument.findFirst({
    where: { id: documentId, project: visibleProjectsWhere(user) },
    select: { id: true, name: true, mimeType: true, size: true, kind: true, projectId: true, deletedAt: true, noteContent: true, noteVersion: true, pinnedAt: true, noteAutoName: true },
  });
}

/** ¿Es una nota escrita en la app (con texto en la base)? Sin traer el texto: solo para la ruta de descarga. */
export async function isNoteDocument(documentId: string): Promise<boolean> {
  return (await db.projectDocument.count({ where: { id: documentId, noteContent: { not: null } } })) > 0;
}

/** Texto y versión de una nota para servirla (la ruta de descarga lo lee solo cuando hay que enviar el cuerpo). */
export async function readNoteBody(documentId: string): Promise<{ content: string; version: number } | null> {
  const row = await db.projectDocument.findUnique({ where: { id: documentId }, select: { noteContent: true, noteVersion: true } });
  return row && row.noteContent !== null ? { content: row.noteContent, version: row.noteVersion } : null;
}

/** Por qué no cabe un documento: el máximo de documentos del proyecto o una cuota de almacenamiento. */
export type DocumentLimitProblem = { reason: "count"; limit: number } | { reason: "quota"; quota: QuotaExceeded };

type DocumentCreateResult = { ok: true; document: DocumentRow } | ({ ok: false } & DocumentLimitProblem);

/**
 * ¿Cabe un documento de `size` bytes en el proyecto? null si cabe. Como attachmentLimitProblem: dentro de la transacción
 * con el candado de las subidas es la comprobación definitiva; fuera, orientativa (antes de escribir el fichero).
 */
export async function documentLimitProblem(projectId: string, size: number, client: Prisma.TransactionClient | typeof db = db): Promise<DocumentLimitProblem | null> {
  // El máximo cuenta solo los documentos fuera de la papelera; su tamaño, en cambio, sigue contando en la cuota hasta la purga.
  const count = await client.projectDocument.count({ where: { projectId, deletedAt: null } });
  if (count >= DOCUMENTS_MAX_PER_PROJECT) return { reason: "count", limit: DOCUMENTS_MAX_PER_PROJECT };
  const quota = await quotaExceededFor(projectId, size, client);
  return quota ? { reason: "quota", quota } : null;
}

/** Nombre de un documento que se decide dentro de la transacción del alta (p. ej. con un número de versión que se reserva ahí). */
type DocumentNameFor = (tx: Prisma.TransactionClient) => Promise<string>;

/**
 * Da de alta el documento solo si no se supera el máximo de documentos del proyecto ni sus cuotas de almacenamiento
 * (las de adjuntos: la documentación cuenta en la misma suma). Cuenta y alta van en una transacción con el candado
 * común de las subidas, así que subidas simultáneas no pueden pasarse juntas. `nameFor`: el nombre se calcula ya dentro de
 * esa transacción, después de comprobar los límites (si no cabe, no se llama: no se gasta, p. ej., un número de versión).
 */
export async function createDocumentWithinLimit(data: {
  /** Id elegido antes (newFileId): el fichero se escribe antes que la fila. */
  id?: string; projectId: string; name: string; mimeType: string; size: number; kind: DocumentKindName; createdById: string;
  /** Solo las notas: su texto (sin fichero). */
  noteContent?: string;
  /** Solo las notas nuevas («Nueva nota»): el nombre sale de la primera línea hasta que alguien la renombre. */
  noteAutoName?: boolean;
  /** Clave de reintento del navegador (única): con una ya usada, el alta falla con P2002 y no queda nada a medias. */
  clientRequestId?: string;
}, nameFor?: DocumentNameFor, /** Como en createAttachmentWithinLimit. */ user?: CurrentUser): Promise<DocumentCreateResult> {
  return db.$transaction(async (tx) => {
    // `nameFor` suele escribir en la fila del proyecto (la versión: UPDATE "Project"): se bloquea ANTES del candado común
    // de las subidas. Si no, esperando a otra transacción larga del proyecto (p. ej. «Aplicar plantilla») se tendría ese
    // candado y no podría subir nada nadie, en ningún proyecto, hasta que terminara. Las subidas solo toman la fila con
    // FOR KEY SHARE (compatible con este bloqueo), así que el orden fila → candado no se cruza con ninguna.
    if (nameFor) await tx.$queryRaw`SELECT 1 FROM "Project" WHERE id = ${data.projectId} FOR NO KEY UPDATE`;
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('pz:attachment-quota'))::text`;
    // Proyecto borrado durante la subida: 404 en vez del fallo de clave ajena (P2003) al dar de alta la fila (ver
    // createAttachmentWithinLimit). Quien llama borra el fichero ya escrito.
    const alive = await tx.$queryRaw<unknown[]>`SELECT 1 FROM "Project" WHERE id = ${data.projectId} FOR KEY SHARE`;
    if (!alive.length) throw new AppError("El proyecto ya no existe.", 404, "project_gone");
    if (user && !(await tx.project.count({ where: { id: data.projectId, ...visibleProjectsWhere(user) } }))) throw notFound();
    const problem = await documentLimitProblem(data.projectId, data.size, tx);
    if (problem) return { ok: false as const, ...problem };
    const name = nameFor ? sanitizeDocumentName(await nameFor(tx)) : data.name;
    const row = await tx.projectDocument.create({ data: { ...data, name }, select: SELECT });
    return { ok: true as const, document: toDocumentRow(row, data.noteContent != null) };
  });
}

/** El documento que creó `userId` en el proyecto con esa clave de reintento (ver lib/retry-key.ts), o null. Si ya está en la papelera, lo dice. */
export async function documentByRequestKey(clientRequestId: string, projectId: string, userId: string): Promise<DocumentRow | null> {
  const row = await db.projectDocument.findFirst({ where: { clientRequestId, projectId, createdById: userId }, select: { ...SELECT, deletedAt: true } });
  if (row?.deletedAt) throw alreadyTrashed();
  return row && toDocumentRow(row, false);
}

/** Por qué no se guardó un documento generado: además de los de una subida, el tamaño máximo por archivo del proyecto. */
export type GeneratedDocumentProblem = DocumentLimitProblem | { reason: "size"; maxMb: number };

/**
 * Guarda en la Documentación del proyecto un archivo generado por la app (p. ej. el PDF del programa de un curso), con
 * los mismos límites que una subida: tamaño máximo por archivo, máximo de documentos y cuotas. Como la subida, escribe
 * primero el fichero y después la fila (y lo borra si la fila no se da de alta). Quien llama comprueba el acceso.
 * `name` puede ser una función: se llama dentro de la transacción del alta, solo si el documento cabe (ver
 * createDocumentWithinLimit); así un número de versión que se reserve en ella no se gasta si no se guarda.
 */
export async function saveGeneratedDocument(data: {
  projectId: string; name: string | DocumentNameFor; content: Uint8Array; mimeType: string; kind: DocumentKindName; createdById: string;
  /** Ver createDocumentWithinLimit. */
  clientRequestId?: string;
}): Promise<{ ok: true; document: DocumentRow } | { ok: false; problem: GeneratedDocumentProblem }> {
  const project = await db.project.findUnique({ where: { id: data.projectId }, select: { fileMaxMb: true } });
  if (!project) throw notFound();
  const maxMb = effectiveFileMaxMb(project.fileMaxMb);
  if (data.content.length > maxMb * 1024 * 1024) return { ok: false, problem: { reason: "size", maxMb } };
  const early = await documentLimitProblem(data.projectId, data.content.length);
  if (early) return { ok: false, problem: early };
  const id = newFileId();
  try {
    await saveDocumentFile(id, Buffer.from(data.content));
  } catch (err) {
    await removeDocumentFiles([id]);
    throw uploadWriteError(err, { action: "documents.noSpace", bytes: data.content.length, details: { projectId: data.projectId } });
  }
  const fixedName = typeof data.name === "string" ? sanitizeDocumentName(data.name) : "";
  const created = await createDocumentWithinLimit({
    id, projectId: data.projectId, name: fixedName, mimeType: data.mimeType, size: data.content.length, kind: data.kind, createdById: data.createdById,
    ...(data.clientRequestId ? { clientRequestId: data.clientRequestId } : {}),
  }, typeof data.name === "function" ? data.name : undefined).catch(async (err) => {
    await removeDocumentFiles([id]);
    throw err;
  });
  if (!created.ok) {
    await removeDocumentFiles([id]);
    const { ok: _ok, ...problem } = created;
    return { ok: false, problem };
  }
  return { ok: true, document: created.document };
}

/**
 * El documento existe y se tiene acceso, pero no está donde se creía (otra persona lo envió a la papelera o lo restauró
 * antes): se dice, en vez de «No encontrado o sin acceso», que hacía pensar en un problema de permisos. `code` para que la
 * pantalla sepa que lo que enseña está atrasado.
 */
const alreadyTrashed = () => new AppError("Este documento ya está en la papelera: lo ha enviado otra persona, o tú desde otra pestaña.", 409, "document_moved");
const notInTrash = () => new AppError("Este documento ya no está en la papelera: lo ha restaurado otra persona, o tú desde otra pestaña.", 409, "document_moved");

/** Envía a la papelera un documento vivo al que el usuario tiene acceso (el fichero se conserva hasta la purga). */
export async function trashDocumentRow(user: CurrentUser, documentId: string, now: Date = new Date()) {
  const doc = await findDocumentForUser(user, documentId);
  if (!doc) throw notFound();
  if (doc.deletedAt) throw alreadyTrashed();
  noteProject(doc.projectId);
  // updateMany con deletedAt null: si otra persona lo borró a la vez, no se pisa su fecha.
  const { count } = await db.projectDocument.updateMany({ where: { id: doc.id, deletedAt: null }, data: { deletedAt: now, deletedById: user.id, updatedAt: doc.updatedAt } });
  if (!count) throw alreadyTrashed();
  return doc;
}

/**
 * Saca un documento de la papelera. Vuelve a comprobar el máximo de documentos del proyecto y las cuotas, con el candado
 * común de las subidas. Como la papelera ya cuenta en la cuota, solo falla si la cuota se ha reducido desde entonces.
 */
export async function restoreDocumentRow(user: CurrentUser, documentId: string) {
  const doc = await findDocumentForUser(user, documentId);
  if (!doc) throw notFound();
  if (!doc.deletedAt) throw notInTrash();
  noteProject(doc.projectId);
  const res = await db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('pz:attachment-quota'))::text`;
    const count = await tx.projectDocument.count({ where: { projectId: doc.projectId, deletedAt: null } });
    if (count >= DOCUMENTS_MAX_PER_PROJECT) return "count" as const;
    // Sin comprobar la cuota: los bytes del documento ya cuentan en el uso (la papelera cuenta), así que restaurarlo no añade
    // nada. Bloquearlo con el proyecto por encima de la cuota impediría recuperar un documento justo cuando más falta hace.
    const { count: n } = await tx.projectDocument.updateMany({ where: { id: doc.id, deletedAt: { not: null } }, data: { deletedAt: null, deletedById: null, updatedAt: doc.updatedAt } });
    return n ? ("ok" as const) : ("gone" as const);
  });
  if (res === "count") throw new AppError("No se puede restaurar: la documentación del proyecto ya tiene el máximo de documentos.");
  if (res === "gone") throw notInTrash();
  return doc;
}

/** Borra para siempre (fila y fichero) un documento que está en la papelera. Los vivos no se pueden borrar por aquí. */
export async function deleteTrashedDocumentRow(user: CurrentUser, documentId: string) {
  const doc = await findDocumentForUser(user, documentId);
  if (!doc) throw notFound();
  if (!doc.deletedAt) throw notInTrash();
  noteProject(doc.projectId);
  const { count } = await db.projectDocument.deleteMany({ where: { id: doc.id, deletedAt: { not: null } } });
  if (!count) throw notInTrash();
  await removeDocumentFiles([doc.id]);
  return doc;
}

/** Purga lo que lleva en la papelera más de DOCUMENT_TRASH_DAYS días: filas y ficheros. Devuelve cuántos. */
export async function purgeTrashedDocuments(now: Date = new Date()): Promise<number> {
  const limit = new Date(now.getTime() - DOCUMENT_TRASH_DAYS * DAY_MS);
  // El estado se vuelve a comprobar en el DELETE: un documento restaurado entre medias no se toca, y solo se borran
  // del disco las filas realmente eliminadas (RETURNING).
  const rows = await db.$queryRaw<{ id: string; size: number }[]>(Prisma.sql`
    DELETE FROM "ProjectDocument" WHERE "deletedAt" IS NOT NULL AND "deletedAt" < ${limit} RETURNING "id", "size"`);
  if (rows.length === 0) return 0;
  await removeDocumentFiles(rows.map((d) => d.id));
  logEvent({
    category: "system", action: "documents.trashPurged",
    label: { k: "Documentos de la papelera borrados (más de {days} días): {n}", p: { days: DOCUMENT_TRASH_DAYS, n: rows.length } },
    details: { count: rows.length, bytes: rows.reduce((n, d) => n + Number(d.size), 0) },
  });
  return rows.length;
}

export async function renameDocumentRow(user: CurrentUser, documentId: string, name: string) {
  const doc = await findDocumentForUser(user, documentId);
  if (!doc) throw notFound();
  if (doc.deletedAt) throw alreadyTrashed();
  noteProject(doc.projectId);
  if (!name) throw new AppError("El nombre no puede estar vacío.");
  // Una nota renombrada a mano ya no toma el nombre de su primera línea (saveNoteRow).
  // Solo si sigue fuera de la papelera: otra persona pudo moverlo entre la lectura y esto.
  const { count } = await db.projectDocument.updateMany({ where: { id: doc.id, deletedAt: null }, data: { name, previousNames: previousNamesAfter(doc, name), noteAutoName: false, updatedAt: doc.updatedAt } });
  if (!count) throw alreadyTrashed();
  return { ...doc, name };
}

// --- Notas escritas en la app -------------------------------------------------------------------------------------
// Una nota es un documento MARKDOWN cuyo texto va en la fila (`noteContent`), sin fichero: se busca, se exporta y entra
// en las copias de la base sin tocar el disco. Su `size` son los bytes del texto (cuenta en la cuota y en el máximo de
// documentos como cualquier otro). `noteVersion` sube con cada guardado: quien guarda manda la que conocía y, si otra
// persona la cambió entretanto, no se pisa (ver saveNoteRow).

/** Error de texto demasiado largo (el cliente lo comprueba antes de enviar, con el mismo texto). */
const NOTE_TOO_LONG = "La nota supera el máximo de 200.000 caracteres. Quita texto o divídela en varias notas.";
const NOTE_TRASHED = "Esta nota está en la papelera: restáurala para seguir escribiendo.";

function assertNoteLength(content: string) {
  if (content.length > NOTE_MAX_CHARS) throw new AppError(NOTE_TOO_LONG, 413, "note_too_long");
}

/** Error de un límite superado (máximo de documentos o cuota), en el idioma de quien escribe. */
async function noteLimitError(problem: DocumentLimitProblem, projectId: string, user: CurrentUser): Promise<AppError> {
  const t = await getT();
  if (problem.reason === "count") return new AppError(t("La documentación del proyecto ya tiene el máximo de {n} archivos.", { n: problem.limit }), 413);
  return quotaError(t, problem.quota, { projectId, isAdmin: user.role === "ADMIN", locale: intlLocale(await getLocale()) });
}

/** Crea una nota (vacía o con `content`) con los mismos límites que una subida. Quien llama comprueba el acceso al proyecto. */
export async function createNoteRow(user: CurrentUser, projectId: string, name: string, content = ""): Promise<DocumentRow> {
  assertNoteLength(content);
  noteProject(projectId);
  const created = await createDocumentWithinLimit({
    projectId, name: sanitizeDocumentName(name, "nota"), mimeType: "text/markdown", size: noteBytes(content), kind: "MARKDOWN", createdById: user.id, noteContent: content,
    noteAutoName: true,
  });
  if (!created.ok) throw await noteLimitError(created, projectId, user);
  return created.document;
}

/** Texto y versión de una nota a la que el usuario tiene acceso (también en la papelera, para verla). */
export async function getNoteForUser(user: CurrentUser, documentId: string) {
  const doc = await findDocumentWithNoteForUser(user, documentId);
  if (!doc || doc.noteContent === null) throw notFound();
  return { id: doc.id, projectId: doc.projectId, name: doc.name, content: doc.noteContent, version: doc.noteVersion, trashed: !!doc.deletedAt };
}

type SaveNoteResult =
  /** `name`: solo si el guardado le ha cambiado el nombre (título automático, ver autoNoteName). */
  | { status: "saved"; version: number; size: number; name?: string }
  /** Otra persona la guardó después de la versión que se conocía: su texto y su versión (no se ha guardado nada). */
  | { status: "conflict"; version: number; content: string };

/**
 * Nombre que debe tomar una nota al guardar `content`, o null si se queda como está. Solo las creadas con «Nueva nota»
 * que nadie ha renombrado (`noteAutoName`) y cuyo nombre sigue siendo el por defecto o el que salió de su texto anterior
 * (así, una renombrada desde una versión que no conoce la columna, como la v1.76 si se vuelve atrás, tampoco cambia sola).
 * Si el texto se queda sin ninguna línea con texto, vuelve al nombre por defecto en el idioma de quien escribe.
 */
async function autoNoteName(doc: { name: string; noteAutoName: boolean; noteContent: string | null }, content: string): Promise<string | null> {
  if (!doc.noteAutoName) return null;
  if (!isDefaultNoteName(doc.name) && doc.name !== noteAutoTitle(doc.noteContent ?? "")) return null;
  const next = noteAutoTitle(content) || (isDefaultNoteName(doc.name) ? doc.name : (await getT())("Nota sin título"));
  return next === doc.name ? null : next;
}

/** Cuánto puede crecer una nota entre dos comprobaciones de cuota (ver noteGrowthNeedsQuotaCheck). */
export const NOTE_QUOTA_STEP_BYTES = 64 * 1024;

/**
 * ¿Hay que comprobar la cuota (con el candado común de las subidas y los agregados de uso) al guardar una nota que pasa
 * de `before` a `after` bytes? Un autoguardado normal crece unos bytes: tomar el candado global y sumar adjuntos,
 * entregables y documentos en cada pausa de cada escritor serializaba los guardados con las subidas de todos los
 * proyectos. Se comprueba solo cuando la nota cruza un múltiplo de 64 KB (o salta de golpe más de 64 KB, un pegado
 * grande): entre dos comprobaciones una nota solo puede crecer sin mirar por debajo de 64 KB, así que el exceso posible
 * sobre la cuota es de menos de 64 KB por nota (y una nota está limitada a 200.000 caracteres). Acortar nunca comprueba.
 */
export function noteGrowthNeedsQuotaCheck(before: number, after: number): boolean {
  if (after <= before) return false;
  return after - before >= NOTE_QUOTA_STEP_BYTES || Math.floor(after / NOTE_QUOTA_STEP_BYTES) > Math.floor(before / NOTE_QUOTA_STEP_BYTES);
}

/**
 * Descarta una nota recién creada con «Nueva nota» que se cerró sin escribir nada: sigue vacía, sin guardar nunca
 * (versión 0), con el nombre por defecto, sin fijar, en vivo y creada por esta persona. Todo se comprueba en el propio
 * DELETE, así que una nota que alguien guardó entretanto no se toca. Devuelve el nombre si la borró, o null.
 */
export async function discardEmptyNoteRow(user: CurrentUser, documentId: string): Promise<{ id: string; name: string; projectId: string } | null> {
  const doc = await findDocumentWithNoteForUser(user, documentId);
  if (!doc || doc.noteContent === null) throw notFound();
  noteProject(doc.projectId);
  if (doc.deletedAt || doc.pinnedAt || !doc.noteAutoName || !isDefaultNoteName(doc.name)) return null;
  const { count } = await db.projectDocument.deleteMany({
    where: { id: doc.id, createdById: user.id, deletedAt: null, pinnedAt: null, noteContent: "", noteVersion: 0, size: 0, noteAutoName: true, name: doc.name },
  });
  return count ? { id: doc.id, name: doc.name, projectId: doc.projectId } : null;
}

/**
 * Guarda el texto de una nota si sigue en la versión `baseVersion` que conocía quien escribe; si no, no toca nada y
 * devuelve la versión de la otra persona (para elegir). Si el texto crece, comprueba la cuota con el candado común de las
 * subidas (solo lo que crece: los bytes de antes ya cuentan; no en cada autoguardado, ver noteGrowthNeedsQuotaCheck). Una nota en la papelera no se guarda. Mientras nadie la
 * haya renombrado, toma el nombre de su primera línea (autoNoteName). Las menciones nuevas respecto al texto anterior
 * avisan a esas personas (notifyNoteMentions).
 */
export async function saveNoteRow(user: CurrentUser, documentId: string, content: string, baseVersion: number): Promise<SaveNoteResult> {
  assertNoteLength(content);
  const doc = await findDocumentWithNoteForUser(user, documentId);
  if (!doc || doc.noteContent === null) throw notFound();
  if (doc.deletedAt) throw new AppError(NOTE_TRASHED, 409, "note_trashed");
  noteProject(doc.projectId);
  const conflict = (cur: { noteVersion: number; noteContent: string | null }): SaveNoteResult => ({ status: "conflict", version: cur.noteVersion, content: cur.noteContent ?? "" });
  // Ya tiene ese texto: nada que escribir, sea cual sea la versión que se conocía (un segundo guardado al cerrar, o el
  // reintento de un guardado que sí se hizo pero cuya respuesta se perdió). Antes que la versión: si no, ese reintento
  // salía como un cambio de otra persona con dos textos iguales.
  if (doc.noteContent === content) return { status: "saved", version: doc.noteVersion, size: doc.size };
  if (doc.noteVersion !== baseVersion) return conflict(doc);
  const size = noteBytes(content);
  const name = await autoNoteName(doc, content);
  const res = await db.$transaction(async (tx) => {
    if (noteGrowthNeedsQuotaCheck(doc.size, size)) {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('pz:attachment-quota'))::text`;
      const quota = await quotaExceededFor(doc.projectId, size - doc.size, tx);
      if (quota) return { saved: false as const, renamed: false, quota };
    }
    // La versión y que siga viva se comprueban en el propio UPDATE: dos guardados a la vez no se pisan.
    const { count } = await tx.projectDocument.updateMany({
      where: { id: doc.id, noteVersion: baseVersion, deletedAt: null, noteContent: { not: null } },
      data: { noteContent: content, size, noteVersion: { increment: 1 } },
    });
    // El nombre, solo si nadie la ha renombrado entretanto (renombrar quita noteAutoName).
    const renamed = count > 0 && name !== null
      ? (await tx.projectDocument.updateMany({ where: { id: doc.id, noteAutoName: true, name: doc.name }, data: { name } })).count > 0
      : false;
    return { saved: count > 0, renamed, quota: null };
  });
  if (res.quota) throw await noteLimitError({ reason: "quota", quota: res.quota }, doc.projectId, user);
  if (res.saved) {
    // Un fallo al avisar no deshace el guardado (el texto ya está en la base).
    await notifyNoteMentions({ actorId: user.id, documentId: doc.id, projectId: doc.projectId, before: doc.noteContent, after: content })
      .catch((err) => console.error("[notes] avisos de mención", err));
    return { status: "saved", version: baseVersion + 1, size, ...(res.renamed && name !== null ? { name } : {}) };
  }
  const cur = await db.projectDocument.findUnique({ where: { id: doc.id }, select: { noteVersion: true, noteContent: true, deletedAt: true } });
  if (!cur || cur.noteContent === null) throw notFound();
  if (cur.deletedAt) throw new AppError(NOTE_TRASHED, 409, "note_trashed");
  // Otro guardado con el mismo texto entró a la vez: es el mismo resultado, no un cambio ajeno.
  if (cur.noteContent === content) return { status: "saved", version: cur.noteVersion, size };
  return conflict(cur);
}

/** Fija (o desfija) un documento vivo arriba en la lista de Documentación. */
export async function setDocumentPinnedRow(user: CurrentUser, documentId: string, pinned: boolean, now: Date = new Date()) {
  const doc = await findDocumentForUser(user, documentId);
  if (!doc) throw notFound();
  if (doc.deletedAt) throw alreadyTrashed();
  noteProject(doc.projectId);
  // Fijar uno ya fijado no le cambia el sitio (se ordenan por cuándo se fijaron).
  if (pinned !== !!doc.pinnedAt) await db.projectDocument.update({ where: { id: doc.id }, data: { pinnedAt: pinned ? now : null, updatedAt: doc.updatedAt } });
  return doc;
}

/**
 * Ids de las notas vivas del proyecto cuyo texto contiene las palabras de `q` (sin distinguir mayúsculas ni tildes, con la misma
 * función `search_fold` que las releases, que solo conoce las letras con tilde compuestas: por eso `normalize`; un texto
 * pegado desde un Mac puede traerlas descompuestas). Sin índice: como mucho 200 documentos por proyecto. Quien llama comprueba el acceso.
 */
export async function searchNoteIds(projectId: string, q: string): Promise<string[]> {
  const needle = q.trim();
  // Con una sola letra casi todo coincide y se pliega el texto de todas las notas: no se busca en el texto.
  if (needle.length < NOTE_SEARCH_MIN_CHARS) return [];
  const rows = await db.$queryRaw<{ id: string }[]>(Prisma.sql`
    SELECT "id" FROM "ProjectDocument" WHERE "projectId" = ${projectId} AND "deletedAt" IS NULL AND "noteContent" IS NOT NULL
      AND ${Prisma.join(searchWords(needle).map((w) => Prisma.sql`search_fold(normalize("noteContent", NFC)) ~ ${foldedPattern(w)}`), " AND ")}
    LIMIT ${DOCUMENTS_MAX_PER_PROJECT + 50}`);
  return rows.map((r) => r.id);
}
