import { createHash } from "node:crypto";
import { MAX_ACTIVE_TASKS_PER_PROJECT, MAX_DELIVERABLES_PER_PROJECT, MAX_LABELS_PER_PROJECT, isUniqueColumnRole } from "../constants";
import { DOCUMENTS_MAX_PER_PROJECT } from "../document-kind";
import { AppError } from "../errors";
import { ArchiveError, zipDetail } from "./errors";
import { ZipFile, ZipReadError, type ZipEntryInfo } from "../zip-read";
import { LIMITS, manifestSchema, projectDataSchema, EXPORT_FORMAT, type ExportManifest, type ProjectExportData } from "./types";
import { assertSupportedVersion, upgrade } from "./upgrade";

const MAX_MANIFEST_BYTES = 8 * 1024 * 1024;
const MAX_PROJECT_JSON_BYTES = 64 * 1024 * 1024;
const FILE_ENTRY = /^files\/([0-9a-f]{64})$/;
/**
 * Cuánto puede inflarse un fichero de files/ respecto a lo que ocupa comprimido. Pizarro los guarda sin comprimir, pero
 * un ZIP vuelto a comprimir con otra herramienta (Finder, 7-Zip) deja un .log, .csv o .bmp en ×10–×50: con ×100 esos se
 * aceptan y una bomba (×1000 hasta 8 GB) no. Lo demás lo frenan el tope global del lector y la reserva de disco real.
 */
const FILE_MAX_RATIO = 100;

export interface ProjectArchive {
  zip: ZipFile;
  manifest: ExportManifest;
  data: ProjectExportData;
  /** Entradas de files/<sha> por huella. */
  files: Map<string, ZipEntryInfo>;
}

/** Hash SHA-256 de una entrada leyéndola por trozos (también comprueba su CRC-32 y su tamaño). */
async function sha256Of(zip: ZipFile, entry: ZipEntryInfo): Promise<string> {
  const h = createHash("sha256");
  for await (const chunk of zip.read(entry)) h.update(chunk);
  return h.digest("hex");
}

function parseJson(buf: Buffer, what: string): unknown {
  try {
    const text = buf.toString("utf8");
    // PostgreSQL no guarda el carácter NUL: se quita, como al importar un CSV (la importación fallaba al final sin decir por qué).
    return text.includes("\\u0000") ? JSON.parse(text, (_k, v: unknown) => (typeof v === "string" ? v.replaceAll("\0", "") : v)) : JSON.parse(text);
  } catch {
    throw new ArchiveError("El archivo contiene un JSON no válido.", what);
  }
}

/** Primer fallo del esquema como «ruta: mensaje», para poder localizar el problema. */
function schemaError(what: string, issues: { path: PropertyKey[]; message: string }[]): ArchiveError {
  const first = issues[0];
  const path = first?.path.map(String).join(".") ?? "";
  return new ArchiveError("El archivo no es válido.", !first ? { k: "{what} no es válido: forma incorrecta", p: { what } } : path ? { k: "{what} no es válido: {path}: {message}", p: { what, path, message: first.message } } : { k: "{what} no es válido: raíz: {message}", p: { what, message: first.message } });
}

/**
 * Abre y valida un archivo de exportación sin escribir nada: ZIP seguro (nombres, tamaños, número de entradas),
 * formato y versión, sumas SHA-256 de todos los ficheros, forma de project.json y coherencia de sus referencias.
 * Quien llama debe cerrar `zip` (archive.zip.close()).
 */
export async function openProjectArchive(file: string, onProgress?: (done: number, total: number) => void): Promise<ProjectArchive> {
  let zip: ZipFile;
  try {
    zip = await ZipFile.open(file);
  } catch (err) {
    if (err instanceof ZipReadError) throw new ArchiveError("El archivo no es un ZIP válido.", zipDetail(err.message));
    throw new AppError("No se pudo leer el archivo.");
  }
  try {
    return await validateArchive(zip, onProgress);
  } catch (err) {
    await zip.close();
    if (err instanceof ZipReadError) throw new ArchiveError("El archivo está dañado.", zipDetail(err.message));
    throw err;
  }
}

/** Formato, versión y forma del manifiesto: lo barato de comprobar (no lee los ficheros). Exige también que exista project.json. */
async function readManifest(zip: ZipFile): Promise<ExportManifest> {
  const manifestEntry = zip.find("manifest.json");
  const projectEntry = zip.find("project.json");
  if (!manifestEntry || !projectEntry) throw new AppError("No es un archivo de proyecto de Pizarro (falta manifest.json o project.json).");

  if (projectEntry.size > MAX_PROJECT_JSON_BYTES) throw new AppError("El contenido del proyecto (project.json) supera el máximo de 64 MB. Prueba con «Solo el tablero».");

  // Formato y versión antes que nada: así un archivo de otra aplicación o de una versión futura da un mensaje claro.
  const rawManifest = parseJson(await zip.readAll(manifestEntry, MAX_MANIFEST_BYTES), "manifest.json");
  if (!rawManifest || typeof rawManifest !== "object" || (rawManifest as { format?: unknown }).format !== EXPORT_FORMAT) {
    throw new AppError("No es un archivo de proyecto de Pizarro.");
  }
  // La versión se mira antes que la forma del manifiesto: una versión futura puede haberla cambiado.
  assertSupportedVersion({ formatVersion: Number((rawManifest as { formatVersion?: unknown }).formatVersion) });
  const parsedManifest = manifestSchema.safeParse(rawManifest);
  if (!parsedManifest.success) throw schemaError("manifest.json", parsedManifest.error.issues);
  return parsedManifest.data;
}

/**
 * Comprobación barata de un archivo recién subido, antes de ponerlo en cola: directorio del ZIP, nombres de las entradas,
 * formato y versión del manifiesto. No lee los ficheros ni comprueba sus sumas (eso lo hace el trabajo en segundo plano).
 */
export async function peekProjectArchive(file: string): Promise<ExportManifest> {
  let zip: ZipFile;
  try {
    zip = await ZipFile.open(file);
  } catch (err) {
    if (err instanceof ZipReadError) throw new ArchiveError("El archivo no es un ZIP válido.", zipDetail(err.message));
    throw new AppError("No se pudo leer el archivo.");
  }
  try {
    for (const e of zip.entries) {
      if (e.name !== "manifest.json" && e.name !== "project.json" && !FILE_ENTRY.test(e.name)) throw new ArchiveError("El archivo contiene una entrada inesperada.", e.name.slice(0, 60));
    }
    return await readManifest(zip);
  } catch (err) {
    if (err instanceof ZipReadError) throw new ArchiveError("El archivo está dañado.", zipDetail(err.message));
    throw err;
  } finally {
    await zip.close();
  }
}

async function validateArchive(zip: ZipFile, onProgress?: (done: number, total: number) => void): Promise<ProjectArchive> {
  const files = new Map<string, ZipEntryInfo>();
  for (const e of zip.entries) {
    if (e.name === "manifest.json" || e.name === "project.json") continue;
    const m = FILE_ENTRY.exec(e.name);
    if (!m) throw new ArchiveError("El archivo contiene una entrada inesperada.", e.name.slice(0, 60));
    if (e.method !== 0 && e.size > e.compressedSize * FILE_MAX_RATIO + 1024) throw new ArchiveError("Un fichero del archivo está comprimido de forma sospechosa.", e.name.slice(0, 20));
    files.set(m[1]!, e);
  }
  if (files.size > LIMITS.files) throw new AppError("El archivo tiene demasiados ficheros.");
  let manifest = await readManifest(zip);
  const projectEntry = zip.find("project.json")!;

  // Todas las sumas, en los dos sentidos: nada sin declarar y nada declarado que falte.
  const declared = Object.keys(manifest.checksums);
  const present = zip.entries.map((e) => e.name).filter((n) => n !== "manifest.json");
  if (declared.length !== present.length || !present.every((n) => n in manifest.checksums)) {
    throw new AppError("Las sumas de control del archivo no coinciden con su contenido.");
  }
  for (const [i, name] of present.entries()) {
    onProgress?.(i, present.length);
    const entry = zip.find(name)!;
    const expected = manifest.checksums[name]!;
    const m = FILE_ENTRY.exec(name);
    if (m && m[1] !== expected) throw new ArchiveError("Una suma de control no coincide con el nombre del fichero.", name.slice(0, 80));
    if ((await sha256Of(zip, entry)) !== expected) throw new ArchiveError("Un fichero del archivo está dañado o ha sido modificado (suma SHA-256 distinta).", name === "project.json" ? name : name.slice(0, 20));
  }

  const rawData = parseJson(await zip.readAll(projectEntry, MAX_PROJECT_JSON_BYTES), "project.json");
  const upgraded = upgrade(manifest, rawData);
  manifest = upgraded.manifest;
  const parsed = projectDataSchema.safeParse(upgraded.data);
  if (!parsed.success) throw schemaError("project.json", parsed.error.issues);
  const data = parsed.data;
  validateRefs(data, new Set(files.keys()));
  return { zip, manifest, data, files };
}

/** Repetidos (distingue mayúsculas: las restricciones únicas de la base de datos también). */
const dup = (what: string, values: string[]) => {
  const seen = new Set<string>();
  for (const v of values) {
    if (seen.has(v)) throw new ArchiveError("El archivo tiene datos repetidos.", { k: `project.json repite ${what}: {value}`, p: { value: v.slice(0, 60) } });
    seen.add(v);
  }
  return seen;
};

/** Coherencia de las referencias internas y de los límites que tiene un proyecto normal. */
function validateRefs(data: ProjectExportData, fileShas: Set<string>): void {
  const columns = dup("una columna", data.columns.map((c) => c.ref));
  const kinds = dup("un tipo", data.kinds.map((k) => k.ref));
  const labels = dup("una etiqueta", data.labels.map((l) => l.ref));
  dup("el nombre de una etiqueta", data.labels.map((l) => l.name));
  const deliverables = dup("un entregable", data.deliverables.map((d) => d.ref));
  const tasks = dup("una tarea", data.tasks.map((t) => t.ref));
  dup("una persona", data.users.map((u) => u.ref));
  dup("una release", data.releases.map((r) => r.ref));
  dup("el número de una release", data.releases.map((r) => String(r.number)));
  dup("un documento", [...data.documents, ...(data.documentsTrash ?? [])].map((d) => d.ref));
  for (const role of data.columns.map((c) => c.role).filter(isUniqueColumnRole)) {
    if (data.columns.filter((c) => c.role === role).length > 1) throw new ArchiveError("El archivo tiene varias columnas con un rol único.", `project.json: ${role}`);
  }
  if (data.labels.length > MAX_LABELS_PER_PROJECT) throw new AppError("El proyecto tiene más etiquetas de las permitidas.");
  if (data.deliverables.length > MAX_DELIVERABLES_PER_PROJECT) throw new AppError("El proyecto tiene más entregables de los permitidos.");
  if (data.documents.length > DOCUMENTS_MAX_PER_PROJECT) throw new AppError("El proyecto tiene más documentos de los permitidos.");
  if (data.tasks.filter((t) => !t.archivedAt).length > MAX_ACTIVE_TASKS_PER_PROJECT) throw new AppError("El proyecto tiene más tareas activas de las permitidas.");
  const need = (set: Set<string>, value: string | null, what: string) => {
    if (value !== null && !set.has(value)) throw new ArchiveError("El archivo hace referencia a algo que no existe.", { k: `project.json hace referencia a ${what} que no existe` });
  };
  for (const c of data.columns) need(columns, c.routineTargetRef, "una columna");
  for (const t of data.tasks) {
    need(columns, t.columnRef, "una columna");
    need(kinds, t.kindRef, "un tipo");
    need(deliverables, t.deliverableRef, "un entregable");
    need(columns, t.archivedFromColumnRef, "una columna");
    need(tasks, t.recurrenceFromRef, "una tarea");
    need(tasks, t.blockedByRef ?? null, "una tarea");
    for (const l of t.labelRefs) need(labels, l, "una etiqueta");
    const comments = dup("un comentario", t.comments.map((c) => c.ref));
    for (const c of t.comments) need(comments, c.parentRef, "un comentario");
    for (const a of t.attachments) need(fileShas, a.file, "un fichero");
  }
  // Bloqueos: ninguna tarea bloqueada por sí misma ni en círculo.
  assertNoBlockCycles(new Map(data.tasks.filter((t) => t.blockedByRef).map((t) => [t.ref, t.blockedByRef!])));
  const fromRefs = data.tasks.map((t) => t.recurrenceFromRef).filter((r): r is string => !!r);
  dup("la tarea de la que sale una repetición", fromRefs);
  for (const r of data.releases) {
    dup("un adjunto de la release", r.attachments.map((a) => a.fileName));
    for (const x of r.tasks) need(tasks, x.taskRef, "una tarea");
    for (const a of r.attachments) need(fileShas, a.file, "un fichero");
  }
  for (const d of [...data.documents, ...(data.documentsTrash ?? [])]) need(fileShas, d.file, "un fichero");
  for (const e of data.events) need(tasks, e.taskRef, "una tarea");
}

/**
 * Falla si los bloqueos (tarea → la que la bloquea) forman un círculo, también una tarea bloqueada por sí misma.
 * Recorrido lineal con estados (visitando / hecho) y sin recursión: cada tarea se visita una sola vez.
 */
export function assertNoBlockCycles(blockedBy: Map<string, string>): void {
  const state = new Map<string, 1 | 2>(); // 1 = en el camino actual, 2 = ya comprobada
  for (const start of blockedBy.keys()) {
    if (state.has(start)) continue;
    const path: string[] = [];
    let cur: string | undefined = start;
    while (cur !== undefined) {
      const st = state.get(cur);
      if (st === 1) throw new ArchiveError("El archivo tiene tareas bloqueadas en círculo.", `project.json: ${cur}`);
      if (st === 2) break;
      state.set(cur, 1);
      path.push(cur);
      cur = blockedBy.get(cur);
    }
    for (const id of path) state.set(id, 2);
  }
}
