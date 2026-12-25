// Formato de exportación/importación de un proyecto («.pizarro.zip»). Sin dependencias de servidor.
//
// Contenido del ZIP:
//   manifest.json      → ExportManifest (formato, versión, opciones, recuentos y SHA-256 de cada fichero)
//   project.json       → ProjectExportData (todo el proyecto, con ids locales de exportación: «c1», «t12»…)
//   files/<sha256>     → un fichero binario por contenido distinto (solo con la opción «Con adjuntos»)
//
// Las referencias («ref») son ids propios del archivo, asignados en orden: nunca son ids de la base de datos.
// Las personas se guardan como {nombre, email}; al importar se emparejan por email con usuarios activos. El email de las
// demás personas solo va si exporta un administrador; si no, va vacío y esa persona no se empareja (queda como texto).
import { z } from "zod";
import { HEX_COLOR_RE, INPUT_COLUMN_ROLES, liveColumnRole, MAX_DESCRIPTION, MAX_RELEASE_CONTENT, MAX_TEMPLATE, MAX_TITLE_UNITS, TEMPLATE_KINDS } from "../constants";
import { GOOGLE_FILE_KINDS } from "../google-files";
import { GOOGLE_SHARE_MODES } from "../google-share";
import { QUOTA_MAX_MB, QUOTA_MIN_MB } from "../quota";
import { TASK_FIELDS, TASK_PRIORITIES } from "../task-fields";

export const EXPORT_FORMAT = "pizarro-project";
/** Versión del formato que escribe esta aplicación. Subirla exige añadir su paso en `upgrade` (upgrade.ts). */
export const EXPORT_FORMAT_VERSION = 1;
export const EXPORT_EXTENSION = ".pizarro.zip";

export const EXPORT_SCOPES = ["board", "all"] as const;
type ExportScope = (typeof EXPORT_SCOPES)[number];

export interface ExportOptions {
  attachments: boolean;
  scope: ExportScope;
}

// Límites de forma (el importador no se fía del archivo).
export const LIMITS = {
  tasks: 200_000,
  perTask: 2000,
  releases: 20_000,
  events: 2_000_000,
  files: 50_000, // lo cita el aviso de exportar (export.ts, addFile)
  users: 5_000,
} as const;

const ref = z.string().min(1).max(40);
/**
 * Años que PostgreSQL guarda y que se escriben con cuatro cifras: el año 0000 (o una fecha del año 1 que con su
 * desfase cae en el 0) lo rechazaba la base de datos al final, con un error genérico y después de copiar los ficheros.
 * Sin acotar más: la exportación valida con este mismo esquema y no debe fallar por una fecha antigua ya guardada.
 */
const storableYear = (d: Date) => !Number.isNaN(d.getTime()) && d.getUTCFullYear() >= 1 && d.getUTCFullYear() <= 9999;
const iso = z.string().datetime({ offset: true }).refine((s) => storableYear(new Date(s)), "fecha fuera de rango");
/** Día real del calendario (no «2026-02-31» ni «0000-01-01»). */
const day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((s) => {
    const d = new Date(`${s}T00:00:00Z`);
    return storableYear(d) && d.toISOString().slice(0, 10) === s;
  }, "día no válido");
/** Entero que cabe en una columna Int de PostgreSQL. */
const INT_MAX = 2147483647;
const int = () => z.number().int().max(INT_MAX);
const text = (max: number) => z.string().max(max);
const decimal = z.string().regex(/^\d{1,10}(\.\d{1,2})?$/);
const sha = z.string().regex(/^[0-9a-f]{64}$/);
const hex = z.string().regex(HEX_COLOR_RE);

const person = ref.nullable();

const userSchema = z.object({ ref, name: text(200), email: text(200) });

const columnSchema = z.object({
  ref,
  name: text(80),
  position: z.number().finite(),
  // Uno retirado (Agenda, Entrega al cliente) pasa a «Sin rol» al leerlo.
  role: z.enum(INPUT_COLUMN_ROLES).transform(liveColumnRole),
  isDone: z.boolean(),
  waitingDays: z.number().int().min(1).max(365).nullable(),
  /** Columna a la que va la siguiente aparición de una tarea recurrente (solo rol ROUTINES). */
  routineTargetRef: ref.nullable(),
  /** Límite orientativo de tarjetas (1-999). Opcional: los archivos anteriores no lo traen. */
  wipLimit: z.number().int().min(1).max(999).nullable().optional(),
  /** Planes de trabajo guardados desde la columna (ritmo de sus tareas fijas; rol AI_PLAN). Opcional: los archivos anteriores no lo traen. */
  planCount: z.number().int().min(0).max(1_000_000).optional(),
  /** «Asignación a persona»: su persona (ref de `users`) y el plazo en días. Opcionales: los archivos anteriores no los traen. */
  assignee: person.optional(),
  assignDueDays: z.number().int().min(1).max(365).nullable().optional(),
  /** Tipo por defecto de «Nueva tarea» en la columna, por nombre. Opcional: los archivos anteriores no lo traen. */
  defaultKindName: text(80).nullable().optional(),
  /** «Compartir fuera»: la marca y los días de caducidad (nunca el enlace). Opcional: los archivos anteriores no la traen. */
  shareOut: z.object({ expiryDays: z.number().int().min(1).max(365) }).optional(),
});

const kindSchema = z.object({
  ref,
  name: text(80),
  color: hex,
  position: z.number().finite(),
  titleTemplate: text(MAX_TEMPLATE),
  descriptionTemplate: text(MAX_TEMPLATE),
  subtaskTemplate: z.array(text(300)).max(50),
  /** Para conservar el orden entre tipos con la misma posición (opcional: archivos de 1.36 no lo traen). */
  createdAt: iso.optional(),
  /** project = tipo propio del proyecto; general = tipo general usado por sus tareas (al importar se empareja por nombre). */
  scope: z.enum(["project", "general"]),
});

const labelSchema = z.object({ ref, name: text(80), color: hex });

const deliverableSchema = z.object({ ref, name: text(200), description: text(MAX_DESCRIPTION), dueDate: day.nullable(), position: z.number().finite(), createdAt: iso });

const attachmentSchema = z.object({
  originalName: text(300),
  mimeType: text(200),
  isImage: z.boolean(),
  width: int().nullable(),
  height: int().nullable(),
  size: int().min(0),
  createdBy: person,
  createdAt: iso,
  /** SHA-256 del fichero en files/<sha>. */
  file: sha,
  /**
   * Referencia del adjunto en el archivo: las imágenes de las descripciones y los comentarios van como
   * `/api/attachments/<ref>` y al importar se apuntan al adjunto importado. Opcional: los archivos anteriores no la traen
   * (sus enlaces quedan como estaban).
   */
  ref: z.string().regex(/^[A-Za-z0-9_-]{1,40}$/).optional(),
});

const commentSchema = z.object({
  ref,
  author: person,
  /** Nombre original si la persona ya no existía al exportar. */
  authorName: text(200).nullable(),
  /** Con las menciones como @[Nombre](user:<ref de persona>). */
  body: text(100_000),
  createdAt: iso,
  editedAt: iso.nullable(),
  parentRef: ref.nullable(),
  deletedAt: iso.nullable(),
});

/**
 * Título de tarea tal como se guarda: hasta MAX_TITLE_UNITS unidades de texto visible (con emojis compuestos, 76
 * familias 👨‍👩‍👧‍👦 son 836) más el marcado de las menciones. Con el tope antiguo de 500, un proyecto con un título así no se
 * podía exportar (el exportador valida lo que escribe). El importador lo recorta al máximo de la aplicación.
 */
const taskTitle = text(MAX_TITLE_UNITS * 4);

const taskSchema = z.object({
  ref,
  title: taskTitle,
  description: text(MAX_DESCRIPTION * 2),
  columnRef: ref,
  kindRef: ref,
  color: hex.nullable(),
  linkUrl: text(2000).nullable(),
  position: z.number().finite(),
  assignee: person,
  createdBy: person,
  dueDate: day.nullable(),
  startDate: day.nullable(),
  deliverableRef: ref.nullable(),
  archivedAt: iso.nullable(),
  archivedFromColumnRef: ref.nullable(),
  columnEnteredAt: iso,
  evergreen: z.boolean(),
  evergreenEvery: z.number().int().min(1).max(1000),
  cost: decimal.nullable(),
  costPaid: z.boolean(),
  estimatedHours: decimal.nullable(),
  actualHours: decimal.nullable(),
  priority: z.enum(TASK_PRIORITIES).nullable(),
  client: text(200).nullable(),
  recurrence: z.enum(["NONE", "DAILY", "WEEKLY", "MONTHLY"]),
  recurrenceDay: z.number().int().min(1).max(31).nullable(),
  /** Tarea de la que salió esta aparición (solo si también está en el archivo). */
  recurrenceFromRef: ref.nullable(),
  /** Tarea del proyecto que bloquea a esta (solo si también está en el archivo). Opcional: los archivos anteriores no lo traen. */
  blockedByRef: ref.nullable().optional(),
  /** Última columna ROUTINES en la que estuvo (de ahí sale su siguiente aparición). */
  routineColumnRef: ref.nullable().optional(),
  /** Cuándo se avisó de la espera en una columna WAITING (evita avisos repetidos tras importar). */
  waitingNotifiedAt: iso.nullable().optional(),
  contentUpdatedByRef: person.optional(),
  contentUpdatedAt: iso.nullable(),
  createdAt: iso,
  updatedAt: iso,
  labelRefs: z.array(ref).max(200),
  subtasks: z.array(z.object({ title: text(500), done: z.boolean(), position: z.number().finite() })).max(LIMITS.perTask),
  followers: z.array(z.object({ user: ref, muted: z.boolean(), createdAt: iso.optional() })).max(LIMITS.users),
  comments: z.array(commentSchema).max(LIMITS.perTask * 5),
  attachments: z.array(attachmentSchema).max(LIMITS.perTask),
  links: z.array(z.object({
    kind: z.enum(GOOGLE_FILE_KINDS), title: text(300), url: text(2000), createdBy: person, createdAt: iso,
    /** Id del archivo en Google Drive y resultado de compartirlo al crearlo. Opcionales: los archivos anteriores no los traen. */
    externalId: text(200).nullable().optional(),
    shareStatus: z.enum(["SHARED", "PARTIAL", "NOT_SHARED"]).nullable().optional(),
    shareFailed: z.number().int().min(0).max(LIMITS.users).optional(),
  })).max(LIMITS.perTask),
});

const releaseSchema = z.object({
  ref,
  number: int().min(1).max(1_000_000),
  title: text(300),
  content: text(MAX_RELEASE_CONTENT * 2),
  createdBy: person,
  deployedAt: iso,
  tasks: z.array(z.object({ taskRef: ref.nullable(), title: taskTitle, kindName: text(80) })).max(LIMITS.tasks),
  attachments: z.array(z.object({ fileName: text(300), size: int().min(0), isImage: z.boolean(), position: int().min(0), createdAt: iso, file: sha, source: ref.optional() })).max(LIMITS.perTask * 10),
});

const documentSchema = z.object({
  ref,
  name: text(300),
  mimeType: text(200),
  size: int().min(0),
  kind: z.enum(["TEXT", "MARKDOWN", "PDF", "IMAGE", "HTML", "OTHER"]),
  createdBy: person,
  createdAt: iso,
  updatedAt: iso,
  file: sha,
  /**
   * Nota escrita en la app (v1.76): el fichero es su texto Markdown, con las menciones y las imágenes con refs (las de la
   * Documentación, `/api/documents/<ref del documento>`). Al importar vuelve a ser una nota. Opcional: los archivos
   * anteriores no la traen, y una versión anterior la ignora (la importa como un Markdown subido).
   */
  note: z.boolean().optional(),
  /** Fijado arriba en la lista de Documentación (v1.76). Opcional, como `note`. */
  pinnedAt: iso.optional(),
  /** Nota que aún toma el nombre de su primera línea («Nueva nota»). Opcional, como `note`. */
  noteAutoName: z.boolean().optional(),
  /** Nombres que tuvo antes de renombrarlo (sus enlaces siguen valiendo). Opcional, como `note`. */
  previousNames: z.array(text(300)).max(100).optional(),
});

/** Documento en la papelera de Documentación: cuándo y quién lo borró (se purga a los DOCUMENT_TRASH_DAYS días de borrarlo). */
const trashedDocumentSchema = documentSchema.extend({ deletedAt: iso, deletedBy: person });
/** Como mucho tantos documentos de la papelera (los borrados más recientes). */
export const TRASH_EXPORT_MAX = 1000;

const eventSchema = z.object({
  taskRef: ref,
  user: person,
  userName: text(200),
  code: text(60),
  label: text(400),
  createdAt: iso,
});

export const projectDataSchema = z.object({
  users: z.array(userSchema).max(LIMITS.users),
  project: z.object({
    name: text(200),
    description: text(2000),
    /** Solo el tipo de visibilidad: los miembros no se exportan. */
    visibility: z.enum(["TEAM", "PRIVATE"]),
    /** Planes para IA guardados: el siguiente sigue la numeración (_vN). Opcional: los archivos anteriores no lo llevan. */
    aiPlanCount: z.number().int().min(0).max(1_000_000).optional(),
    taskFields: z.array(z.enum(TASK_FIELDS)).max(TASK_FIELDS.length),
    releaseZipMaxMb: z.number().int().min(1).max(5000),
    taskAttachMaxMb: z.number().int().min(1).max(5000),
    fileMaxMb: z.number().int().min(1).max(1000),
    googleShareMode: z.enum(GOOGLE_SHARE_MODES).nullable(),
    /** Cuota de almacenamiento propia (MB); null = la general. Opcional: los archivos anteriores no la traen. */
    storageQuotaMb: z.number().int().min(QUOTA_MIN_MB).max(QUOTA_MAX_MB).nullable().optional(),
    /** Última versión guardada del programa del curso (los PDF «Programa – fecha_vN.pdf»). Opcional: los anteriores no la traen. */
    programVersion: z.number().int().min(0).max(1_000_000_000).optional(),
    /** Plantilla de la que salió (ordena los roles del menú de la columna). Opcional: los anteriores no la traen. */
    templateKey: z.string().regex(/^[a-z0-9-]{1,40}$/).optional(),
  }),
  /** Informe semanal: sin destinatario (al importar lo recibe quien importa). */
  reportSchedule: z.object({ enabled: z.boolean(), weekday: z.number().int().min(1).max(7), hour: z.number().int().min(0).max(23) }).nullable(),
  releaseTemplates: z.array(z.object({ kind: z.enum(TEMPLATE_KINDS), name: text(200), content: text(MAX_TEMPLATE), position: z.number().finite(), createdAt: iso.optional() })).max(100),
  columns: z.array(columnSchema).min(1).max(200),
  kinds: z.array(kindSchema).max(500),
  /** Nombres de los tipos generales que el proyecto no usa. */
  hiddenGeneralKinds: z.array(text(80)).max(500),
  labels: z.array(labelSchema).max(500),
  deliverables: z.array(deliverableSchema).max(1000),
  tasks: z.array(taskSchema).max(LIMITS.tasks),
  releases: z.array(releaseSchema).max(LIMITS.releases),
  documents: z.array(documentSchema).max(1000),
  /**
   * Papelera de Documentación (solo con adjuntos). Lista aparte y opcional: los archivos anteriores no la traen, y una
   * versión anterior de Pizarro que importe uno nuevo la ignora (no resucita los documentos borrados).
   */
  documentsTrash: z.array(trashedDocumentSchema).max(TRASH_EXPORT_MAX).optional(),
  events: z.array(eventSchema).max(LIMITS.events),
});

export type ProjectExportData = z.infer<typeof projectDataSchema>;

type CountKey =
  | "columns" | "kinds" | "labels" | "deliverables" | "tasks" | "archivedTasks" | "subtasks" | "comments" | "taskAttachments" | "releases"
  | "releaseAttachments" | "documents" | "trashedDocuments" | "events" | "files";
export type ExportCounts = Record<CountKey, number>;

export const manifestSchema = z.object({
  format: z.literal(EXPORT_FORMAT),
  formatVersion: int().min(1),
  appVersion: text(40),
  exportedAt: iso,
  options: z.object({ attachments: z.boolean(), scope: z.enum(EXPORT_SCOPES) }),
  counts: z.record(z.string(), int().min(0)),
  /** Zona horaria de la instancia que exporta (el día y la hora del informe semanal van en ella). */
  timeZone: text(80).optional(),
  /** SHA-256 (hex) de cada fichero del ZIP salvo manifest.json: «project.json» y «files/<sha>». */
  checksums: z.record(z.string(), sha),
});

export type ExportManifest = z.infer<typeof manifestSchema>;
