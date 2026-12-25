// Lector de CSV genérico de tareas. Las columnas se reconocen por su cabecera (español e inglés, sin distinguir
// mayúsculas, acentos ni separadores como _ - /), de modo que sirve para las exportaciones de otros Kanban.
//
// Cabeceras reconocidas (HEADERS más abajo). Cada campo sale de la columna del primer nombre de su lista que aparezca; si
// una cabecera se repite, solo cuenta la primera. Etiquetas y responsables juntan además las columnas de nombres distintos
// que coincidan (p. ej. «Tags» y «Category», u «Owner» y «Members»):
//   título      title, name, summary, task name, card name, nombre, resumen, tarea…        (Asana/Notion «Name», GitHub/Kanboard/Wekan «Title»)
//   descripción description, notes, details, body, descripción, notas, detalle…         (Asana «Notes», Kanboard/Wekan «Description»)
//   columna     status, section/column, column, list, stage, state, estado, columna…     (Asana «Section/Column», Notion/GitHub «Status», Wekan «Stage», Kanboard «Column»)
//   etiquetas   labels, tags, category, categories, etiquetas…                           (Asana/Notion «Tags», GitHub/Wekan «Labels», Kanboard «Category»)
//   fecha límite due date, due, deadline, date due, fecha límite, vencimiento…           (Asana/Wekan «Due Date», Kanboard «Date Due»)
//   inicio      start date, start, fecha de inicio…                                      (Asana, ClickUp y Planner «Start date»)
//   cliente     cliente, client, customer
//   responsable assignee, assignees, assigned to, owner, members, responsable…, y su email («Assignee Email» de Asana)
//   prioridad   priority, prioridad                                                      (Urgent/High/Medium/Low, P0-P4, Kanboard 0-3)
//   coste       coste, cost, importe, precio, price, presupuesto, budget; en euros («1.234,56 €», «$1,200»: numbers.ts)
//   horas       horas estimadas, estimated hours… y horas reales, actual hours… («7,5», «2h 30m», «1:30»). «Horas» a secas, no: no dice cuáles
//   archivada   archived, archivada, archivado
//   referencia  task id, card id, id, reference, referencia…                             (Asana «Task ID», Kanboard «Task Id»): va a la descripción
//   tarea madre parent task, tarea padre, tarea principal, subtarea de                   (Asana «Parent task»): si coincide por título con otra fila, la fila pasa a ser su subtarea
// Las columnas del tablero son los estados distintos por orden de aparición, salvo las que cuentan como terminadas
// («Hecho», «Done», «Cerrado»…), que van al final. Las cabeceras de cada herramienta están escritas de memoria (sin poder
// exportar de cada una): si alguna difiere en una versión, basta con renombrar la columna a una de las de arriba.
import type { Locale, T } from "@/i18n/core";
import { AppError } from "../errors";
import { BOX, boxChecked } from "../list-marker";
import { labelKey } from "../name-spaces";
import { decimalMark, isBlankNumber, parseAmount, parseHours } from "./numbers";
import { MAX_CLIENT, priorityByName, startAfterDue, type TaskPriorityValue } from "../task-fields";
import { FOREIGN_LIMITS, type ForeignBoard, type ForeignPerson, type ForeignTask } from "./types";
import { cleanMarkdown, cleanName, cleanTitle, decideDayOrder, fold, isDoneName, mixedDayOrderWarning, parseDay, parseInstant } from "./text";

/** Separador de campos: el que más aparece en la primera línea (fuera de comillas) entre «,», «;» y tabulador. */
export function detectDelimiter(text: string): "," | ";" | "\t" {
  const counts: Record<string, number> = { ",": 0, ";": 0, "\t": 0 };
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (ch === '"') quoted = !quoted;
    else if (!quoted && (ch === "\n" || ch === "\r")) break;
    else if (!quoted && ch in counts) counts[ch]!++;
  }
  if (counts[";"]! > counts[","]! && counts[";"]! >= counts["\t"]!) return ";";
  if (counts["\t"]! > counts[","]! && counts["\t"]! > counts[";"]!) return "\t";
  return ",";
}

/** Línea «sep=;» con la que Excel dice el separador (con «,», «;», tabulador u otro signo; también `"sep=;"` y «sep=\t» escrito). */
const SEP_LINE = /^"?sep=(\\t|[^\p{L}\p{N}\s"]|\t)"?[ \t]*(?:\r\n?|\n)/iu;

/** Separador que dice la primera línea del CSV y dónde empiezan las filas (null si no lo dice). `text`, sin BOM. */
export function sepLine(text: string): { sep: string; end: number } | null {
  const m = SEP_LINE.exec(text);
  return m && { sep: m[1] === "\\t" ? "\t" : m[1]!, end: m[0].length };
}

/** Columnas de la cabecera que se miran (el resto se ignoran): una cabecera de un millón de columnas no debe costar nada. */
const MAX_HEADER_COLUMNS = 1000;

/** Campos que se guardan por fila como máximo: la cabecera solo mira MAX_HEADER_COLUMNS, así que el resto no se usa. */
export const MAX_CSV_FIELDS = MAX_HEADER_COLUMNS;

/**
 * CSV según RFC 4180: campos entre comillas con «""» para una comilla, saltos de línea dentro de comillas, CRLF o LF,
 * BOM UTF-8 y línea «sep=;» (sepLine) al principio. Las líneas totalmente vacías se ignoran. Una comilla en mitad de un
 * campo sin comillas es literal.
 * Con `maxRows` se lanza un AppError en cuanto se supera (sin llegar a crear el resto de las filas). De cada fila se
 * guardan los primeros MAX_CSV_FIELDS campos.
 * Con `onOpenQuote`, unas comillas sin cerrar son un error con ese texto (recibe la línea donde se abren); sin él, el campo
 * llega hasta el final. Al importar siempre se da: si no, el resto del archivo acababa en silencio dentro de un título.
 * Los campos se copian por tramos (indexOf/slice), no carácter a carácter: sumar un carácter cada vez crea una cadena
 * por carácter (unos 34 bytes cada una), y un CSV de 25 MB llegaba a ocupar 800 MB.
 */
export function parseCsv(input: string, delimiter?: string, maxRows = Infinity, onOpenQuote?: (line: number) => string): string[][] {
  const text = input.replace(/^\uFEFF/, "");
  const said = sepLine(text);
  const sep = delimiter ?? said?.sep ?? detectDelimiter(text);
  const sepCode = sep.length === 1 ? sep.charCodeAt(0) : -1;
  const n = text.length;
  const rows: string[][] = [];
  let row: string[] = [];
  /** Tramos del campo actual: se juntan al cerrarlo (join da una cadena plana; sumar tramo a tramo encadena cadenas). */
  let parts: string[] = [];
  /** El campo ya tiene algo (también cuando el campo no se guarda). */
  let started = false;
  let quoted = false;
  let wasQuoted = false;
  /** Dónde se abrió la última comilla. */
  let quoteAt = 0;
  /** ¿Se guarda el campo actual? */
  let keep = true;
  const add = (part: string) => {
    if (!part) return;
    started = true;
    if (keep) parts.push(part);
  };
  const endField = () => {
    if (keep) row.push(parts.length === 1 ? parts[0]! : parts.join(""));
    parts = [];
    started = false;
    keep = row.length < MAX_CSV_FIELDS;
  };
  const endRow = () => {
    const q = wasQuoted;
    endField();
    wasQuoted = false;
    if (row.length > 1 || row[0] !== "" || q) {
      rows.push(row);
      if (rows.length > maxRows) throw new AppError("El CSV tiene demasiadas filas.");
    }
    row = [];
    keep = true;
  };
  let i = said?.end ?? 0;
  while (i < n) {
    if (quoted) {
      const j = text.indexOf('"', i);
      if (j === -1) {
        if (onOpenQuote) throw new AppError(onOpenQuote(text.slice(0, quoteAt).split(/\r\n|\r|\n/).length));
        add(text.slice(i));
        break;
      }
      add(text.slice(i, j));
      if (text.charCodeAt(j + 1) === 34) { add('"'); i = j + 2; } else { quoted = false; i = j + 1; }
      continue;
    }
    const c = text.charCodeAt(i);
    if (c === 34 && !started) { quoted = true; wasQuoted = true; quoteAt = i; i++; }
    else if (c === sepCode) { endField(); i++; }
    else if (c === 10) { endRow(); i++; }
    else if (c === 13) { i += text.charCodeAt(i + 1) === 10 ? 2 : 1; endRow(); }
    else {
      // Tramo sin comillas hasta el separador o el salto de línea (una comilla aquí ya es literal: el campo no está vacío).
      let j = i + 1;
      while (j < n) {
        const d = text.charCodeAt(j);
        if (d === sepCode || d === 10 || d === 13) break;
        j++;
      }
      add(text.slice(i, j));
      i = j;
    }
  }
  if (started || row.length || wasQuoted) endRow();
  return rows;
}

type Field = "title" | "description" | "column" | "labels" | "due" | "assignee" | "assigneeEmail" | "priority" | "archived" | "key" | "parent" | "completed" | "cost" | "estimatedHours" | "actualHours" | "start" | "client";

/** Cabeceras (ya sin acentos ni mayúsculas) de cada campo, en orden de preferencia. */
const HEADERS: Record<Field, string[]> = {
  title: ["titulo", "title", "name", "nombre", "summary", "resumen", "task name", "nombre de la tarea", "nombre de tarea", "tarea", "task", "card name", "card title", "nombre de la tarjeta", "tarjeta", "issue", "asunto"],
  description: ["descripcion", "description", "notas", "notes", "detalle", "detalles", "details", "body", "contenido", "content", "observaciones"],
  column: ["columna", "estado", "status", "list", "lista", "section column", "section", "seccion", "column", "column name", "stage", "etapa", "state", "fase", "board column", "board list", "kanban column", "nombre de la columna"],
  labels: ["etiquetas", "etiqueta", "labels", "label", "tags", "tag", "categorias", "categoria", "categories", "category"],
  due: ["fecha limite", "fecha de vencimiento", "vencimiento", "fecha de entrega", "fecha fin", "fecha de fin", "due date", "due", "deadline", "date due", "target date", "end date", "finish date"],
  start: ["fecha de inicio", "fecha inicio", "inicio", "start date", "start", "date started"],
  client: ["cliente", "client", "customer"],
  assignee: ["responsable", "asignado", "asignado a", "asignada a", "asignados", "asignadas", "assignee", "assignees", "assigned to", "assign", "owner", "persona", "person", "members", "miembros"],
  assigneeEmail: [
    "assignee email", "assignee e mail", "email del responsable", "responsable email", "correo del responsable", "asignado email", "owner email", "assigned to email", "email", "e mail", "correo",
  ],
  priority: ["prioridad", "priority"],
  archived: ["archivada", "archivado", "archivadas", "archived"],
  key: ["task id", "card id", "id", "clave", "referencia", "reference", "task number", "card number"],
  parent: ["parent task", "tarea principal", "tarea padre", "subtarea de"],
  cost: ["coste", "costo", "cost", "importe", "precio", "price", "presupuesto", "budget", "coste estimado", "estimated cost"],
  estimatedHours: ["horas estimadas", "estimated hours", "horas previstas", "planned hours"],
  actualHours: ["horas reales", "actual hours", "horas trabajadas", "horas dedicadas", "hours spent", "spent hours", "hours worked"],
  completed: ["completed at", "completed", "completada", "completado", "fecha de finalizacion", "resolved", "resolucion", "resolution date"],
};
/** Campos que juntan las columnas de todos los nombres de su lista que aparezcan (el resto se queda con la primera). */
const MULTI: Field[] = ["labels", "assignee", "assigneeEmail"];

/** Aviso de las etiquetas que no caben enteras. */
export const longLabelsWarning = (n: number, t: T): string =>
  n === 1 ? t("1 etiqueta tenía un nombre de más de {max} letras y se ha recortado.", { max: FOREIGN_LIMITS.labelName }) : t("{n} etiquetas tenían un nombre de más de {max} letras y se han recortado: si quedan iguales, son la misma.", { n, max: FOREIGN_LIMITS.labelName });

/** Con una de estas al lado, «Nombre» no es la tarea: en una hoja hecha a mano es la persona («Nombre | Tarea | Coste»). */
const TASK_HEADERS = ["nombre de la tarea", "nombre de tarea", "task name", "tarea", "task"];

interface CsvMapping {
  /** Índices de las columnas del archivo que alimentan cada campo. */
  columns: Partial<Record<Field, number[]>>;
  /** Índices de las columnas con nombre que no son ningún campo (o repiten uno ya leído). */
  unread: number[];
}

/** Unidad al final de una cabecera (ya con fold). */
const UNIT = /\s*(?:\((?:€|eur|euros?|h|hs|hrs?|horas?|hours?)\)|(?<=\s)(?:€|eur|euros?))$/;

/** Qué columna del archivo es cada campo (por la cabecera). Una cabecera repetida solo cuenta la primera vez. */
export function mapHeaders(header: string[]): CsvMapping {
  const first = new Map<string, number>();
  const named = header.slice(0, MAX_HEADER_COLUMNS);
  named.forEach((h, i) => { const name = fold(h); if (!first.has(name)) first.set(name, i); });
  // Los nombres de campo del JSON de Pizarro y de muchas API van pegados («dueDate», «assignedTo»): también como dos
  // palabras. Después de todas las cabeceras tal cual, que tienen preferencia.
  named.forEach((h, i) => { const name = fold(h.replace(/([\p{Ll}\d])(\p{Lu})/gu, "$1 $2")); if (!first.has(name)) first.set(name, i); });
  // Y sin la unidad que lleven detrás: «Coste (€)», «Cost EUR», «Horas estimadas (h)».
  named.forEach((h, i) => { const name = fold(h).replace(UNIT, ""); if (!first.has(name)) first.set(name, i); });
  const columns: Partial<Record<Field, number[]>> = {};
  const used = new Set<number>();
  // «Nombre» y «Tarea» sin «Título» ni columna de responsable: quién y qué. Con «Responsable», «Nombre» sigue siendo el título.
  const [who, what] = [["nombre", "name"], TASK_HEADERS].map((names) => names.flatMap((n) => first.get(n) ?? [])[0]);
  if (who !== undefined && what !== undefined && ![...HEADERS.assignee, "titulo", "title"].some((n) => first.has(n))) {
    columns.title = [what];
    columns.assignee = [who];
    used.add(what).add(who);
  }
  for (const field of Object.keys(HEADERS) as Field[]) {
    if (columns[field]) continue;
    const found: number[] = [];
    for (const name of HEADERS[field]) {
      const i = first.get(name);
      if (i === undefined || used.has(i)) continue;
      found.push(i);
      if (!MULTI.includes(field)) break;
    }
    if (found.length) { columns[field] = found; found.forEach((i) => used.add(i)); }
  }
  return { columns, unread: named.flatMap((h, i) => (used.has(i) || !fold(h) ? [] : [i])) };
}

/** Cabeceras sin leer que se citan por su nombre en el aviso; de las demás, cuántas. */
const UNREAD_NAMES = 8;

/** Aviso con las columnas que traen datos y no se han leído (una vacía de arriba abajo no se pierde: no se nombra). */
function unreadColumnsWarning(rows: string[][], unread: number[], t: T): string | null {
  const lost = unread.filter((i) => rows.some((row, at) => at > 0 && (row[i] ?? "").trim() !== ""));
  if (!lost.length) return null;
  const names = lost.slice(0, UNREAD_NAMES).map((i) => t("«{title}»", { title: cleanName(rows[0]![i]!, 40) })).join(", ");
  if (lost.length === 1) return t("1 columna del CSV no se ha leído (Pizarro no tiene ese campo o no reconoce su nombre): {names}.", { names });
  return t("{n} columnas del CSV no se han leído (Pizarro no tiene esos campos o no reconoce su nombre): {names}.", { n: lost.length, names: lost.length > UNREAD_NAMES ? `${names}… +${lost.length - UNREAD_NAMES}` : names });
}

/** Prioridades que son una cifra o un código (P0-P4, Kanboard 0-3): solo en un CSV, donde se sabe que la celda es una prioridad de otra herramienta. */
const PRIORITY_CODES = new Map<string, TaskPriorityValue>([
  ["p0", "URGENTE"], ["3", "URGENTE"], ["p1", "ALTA"], ["2", "ALTA"], ["p2", "MEDIA"], ["1", "MEDIA"], ["p3", "BAJA"], ["p4", "BAJA"], ["0", "BAJA"],
]);

/** Prioridad de un texto de otra herramienta (Urgent/High/Medium/Low, P0-P4, Kanboard 0-3…), o null si no se reconoce. */
export function foreignPriority(raw: string): TaskPriorityValue | null {
  return priorityByName(raw) ?? PRIORITY_CODES.get(fold(raw)) ?? null;
}

/** Lo que tiene una fila y no cabe en una subtarea (solo título y si está hecha). */
const SUBTASK_LOSES: Field[] = ["due", "description", "assignee", "assigneeEmail", "labels", "priority", "cost", "estimatedHours", "actualHours", "start", "client"];

const TRUE_RE = /^(true|yes|si|sí|y|s|1|x|verdadero)$/i;
/** ¿Está archivada la fila? «Sí», «true»… o la fecha en que se archivó (Linear). */
const isArchivedCell = (raw: string): boolean => {
  const said = raw.trim();
  return TRUE_RE.test(said) || boxChecked(said) === true || parseDay(said) !== null || parseInstant(said) !== null;
};
/** Valores de la columna de completada (o «Resolución», de Jira) que dicen que no lo está; una fecha o cualquier otro, que sí. */
const NOT_DONE_RE = /^(?:false|falso|n|0|\d{1,2}(?:[ ,]\d+)? ?%|unresolved|unstarted|uncompleted|incomplet[eoa]|open|new|nuev[oa]|abiert[oa]|reopened|reabiert[oa]|pending|pendiente|doing|started|empezad[oa]|to ?do|por hacer|backlog|waiting|blocked|bloquead[oa]|(?:no|not|sin|en|in)(?: .*)?)$/;
/** ¿Está hecha la fila? Lo dice la columna de completada (también con una casilla, «☑») o, si va vacía («-», «N/A»), el estado. */
export const isDoneCell = (completed: string, state: string): boolean => {
  const box = boxChecked(completed);
  if (box !== null) return box;
  const said = fold(completed);
  return said && said !== "n a" ? !NOT_DONE_RE.test(said) : isDoneName(state);
};

/** Carácter que nunca va en un email: espacios, «@» y de control (un NUL rompe la consulta a la base de datos). */
const NOT_MAIL = "\\s@\\u0000-\\u001f\\u007f";
const EMAIL_RE = new RegExp(`^[^${NOT_MAIL}]+@[^${NOT_MAIL}]+\\.[^${NOT_MAIL}]+$`);
const ANGLE_RE = new RegExp(`^(.*?)\\s*<([^<>${NOT_MAIL}]+@[^<>\\s\\u0000-\\u001f\\u007f]+)>$`);
/** Personas que se leen de una celda como máximo (solo se usa una; el resto va a la descripción). */
const MAX_PEOPLE = 20;

/** Personas de una celda: «Ana, Luis», «ana@example.com», «Ana <ana@example.com>». */
function people(cell: string, emailCell: string): ForeignPerson[] {
  const out: ForeignPerson[] = [];
  const push = (email: string | null, name: string | null) => {
    if (!email && !name) return;
    if (out.some((p) => (email && p.email === email) || (!email && name && p.name?.toLowerCase() === name.toLowerCase()))) return;
    out.push({ email, name });
  };
  for (const raw of cell.split(/[;,\n]/)) {
    if (out.length >= MAX_PEOPLE) break;
    const part = raw.trim();
    if (!part) continue;
    const angle = part.length < 400 ? ANGLE_RE.exec(part) : null;
    if (angle) push(angle[2]!.toLowerCase(), cleanName(angle[1]!, 80) || null);
    else if (part.length < 400 && EMAIL_RE.test(part)) push(part.toLowerCase(), null);
    else push(null, cleanName(part, 80) || null);
  }
  const emails = emailCell.split(/[;,\n\s]+/).slice(0, MAX_PEOPLE).map((e) => e.trim().toLowerCase()).filter((e) => e.length < 400 && EMAIL_RE.test(e));
  // Un email suelto junto a un nombre suelto son la misma persona.
  if (emails.length && out.length === 1 && !out[0]!.email && emails.length === 1) out[0] = { email: emails[0]!, name: out[0]!.name };
  else for (const e of emails) push(e, null);
  return out;
}

export interface CsvOptions {
  t: T;
  timeZone?: string;
  /** Idioma de quien importa: desempata el orden día/mes cuando todas las fechas con barras son ambiguas. */
  locale?: Locale;
  /** Nombre del archivo sin extensión: nombre del proyecto. */
  fileName?: string;
  /** Cabeceras (ya con fold) que quien llama ya ha tenido en cuenta por su cuenta: no se avisa de ellas. */
  handled?: ReadonlySet<string>;
  /** Fila de la tarea madre de cada fila de datos (Todoist, que lo dice con la sangría); sin ella se busca por el título. */
  parentRows?: readonly (number | null)[];
  /** Avisar de las tareas que ya venían completadas y entran en una columna de pendientes (al crear un proyecto no se aparta ninguna). */
  warnCompleted?: boolean;
}

export const NO_TITLE_COLUMN = "El CSV no tiene una columna de título reconocible (título, title, name, summary…). Revisa la cabecera de la primera fila.";

/** Texto del error de unas comillas sin cerrar, para parseCsv. */
const openQuoteText = (t: T) => (line: number) => t("Hay unas comillas sin cerrar en la línea {line} del CSV: ciérralas (o vuelve a exportarlo) y prueba otra vez.", { line });

/**
 * Las filas de un CSV. Un importe escrito a mano sin comillas («Pintar,99,90 €», «Lijar,$1,234.56») se parte en dos campos y
 * entraba 99 (o 1): en una fila a la que le sobra justo uno, se junta otra vez si así es un importe con su moneda.
 */
export function readCsvRows(text: string, t: T): string[][] {
  const rows = parseCsv(text, undefined, FOREIGN_LIMITS.csvRows + 1, openQuoteText(t)); // + la cabecera
  const cost = rows.length && (sepLine(text)?.sep ?? detectDelimiter(text)) === "," ? mapHeaders(rows[0]!).columns.cost?.[0] : undefined;
  if (cost === undefined) return rows;
  return rows.map((row) => {
    const joined = `${row[cost]},${row[cost + 1]}`;
    return row.length === rows[0]!.length + 1 && /\p{Sc}|eur/iu.test(joined) && parseAmount(joined, null).value ? [...row.slice(0, cost), joined, ...row.slice(cost + 2)] : row;
  });
}

/** «☐ Comprar pan»: la casilla de una lista (de Google Docs, por ejemplo) no es del título; marcada, dice que está hecha. */
const TITLE_BOX = new RegExp(`^\\s*${BOX}(?=\\s*\\S)`);

/** Las filas de un CSV ya separadas (la primera es la cabecera) y con los retoques de cada herramienta (normalizeCsv, tasks.ts). */
export function parseCsvRows(rows: string[][], opts: CsvOptions): ForeignBoard {
  const { t } = opts;
  if (rows.length < 2) throw new AppError("El CSV no tiene filas de tareas (solo cabecera o está vacío).");
  const { columns, unread } = mapHeaders(rows[0]!);
  if (!columns.title) throw new AppError(NO_TITLE_COLUMN);

  const cell = (row: string[], f: Field): string => (columns[f] ?? []).map((i) => row[i] ?? "").filter((s) => s.trim() !== "").join(f === "labels" || f === "assignee" ? ", " : " ");
  const warnings: string[] = [];
  const clipped = { n: 0 };
  let badDates = 0;
  let badStarts = 0;
  let badCosts = 0;
  let badHours = 0;
  let foreignCosts = 0;
  /** Subtareas con datos que una subtarea no guarda, y cuáles son. */
  let subLosses = 0;
  const lostFields = new Set<Field>();
  let completed = 0;
  let badPriorities = 0;
  let noTitle = 0;
  let extraLabels = 0;
  /** Etiquetas de nombre demasiado largo: recortadas, dos que solo cambian al final pasan a ser la misma. */
  const longLabels = new Set<string>();

  type Row = { title: string; row: string[]; parent: string; index: number; completed: string };
  const data: Row[] = [];
  rows.slice(1).forEach((row, index) => {
    const box = TITLE_BOX.exec(cell(row, "title"))?.[0] ?? "";
    const title = cleanTitle(cell(row, "title").slice(box.length), undefined, clipped);
    if (!title) { noTitle++; return; }
    data.push({ title, row, parent: cleanTitle(cell(row, "parent")), index, completed: cell(row, "completed") || box });
  });

  // Subtareas: una fila con «tarea madre» que coincide por título con otra fila de primer nivel. Si hay varias con ese
  // título, la última de las anteriores (las herramientas exportan cada subtarea detrás de su tarea) y, si no, la primera.
  const topByTitle = new Map<string, number[]>();
  data.forEach((r, i) => {
    if (r.parent) return;
    const same = topByTitle.get(fold(r.title));
    if (same) same.push(i); else topByTitle.set(fold(r.title), [i]);
  });
  const atRow = new Map(data.map((r, i) => [r.index, i]));
  const parentOf = (r: Row, i: number): number | undefined => {
    const row = opts.parentRows?.[r.index];
    if (row != null) {
      const at = atRow.get(row);
      return at !== undefined && !data[at]!.parent ? at : undefined;
    }
    const same = topByTitle.get(fold(r.parent));
    return same?.findLast((p) => p < i) ?? same?.[0];
  };
  const subOf = new Map<number, number>();
  data.forEach((r, i) => {
    if (!r.parent) return;
    const p = parentOf(r, i);
    if (p !== undefined && p !== i) subOf.set(i, p);
  });

  // Columnas: estados distintos en el orden en que aparecen (sin contar las subtareas); las terminadas se pasan al final después.
  const columnNames: string[] = [];
  const columnIndex = new Map<string, number>();
  const hasColumn = !!columns.column;
  const columnFor = (row: string[]): number | null => {
    if (!hasColumn) return null;
    const name = cleanName(cell(row, "column"), FOREIGN_LIMITS.columnName);
    if (!name) return null;
    const key = fold(name);
    let i = columnIndex.get(key);
    if (i === undefined) { i = columnNames.length; columnIndex.set(key, i); columnNames.push(name); }
    return i;
  };

  // Un solo orden día/mes para toda la columna de fechas (decideDayOrder): no «03/04» de una manera y «03/21» de otra.
  const dates = decideDayOrder(data.filter((_, i) => !subOf.has(i)).flatMap((r) => [cell(r.row, "due"), cell(r.row, "start")]).filter(Boolean), opts.locale);

  // Lo mismo con los decimales de cada columna de cifras («1.234» y «12,5»).
  const marks = Object.fromEntries((["cost", "estimatedHours", "actualHours"] as const).map((f) => [f, columns[f] ? decimalMark(data.map((r) => cell(r.row, f))) : null]));
  const numberCell = (row: string[], f: "cost" | "estimatedHours" | "actualHours"): string | null => {
    const raw = cell(row, f);
    if (isBlankNumber(raw)) return null;
    if (f !== "cost") {
      const hours = parseHours(raw, marks[f]!);
      if (!hours) badHours++;
      return hours;
    }
    const { value, foreign } = parseAmount(raw, marks[f]!);
    if (!value) badCosts++; else if (foreign) foreignCosts++;
    return value;
  };

  const tasks: ForeignTask[] = [];
  const taskAt = new Map<number, ForeignTask>();
  const subtasks = new Map<number, { title: string; done: boolean }[]>();
  data.forEach((r, i) => {
    const { row } = r;
    if (subOf.has(i)) {
      const list = subtasks.get(subOf.get(i)!) ?? [];
      // Sin valor en la columna de completada, lo dice el estado de la fila.
      list.push({ title: r.title, done: isDoneCell(r.completed, cell(row, "column")) });
      subtasks.set(subOf.get(i)!, list);
      const lost = SUBTASK_LOSES.filter((f) => cell(row, f).trim() && !(f in marks && isBlankNumber(cell(row, f))));
      if (lost.length) subLosses++;
      lost.forEach((f) => lostFields.add(f));
      return;
    }
    const extra: string[] = [];
    const key = cleanName(cell(row, "key"), 80);
    if (key) extra.push(`_${t("Referencia original: {key}", { key })}_`);
    if (r.parent) extra.push(`_${t("Subtarea de: {name}.", { name: r.parent })}_`);
    const description = cleanMarkdown([cell(row, "description"), ...extra].filter((s) => s.trim()).join("\n\n"), undefined, clipped);

    const labels: ForeignTask["labels"] = [];
    const seen = new Set<string>();
    for (const raw of cell(row, "labels").split(/[,;\n]/)) {
      const name = cleanName(raw, FOREIGN_LIMITS.labelName);
      if (raw.trim().length > FOREIGN_LIMITS.labelName) longLabels.add(raw.trim());
      if (!name || seen.has(labelKey(name))) continue;
      seen.add(labelKey(name));
      if (labels.length >= FOREIGN_LIMITS.labelsPerTask) extraLabels++; else labels.push({ name, color: null });
    }

    let due: string | null = null;
    const dueCell = cell(row, "due");
    if (dueCell) { due = parseDay(dueCell, opts.timeZone, dates.order); if (!due) badDates++; }
    const startCell = cell(row, "start");
    let start = startCell ? parseDay(startCell, opts.timeZone, dates.order) : null;
    if (startCell && (!start || startAfterDue(start, due))) {
      start = null;
      badStarts++;
    }

    let priority: TaskPriorityValue | null = null;
    const prCell = cell(row, "priority");
    if (prCell) { priority = foreignPriority(prCell); if (!priority) badPriorities++; }

    const task: ForeignTask = {
      title: r.title, description, column: columnFor(row), archived: isArchivedCell(cell(row, "archived")),
      due, start, client: cleanName(cell(row, "client"), MAX_CLIENT) || null, labels, subtasks: [], comments: [], priority, assignees: people(cell(row, "assignee"), cell(row, "assigneeEmail")),
      cost: numberCell(row, "cost"), estimatedHours: numberCell(row, "estimatedHours"), actualHours: numberCell(row, "actualHours"),
    };
    if (opts.warnCompleted && !task.archived && isDoneCell(r.completed, "") && !isDoneName(cell(row, "column"))) completed++;
    taskAt.set(i, task);
    tasks.push(task);
  });
  let extraSubtasks = 0;
  for (const [i, list] of subtasks) {
    const task = taskAt.get(i)!;
    extraSubtasks += Math.max(0, list.length - FOREIGN_LIMITS.subtasksPerTask);
    task.subtasks = list.slice(0, FOREIGN_LIMITS.subtasksPerTask);
  }

  const unreadWarning = unreadColumnsWarning(rows, unread.filter((i) => !opts.handled?.has(fold(rows[0]![i]!))), t);
  if (unreadWarning) warnings.push(unreadWarning);
  if (noTitle) warnings.push(noTitle === 1 ? t("1 fila no tenía título y se ha ignorado.") : t("{n} filas no tenían título y se han ignorado.", { n: noTitle }));
  if (clipped.n) warnings.push(clipped.n === 1 ? t("1 texto era más largo de lo permitido y se ha recortado.") : t("{n} textos eran más largos de lo permitido y se han recortado.", { n: clipped.n }));
  const dateWarning = dates.mixed ? mixedDayOrderWarning(t, dates.order) : undefined;
  if (dateWarning) warnings.push(dateWarning);
  if (badDates) warnings.push(badDates === 1 ? t("1 fecha límite no se pudo interpretar y se ha ignorado.") : t("{n} fechas límite no se pudieron interpretar y se han ignorado.", { n: badDates }));
  if (badStarts) warnings.push(badStarts === 1 ? t("1 fecha de inicio no se pudo interpretar (o iba después de la fecha límite) y se ha ignorado.") : t("{n} fechas de inicio no se pudieron interpretar (o iban después de la fecha límite) y se han ignorado.", { n: badStarts }));
  if (subLosses) {
    const names: Partial<Record<Field, string>> = {
      due: t("fecha límite"), description: t("descripción"), assignee: t("responsable"), assigneeEmail: t("responsable"), labels: t("etiquetas"), priority: t("prioridad"),
      cost: t("coste"), estimatedHours: t("horas estimadas"), actualHours: t("horas reales"),
      start: t("fecha de inicio"), client: t("cliente"),
    };
    const fields = [...new Set(SUBTASK_LOSES.filter((f) => lostFields.has(f)).map((f) => names[f]!))].join(", ");
    warnings.push(subLosses === 1 ? t("1 subtarea traía datos que las subtareas no guardan y no se han importado: {fields}.", { fields }) : t("{n} subtareas traían datos que las subtareas no guardan y no se han importado: {fields}.", { n: subLosses, fields }));
  }
  if (completed) warnings.push(completed === 1 ? t("1 tarea ya estaba completada y ha entrado en una columna de pendientes. Revísala.") : t("{n} tareas ya estaban completadas y han entrado en una columna de pendientes. Revísalas.", { n: completed }));
  if (badPriorities) warnings.push(badPriorities === 1 ? t("1 prioridad no se reconoció y se ha ignorado.") : t("{n} prioridades no se reconocieron y se han ignorado.", { n: badPriorities }));
  if (badCosts) warnings.push(badCosts === 1 ? t("1 coste no se pudo interpretar y se ha ignorado.") : t("{n} costes no se pudieron interpretar y se han ignorado.", { n: badCosts }));
  if (badHours) warnings.push(badHours === 1 ? t("1 cifra de horas no se pudo interpretar y se ha ignorado.") : t("{n} cifras de horas no se pudieron interpretar y se han ignorado.", { n: badHours }));
  if (foreignCosts) warnings.push(foreignCosts === 1 ? t("1 coste venía en otra moneda y ha entrado con la misma cifra, en euros. Revísalo.") : t("{n} costes venían en otra moneda y han entrado con la misma cifra, en euros. Revísalos.", { n: foreignCosts }));
  if (extraLabels) warnings.push(extraLabels === 1 ? t("1 etiqueta de tarea sobraba (máximo {max} por tarea) y no se ha importado.", { max: FOREIGN_LIMITS.labelsPerTask }) : t("{n} etiquetas de tareas sobraban (máximo {max} por tarea) y no se han importado.", { n: extraLabels, max: FOREIGN_LIMITS.labelsPerTask }));
  if (longLabels.size) warnings.push(longLabelsWarning(longLabels.size, t));
  if (extraSubtasks) warnings.push(extraSubtasks === 1 ? t("1 subtarea sobraba (máximo {max} por tarea) y no se ha importado.", { max: FOREIGN_LIMITS.subtasksPerTask }) : t("{n} subtareas sobraban (máximo {max} por tarea) y no se han importado.", { n: extraSubtasks, max: FOREIGN_LIMITS.subtasksPerTask }));
  if (!tasks.length) throw new AppError("El CSV no tiene ninguna fila con título.");

  // Las columnas que cuentan como terminadas («Hecho», «Done», «Cerrado»…) van al final; cada grupo conserva su orden.
  const done = columnNames.map(isDoneName);
  const order = [...columnNames.keys()].sort((a, b) => Number(done[a]) - Number(done[b]));
  const moved = new Map(order.map((old, i) => [old, i]));
  for (const task of tasks) if (task.column !== null) task.column = moved.get(task.column)!;

  return { name: cleanName(opts.fileName ?? "", 80) || "CSV", description: "", columns: order.map((i) => columnNames[i]!), tasks, warnings, ...(dateWarning ? { dateWarning } : {}) };
}
