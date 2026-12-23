// Tipos serializables que viajan del servidor al cliente.
import type { ColumnRoleChoice } from "./column-role-choices";
import type { BoardShareInfo } from "./share-out-board";
import type { ColumnRoleValue } from "./constants";
import type { GoogleFileKind } from "./google-files";
import type { TaskFieldKey, TaskFieldValues } from "./task-fields";
import type { BoardTaskWire } from "./board-task-wire";

export interface BoardColumn {
  id: string;
  name: string;
  position: number;
  role: ColumnRoleValue;
  isDone: boolean;
  /** Solo rol WAITING: días hasta el recordatorio (null = por defecto). */
  waitingDays: number | null;
  /** Solo rol ROUTINES: columna destino de la siguiente aparición (null = la misma). */
  routineTargetColumnId: string | null;
  /** Límite orientativo de tarjetas no archivadas (1-999, null = sin límite): solo avisa al pasarlo. */
  wipLimit: number | null;
  /** «Asignación a persona» (rol NONE): persona a la que pasa toda tarea que entra (null = ninguna). */
  assigneeId: string | null;
  /** «Asignación a persona»: plazo en días para la fecha límite de las que entran sin fecha (null = sin plazo). */
  assignDueDays: number | null;
  /** Tipo con el que se abre «Nueva tarea» desde esta columna (null = el último usado). Si no está entre los visibles, no cuenta. */
  defaultKindId: string | null;
  /** «Compartir fuera» (rol NONE con su fila ColumnShare): estado del enlace. Solo en el tablero y si el proyecto la tiene activada. */
  share?: BoardShareInfo | null;
}

export interface BoardTask extends TaskFieldValues {
  id: string;
  columnId: string;
  title: string;
  kindId: string;
  color: string | null;
  linkUrl: string | null;
  position: number;
  assigneeId: string | null;
  labelIds: string[];
  subtaskTotal: number;
  subtaskDone: number;
  /** Adjuntos que son imágenes y adjuntos que son otros ficheros (la tarjeta muestra ambos contadores). */
  imageCount: number;
  fileCount: number;
  /** Suma de los tamaños de todos los adjuntos de la tarea (bytes). */
  attachBytes: number;
  hasDescription: boolean;
  /** YYYY-MM-DD */
  dueDate: string | null;
  deliverableId: string | null;
  commentCount: number;
  linkCount: number;
  /** Tarea fija en la columna de la release (no se mueve ni se archiva al desplegar) o en una de plan para IA. */
  evergreen: boolean;
  /** Cadencia de una tarea fija: 1 = todas las releases, 2 = las pares, 3 = múltiplos de 3. */
  evergreenEvery: number;
  /** Repetición: al terminarse o archivarse nace la siguiente aparición. */
  recurrence: "NONE" | "DAILY" | "WEEKLY" | "MONTHLY";
  /** Semanal: 1 (lunes) a 7 (domingo). Mensual: día del mes. */
  recurrenceDay: number | null;
  /** Última edición del título/descripción (para detectar ediciones simultáneas). */
  textVersion: string | null;
  /** Cuándo entró en su columna actual (ISO): la tarjeta de una columna «Esperando» muestra los días. */
  columnEnteredAt: string;
  /** Tarea del mismo proyecto que bloquea a esta (id y título), o null. Si ya está terminada o archivada, la tarjeta no avisa. */
  blockedBy?: { id: string; title: string } | null;
}

export interface KindOption {
  id: string;
  name: string;
  /** Nombre guardado cuando `name` es la traducción de un tipo de serie (ver localizeGeneralKind): da los códigos de release. */
  codeName?: string;
  color: string;
  /** Automatización al elegir el tipo (vacío = nada). */
  titleTemplate: string;
  descriptionTemplate: string;
  /** Subtareas que se añaden al elegir el tipo al crear una tarea. */
  subtaskTemplate: string[];
}

export interface TemplateOption {
  id: string;
  name: string;
  content: string;
}

export type CardStyleValue = "STRIPE" | "FILLED";
export type EditorModeValue = "MARKDOWN" | "WYSIWYG";

export interface DeliverableOption {
  id: string;
  name: string;
  dueDate: string | null;
}

export interface UserOption {
  id: string;
  name: string;
}

export interface LabelOption {
  id: string;
  name: string;
  color: string;
}

export interface BoardData {
  /** `attachMaxMb`: tope de adjuntos por tarea (y por paquete de release) del proyecto; `fileMaxMb`: tope por archivo. */
  project: {
    id: string; name: string; attachMaxMb: number; fileMaxMb: number; taskFields: TaskFieldKey[];
    /** Plantilla de la que salió (Project.templateKey): «casa-familia» ofrece «Organizar por personas». Solo en el tablero. */
    templateKey?: string | null;
    /**
     * Ids de las personas con columna en «Organizar por personas» (projectPeople), solo en proyectos de equipo de
     * «Casa y familia»: sin los administradores que no lo tienen en su lista. Sin él, son todas las de `users`. Solo en el tablero.
     */
    peopleIds?: string[] | null;
    /** Roles que el menú de la columna enseña primero (suggestedColumnRoles); sin ellos, todos. Solo en el tablero. */
    suggestedRoles?: ColumnRoleChoice[] | null;
    /** «Compartir fuera» activada en el proyecto (Ajustes del proyecto, solo administradores). Solo en el tablero. */
    shareOut?: boolean;
    /** Tiene alguna release hecha (con una columna «Siguiente salto» decide si se enseña «Releases»). Solo en el tablero. */
    hasReleases?: boolean;
  };
  columns: BoardColumn[];
  tasks: BoardTask[];
  users: UserOption[];
  labels: LabelOption[];
  kinds: KindOption[];
  templates: { headers: TemplateOption[]; footers: TemplateOption[] };
  /** Cabeceras y pies definidos en los ajustes del proyecto: salen tras los del usuario. */
  projectTemplates: { headers: TemplateOption[]; footers: TemplateOption[] };
  cardStyle: CardStyleValue;
  /** Cómo edita descripciones el usuario actual. */
  editorMode: EditorModeValue;
  currentUserId: string;
  deliverables: DeliverableOption[];
  google: { enabled: boolean; connected: boolean };
  /** Hoy (YYYY-MM-DD) en la zona horaria de la app, para los avisos de plazo. */
  today: string;
  /** Puede añadir personas al proyecto (administradores y, si es privado, sus miembros). Opcional: sin él, no. */
  canManageMembers?: boolean;
  /** Espera máxima (ms, al azar) antes de refrescar por un cambio de otra persona (LIVE_REFRESH_JITTER_MS; por defecto 2000). */
  liveRefreshJitterMs?: number;
  /** Último aviso del canal en vivo del proyecto al pedir estos datos (ver realtime.ts `liveCursor`). */
  live?: { boot: string; seq: number };
}

/** Datos del tablero tal como llegan de la página: las tarjetas sin sus campos por defecto (board-task-wire.ts). */
export type BoardPageData = Omit<BoardData, "tasks"> & { tasks: BoardTaskWire[] };

/** Opciones de un proyecto para el diálogo «Nueva tarea» cuando se crea en un proyecto distinto del abierto. */
export interface ProjectFormData {
  project: BoardData["project"];
  columns: BoardColumn[];
  users: UserOption[];
  kinds: KindOption[];
  deliverables: DeliverableOption[];
  /** Etiquetas del proyecto (para crear varias tareas en otro proyecto). */
  labels: LabelOption[];
  /** Clientes ya usados en el proyecto (sugerencias del campo opcional «Cliente»). */
  clients: string[];
  /** Columna en la que la persona creó su última tarea en este proyecto. No va en el tablero abierto, que ya tiene la suya. */
  lastColumnId?: string | null;
}

export interface TaskLinkInfo {
  id: string;
  kind: GoogleFileKind;
  title: string;
  url: string;
  /** Resultado de compartir al crearlo: SHARED, PARTIAL, NOT_SHARED o null (anterior a este registro). */
  shareStatus: string | null;
  /** Con PARTIAL, a cuántas personas no se pudo compartir. */
  shareFailed: number;
}

export interface CommentInfo {
  id: string;
  body: string;
  createdAt: string;
  authorId: string | null;
  authorName: string | null;
  /** Comentario raíz al que responde (null = comentario de primer nivel). */
  parentId: string | null;
  /** Borrado pero conservado (tenía respuestas): sin texto, se muestra como «Comentario borrado». */
  deleted?: boolean;
  /** Última edición de su autor (ISO), si se ha editado: se marca «(editado)». */
  editedAt?: string;
}

/** Contadores de adjuntos de una tarea (los de la tarjeta): se calculan siempre sobre las filas que existen. */
export interface AttachmentTotals {
  imageCount: number;
  fileCount: number;
  attachBytes: number;
}

/** Respuesta de la subida: el adjunto y los contadores reales de la tarea tras crearlo. */
export type UploadedAttachment = AttachmentInfo & { totals: AttachmentTotals };

export interface AttachmentInfo {
  id: string;
  originalName: string;
  mimeType: string;
  isImage: boolean;
  /** Bytes guardados. */
  size: number;
  width: number | null;
  height: number | null;
}

export interface SubtaskInfo {
  id: string;
  title: string;
  done: boolean;
  position: number;
}

export interface TaskDetail {
  id: string;
  description: string;
  createdAt: string;
  createdByName: string | null;
  subtasks: SubtaskInfo[];
  attachments: AttachmentInfo[];
  links: TaskLinkInfo[];
  /** Los más recientes (ver COMMENTS_PAGE); los anteriores se piden con getOlderComments. */
  comments: CommentInfo[];
  /** Comentarios (filas) más antiguos que los cargados. */
  olderComments: number;
  /** Comentarios vivos de la tarea (sin los borrados que conservan respuestas). */
  commentCount: number;
  /** Versión del título/descripción cargados (ver BoardTask.textVersion). */
  textVersion: string | null;
  /** El usuario actual sigue la tarea (recibe avisos de comentarios y cambios). */
  following: boolean;
  /** Hora del servidor al leer el detalle: «Cancelar» solo deshace lo que se haga desde entonces (ver restoreTaskSnapshot). */
  loadedAt: string;
  /** Solo de una tarea archivada: los campos de la tarjeta, que el tablero no tiene cargados (los enseña ArchivedTaskView). */
  card?: ArchivedCard;
}

/** Campos de una tarea archivada para leerlos sin restaurarla. */
export interface ArchivedCard extends TaskFieldValues {
  /** Con su nombre: puede que ya no esté en el proyecto. */
  assignee: { id: string; name: string } | null;
  labelIds: string[];
  dueDate: string | null;
  linkUrl: string | null;
}

/** Tarea archivada, con su columna de origen y las releases en las que entró. */
export interface ArchivedTask {
  id: string;
  title: string;
  kindId: string;
  archivedAt: string;
  /** Nombre de la columna de la que salió; null si ya no existe. */
  columnName: string | null;
  releases: { id: string; title: string; deployedAt: string }[];
}
