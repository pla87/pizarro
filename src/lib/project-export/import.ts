import "server-only";
import { randomBytes } from "node:crypto";
import { DEFAULT_SHARE_EXPIRY_DAYS, isShareExpiry } from "../share-out-board";
import type { Prisma } from "@/generated/prisma/client";
import { getT } from "@/i18n/server";
import type { T } from "@/i18n/core";
import { visibleProjectsWhere } from "../access";
import { knownTemplateKey } from "../builtin-templates";
import { FILE_MAX_MAX_MB, FILE_MAX_MIN_MB, effectiveFileMaxMb } from "../upload-size";
import { MAX_RELEASE_TEMPLATES_PER_KIND, MAX_TEMPLATE, RELEASE_ZIP_MAX_MB, RELEASE_ZIP_MIN_MB } from "../constants";
import { isoToDate, todayIso } from "../dates";
import { db } from "../db";
import { confirmDocumentKind, documentMime, looksLikeText, NOTE_MAX_CHARS, noteBytes, sanitizeDocumentName } from "../document-kind";
import { assertDiskRoom, releaseDisk, reserveDisk } from "../disk-space";
import { cleanFileName } from "../file-name";
import { AppError, onlyAdminsImport } from "../errors";
import { googleWorkspaceDomain } from "../google-config";
import { appTimeZone } from "../format";
import { isDomainMode } from "../google-share";
import { mentionToken } from "../mentions";
import { cleanName, cleanTitle, labelKey } from "../name-spaces";
import { clampTitle } from "../title-clamp";
import { POSITION_STEP } from "../positions";
import { normalizeRecurrence } from "../recurrence-date";
import { PROGRAM_MAX_SESSIONS, programColumnsOverLimit } from "../program-limit";
import { checkQuota, type QuotaExceeded } from "../quota";
import { getQuotaLimits } from "../quota-settings";
import { quotaError as quotaErrorFor } from "../quota-message";
import { quotaExceededFor, storageUsage } from "../storage-usage";
import { normalizeTaskFields } from "../task-fields";
import {
  IMAGE_QUEUE_FULL_MESSAGE, processImportedImage, removeAttachmentFiles, removeDocumentFiles, removeReleaseAttachmentFiles, sanitizeMime, saveAttachmentFiles, saveDocumentFile,
  saveRawAttachmentFile, saveReleaseAttachmentFile,
} from "../uploads";
import { uploadDir } from "../upload-dir";
import { isShuttingDown } from "../shutdown";
import { INTERRUPTED_MESSAGE } from "./errors";
import { openImportJournal } from "./import-journal";
import { remapAppLinks, remapAttachmentRefs, remapDocumentRefs } from "../attachment-refs";
import { appUrl } from "../mail";
import { releaseFloorFromImport, retireReleaseNumber } from "../release-number";
import { mapMentions } from "./mentions";
import { openProjectArchive, type ProjectArchive } from "./read";
import type { ProjectExportData } from "./types";
import { cutText } from "../graphemes";
import { withPerson } from "../undo-label";
import { fitImportLimits, IMPORT_MAX_COLUMNS, IMPORT_MAX_NAME, IMPORT_MAX_TEMPLATE_NAME } from "./fit-limits";

export interface ImportUser {
  id: string;
  name: string;
  email: string;
  role: "ADMIN" | "MEMBER";
}

/** Opciones de importación. `t` y `onProgress` los pasa el trabajo en segundo plano (no hay petición de la que sacar el idioma). */
interface ImportOptions {
  isPrivate: boolean;
  t?: T;
  onProgress?: (p: ImportProgress) => void;
  /** Nombre del registro de la importación en curso (import-journal.ts): el id del trabajo en segundo plano. */
  journalName?: string;
  /**
   * Id de la reserva de disco del trabajo en segundo plano (`reserveDisk`, disk-space.ts). Al conocer el tamaño real de lo
   * que se va a escribir se sustituye por ese tamaño; sin él se usa una reserva propia. Se libera al terminar, también si falla.
   */
  diskReservation?: string;
  /** ¿Hay que dejarlo? (el trabajo en segundo plano ya no existe). Se mira mientras se espera turno en la cola de imágenes. */
  stopped?: () => Promise<boolean>;
}
export interface ImportProgress {
  phase: "validar" | "archivos" | "base de datos";
  done?: number;
  total?: number;
}

export interface ImportSummary {
  projectId: string;
  name: string;
  counts: {
    columns: number; kinds: number; labels: number; deliverables: number; tasks: number; archivedTasks: number; subtasks: number; comments: number;
    /** Comentarios de nota añadidos a las tarjetas cuyo responsable o autor no se pudo emparejar (no cuentan en `comments`; ausente en resúmenes antiguos). */
    notes?: number;
    taskAttachments: number; releases: number; releaseAttachments: number; documents: number; events: number;
    /** Documentos de la papelera de Documentación (ausente en resúmenes antiguos y en los de Trello y CSV). */
    trashedDocuments?: number;
  };
  /** Personas del archivo que no se pudieron emparejar con un usuario activo (por su email). */
  unmappedUsers: { name: string; email: string }[];
  mappedUsers: number;
  /** Usuarios de equipo añadidos como miembros por figurar en el archivo (no administradores). */
  addedMembers: number;
  /** Cosas que no se pudieron importar (ficheros demasiado grandes, imágenes dañadas…). */
  warnings: string[];
  /** Origen del archivo: ausente o «pizarro» = exportación de Pizarro; «trello» y «csv» = importación desde otro Kanban. */
  source?: "pizarro" | "trello" | "csv";
}

export const newId = () => `c${randomBytes(12).toString("hex")}`;
const CHUNK = 1000;
const MAX_FILE_BYTES = (FILE_MAX_MAX_MB + 4) * 1024 * 1024;
const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));
const date = (iso: string) => new Date(iso);
const dateOrNull = (iso: string | null) => (iso ? new Date(iso) : null);
/** Enlaces de Google admitidos (los mismos que al crearlos desde la tarea). */
const GOOGLE_URL_RE = /^https:\/\/(docs|drive)\.google\.com\//;
const MAX_FILE_NAME = 200;

/**
 * Nombre de un adjunto o de un fichero de release importado: el mismo saneado que al subirlo (cleanFileName: sin
 * separadores ni caracteres que no admite un nombre, sin controles, tampoco los de dirección del texto como U+202E) y
 * con MAX_FILE_NAME caracteres como mucho; nombre de reserva si queda vacío, «.» o «..».
 */
export function safeFileName(raw: string, fallback = "archivo"): string {
  return cleanFileName(raw, fallback, MAX_FILE_NAME);
}

/** Distancia mínima entre dos posiciones que el archivo trae iguales (conserva su orden relativo). */
const nextUp = (n: number) => n + Math.max(Math.abs(n) * 2 ** -40, 2 ** -30);

/** Cuánto espera como mucho cada imagen a que la cola de imágenes (uploads.ts) tenga hueco antes de dar la importación por fallida. */
const IMAGE_QUEUE_WAIT_MS = 10 * 60_000;

/**
 * Procesa una imagen del archivo esperando turno: si la cola de imágenes está llena (muchas subidas a la vez), una
 * importación en segundo plano no falla entera, sino que vuelve a intentarlo (cada vez más espaciado, hasta 5 s) durante
 * IMAGE_QUEUE_WAIT_MS como mucho. Mientras espera no ocupa sitio en la cola, así que las subidas de las personas siguen
 * entrando. Deja de esperar si el servidor se apaga o el trabajo ya no existe.
 */
async function imageWhenQueueFree<R>(run: () => Promise<R>, stopped?: () => Promise<boolean>): Promise<R> {
  const deadline = Date.now() + IMAGE_QUEUE_WAIT_MS;
  for (let pause = 100; ; pause = Math.min(pause * 2, 5000)) {
    try {
      return await run();
    } catch (err) {
      if (!(err instanceof AppError && err.message === IMAGE_QUEUE_FULL_MESSAGE) || Date.now() + pause > deadline) throw err;
      if (isShuttingDown()) throw new AppError(INTERRUPTED_MESSAGE, 503);
      if (await stopped?.()) throw err;
    }
    await new Promise((resolve) => setTimeout(resolve, pause));
  }
}

export async function insertChunks<T>(rows: T[], insert: (chunk: T[]) => Promise<unknown>): Promise<void> {
  for (let i = 0; i < rows.length; i += CHUNK) await insert(rows.slice(i, i + CHUNK));
}

/** Nombre libre entre los proyectos visibles para quien importa: el del archivo y, si ya existe, con «(importado)». */
export async function freeProjectName(user: ImportUser, wanted: string, suffix: string, client: Prisma.TransactionClient = db, ownId?: string): Promise<string> {
  const base = cutText(cleanName(wanted) || "Proyecto", 80);
  const taken = async (name: string) => (await client.project.count({ where: { name, ...(ownId ? { id: { not: ownId } } : {}), ...visibleProjectsWhere(user as never) } })) > 0;
  if (!(await taken(base))) return base;
  for (let n = 1; n < 100; n++) {
    const tail = ` ${suffix}${n > 1 ? ` ${n}` : ""}`;
    const name = `${cutText(base, 80 - tail.length).trimEnd()}${tail}`;
    if (!(await taken(name))) return name;
  }
  return `${cutText(base, 60)} ${randomBytes(3).toString("hex")}`;
}

/**
 * Último paso de la transacción que crea un proyecto importado: si otra importación a la vez ya se ha quedado con su nombre
 * (se eligió antes de empezar, y ninguna veía la otra), toma el siguiente libre. El bloqueo dura lo que queda de
 * transacción, que es nada: las importaciones no se esperan unas a otras.
 */
export async function settleProjectName(tx: Prisma.TransactionClient, user: ImportUser, project: { id: string; name: string }, wanted: string, suffix: string): Promise<string> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('pz:import-names'))::text`;
  const name = await freeProjectName(user, wanted, suffix, tx, project.id);
  if (name !== project.name) await tx.project.update({ where: { id: project.id }, data: { name } });
  return name;
}

/**
 * Crea un proyecto NUEVO a partir de un archivo de exportación ya guardado en disco. Solo administradores.
 * Primero se valida todo el archivo (formato, versión, sumas, esquema) y se escriben los ficheros; después, todas las filas
 * en una sola transacción. Si algo falla se borran los ficheros escritos y no queda nada en la base de datos.
 */
export async function importProjectFile(file: string, user: ImportUser, opts: ImportOptions): Promise<ImportSummary> {
  if (user.role !== "ADMIN") throw onlyAdminsImport();
  opts.onProgress?.({ phase: "validar" });
  const archive = await openProjectArchive(file, (done, total) => opts.onProgress?.({ phase: "validar", done, total }));
  try {
    return await runImport(archive, user, opts);
  } finally {
    await archive.zip.close();
  }
}

async function runImport({ zip, data: fileData, files, manifest }: ProjectArchive, user: ImportUser, opts: ImportOptions): Promise<ImportSummary> {
  const t = opts.t ?? (await getT());
  const warnings: string[] = [];
  // Con los topes de la aplicación (30 columnas, nombres de 40): lo que pasa de ahí se ajusta, con su aviso.
  const { data, report: fit } = fitImportLimits(fileData);
  if (fit.mergedColumns) {
    const { count, total, into } = fit.mergedColumns;
    warnings.push(count === 1
      ? t("El proyecto tenía {total} columnas y el máximo es {max}: la última se ha unido a «{name}», con sus tareas.", { total, max: IMPORT_MAX_COLUMNS, name: into })
      : t("El proyecto tenía {total} columnas y el máximo es {max}: las {n} últimas se han unido a «{name}», con sus tareas.", { total, max: IMPORT_MAX_COLUMNS, n: count, name: into }));
  }
  if (fit.cutKindNames) {
    warnings.push(fit.cutKindNames === 1
      ? t("1 nombre de tipo pasaba de {max} caracteres y se ha recortado.", { max: IMPORT_MAX_NAME })
      : t("{n} nombres de tipo pasaban de {max} caracteres y se han recortado.", { n: fit.cutKindNames, max: IMPORT_MAX_NAME }));
  }
  if (fit.cutLabelNames) {
    warnings.push(fit.cutLabelNames === 1
      ? t("1 nombre de etiqueta pasaba de {max} caracteres y se ha recortado.", { max: IMPORT_MAX_NAME })
      : t("{n} nombres de etiqueta pasaban de {max} caracteres y se han recortado.", { n: fit.cutLabelNames, max: IMPORT_MAX_NAME }));
  }
  if (fit.droppedTemplates) {
    warnings.push(fit.droppedTemplates === 1
      ? t("1 plantilla de cabecera o pie pasaba del máximo de {max} por tipo y no se ha importado.", { max: MAX_RELEASE_TEMPLATES_PER_KIND })
      : t("{n} plantillas de cabecera o pie pasaban del máximo de {max} por tipo y no se han importado.", { n: fit.droppedTemplates, max: MAX_RELEASE_TEMPLATES_PER_KIND }));
  }
  if (fit.cutTemplateNames) {
    warnings.push(fit.cutTemplateNames === 1
      ? t("1 nombre de plantilla pasaba de {max} caracteres y se ha recortado.", { max: IMPORT_MAX_TEMPLATE_NAME })
      : t("{n} nombres de plantilla pasaban de {max} caracteres y se han recortado.", { n: fit.cutTemplateNames, max: IMPORT_MAX_TEMPLATE_NAME }));
  }
  const zipTimeZone = manifest.timeZone;
  // Una columna «Programa del curso» admite como mucho PROGRAM_MAX_SESSIONS sesiones (como al crear o mover tareas).
  const overLimit = programColumnsOverLimit(data.columns, data.tasks)[0];
  if (overLimit) {
    throw new AppError(t("El archivo tiene {n} tareas en la columna «{name}» y una columna «Programa del curso» admite como mucho {max} sesiones. Archiva alguna o quítale ese rol antes de exportarlo.", { n: overLimit.sessions, name: overLimit.column.name, max: PROGRAM_MAX_SESSIONS }));
  }

  // --- Personas: por email contra usuarios activos. En un proyecto privado solo vale quien importa.
  // Sin email (lo exportó alguien que no es administrador y no era su propio email): no se empareja con nadie; sus tareas
  // quedan sin responsable y sus menciones como texto.
  const wantedEmails = [...new Set(data.users.map((u) => u.email.trim().toLowerCase()).filter(Boolean))];
  const found = wantedEmails.length
    ? await db.user.findMany({ where: { email: { in: wantedEmails } }, select: { id: true, email: true, role: true, active: true } })
    : [];
  const byEmail = new Map(found.map((u) => [u.email.toLowerCase(), u]));
  const userMap = new Map<string, { id: string; role: "ADMIN" | "MEMBER" } | null>();
  // La cuenta de cada persona aquí, aunque no se la empareje (desactivada, o ajena a un proyecto privado). Solo para el
  // historial, que guarda los nombres en texto: con su id, al borrar la cuenta se quitan también de aquí (eraseUser).
  const accounts = new Map<string, string>();
  for (const u of data.users) {
    const email = u.email.trim().toLowerCase();
    const match = email ? byEmail.get(email) : undefined;
    if (match) accounts.set(u.ref, match.id);
    userMap.set(u.ref, match?.active && (!opts.isPrivate || match.id === user.id) ? { id: match.id, role: match.role } : null);
  }
  const uid = (ref: string | null): string | null => (ref ? (userMap.get(ref)?.id ?? null) : null);
  const nameOf = new Map(data.users.map((u) => [u.ref, u.name]));
  const unmappedUsers = data.users.filter((u) => !userMap.get(u.ref)).map((u) => ({ name: u.name, email: u.email }));
  const memberIds = opts.isPrivate
    ? []
    : [...new Set([...userMap.values()].filter((m): m is { id: string; role: "ADMIN" | "MEMBER" } => !!m && m.role !== "ADMIN" && m.id !== user.id).map((m) => m.id))];
  // Ref de cada adjunto en el archivo → id del importado (se llena al importar los ficheros, antes de escribir los textos).
  const attachmentIds = new Map<string, string>();
  // Igual con los documentos de Documentación (`/api/documents/<ref>` en notas, descripciones y comentarios).
  const documentIds = new Map<string, string>();
  const projectId = newId();
  const taskIds = new Map(data.tasks.map((x) => [x.ref, newId()]));
  // Y con los enlaces a sus documentos y tareas («…/p/<proyecto>/docs?doc=<ref>», «…/p/<proyecto>?task=<ref>»).
  const withRefs = (s: string) => remapAppLinks(remapDocumentRefs(remapAttachmentRefs(s, attachmentIds), documentIds), { documents: documentIds, tasks: taskIds }, { to: { projectId, base: appUrl() } });
  /** Un texto corto con sus enlaces ya cambiados, salvo que así no quepa donde va. */
  const shortRefs = (s: string, max: number) => { const next = withRefs(s); return next.length <= max ? next : s; };
  const text = (s: string) => withRefs(mapMentions(s, (name, ref) => { const id = uid(ref); return id ? mentionToken(name, id) : `@${name}`; }));

  const fileMaxMb = clamp(data.project.fileMaxMb, FILE_MAX_MIN_MB, FILE_MAX_MAX_MB);
  const taskMaxMb = clamp(data.project.taskAttachMaxMb, Math.max(fileMaxMb, RELEASE_ZIP_MIN_MB), RELEASE_ZIP_MAX_MB);
  const zipMaxMb = clamp(data.project.releaseZipMaxMb, Math.max(fileMaxMb, RELEASE_ZIP_MIN_MB), RELEASE_ZIP_MAX_MB);
  const fileMaxBytes = effectiveFileMaxMb(fileMaxMb) * 1024 * 1024;

  // --- Cuota: el tamaño que cuenta es el REAL de cada entrada del ZIP (no el que declara el JSON), y cada referencia suma
  // su copia aunque varias apunten al mismo fichero. Comprobación previa aquí; la definitiva se repite dentro de la transacción.
  const realSize = (sha: string) => files.get(sha)!.size;
  const usageBase = await storageUsage("none");
  const trash = data.documentsTrash ?? [];
  const refShas = [
    ...data.tasks.flatMap((x) => x.attachments.map((a) => a.file)), ...data.releases.flatMap((r) => r.attachments.map((a) => a.file)),
    ...data.documents.map((d) => d.file), ...trash.map((d) => d.file),
  ];
  const importBytes = refShas.map(realSize).filter((n) => n <= fileMaxBytes).reduce((n, s) => n + s, 0);
  // Cuota propia del proyecto (si la traía): si sus propios archivos ya no caben en ella, se usa la general, con aviso.
  let storageQuotaMb = data.project.storageQuotaMb ?? null;
  if (storageQuotaMb !== null && importBytes > storageQuotaMb * 1024 * 1024) {
    warnings.push(t("La cuota de almacenamiento propia del proyecto ({mb} MB) es menor que sus archivos: se usa la cuota general.", { mb: storageQuotaMb }));
    storageQuotaMb = null;
  }
  const quotaLimits = await getQuotaLimits(null, db, storageQuotaMb);
  const preQuota = checkQuota(usageBase, importBytes, quotaLimits);
  if (preQuota) throw quotaError(t, preQuota);
  // Disco: con lo que de verdad se va a escribir (el tamaño descomprimido de cada copia), no con lo que medía el ZIP.
  const reservation = opts.diskReservation ?? `import:${projectId}`;
  await assertDiskRoom(uploadDir(), importBytes, undefined, undefined, reservation);
  reserveDisk(reservation, uploadDir(), importBytes);
  /** Bytes ya escritos en disco: se aborta en cuanto se pasa la cuota, antes de seguir llenando el disco. */
  let writtenBytes = 0;
  const assertRoom = (more: number) => {
    const q = checkQuota(usageBase, writtenBytes + more, quotaLimits);
    if (q) throw quotaError(t, q);
  };

  // --- Ficheros: se escriben antes (con los ids ya decididos) y, si algo falla, se borran. Cada uno se anota antes en el
  // registro de la importación: si el proceso muere antes de terminar, el arranque los borra (recoverImportJournals).
  const written = { attachments: [] as string[], releaseAttachments: [] as string[], documents: [] as string[] };
  let journal: Awaited<ReturnType<typeof openImportJournal>>;
  try {
    journal = await openImportJournal(projectId, opts.journalName);
  } catch (err) {
    releaseDisk(reservation);
    throw err;
  }
  const loadFile = async (sha: string): Promise<Buffer> => zip.readAll(files.get(sha)!, MAX_FILE_BYTES);
  const tooBig = (what: string, sha: string) => realSize(sha) > fileMaxBytes && (warnings.push(t("«{name}» supera el tamaño máximo de archivo del proyecto y no se ha importado.", { name: what })), true);

  type AttRow = Prisma.TaskAttachmentCreateManyInput;
  const attachmentRows: AttRow[] = [];
  // Progreso de la fase de ficheros: uno por cada referencia (adjuntos de tarjetas, de releases y documentos).
  const totalFiles = refShas.length;
  let doneFiles = 0;
  const fileStart = () => opts.onProgress?.({ phase: "archivos", done: doneFiles++, total: totalFiles });
  try {
    opts.onProgress?.({ phase: "archivos", done: 0, total: totalFiles });
    for (const task of data.tasks) {
      for (const a of task.attachments) {
        fileStart();
        if (tooBig(a.originalName, a.file)) continue;
        assertRoom(realSize(a.file));
        const id = newId();
        const buf = await loadFile(a.file);
        const name = safeFileName(a.originalName);
        if (a.isImage) {
          let image;
          try {
            image = await imageWhenQueueFree(() => processImportedImage(buf), opts.stopped);
          } catch (err) {
            if (err instanceof AppError && err.status === 503) throw err;
            warnings.push(t("«{name}» no es una imagen válida y no se ha importado.", { name }));
            continue;
          }
          await journal.record("a", id);
          await saveAttachmentFiles(id, image);
          written.attachments.push(id);
          writtenBytes += image.full.length;
          assertRoom(0);
          if (a.ref) attachmentIds.set(a.ref, id);
          attachmentRows.push({
            id, taskId: taskIds.get(task.ref)!, originalName: name, mimeType: "image/webp", isImage: true, width: image.width, height: image.height,
            size: image.full.length, createdById: uid(a.createdBy), createdAt: date(a.createdAt),
          });
        } else {
          await journal.record("a", id);
          await saveRawAttachmentFile(id, buf);
          written.attachments.push(id);
          writtenBytes += buf.length;
          assertRoom(0);
          if (a.ref) attachmentIds.set(a.ref, id);
          attachmentRows.push({
            id, taskId: taskIds.get(task.ref)!, originalName: name, mimeType: sanitizeMime(a.mimeType), isImage: false, width: null, height: null,
            size: buf.length, createdById: uid(a.createdBy), createdAt: date(a.createdAt),
          });
        }
      }
    }

    const releaseIds = new Map(data.releases.map((r) => [r.ref, newId()]));
    const releaseAttachmentRows: Prisma.ReleaseAttachmentCreateManyInput[] = [];
    for (const r of data.releases) {
      const usedNames = new Set<string>();
      for (const a of r.attachments) {
        fileStart();
        if (tooBig(a.fileName, a.file)) continue;
        assertRoom(realSize(a.file));
        const id = newId();
        let buf = await loadFile(a.file);
        if (a.isImage) {
          try {
            // Sin miniatura: la copia de histórico solo guarda la imagen completa.
            const input = buf;
            buf = (await imageWhenQueueFree(() => processImportedImage(input, { thumb: false }), opts.stopped)).full;
          } catch (err) {
            if (err instanceof AppError && err.status === 503) throw err;
            warnings.push(t("«{name}» no es una imagen válida y no se ha importado.", { name: a.fileName }));
            continue;
          }
        }
        await journal.record("r", id);
        await saveReleaseAttachmentFile(id, buf, a.isImage ? "webp" : "bin");
        written.releaseAttachments.push(id);
        writtenBytes += buf.length;
        assertRoom(0);
        // Nombre sin separadores de ruta y único dentro de la release (restricción de la base de datos).
        let fileName = safeFileName(a.fileName, "adjunto");
        for (let n = 2; usedNames.has(fileName); n++) {
          const tail = ` (${n})`;
          fileName = `${cutText(safeFileName(a.fileName, "adjunto"), MAX_FILE_NAME - tail.length)}${tail}`;
        }
        usedNames.add(fileName);
        // Copia de un adjunto que ya no estaba al exportar: un id nuevo, el mismo con el que queda citado en el texto.
        if (a.source && !attachmentIds.has(a.source)) attachmentIds.set(a.source, newId());
        releaseAttachmentRows.push({ id, sourceId: a.source ? attachmentIds.get(a.source) : null, releaseId: releaseIds.get(r.ref)!, fileName, size: buf.length, isImage: a.isImage, position: a.position, createdAt: date(a.createdAt) });
      }
    }

    const documentRows: Prisma.ProjectDocumentCreateManyInput[] = [];
    // Las notas, al final: su texto puede citar imágenes de la Documentación (`/api/documents/<ref>`), que así ya tienen id.
    const docs: (ProjectExportData["documents"][number] & { deletedAt?: string; deletedBy?: string | null })[] = [...data.documents, ...trash]
      .sort((a, b) => Number(!!a.note) - Number(!!b.note));
    for (const d of docs) {
      fileStart();
      if (tooBig(d.name, d.file)) continue;
      assertRoom(realSize(d.file));
      const id = newId();
      const buf = await loadFile(d.file);
      const name = sanitizeDocumentName(d.name);
      const common = {
        id, projectId, name, createdById: uid(d.createdBy), createdAt: date(d.createdAt), updatedAt: date(d.updatedAt),
        previousNames: (d.previousNames ?? []).map((n) => sanitizeDocumentName(n)),
        // En la papelera: conserva cuándo se borró (se purga a los mismos días que en el origen) y quién.
        ...(d.deletedAt ? { deletedAt: date(d.deletedAt), deletedById: uid(d.deletedBy ?? null) } : { pinnedAt: d.pinnedAt ? date(d.pinnedAt) : null }),
      };
      // Una nota vuelve a ser nota (texto en la fila, sin fichero) si es texto UTF-8 dentro del máximo; si no, entra como un .md subido.
      // El tope se mira ya con las refs cambiadas por los ids (más largos): si no, entraba una nota que luego no se podía guardar.
      const content = d.note && looksLikeText(buf) ? text(buf.toString("utf8")) : null;
      if (content !== null && content.length <= NOTE_MAX_CHARS) {
        const size = noteBytes(content);
        documentIds.set(d.ref, id);
        writtenBytes += size;
        assertRoom(0);
        documentRows.push({ ...common, mimeType: "text/markdown", size, kind: "MARKDOWN", noteContent: content, noteAutoName: d.noteAutoName === true });
        continue;
      }
      let kind = confirmDocumentKind(d.kind, buf);
      let stored: Buffer = buf;
      if (kind === "IMAGE") {
        try {
          // Sin miniatura: la Documentación solo guarda la imagen completa.
          stored = (await imageWhenQueueFree(() => processImportedImage(buf, { thumb: false }), opts.stopped)).full;
        } catch (err) {
          if (err instanceof AppError && err.status === 503) throw err;
          kind = "OTHER"; // no es una imagen que sharp entienda: queda como descarga
        }
      }
      await journal.record("d", id);
      await saveDocumentFile(id, stored);
      written.documents.push(id);
      documentIds.set(d.ref, id);
      writtenBytes += stored.length;
      assertRoom(0);
      documentRows.push({ ...common, mimeType: documentMime(kind, sanitizeMime(d.mimeType)), size: stored.length, kind });
    }

    // --- Base de datos: todo o nada.
    opts.onProgress?.({ phase: "base de datos" });
    // Nombres del archivo: sin controles bidi ni espacios raros; si no queda nada visible, «Sin nombre» (como Trello al importar).
    const nameOrDefault = (raw: string) => cleanName(raw) || t("Sin nombre");
    let projectName = await freeProjectName(user, data.project.name, t("(importado)"));
    const last = await db.project.findFirst({ orderBy: { position: "desc" }, select: { position: true } });
    const general = await db.taskKind.findMany({ where: { projectId: null }, select: { id: true, name: true } });
    const generalByName = new Map(general.map((k) => [k.name.toLowerCase(), k.id]));

    const columnIds = new Map(data.columns.map((c) => [c.ref, newId()]));
    // Tipos: los generales se emparejan por nombre; si no existen aquí, se crean como tipos propios del proyecto.
    const kindIds = new Map<string, string>();
    const ownKindByName = new Map<string, string>();
    // Nombre original (en el archivo) -> tipo propio creado, también si se ha renombrado por chocar con un tipo general.
    const ownKindByFileName = new Map<string, string>();
    const kindRows: Prisma.TaskKindCreateManyInput[] = [];
    const importedAt = Date.now() - 1_000_000;
    const kindIndex = new Map(data.kinds.map((k, i) => [k.ref, i]));
    for (const k of [...data.kinds].sort((a, b) => (a.scope === b.scope ? 0 : a.scope === "project" ? -1 : 1))) {
      let name = nameOrDefault(k.name);
      let lower = name.toLowerCase();
      const existing = k.scope === "general" ? generalByName.get(lower) : undefined;
      if (existing) { kindIds.set(k.ref, existing); continue; }
      const fileLower = lower;
      const dupe = ownKindByFileName.get(lower);
      if (dupe) { kindIds.set(k.ref, dupe); continue; }
      // Un tipo del proyecto no puede repetir el nombre de un tipo general de esta instalación: se le busca un nombre libre.
      if (generalByName.has(lower) || ownKindByName.has(lower)) {
        for (let n = 2; ; n++) {
          const tail = ` (${n})`;
          name = `${cutText(nameOrDefault(k.name), 80 - tail.length).trimEnd()}${tail}`;
          lower = name.toLowerCase();
          if (!generalByName.has(lower) && !ownKindByName.has(lower)) break;
        }
        if (generalByName.has(fileLower)) warnings.push(t("El tipo «{from}» ya existe como tipo general aquí y se ha importado como «{to}».", { from: k.name, to: name }));
      }
      const id = newId();
      kindIds.set(k.ref, id);
      ownKindByName.set(lower, id);
      ownKindByFileName.set(fileLower, id);
      kindRows.push({ id, projectId, name, color: k.color, position: k.position, titleTemplate: k.titleTemplate, descriptionTemplate: shortRefs(k.descriptionTemplate, MAX_TEMPLATE), subtaskTemplate: k.subtaskTemplate.map((s) => shortRefs(s, 300)),
        // Sin fecha en el archivo, orden creciente según el del archivo (desempata tipos con la misma posición).
        createdAt: k.createdAt ? date(k.createdAt) : new Date(importedAt + kindIndex.get(k.ref)!),
      });
    }
    // Dos etiquetas que quedan con el mismo nombre al limpiarlo (espacios, caracteres invisibles) o que solo cambian en
    // mayúsculas (ver labelKey) son una sola, la primera del archivo: las tareas de las dos la llevan.
    const labelIds = new Map<string, string>();
    const labelRows: { id: string; projectId: string; name: string; color: string }[] = [];
    const labelByName = new Map<string, string>();
    for (const l of data.labels) {
      const name = nameOrDefault(l.name);
      let id = labelByName.get(labelKey(name));
      if (!id) {
        id = newId();
        labelByName.set(labelKey(name), id);
        labelRows.push({ id, projectId, name, color: l.color });
      }
      labelIds.set(l.ref, id);
    }
    const deliverableIds = new Map(data.deliverables.map((d) => [d.ref, newId()]));
    const hiddenKindIds = [...new Set(data.hiddenGeneralKinds.map((n) => generalByName.get(n.toLowerCase())).filter((x): x is string => !!x))];

    const fields = normalizeTaskFields(data.project.taskFields);
    if (data.columns.some((c) => c.role === "BUDGET") && !fields.includes("cost")) fields.unshift("cost");
    const shareMode = data.project.googleShareMode && isDomainMode(data.project.googleShareMode) && (opts.isPrivate || !googleWorkspaceDomain()) ? null : data.project.googleShareMode;

    // Posiciones iguales dentro de una columna: se separan lo mínimo conservando el orden del archivo.
    const taskPos = new Map<string, number>();
    const byColumn = new Map<string, typeof data.tasks>();
    // Con push (no copiando la lista en cada tarea): con decenas de miles de archivadas en una columna, copiarla era cuadrático.
    for (const x of data.tasks) {
      const list = byColumn.get(x.columnRef);
      if (list) list.push(x);
      else byColumn.set(x.columnRef, [x]);
    }
    for (const list of byColumn.values()) {
      let last = -Infinity;
      for (const x of [...list].sort((a, b) => a.position - b.position)) {
        const pos = x.position > last ? x.position : nextUp(last);
        taskPos.set(x.ref, pos);
        last = pos;
      }
    }
    let cappedTitles = 0;
    const title = (raw: string) => {
      const mapped = cleanTitle(text(raw)) || t("Sin nombre");
      const c = clampTitle(mapped);
      if (!c.clipped) return mapped;
      cappedTitles++;
      return c.value;
    };
    // La regla de repetición, coherente como al crearla en la aplicación: una mensual sin día (o con uno no válido) toma el
    // de su fecha límite; si no, las apariciones caían el 28 de febrero y después siempre el 28 (el calendario preveía el 31).
    const today = todayIso(appTimeZone());
    const taskRows: Prisma.TaskCreateManyInput[] = data.tasks.map((x) => ({
      id: taskIds.get(x.ref)!,
      projectId,
      columnId: columnIds.get(x.columnRef)!,
      title: title(x.title),
      description: text(x.description),
      kindId: kindIds.get(x.kindRef)!,
      color: x.color,
      linkUrl: x.linkUrl && /^https?:\/\/\S+$/i.test(x.linkUrl) ? shortRefs(x.linkUrl, 2000) : null,
      position: taskPos.get(x.ref)!,
      assigneeId: uid(x.assignee),
      createdById: uid(x.createdBy),
      dueDate: x.dueDate ? isoToDate(x.dueDate) : null,
      startDate: x.startDate ? isoToDate(x.startDate) : null,
      deliverableId: x.deliverableRef ? deliverableIds.get(x.deliverableRef)! : null,
      archivedAt: dateOrNull(x.archivedAt),
      archivedFromColumnId: x.archivedFromColumnRef ? columnIds.get(x.archivedFromColumnRef)! : null,
      columnEnteredAt: date(x.columnEnteredAt),
      evergreen: x.evergreen,
      evergreenEvery: x.evergreenEvery,
      cost: x.cost,
      costPaid: x.costPaid,
      estimatedHours: x.estimatedHours,
      actualHours: x.actualHours,
      priority: x.priority,
      client: x.client,
      ...normalizeRecurrence(x.recurrence, x.recurrenceDay, x.dueDate, today),
      contentUpdatedAt: dateOrNull(x.contentUpdatedAt),
      contentUpdatedById: uid(x.contentUpdatedByRef ?? null),
      routineColumnId: x.routineColumnRef ? (columnIds.get(x.routineColumnRef) ?? null) : null,
      waitingNotifiedAt: dateOrNull(x.waitingNotifiedAt ?? null),
      createdAt: date(x.createdAt),
      updatedAt: date(x.updatedAt),
    }));

    if (cappedTitles) warnings.push(cappedTitles === 1 ? t("1 título era más largo de lo permitido y se ha recortado.") : t("{n} títulos eran más largos de lo permitido y se han recortado.", { n: cappedTitles }));
    const linkRows: Prisma.TaskLinkCreateManyInput[] = [];
    let badLinks = 0;
    for (const x of data.tasks) {
      for (const l of x.links) {
        if (!/^https?:\/\/\S+$/i.test(l.url) || !GOOGLE_URL_RE.test(l.url)) { badLinks++; continue; }
        linkRows.push({
          taskId: taskIds.get(x.ref)!, kind: l.kind, title: l.title, url: l.url, createdById: uid(l.createdBy), createdAt: date(l.createdAt),
          externalId: l.externalId ?? null, shareStatus: l.shareStatus ?? null, shareFailed: l.shareFailed ?? 0,
        });
      }
    }
    if (badLinks) warnings.push(badLinks === 1 ? t("1 enlace de Google no tenía una dirección válida de Google y no se ha importado.") : t("{n} enlaces de Google no tenían una dirección válida de Google y no se han importado.", { n: badLinks }));
    const tzFrom = zipTimeZone;
    if (data.reportSchedule && tzFrom && tzFrom !== appTimeZone()) {
      warnings.push(t("El informe semanal se programó en la zona horaria {from} y aquí se usa {to}: revisa el día y la hora.", { from: tzFrom, to: appTimeZone() }));
    }

    // El archivo no lleva el destinatario: pasa a ser quien importa, y se dice.
    if (data.reportSchedule?.enabled) {
      warnings.push(t("El informe semanal te llegará a ti: el archivo no guarda a quién iba. Si era para otra persona, cámbialo en Ajustes del proyecto → Informes."));
    }

    const commentRows: ImportedComment[] = [];
    const noteRows: Prisma.TaskCommentCreateManyInput[] = [];
    const now = new Date();
    for (const x of data.tasks) {
      const taskId = taskIds.get(x.ref)!;
      for (const c of x.comments) {
        const authorId = uid(c.author);
        commentRows.push({
          id: newId(), ref: `${x.ref}/${c.ref}`, parentRef: c.parentRef ? `${x.ref}/${c.parentRef}` : null, taskId, authorId,
          authorName: authorId ? null : (c.author ? (nameOf.get(c.author) ?? c.authorName) : c.authorName) ?? null,
          body: text(c.body), createdAt: date(c.createdAt), editedAt: dateOrNull(c.editedAt), deletedAt: dateOrNull(c.deletedAt),
        });
      }
      // Quien estaba asignado o creó la tarea y no existe aquí: queda constancia en una nota.
      const lost = [
        x.assignee && !uid(x.assignee) ? t("Asignada originalmente a {name}.", { name: nameOf.get(x.assignee) ?? "?" }) : null,
        x.createdBy && !uid(x.createdBy) ? t("Creada originalmente por {name}.", { name: nameOf.get(x.createdBy) ?? "?" }) : null,
      ].filter((s): s is string => !!s);
      if (lost.length) noteRows.push({ id: newId(), taskId, authorId: user.id, body: [t("Importada desde un archivo."), ...lost].join(" "), createdAt: now });
    }
    const { roots: rootComments, replies: replyComments, brokenCycles } = threadComments(commentRows);
    if (brokenCycles) {
      warnings.push(brokenCycles === 1
        ? t("1 respuesta se respondía a sí misma (directa o indirectamente) y se ha importado como comentario suelto.")
        : t("{n} respuestas se respondían a sí mismas (directa o indirectamente) y se han importado como comentarios sueltos.", { n: brokenCycles }));
    }

    const releaseRows: Prisma.ReleaseCreateManyInput[] = data.releases.map((r) => ({
      id: releaseIds.get(r.ref)!, projectId, number: r.number, title: r.title, content: withRefs(r.content), createdById: uid(r.createdBy), deployedAt: date(r.deployedAt),
    }));
    const releaseTaskRows: Prisma.ReleaseTaskCreateManyInput[] = data.releases.flatMap((r) =>
      r.tasks.map((x) => ({ releaseId: releaseIds.get(r.ref)!, taskId: x.taskRef ? taskIds.get(x.taskRef)! : null, title: x.title, kindName: x.kindName })),
    );

    await db.$transaction(
      async (tx) => {
        await tx.project.create({
          data: {
            id: projectId,
            name: projectName,
            description: withRefs(data.project.description),
            position: (last?.position ?? 0) + POSITION_STEP,
            isPrivate: opts.isPrivate,
            privateOwnerId: opts.isPrivate ? user.id : null,
            releaseZipMaxMb: zipMaxMb,
            taskAttachMaxMb: taskMaxMb,
            fileMaxMb,
            googleShareMode: shareMode,
            taskFields: fields,
            aiPlanCount: data.project.aiPlanCount ?? 0,
            storageQuotaMb,
            // Los programas importados con la Documentación siguen su numeración (el siguiente no repite un «_vN»).
            programVersion: data.project.programVersion ?? 0,
            templateKey: knownTemplateKey(data.project.templateKey),
          },
        });
        // Quien importa es miembro (como al crear uno); en uno de equipo, además, proyecto de trabajo suyo.
        if (!opts.isPrivate) await tx.adminProjectPick.create({ data: { projectId, userId: user.id } });
        await tx.projectMember.createMany({ data: [...new Set([user.id, ...memberIds])].map((userId) => ({ projectId, userId })) });
        if (data.reportSchedule) await tx.reportSchedule.create({ data: { projectId, recipient: user.email, createdById: user.id, ...data.reportSchedule } });
        if (data.releaseTemplates.length) await tx.projectReleaseTemplate.createMany({ data: data.releaseTemplates.map((r, i) => ({ kind: r.kind, name: r.name, content: r.content, position: r.position, projectId, createdAt: r.createdAt ? date(r.createdAt) : new Date(importedAt + i) })) });

        await tx.column.createMany({
          data: data.columns.map((c) => ({
            id: columnIds.get(c.ref)!, projectId, name: nameOrDefault(c.name), position: c.position, role: c.role, isDone: c.isDone, waitingDays: c.waitingDays, wipLimit: c.wipLimit ?? null, planCount: c.planCount ?? 0,
            // «Asignación a persona»: la persona solo si existe aquí (como el responsable de las tareas); el plazo, siempre.
            // Solo con rol NONE (es exclusivo con los demás roles).
            ...(c.role === "NONE" ? { assigneeId: uid(c.assignee ?? null), assignDueDays: c.assignDueDays ?? null } : {}),
          })),
        });
        for (const c of data.columns) {
          if (c.routineTargetRef) await tx.column.update({ where: { id: columnIds.get(c.ref)! }, data: { routineTargetColumnId: columnIds.get(c.routineTargetRef)! } });
        }
        // «Compartir fuera»: la columna vuelve marcada (rol NONE, sin «Asignación a persona»), sin enlace. El proyecto nuevo
        // nace con la función apagada: nada se publica hasta que un administrador la active y alguien pulse «Generar web».
        const shared = data.columns.filter((c) => c.shareOut && c.role === "NONE" && !c.assignee && c.assignDueDays == null);
        if (shared.length) {
          await tx.columnShare.createMany({ data: shared.map((c) => ({ projectId, columnId: columnIds.get(c.ref)!, expiryDays: isShareExpiry(c.shareOut!.expiryDays) ? c.shareOut!.expiryDays : DEFAULT_SHARE_EXPIRY_DAYS })) });
        }
        if (kindRows.length) await tx.taskKind.createMany({ data: kindRows });
        // Tipo por defecto de cada columna, por nombre (los propios importados antes que los generales); si no hay ninguno
        // con ese nombre, la columna se queda sin él. Después de crear los tipos (clave foránea).
        for (const c of data.columns) {
          const lower = c.defaultKindName?.toLowerCase();
          const defaultKindId = lower ? (ownKindByFileName.get(lower) ?? ownKindByName.get(lower) ?? generalByName.get(lower)) : undefined;
          if (defaultKindId) await tx.column.update({ where: { id: columnIds.get(c.ref)! }, data: { defaultKindId } });
        }
        if (hiddenKindIds.length) await tx.projectHiddenKind.createMany({ data: hiddenKindIds.map((kindId) => ({ projectId, kindId })) });
        if (labelRows.length) await tx.label.createMany({ data: labelRows });
        if (data.deliverables.length) {
          await tx.deliverable.createMany({
            data: data.deliverables.map((d) => ({
              id: deliverableIds.get(d.ref)!, projectId, name: nameOrDefault(d.name), description: withRefs(d.description), dueDate: d.dueDate ? isoToDate(d.dueDate) : null, position: d.position, createdAt: date(d.createdAt),
            })),
          });
        }

        await insertChunks(taskRows, (rows) => tx.task.createMany({ data: rows }));
        const chained = data.tasks.filter((x) => x.recurrenceFromRef);
        if (chained.length) {
          await tx.$executeRaw`UPDATE "Task" AS t SET "recurrenceFromId" = d.f FROM unnest(${chained.map((x) => taskIds.get(x.ref)!)}::text[], ${chained.map((x) => taskIds.get(x.recurrenceFromRef!)!)}::text[]) AS d(id, f) WHERE t."id" = d.id`;
        }
        const blocked = data.tasks.filter((x) => x.blockedByRef);
        if (blocked.length) {
          await tx.$executeRaw`UPDATE "Task" AS t SET "blockedById" = d.b FROM unnest(${blocked.map((x) => taskIds.get(x.ref)!)}::text[], ${blocked.map((x) => taskIds.get(x.blockedByRef!)!)}::text[]) AS d(id, b) WHERE t."id" = d.id`;
        }
        // Prisma pone la fecha de modificación al insertar aunque se indique: se restituye la del archivo.
        if (data.tasks.length) {
          await tx.$executeRaw`UPDATE "Task" AS t SET "updatedAt" = d.u::timestamp FROM unnest(${data.tasks.map((x) => taskIds.get(x.ref)!)}::text[], ${data.tasks.map((x) => date(x.updatedAt).toISOString())}::text[]) AS d(id, u) WHERE t."id" = d.id`;
        }
        await insertChunks(
          data.tasks.flatMap((x) => [...new Set(x.labelRefs.map((l) => labelIds.get(l)!))].map((labelId) => ({ taskId: taskIds.get(x.ref)!, labelId }))),
          (rows) => tx.taskLabel.createMany({ data: rows, skipDuplicates: true }),
        );
        await insertChunks(
          data.tasks.flatMap((x) => x.subtasks.map((s) => ({ taskId: taskIds.get(x.ref)!, title: shortRefs(s.title, 500), done: s.done, position: s.position }))),
          (rows) => tx.subtask.createMany({ data: rows }),
        );
        await insertChunks(
          data.tasks.flatMap((x) => {
            const seen = new Set<string>();
            return x.followers.flatMap((f) => {
              const userId = uid(f.user);
              if (!userId || seen.has(userId)) return [];
              seen.add(userId);
              return [{ taskId: taskIds.get(x.ref)!, userId, muted: f.muted, ...(f.createdAt ? { createdAt: date(f.createdAt) } : {}) }];
            });
          }),
          (rows) => tx.taskFollower.createMany({ data: rows }),
        );
        await insertChunks(
          linkRows,
          (rows) => tx.taskLink.createMany({ data: rows }),
        );

        // Comentarios: primero los raíz y luego las respuestas, colgadas de su raíz (como en la aplicación).
        await insertChunks(rootComments, (rows) => tx.taskComment.createMany({ data: rows }));
        await insertChunks(replyComments, (rows) => tx.taskComment.createMany({ data: rows }));
        await insertChunks(noteRows, (rows) => tx.taskComment.createMany({ data: rows }));
        await insertChunks(attachmentRows, (rows) => tx.taskAttachment.createMany({ data: rows }));

        await insertChunks(releaseRows, (rows) => tx.release.createMany({ data: rows }));
        // El número de release más alto ya usado (también el de releases borradas del histórico, cuyas tareas conservan
        // el código): la siguiente release no lo repite.
        const releaseFloor = releaseFloorFromImport(data.tasks.map((x) => x.title), data.releases.map((r) => r.number));
        if (releaseFloor) await retireReleaseNumber(tx, projectId, releaseFloor);
        await insertChunks(releaseTaskRows, (rows) => tx.releaseTask.createMany({ data: rows }));
        await insertChunks(releaseAttachmentRows, (rows) => tx.releaseAttachment.createMany({ data: rows }));
        await insertChunks(documentRows, (rows) => tx.projectDocument.createMany({ data: rows }));
        if (documentRows.length) {
          await tx.$executeRaw`UPDATE "ProjectDocument" AS t SET "updatedAt" = d.u::timestamp FROM unnest(${documentRows.map((r) => r.id!)}::text[], ${documentRows.map((r) => (r.updatedAt as Date).toISOString())}::text[]) AS d(id, u) WHERE t."id" = d.id`;
        }
        await insertChunks(
          data.events.map((e) => ({ taskId: taskIds.get(e.taskRef)!, projectId, userId: (e.user && accounts.get(e.user)) || null, userName: e.userName, code: e.code, label: withPerson(e.label, (ref) => accounts.get(ref) ?? null), createdAt: date(e.createdAt) })),
          (rows) => tx.taskEvent.createMany({ data: rows }),
        );

        // Mismo candado que las subidas, solo ahora: así una importación larga no las bloquea. Cuota definitiva con todo lo escrito.
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('pz:attachment-quota'))::text`;
        const quota = await quotaExceededFor(projectId, 0, tx);
        if (quota) throw quotaError(t, quota);
        projectName = await settleProjectName(tx, user, { id: projectId, name: projectName }, data.project.name, t("(importado)"));
      },
      { timeout: 10 * 60_000, maxWait: 60_000 },
    );

    return {
      projectId,
      name: projectName,
      counts: {
        columns: data.columns.length, kinds: kindRows.length, labels: labelRows.length, deliverables: data.deliverables.length,
        tasks: data.tasks.length, archivedTasks: data.tasks.filter((x) => x.archivedAt).length,
        subtasks: data.tasks.reduce((n, x) => n + x.subtasks.length, 0), comments: commentRows.length, notes: noteRows.length,
        taskAttachments: attachmentRows.length, releases: releaseRows.length, releaseAttachments: releaseAttachmentRows.length,
        documents: documentRows.filter((r) => !r.deletedAt).length, trashedDocuments: documentRows.filter((r) => r.deletedAt).length, events: data.events.length,
      },
      unmappedUsers,
      mappedUsers: data.users.length - unmappedUsers.length,
      addedMembers: memberIds.length,
      warnings,
    };
  } catch (err) {
    // Nada de lo escrito sobrevive a un fallo.
    await Promise.all([removeAttachmentFiles(written.attachments), removeReleaseAttachmentFiles(written.releaseAttachments), removeDocumentFiles(written.documents)]);
    throw err;
  } finally {
    releaseDisk(reservation); // lo escrito ya cuenta en el disco (o se ha borrado)
    await journal.close();
  }
}

type ImportedComment = Prisma.TaskCommentCreateManyInput & { parentRef: string | null; ref: string };

/**
 * Hilos de comentarios del archivo, como los guarda la aplicación: cada respuesta cuelga directamente de su comentario
 * raíz (una respuesta a una respuesta sube hasta la raíz). Una respuesta a un comentario que no está en el archivo queda
 * como comentario suelto, igual que la que cierra un ciclo (archivo manipulado): se descarta su referencia y cuenta en
 * `brokenCycles`. Lineal: cada comentario se recorre una vez (memo de raíces). Conserva el orden de cada grupo.
 */
export function threadComments(comments: ImportedComment[]): { roots: Prisma.TaskCommentCreateManyInput[]; replies: Prisma.TaskCommentCreateManyInput[]; brokenCycles: number } {
  const byRef = new Map(comments.map((c) => [c.ref, c]));
  /** Ref → ref de su raíz (la propia si es raíz). */
  const rootOf = new Map<string, string>();
  let brokenCycles = 0;
  for (const start of comments) {
    if (rootOf.has(start.ref)) continue;
    const path: string[] = [];
    const onPath = new Set<string>();
    let cur = start;
    let root: string;
    for (;;) {
      path.push(cur.ref);
      onPath.add(cur.ref);
      const parent = cur.parentRef ? byRef.get(cur.parentRef) : undefined;
      if (!parent) { root = cur.ref; break; }
      const known = rootOf.get(parent.ref);
      if (known) { root = known; break; }
      if (onPath.has(parent.ref)) {
        // Ciclo: el comentario que lo cierra pasa a ser raíz.
        brokenCycles++;
        root = cur.ref;
        break;
      }
      cur = parent;
    }
    for (const ref of path) rootOf.set(ref, root);
  }
  const roots: Prisma.TaskCommentCreateManyInput[] = [];
  const replies: Prisma.TaskCommentCreateManyInput[] = [];
  for (const { ref, parentRef: _parentRef, ...row } of comments) {
    const root = rootOf.get(ref)!;
    if (root === ref) roots.push({ ...row, parentId: null });
    else replies.push({ ...row, parentId: byRef.get(root)!.id! });
  }
  return { roots, replies, brokenCycles };
}

/** La importación solo la hace un administrador; el proyecto aún no existe, así que no hay enlace a sus ajustes. */
function quotaError(t: Awaited<ReturnType<typeof getT>>, q: QuotaExceeded): AppError {
  return quotaErrorFor(t, q, { projectId: null, isAdmin: true });
}
