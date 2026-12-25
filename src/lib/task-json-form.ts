// La tarea en JSON (lib/task-json.ts) y los formularios del navegador: copiar lo que hay en «Nueva tarea» como JSON,
// rellenar ese formulario con una tarea importada y la vista previa de «Importar» del tablero (a qué columna irá cada
// tarea y qué no se va a poder aplicar). Puro y sin zod: lo usa el cliente. Lo que se guarda lo vuelve a comprobar el
// servidor (lib/task-json-resolve.ts) con las mismas reglas de nombres.
import { MAX_TASK_LABELS, PALETTE } from "./constants";
import { ellipsize } from "./graphemes";
import { generalKindNames } from "./kinds-localize";
import { isHttpUrl, normalizeLinkUrl } from "./link-url";
import { mentionsToPlain } from "./mentions";
import { foldName, labelNamed, sameNamed } from "./closest-name";
import { buildTaskJson, TASK_JSON_FIELD_LABEL as FIELD_LABEL, type TaskJsonField, type TaskJsonInput } from "./task-json";
import type { FieldsForm } from "./fields-form";
import type { RecurrenceRule } from "./recurrence-date";
import { plainDecimal, type TaskFieldKey, type TaskPriorityValue } from "./task-fields";
import type { T } from "@/i18n/shared";

const findByName = <T extends { name: string }>(list: readonly T[], name: string): T | undefined => sameNamed(list, (x) => x.name, name)[0];
/**
 * Tipo por nombre, como el servidor (TaskJsonResolver.kindId): el que se ve (en inglés, los generales de serie van
 * traducidos), el guardado (`codeName`) o, para los generales de serie, su nombre en el otro idioma. Así una tarea copiada
 * en español («Respuesta», «Corrección») se importa con la interfaz en inglés («Reply», «Bug fix») y al revés.
 */
const findKind = <T extends { id: string; name: string; codeName?: string }>(list: readonly T[], name: string): T | undefined => {
  const want = foldName(name);
  return (
    findByName(list, name) ??
    list.find((x) => x.codeName !== undefined && foldName(x.codeName) === want) ??
    list.find((x) => generalKindNames(x).some((n) => foldName(n) === want))
  );
};

/** Un nombre del JSON dentro de un aviso: corto y sin saltos de línea. */
const quote = (s: string) => ellipsize(s.replace(/\s+/g, " "), 40);

type Person = NonNullable<TaskJsonInput["assignee"]>;
/** Por id o por nombre (si solo hay una persona con ese nombre). El navegador no conoce los emails de los demás. */
const personOf = <U extends { id: string; name: string }>(users: readonly U[], a: Person): U | undefined => {
  const byName = a.name ? sameNamed(users, (u) => u.name, a.name) : [];
  return users.find((u) => u.id === a.id) ?? (byName.length === 1 ? byName[0] : undefined);
};
const noAccess = (a: Person, t: T) => t("responsable «{name}» (sin acceso al proyecto)", { name: quote(a.name ?? a.email ?? a.id ?? "") });
/** Un título que se enseña: con las menciones como «@Ana». */
const plain = (title: string) => mentionsToPlain(title);

/** Lo del proyecto que hace falta para pasar de nombres a ids en el formulario. */
export interface FormProject {
  kinds: readonly { id: string; name: string; codeName?: string }[];
  columns: readonly { id: string; name: string }[];
  users: readonly { id: string; name: string }[];
  deliverables: readonly { id: string; name: string }[];
  /** Etiquetas que ya existen en el proyecto («Nueva tarea» no crea etiquetas). */
  labels: readonly { id: string; name: string }[];
  enabledFields: readonly TaskFieldKey[];
}

/** Lo que hay escrito en «Nueva tarea» (ids, como en el formulario). */
interface NewTaskForm {
  title: string;
  kindId: string;
  description: string;
  columnId: string;
  assigneeId: string;
  dueDate: string;
  deliverableId: string;
  recurrence: RecurrenceRule;
  recurrenceDay: number | null;
  subtasks: string[];
  fields: FieldsForm;
  /** Etiquetas elegidas (ids de etiquetas del proyecto), color de la tarjeta (de la paleta) y enlace externo (tal como se escribe). */
  labelIds: string[];
  color: string | null;
  linkUrl: string;
}

/** «Nueva tarea» como JSON de tarea (sin `info` ni lo que el formulario no tiene: dependencia y documentos de Google). */
export function newTaskFormJson(f: NewTaskForm, p: FormProject): Record<string, unknown> {
  const name = (list: readonly { id: string; name: string }[], id: string) => list.find((x) => x.id === id)?.name ?? null;
  const user = p.users.find((u) => u.id === f.assigneeId);
  const text = (v: string) => (v.trim() === "" ? null : v.trim());
  return buildTaskJson({
    title: f.title.trim(),
    description: f.description,
    type: name(p.kinds, f.kindId),
    column: name(p.columns, f.columnId),
    labels: p.labels.filter((l) => f.labelIds.includes(l.id)).map((l) => l.name),
    assignee: user ? { id: user.id, name: user.name } : null,
    dueDate: f.dueDate || null,
    recurrence: f.recurrence,
    recurrenceDay: f.recurrenceDay,
    color: f.color,
    deliverable: name(p.deliverables, f.deliverableId),
    link: text(normalizeLinkUrl(f.linkUrl)),
    subtasks: f.subtasks.map((s) => ({ text: s, done: false })),
    enabledFields: p.enabledFields,
    startDate: f.fields.startDate || null,
    priority: (f.fields.priority || null) as TaskPriorityValue | null,
    client: text(f.fields.client),
    cost: plainDecimal(text(f.fields.cost) ?? "") || null,
    costPaid: f.fields.costPaid,
    estimatedHours: plainDecimal(text(f.fields.estimatedHours) ?? "") || null,
    actualHours: plainDecimal(text(f.fields.actualHours) ?? "") || null,
  });
}

/** Campos del JSON que «Nueva tarea» no tiene (se pueden poner después, en el detalle). */
const NOT_IN_NEW_TASK: readonly TaskJsonField[] = ["dependsOn", "googleDocs"];
/** Campos opcionales del formulario y su interruptor. */
const OPTIONAL: readonly [keyof FieldsForm & TaskJsonField, TaskFieldKey][] = [
  ["startDate", "startDate"], ["priority", "priority"], ["client", "client"], ["cost", "cost"], ["costPaid", "cost"], ["estimatedHours", "hours"], ["actualHours", "hours"],
];

/**
 * Lo que una tarea importada pone en «Nueva tarea»: solo los campos que trae (los demás no se tocan), ya con ids. Lo
 * que no encaja (nombres que no existen, campos que el formulario no tiene o el proyecto no tiene activados) va en
 * `notices`. `maxSubtasks`: las que admite el formulario al crear.
 */
export function fillNewTaskForm(task: TaskJsonInput, problems: readonly TaskJsonField[], p: FormProject, maxSubtasks: number, t: T): { form: Partial<NewTaskForm>; notices: string[] } {
  const form: Partial<NewTaskForm> = {};
  const notices: string[] = problems.map((f) => t(FIELD_LABEL[f]));
  if (task.title !== undefined) form.title = task.title;
  if (task.description !== undefined) form.description = task.description;
  if (task.type !== undefined) {
    const kind = findKind(p.kinds, task.type);
    if (kind) form.kindId = kind.id;
    else notices.push(t("tipo «{name}» (no existe)", { name: quote(task.type) }));
  }
  if (task.column !== undefined) {
    const column = findByName(p.columns, task.column);
    if (column) form.columnId = column.id;
    else notices.push(t("columna «{name}» (no existe)", { name: quote(task.column) }));
  }
  if (task.assignee !== undefined) {
    if (task.assignee === null) form.assigneeId = "";
    else {
      const who = personOf(p.users, task.assignee);
      if (who) form.assigneeId = who.id;
      else notices.push(noAccess(task.assignee, t));
    }
  }
  if (task.deliverable !== undefined) {
    if (task.deliverable === null) form.deliverableId = "";
    else {
      const d = findByName(p.deliverables, task.deliverable);
      if (d) form.deliverableId = d.id;
      else notices.push(t("entregable «{name}» (no existe)", { name: quote(task.deliverable) }));
    }
  }
  if (task.labels !== undefined) {
    // Solo las que ya existen en el proyecto (sin repetir), como mucho MAX_TASK_LABELS; de las demás se avisa.
    const ids: string[] = [];
    const missing: string[] = [];
    for (const name of task.labels) {
      const label = labelNamed(p.labels, name);
      if (!label) missing.push(name);
      else if (!ids.includes(label.id)) ids.push(label.id);
    }
    // De como mucho 3 por su nombre y del resto en un solo aviso (como al importar desde el tablero).
    const named = missing.length > 4 ? 3 : missing.length;
    for (const name of missing.slice(0, named)) notices.push(t("etiqueta «{name}» (no existe en el proyecto)", { name: quote(name) }));
    if (missing.length > named) notices.push(t("{n} etiquetas más (no existen en el proyecto)", { n: missing.length - named }));
    if (ids.length > MAX_TASK_LABELS) notices.push(t("etiquetas (máximo {max} por tarea)", { max: MAX_TASK_LABELS }));
    form.labelIds = ids.slice(0, MAX_TASK_LABELS);
  }
  if (task.color !== undefined) {
    // Como el servidor (v.color): solo un color de la paleta.
    if (task.color === null) form.color = null;
    else if ((PALETTE as readonly string[]).includes(task.color)) form.color = task.color;
    else notices.push(t("color"));
  }
  if (task.link !== undefined) {
    // Como el servidor (v.linkUrl): http(s), o un dominio sin esquema, que se completa con https://.
    const link = task.link === null ? "" : normalizeLinkUrl(task.link);
    if (link === "" || (link.length <= 2000 && isHttpUrl(link))) form.linkUrl = link;
    else notices.push(t("enlace"));
  }
  if (task.dueDate !== undefined) form.dueDate = task.dueDate ?? "";
  if (task.recurrence !== undefined) {
    form.recurrence = task.recurrence.rule;
    form.recurrenceDay = task.recurrence.day ?? null;
  }
  if (task.subtasks !== undefined) {
    const list = task.subtasks.map((s) => s.text);
    if (list.length > maxSubtasks) notices.push(t("subtareas (máximo {max} al crear)", { max: maxSubtasks }));
    if (task.subtasks.some((s) => s.done)) notices.push(t("subtareas hechas (se crean sin marcar)"));
    form.subtasks = list.slice(0, maxSubtasks);
  }
  const fields: Partial<FieldsForm> = {};
  for (const [key, toggle] of OPTIONAL) {
    const value = task[key];
    if (value === undefined) continue;
    if (!p.enabledFields.includes(toggle)) {
      if (value !== null && value !== false) notices.push(t("{field} (campo no activado)", { field: t(FIELD_LABEL[key]) }));
      continue;
    }
    if (key === "costPaid") fields.costPaid = value === true;
    else (fields as Record<string, string>)[key] = value === null ? "" : String(value);
  }
  if (Object.keys(fields).length) form.fields = fields as FieldsForm;
  const missing = NOT_IN_NEW_TASK.filter((k) => task[k] !== undefined && !(Array.isArray(task[k]) && (task[k] as unknown[]).length === 0) && task[k] !== null);
  if (missing.length) notices.push(t("{list} (no se pueden poner al crear: añádelos en el detalle)", { list: missing.map((k) => t(FIELD_LABEL[k])).join(", ") }));
  return { form, notices };
}

/**
 * Vista previa de «Importar»: a qué columna va cada tarea y qué se sabe ya que no se va a poder aplicar. Una persona que
 * viene con email no se da por perdida (el navegador no conoce los emails de los demás): si no está, se dice al terminar.
 */
export function importPreview(task: TaskJsonInput, p: Omit<FormProject, "labels">, forcedColumnId: string | null, t: T): { columnId: string | null; notices: string[] } {
  const notices: string[] = [];
  let columnId = forcedColumnId;
  if (!columnId && task.column !== undefined) {
    columnId = findByName(p.columns, task.column)?.id ?? null;
    if (!columnId) notices.push(t("columna «{name}» (no existe)", { name: quote(task.column) }));
  }
  if (task.type !== undefined && !findKind(p.kinds, task.type)) notices.push(t("tipo «{name}» (no existe)", { name: quote(task.type) }));
  const who = task.assignee;
  if (who && !who.email && !personOf(p.users, who)) notices.push(noAccess(who, t));
  if (task.deliverable && !findByName(p.deliverables, task.deliverable)) notices.push(t("entregable «{name}» (no existe)", { name: quote(task.deliverable) }));
  for (const [key, toggle] of OPTIONAL) {
    if (task[key] !== undefined && task[key] !== null && task[key] !== false && !p.enabledFields.includes(toggle)) notices.push(t("{field} (campo no activado)", { field: t(FIELD_LABEL[key]) }));
  }
  return { columnId: columnId ?? p.columns[0]?.id ?? null, notices };
}

/**
 * Lo que una importación no ha podido aplicar, para leerlo de una vez: lo que se repite en muchas tareas (la misma persona
 * sin acceso, la misma columna) va junto, con el número de tareas.
 */
export function importLeftovers(data: { warnings?: readonly string[]; failed: readonly { n: number; title: string | null; text: string }[]; notices: readonly { title: string | null; text: string }[] }, t: T): string[] {
  const byText = new Map<string, (string | null)[]>();
  for (const x of data.notices) (byText.get(x.text) ?? byText.set(x.text, []).get(x.text)!).push(x.title);
  return [
    ...(data.warnings ?? []),
    ...data.failed.map((f) => (f.title ? `«${plain(f.title)}»: ${f.text}` : t("tarea {n}: {reason}", { n: f.n, reason: f.text }))),
    ...[...byText].map(([text, titles]) => (titles.length === 1 ? `«${plain(titles[0] ?? "")}»: ${text}` : t("{what} en {n} tareas", { what: text, n: titles.length }))),
  ];
}

/**
 * La pregunta al cerrar «Importar tareas» con texto en el cuadro. Si se ha leído alguna tarea (`readable`: las que se
 * importarían), que quedan sin importar; si no (un texto que no es de tareas, ninguna con título, demasiado largo), solo
 * que se descarta el texto.
 */
export function importDiscardQuestion(readable: number, t: T): { title: string; message: string; confirmLabel: string; cancelLabel?: string; danger: true } {
  if (readable > 0) return { title: t("Descartar la importación"), message: t("Hay tareas sin importar. ¿Descartarlas?"), confirmLabel: t("Descartar"), cancelLabel: t("Seguir editando"), danger: true };
  return { title: t("¿Descartar el texto?"), message: t("No se ha leído ninguna tarea de este texto. Si cierras, se pierde."), confirmLabel: t("Descartar"), cancelLabel: t("Seguir editando"), danger: true };
}
