// Generador de release notes. Función pura: se usa en el navegador (instantáneo)
// y en los tests.

import { formatDay, isoInZone } from "./dates";
import { documentDownloadName } from "./document-kind";
import { addDays, startOfDayInZone } from "./log-range";
import { blankEmptyParagraphs, decodeEntities } from "./markdown-entities";
import { mentionsToPlain } from "./mentions";
import { fenceTracker, spacesIndent } from "./form-sections";
import { MAX_RELEASE_CONTENT, MAX_TITLE, MAX_TITLE_UNITS } from "./constants";
import { clampTitle } from "./title-clamp";
import { partSuffix } from "./zip-plan";
import { esT, type T } from "@/i18n/shared";

/**
 * Tareas que admite una release (las que el diálogo pide al servidor y despliega de una vez). Como en el plan de trabajo
 * para IA (AI_PLAN_MAX_TASKS), el mensaje del límite lleva la cifra escrita: si cambia, cámbialo también allí
 * (src/actions/releases.ts y ReleaseDialog.tsx).
 */
export const RELEASE_MAX_TASKS = 500;
/**
 * Tareas con adjuntos que admite una release (las que llevan código F1, C2… y cuyos adjuntos se copian al histórico). Su
 * mensaje también lleva la cifra escrita (src/actions/releases.ts y ReleaseDialog.tsx).
 */
export const RELEASE_MAX_ATTACHMENT_TASKS = 200;
/**
 * Código de una tarea con adjuntos que el diálogo manda al desplegar y al pedir el ZIP («R32F1», o «F1» sin número). El
 * número admite 7 cifras: la importación deja proyectos con releases hasta la 1.000.000 (releaseFloorFromImport y el
 * esquema del archivo), y la siguiente es la 1.000.001 (antes `R\d{1,5}` rechazaba los códigos desde R100000).
 */
export const RELEASE_CODE_RE = /^(R\d{1,7})?[A-Z]{1,4}\d{1,4}$/;

/**
 * Lo más largo que puede ser el texto de una release para desplegarla (lo que se guarda en el histórico). Es el mismo
 * tope que comprueba el servidor (src/actions/releases.ts): el diálogo apaga «Marcar como desplegado» por encima.
 */
export const RELEASE_CONTENT_MAX = MAX_RELEASE_CONTENT;
/**
 * Por qué una release de `n` caracteres no se despliega y qué hacer: lo dicen el botón apagado del paso 2 y el servidor
 * (antes solo el servidor, al desplegar, con «El contenido es demasiado largo.» sin cifra). Como aiPlanTooLong.
 */
export function releaseTooLong(t: T, n: number, locale: string): string {
  const nf = new Intl.NumberFormat(locale);
  return t("La release tiene {n} caracteres y en el histórico caben como mucho {max}: para desplegarla, recorta el texto o genera una con menos tareas. «Copiar todo» y las descargas .md y .txt siguen funcionando.", { n: nf.format(n), max: nf.format(RELEASE_CONTENT_MAX) });
}

interface ReleaseKind {
  id: string;
  /** Nombre que se muestra (el de serie, traducido al idioma de quien genera la release). */
  name: string;
  /**
   * Nombre guardado del tipo, si `name` es una traducción (ver localizeGeneralKind). Los códigos (R32C1) salen de este,
   * no del traducido: van en el título de las tareas y deben ser iguales en todo el equipo, use el idioma que use.
   */
  codeName?: string;
}

interface ReleaseAttachmentInput {
  /** Id del adjunto: con él, las imágenes de la descripción se enlazan a su fichero del ZIP (releaseDownloadText). */
  id?: string;
  originalName: string;
  /** false = archivo no imagen: conserva su extensión original. Por defecto true (se guarda como .webp). */
  isImage?: boolean;
}

interface ReleaseTaskInput {
  id: string;
  title: string;
  kindId: string;
  linkUrl?: string | null;
  /** Descripción en Markdown (con menciones @[Nombre](user:ID)). */
  description?: string | null;
  /** Adjuntos de la tarea, en orden de creación. */
  attachments?: ReleaseAttachmentInput[];
}

interface ReleaseInput {
  header: string;
  footer: string;
  /** Tipos en el orden en que deben aparecer las secciones. */
  kinds: ReleaseKind[];
  tasks: ReleaseTaskInput[];
  /** Número que tendrá la release en el proyecto: prefijo de los códigos (R32F1). */
  releaseNumber?: number | null;
}

/** Escapa los caracteres que romperían el texto de un enlace Markdown. */
function escapeLinkText(text: string): string {
  return text.replace(/([\[\]\\])/g, "\\$1");
}

/** Direcciones y emails que el Markdown (GFM) enlaza solo: se dejan tal cual (un «\_» dentro cambiaría el enlace). */
const AUTOLINK = /(?:https?:\/\/|www\.)[^\s<]+|[\w.+-]+@[\w-]+(?:\.[\w-]+)+/gi;

/** Letra o cifra: un «_» entre dos (`snake_case`) no da formato y se deja sin barra. */
const WORD_CHAR = /[\p{L}\p{N}]/u;
/** Lo que abriría una etiqueta HTML tras «<» (`<Select>`, `</b>`, `<!--`, `<?`): «x < 3» o «<-» se quedan como están. */
const TAG_START = /<(?=[A-Za-z/!?])/g;

/**
 * Texto de una línea (título de tarea o de subtarea) para escribirlo dentro de Markdown y que se lea igual que en la
 * tarjeta: escapa lo que daría formato o se tomaría por HTML (`<Select>`, `__init__`, `*args`, `` `x` ``, `~x~`, `[x]`,
 * `&copy;`) y lo que, al principio, lo volvería lista, cita o título (o, al final, el «#» que un título «### n.» quitaría).
 * Lo demás queda tal cual para que el texto plano (Copiar todo, .txt) se siga leyendo bien: `->`, `x < 3`, `C#`,
 * `snake_case`, menciones, emojis, y las direcciones y los emails (un «\_» dentro cambiaría el enlace). El editor con
 * barra lo muestra sin las barras (y lo vuelve a escribir a su manera: `&lt;` en vez de `\<`).
 */
export function escapeInlineMarkdown(text: string): string {
  const escape = (part: string) =>
    part
      .replace(/[\\`*~[\]]/g, "\\$&")
      .replace(/_/g, (m, i: number, all: string) => (WORD_CHAR.test(all[i - 1] ?? "") && WORD_CHAR.test(all[i + 1] ?? "") ? m : "\\_"))
      .replace(TAG_START, "\\<")
      .replace(/&(?=#?[a-z0-9]+;)/gi, "\\&");
  let out = "";
  let last = 0;
  for (const m of text.matchAll(AUTOLINK)) {
    const end = m.index + m[0].length;
    // Con «<» justo detrás, la barra de «\<» se leería como parte de la dirección: entre <…>, que la cierran.
    const closed = /^<[A-Za-z/!?]/.test(text.slice(end, end + 2)) && !m[0].includes(">");
    out += escape(text.slice(last, m.index)) + (closed ? `<${m[0]}>` : m[0]);
    last = end;
  }
  out += escape(text.slice(last));
  return out
    // «- x», «+ x», «1. x», «1) x», «> x» o «# x» al principio: sería una lista, una cita o un título dentro del punto.
    .replace(/^([-+])(?=\s|$)/, "\\$1")
    .replace(/^(\d{1,9})([.)])(?=\s|$)/, "$1\\$2")
    .replace(/^[>#]/, "\\$&")
    // «… #» al final: el cierre de un título ATX («### 2. Ver #» perdería el «#»).
    .replace(/(\s)(#+)(\s*)$/, (_m, sp: string, marks: string, tail: string) => `${sp}${marks.replace(/#/g, "\\#")}${tail}`);
}

/** Nombre de la sección de tipos desconocidos para los códigos (O1, O2…); el título de la sección se traduce. */
const OTHERS_NAME = "Otros";
const MAX_PREFIX_LETTERS = 4;

/** Solo las letras (A-Z) del nombre, en mayúsculas y sin acentos. */
function nameLetters(name: string): string {
  return name.normalize("NFD").replace(/[^a-zA-Z]/g, "").toUpperCase();
}

/**
 * Prefijo de código por tipo, en el orden de las secciones: primera letra del nombre;
 * si ya la usa un tipo anterior, las 2 primeras, luego 3, etc. (máximo 4 letras).
 */
function kindPrefixes(names: string[]): string[] {
  const used = new Set<string>();
  return names.map((name) => {
    const letters = nameLetters(name) || "X";
    let prefix = "";
    for (let n = 1; n <= Math.min(letters.length, MAX_PREFIX_LETTERS) && !prefix; n++) {
      if (!used.has(letters.slice(0, n))) prefix = letters.slice(0, n);
    }
    // Nombres agotados (p. ej. dos tipos llamados igual): se añade una letra distinta.
    for (let i = 0; !prefix && i < 26; i++) {
      const candidate = letters.slice(0, MAX_PREFIX_LETTERS - 1) + String.fromCharCode(65 + i);
      if (!used.has(candidate)) prefix = candidate;
    }
    // Más de 26 con las mismas letras: dos letras distintas al final (676 más), para no repetir un prefijo
    // ya usado y mezclar la numeración de dos tipos.
    for (let i = 0; !prefix && i < 26 * 26; i++) {
      const candidate = letters.slice(0, MAX_PREFIX_LETTERS - 2) + String.fromCharCode(65 + Math.floor(i / 26)) + String.fromCharCode(65 + (i % 26));
      if (!used.has(candidate)) prefix = candidate;
    }
    if (!prefix) prefix = letters.slice(0, MAX_PREFIX_LETTERS);
    used.add(prefix);
    return prefix;
  });
}

/**
 * Código de cada tarea (taskId → «F1»): prefijo del tipo + número correlativo por tipo,
 * en el orden en que aparecen las tareas. «Otros» (tipos desconocidos) sigue la misma regla.
 * Con el número de la release, el código lo lleva delante: «R32F1».
 */
export function computeReleaseCodes(
  kinds: ReleaseKind[],
  tasks: Pick<ReleaseTaskInput, "id" | "kindId">[],
  releaseNumber?: number | null,
): Map<string, string> {
  const release = releaseNumber ? `R${releaseNumber}` : "";
  const prefixes = kindPrefixes([...kinds.map((k) => k.codeName ?? k.name), OTHERS_NAME]);
  const prefixByKind = new Map(kinds.map((k, i) => [k.id, prefixes[i]!]));
  const othersPrefix = prefixes[kinds.length]!;
  const counters = new Map<string, number>();
  const codes = new Map<string, string>();
  for (const t of tasks) {
    const prefix = prefixByKind.get(t.kindId) ?? othersPrefix;
    const n = (counters.get(prefix) ?? 0) + 1;
    counters.set(prefix, n);
    codes.set(t.id, `${release}${prefix}${n}`);
  }
  return codes;
}

/**
 * Código de release al principio de un título («R3F1: Respuesta» → R3 + F + 1), para explicarlo al pasar el ratón en la
 * tarjeta. Solo el primero (con «R5F1: R3F2: …», el de la última release). Sin código, null.
 */
export function splitReleaseCode(title: string): { code: string; release: number; letters: string; order: number; rest: string } | null {
  const m = /^R(\d{1,7})([A-Z]{1,4})(\d{1,4})(?=: )/.exec(title);
  if (!m) return null;
  return { code: m[0], release: Number(m[1]), letters: m[2]!, order: Number(m[3]), rest: title.slice(m[0].length) };
}

/**
 * Título de una tarea al desplegarla: «R3F1: Respuesta». El código nuevo siempre se antepone (si ya
 * había otro, queda detrás: «R5F1: R3F2: Respuesta») y, si no cabe en el máximo, se recorta el final
 * del título original.
 */
export function titleWithReleaseCode(title: string, code: string, max = MAX_TITLE): string {
  const prefix = `${code}: `;
  if (prefix.length >= max) return prefix.slice(0, max);
  // Mismo recorte que al guardar (caracteres visibles): sin dejar a medias una mención @[Nombre](user:ID) ni un emoji.
  return prefix + clampTitle(title, max - prefix.length, MAX_TITLE_UNITS - prefix.length).value;
}

/**
 * Nombres de fichero de los adjuntos de una tarea: `${código}_${nombre}.webp` (las imágenes
 * se guardan convertidas a WebP; el resto conserva su extensión), saneados y con `-2`, `-3`… si se repiten. Mismo orden que la entrada.
 */
export function attachmentFileNames(code: string, attachments: ReleaseAttachmentInput[]): string[] {
  return namedAttachmentFiles(code ? `${code}_` : "", attachments);
}

/**
 * Lo mismo sin código delante (`${nombre}.webp`): los adjuntos del ZIP de un plan de trabajo para IA van en una carpeta
 * por tarea (`adjuntos/03-titulo/…`), así que el nombre no necesita el código.
 */
export function plainAttachmentFileNames(attachments: ReleaseAttachmentInput[]): string[] {
  return namedAttachmentFiles("", attachments);
}

/**
 * Bytes (UTF-8) que puede ocupar un nombre de adjunto sin su extensión ni el «-2», «-3»… de los repetidos. Con la
 * extensión (como mucho 12 caracteres) y el número queda por debajo de los 255 bytes por nombre de casi todos los sistemas
 * de ficheros (el nombre original admite 120 caracteres, que en chino o con emojis pasaban de 360 bytes: «File name too
 * long» al descomprimir el ZIP).
 */
const NAME_BASE_BYTES = 180;

/** Nombres que Windows reserva para dispositivos (también con extensión: «CON.txt», y COM¹…LPT³): no se pueden crear allí. */
const WINDOWS_RESERVED = /^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])$/i;

/** Corta un texto a `max` bytes en UTF-8 sin partir ningún carácter. */
function cutUtf8(text: string, max: number): string {
  let bytes = 0;
  let out = "";
  for (const ch of text) {
    const cp = ch.codePointAt(0)!;
    bytes += cp < 0x80 ? 1 : cp < 0x800 ? 2 : cp < 0x10000 ? 3 : 4;
    if (bytes > max) break;
    out += ch;
  }
  return out;
}

function namedAttachmentFiles(prefix: string, attachments: ReleaseAttachmentInput[]): string[] {
  const taken = new Set<string>();
  return attachments.map((a) => {
    const isImage = a.isImage ?? true;
    // De una imagen solo se quita una extensión de imagen («Plano v1.2 final» se queda entero); la suya (.webp) va abajo.
    const base = isImage ? documentDownloadName(a.originalName, "IMAGE").slice(0, -".webp".length) : a.originalName.replace(/\.[^.]+$/, "");
    const cleaned = cutUtf8(`${prefix}${base}`.replace(/\s+/g, "_").replace(/[^\p{L}\p{N}._-]/gu, "_"), NAME_BASE_BYTES);
    // Sin puntos ni espacios al final: Windows los quita («informe.» chocaría con «informe»). Así «.» o «..», que serían
    // rutas especiales dentro del ZIP («adjuntos/03-x/..»), quedan vacíos y se sustituyen.
    const safe = cleaned.replace(/[. ]+$/, "") || "adjunto";
    // CON, NUL, LPT1…: con «_» delante, para que el ZIP se pueda descomprimir en Windows.
    const clean = WINDOWS_RESERVED.test(safe.split(".")[0]!) ? `_${safe}` : safe;
    // Extensión original (saneada) para los no imagen; .webp para las imágenes.
    const ext = isImage ? "webp" : (/\.([^.]+)$/.exec(a.originalName)?.[1] ?? "").replace(/[^\p{L}\p{N}]/gu, "").slice(0, 12);
    const suffix = ext ? `.${ext}` : "";
    let name = `${clean}${suffix}`;
    // Se compara sin distinguir mayúsculas: hay sistemas de ficheros que tampoco lo hacen.
    for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${clean}-${n}${suffix}`;
    taken.add(name.toLowerCase());
    return name;
  });
}

export function formatReleaseLine(task: Pick<ReleaseTaskInput, "title" | "linkUrl">, code?: string, t: T = esT): string {
  const title = mentionsToPlain(task.title).replace(/\s+/g, " ").trim();
  const link = task.linkUrl ? ` ([${escapeLinkText(t("enlace"))}](<${task.linkUrl.replace(/[<>]/g, "")}>))` : "";
  return `- ${code ? `**${code}** · ` : ""}${escapeInlineMarkdown(title)}${link}`;
}

/** Nombre en el ZIP de cada adjunto de la tarea (por su id), el mismo que el de attachmentFileNames. Sin id, no sale. */
export function attachmentFileMap(code: string, attachments: ReleaseAttachmentInput[]): Map<string, string> {
  const names = attachmentFileNames(code, attachments);
  const map = new Map<string, string>();
  for (const [i, a] of attachments.entries()) if (a.id) map.set(a.id, names[i]!);
  return map;
}

/** Imagen de Markdown con su texto y su dirección (`![texto](dirección)`, la dirección sin espacios ni paréntesis). */
const MD_IMAGE = /!\[((?:\\.|[^\\[\]\n])*)\]\(\s*(<[^<>\n]*>|[^\s()<>]+)(?:\s+(?:"[^"\n]*"|'[^'\n]*'))?\s*\)/g;
const APP_ATTACHMENT = /^(?:https?:\/\/[^/\s]+)?\/api\/attachments\/([^/?#\s]+)/;
/** Fila de tabla, cita o elemento de lista: partir la línea para sacar la imagen rompería la tabla, la cita o la lista. */
const KEEPS_LINE = /^\s*(?:\||>|(?:[-*+]|\d+[.)])\s)/;

/**
 * La línea «Adjuntos:» de cada tarea, sin las imágenes que su descripción ya muestra enlazadas a su fichero del ZIP (como
 * hace el plan para IA); si era todo lo que decía, la línea (y su línea en blanco) no sale. Una tarea es su línea «- …» y
 * lo sangrado que la sigue (la descripción va antes de los adjuntos desde la v1.84; en textos anteriores, después: se
 * mira todo el bloque). Solo en lo que se descarga: «Copiar todo» y el histórico no cambian.
 */
function withoutCitedAttachments(lines: string[], files: ReadonlyMap<string, string>, t: T): string[] {
  const prefix = `  ${t("Adjuntos")}: `;
  const out: string[] = [];
  let i = 0;
  while (i < lines.length) {
    // Bloque: una línea sin sangría y las siguientes sangradas o en blanco.
    let end = i + 1;
    while (end < lines.length && (!lines[end]!.trim() || /^\s/.test(lines[end]!))) end++;
    const block = lines.slice(i, end);
    const cited = new Set<string>();
    const code = fenceTracker();
    for (const l of block) {
      if (code.next(l) || l.startsWith(prefix) || !l.includes("](")) continue;
      // matchAll parte del lastIndex que dejó otro uso de la expresión (global): se clona limpia.
      for (const m of l.matchAll(new RegExp(MD_IMAGE))) {
        const file = files.get(APP_ATTACHMENT.exec(m[2]!.startsWith("<") ? m[2]!.slice(1, -1) : m[2]!)?.[1] ?? "");
        if (file) cited.add(file);
      }
    }
    for (let j = 0; j < block.length; j++) {
      const line = block[j]!;
      if (!line.startsWith(prefix) || cited.size === 0) {
        out.push(line);
        continue;
      }
      const names = line.slice(prefix.length).split(", ");
      const rest = names.filter((n) => !cited.has(n));
      if (rest.length === names.length) out.push(line);
      else if (rest.length) out.push(`${prefix}${rest.join(", ")}`);
      // Sin la línea, tampoco su línea en blanco: la de antes (va al final de la tarea) o, si no la hay, la de después.
      else if (out.at(-1) === "" && j > 0) out.pop();
      else if (block[j + 1] === "") j++;
    }
    i = end;
  }
  return out;
}

/**
 * Texto de la release tal como se descarga (.md y .txt). Las imágenes de la descripción apuntan a `/api/attachments/…`, un
 * enlace de Pizarro que fuera de la app no abre. Cada una va en su propia línea (con la sangría de su línea; en una fila de
 * tabla, una cita o un elemento de lista se queda en la misma línea, separada por un espacio del texto anterior) y:
 * si su adjunto va en el ZIP (`files`, id → nombre del fichero), como imagen con la ruta relativa del fichero, que queda
 * junto al texto al descomprimir (y la línea «Adjuntos:» de la tarea ya no la repite); si no, como texto «[imagen: nombre]». Las imágenes de otros sitios no cambian, ni lo que
 * va dentro de un bloque de código. `t`: idioma de quien lo descarga.
 */
export function releaseDownloadText(text: string, files: ReadonlyMap<string, string>, t: T = esT): string {
  /** Lo que se escribe en lugar de una imagen de Pizarro; null si es de otro sitio (no cambia). */
  const appImage = (alt: string, dest: string): string | null => {
    const appId = APP_ATTACHMENT.exec(dest.startsWith("<") ? dest.slice(1, -1) : dest)?.[1];
    if (!appId) return null;
    const file = files.get(appId);
    const label = alt.replace(/\\(.)/g, "$1").trim();
    return file ? `![${alt}](${file})` : label ? `[${t("imagen")}: ${label}]` : `[${t("imagen")}]`;
  };
  const code = fenceTracker();
  const out: string[] = [];
  for (const line of withoutCitedAttachments(text.split("\n"), files, t)) {
    if (code.next(line) || !line.includes("](")) {
      out.push(line);
      continue;
    }
    // Una imagen que es un enlace ([![a](…)](…)) tampoco se saca de su línea: el enlace se partiría.
    if (KEEPS_LINE.test(line) || /\[\s*!\[/.test(line)) {
      out.push(line.replace(MD_IMAGE, (whole: string, alt: string, dest: string, at: number) => {
        const image = appImage(alt, dest);
        if (image === null) return whole;
        return at > 0 && !/[\s[]/.test(line[at - 1]!) ? ` ${image}` : image;
      }));
      continue;
    }
    const indent = /^\s*/.exec(line)![0];
    const pieces: string[] = [];
    let rest = line;
    let changed = false;
    // El texto de antes y de después de cada imagen, cada uno en su línea.
    for (;;) {
      MD_IMAGE.lastIndex = 0;
      let found: RegExpExecArray | null = null;
      let image: string | null = null;
      while (image === null && (found = MD_IMAGE.exec(rest))) image = appImage(found[1]!, found[2]!);
      if (!found || image === null) break;
      changed = true;
      const before = rest.slice(0, found.index).trimEnd();
      if (before.trim()) pieces.push(before, "");
      pieces.push(`${indent}${image.trimStart()}`, "");
      rest = rest.slice(found.index + found[0].length).trimStart();
      if (!rest) break;
      rest = `${indent}${rest}`;
    }
    if (!changed) {
      out.push(line);
      continue;
    }
    if (rest.trim()) pieces.push(rest);
    else if (pieces.at(-1) === "") pieces.pop();
    out.push(...pieces);
  }
  return out.join("\n");
}

/** Comienzo de un bloque HTML que no acaba en una línea en blanco (CommonMark, tipos 1 a 5), como en el plan para IA. */
export const HTML_BLOCK = /^( {0,3})(<(?:!--|\?|!\[CDATA\[|![A-Za-z]|(?:pre|script|style|textarea)(?=[\s>]|$)))/i;

/** Descripción sangrada 2 espacios: menciones en texto plano, sin espacios finales ni líneas en blanco repetidas. */
function formatReleaseDescription(description: string | null | undefined): string[] {
  const lines: string[] = [];
  // Descripciones guardadas por versiones anteriores del editor pueden traer `-&gt;` en vez de `->`.
  for (const raw of decodeEntities(mentionsToPlain(description ?? "")).split(/\r\n|\r|\n/)) {
    // La sangría, en espacios: con los dos que se ponen delante, un tabulador medía menos y «→```» cerraba un bloque que aquí seguía abierto.
    const line = spacesIndent(raw.trimEnd());
    if (!line && (lines.length === 0 || lines.at(-1) === "")) continue;
    lines.push(line);
  }
  while (lines.at(-1) === "") lines.pop();
  // Un bloque de código sin cerrar se tragaría la línea de adjuntos y las tareas siguientes: se cierra con su misma marca.
  // Mismo criterio que el plan para IA (fenceTracker): «```js» no cierra; el cierre lleva la sangría de la
  // apertura (dentro de una lista, sin ella abriría otro bloque).
  const code = fenceTracker();
  lines.forEach((l, i) => {
    // Un comentario HTML, un <pre>… que no se cierra escondía la línea de adjuntos: fuera del código, su «<» se escapa.
    if (code.next(l)) return;
    const html = HTML_BLOCK.exec(l);
    if (!html) return;
    const end = html[2]!.startsWith("<!--") ? "-->" : html[2]!.startsWith("<?") ? "?>" : /^<!\[/.test(html[2]!) ? "]]>" : html[2]!.startsWith("<!") ? ">" : /<\/(?:pre|script|style|textarea)>/i;
    if (!lines.slice(i).some((x, j) => (typeof end === "string" ? (j ? x : x.slice(html[0].length)).includes(end) : end.test(x)))) lines[i] = l.replace(HTML_BLOCK, "$1\\$2");
  });
  const closing = code.closing();
  if (closing !== null) lines.push(closing);
  return lines.map((l) => (l ? `  ${l}` : ""));
}

/**
 * Línea de la tarea + descripción + adjuntos (desde la v1.84 la descripción va primero; una lista o una cita al final de la
 * descripción no se queda la línea de adjuntos porque va en su propio párrafo, y un bloque de código sin cerrar se
 * cierra), cada parte en su párrafo dentro del punto (línea en blanco + sangría). Sin la línea en blanco, en Markdown la
 * línea siguiente se unía al párrafo del título y la descripción salía seguida de él en el histórico y al copiar. (Un salto
 * forzado no sirve: el editor con barra lo vuelve a escribir sin sangría.)
 */
function formatReleaseTask(task: ReleaseTaskInput, code: string, t: T): string {
  const parts = [formatReleaseLine(task, code, t)];
  const description = formatReleaseDescription(task.description);
  if (description.length) parts.push(description.join("\n"));
  if (task.attachments?.length) parts.push(`  ${t("Adjuntos")}: ${attachmentFileNames(code, task.attachments).join(", ")}`);
  return parts.join("\n\n");
}

/** Secciones por tipo (sin título, cabecera ni pie). */
function buildSections(input: Pick<ReleaseInput, "kinds" | "tasks" | "releaseNumber">, t: T): string[] {
  const parts: string[] = [];
  const codes = computeReleaseCodes(input.kinds, input.tasks, input.releaseNumber);
  const line = (task: ReleaseTaskInput) => formatReleaseTask(task, codes.get(task.id)!, t);
  const known = new Set(input.kinds.map((k) => k.id));
  for (const kind of input.kinds) {
    const items = input.tasks.filter((t) => t.kindId === kind.id);
    if (items.length) parts.push([`### ${escapeInlineMarkdown(kind.name)}`, ...items.map(line)].join("\n"));
  }
  const others = input.tasks.filter((task) => !known.has(task.kindId));
  if (others.length) parts.push([`### ${t("Otros")}`, ...others.map(line)].join("\n"));
  if (input.tasks.length === 0) parts.push(`_${t("Sin tareas seleccionadas.")}_`);
  return parts;
}

/**
 * Texto de una plantilla de cabecera o pie tal como entra en la release. El editor con barra las guardaba con
 * `&lt;`, `&gt;` o `&amp;` (como las descripciones, que también se decodifican): en el texto plano de la release salen
 * los caracteres reales. Lo mismo con los párrafos vacíos (`&nbsp;`).
 */
export function releaseTemplateText(raw: string): string {
  // Sus párrafos vacíos («&nbsp;»), como una línea en blanco: decodificados, eran una línea con un espacio.
  return decodeEntities(blankEmptyParagraphs(raw)).trim();
}

/**
 * Orden: cabecera, secciones, pie. El título de la release no forma parte del texto. `t`: idioma de quien la genera
 * (secciones fijas como «Otros», «Adjuntos», «enlace»); sin él, en español.
 */
export function buildReleaseMarkdown(input: ReleaseInput, t: T = esT): string {
  const header = releaseTemplateText(input.header);
  const footer = releaseTemplateText(input.footer);
  return [header, ...buildSections(input, t), footer].filter(Boolean).join("\n\n") + "\n";
}

/**
 * Cambia la cabecera (o el pie) de un texto ya editado: si el bloque anterior sigue
 * intacto se sustituye; si no, el nuevo se añade al principio (cabecera) o al final (pie).
 */
export function swapTemplateBlock(text: string, previous: string, next: string, where: "start" | "end"): string {
  // Igual que al generar el texto (buildReleaseMarkdown): si no, la cabecera con `&lt;` no se encontraba para cambiarla.
  const prev = releaseTemplateText(previous);
  const nxt = releaseTemplateText(next);
  if (prev) {
    // Solo si sigue en sus propias líneas: esas palabras dentro de una tarea («Cambios» en «Cambios en el informe») no son la cabecera.
    const own = (i: number) => (i === 0 || text[i - 1] === "\n") && (i + prev.length === text.length || text[i + prev.length] === "\n");
    let idx = where === "start" ? text.indexOf(prev) : text.lastIndexOf(prev);
    while (idx >= 0 && !own(idx)) idx = where === "start" ? text.indexOf(prev, idx + 1) : idx === 0 ? -1 : text.lastIndexOf(prev, idx - 1);
    if (idx >= 0) {
      const before = text.slice(0, idx);
      const after = text.slice(idx + prev.length);
      if (!nxt) {
        // Quitar también la línea en blanco que lo separaba del resto.
        if (where === "start") {
          const head = before.replace(/\s+$/, "");
          const tail = after.replace(/^\s+/, "");
          return head && tail ? `${head}\n\n${tail}` : head ? `${head}\n` : tail;
        }
        return before.replace(/\s+$/, "") + after.replace(/^\s+/, "\n");
      }
      return before + nxt + after;
    }
  }
  if (!nxt) return text;
  if (where === "start") {
    const rest = text.replace(/^\s+/, "");
    return rest ? `${nxt}\n\n${rest}` : `${nxt}\n`;
  }
  return `${text.replace(/\s+$/, "")}\n\n${nxt}\n`;
}

/**
 * Título por defecto, con la fecha como en el resto de la app y en el idioma de la persona (`locale` de Intl):
 * «Release 18 oct 2026 · Proyecto» / «Release Oct 18, 2026 · Proyecto». Si ya hay releases desplegadas ese día, se indica
 * el ordinal tras la fecha: «Release 18 oct 2026 (2) · Proyecto». Nada depende de este formato: el histórico se ordena por
 * `deployedAt`, el buscador busca en el título tal cual y los nombres de los ficheros llevan su propia fecha ISO.
 */
export function defaultReleaseTitle(dayIso: string, projectName: string, releasesToday = 0, locale = "es-ES"): string {
  const n = Math.max(0, Math.floor(releasesToday)) + 1;
  return `Release ${formatDay(dayIso, undefined, locale)}${n > 1 ? ` (${n})` : ""} · ${projectName}`;
}

/**
 * Instantes UTC [inicio, fin) del día local `dayIso` (YYYY-MM-DD) en la zona horaria dada. El cálculo es el mismo que el
 * del intervalo de la descarga de logs (startOfDayInZone, también en los cambios de hora).
 */
export function zonedDayRange(dayIso: string, timeZone: string): { start: Date; end: Date } {
  return { start: startOfDayInZone(dayIso, timeZone), end: startOfDayInZone(addDays(dayIso, 1), timeZone) };
}

/** Trozo de nombre de fichero: espacios y símbolos a «_», sin repetidos ni en los extremos. */
function fileNamePart(text: string, max: number): string {
  return text
    .replace(/\s+/g, "_")
    .replace(/[^\p{L}\p{N}._-]/gu, "_")
    .replace(/_{2,}/g, "_")
    .replace(/^[_.-]+|[_.-]+$/g, "")
    .slice(0, max)
    .replace(/[_.-]+$/, "");
}

/**
 * Nombre del ZIP de adjuntos de una release, el mismo desde el diálogo de generarla y desde el histórico:
 * `release-2026-11-11-R12-Proyecto-adjuntos.zip` (fecha del despliegue en la zona de la app, número de la release y
 * proyecto), con «-1de3», «-2de3»… si va en varios paquetes. El número coincide con el de los códigos (R12F1_…) de los
 * ficheros de dentro; sin número o sin proyecto, se omiten. En inglés, `…-attachments.zip` y «-1of3»: el sufijo va en
 * el idioma de quien lo descarga (no es un texto del diccionario: forma parte del nombre del fichero).
 */
export function releaseZipName(opts: { day: string; number?: number | null; project?: string | null }, part = 1, total = 1, locale: "es" | "en" = "es"): string {
  const project = fileNamePart(opts.project ?? "", 60);
  const pieces = ["release", opts.day, opts.number ? `R${opts.number}` : "", project].filter(Boolean);
  return `${pieces.join("-")}-${locale === "en" ? "attachments" : "adjuntos"}${partSuffix(part, total, locale)}.zip`;
}

/**
 * Nombre del ZIP de adjuntos de un plan de trabajo para IA: `plan-2026-11-23-v3-Proyecto-adjuntos.zip` (fecha, versión del
 * documento y proyecto; con «-1de3»… si va en varios paquetes). En inglés `…-attachments.zip` y «-1of3».
 */
export function aiPlanZipName(opts: { day: string; version?: number | null; project?: string | null }, part = 1, total = 1, locale: "es" | "en" = "es"): string {
  const project = fileNamePart(opts.project ?? "", 60);
  const pieces = ["plan", opts.day, opts.version ? `v${opts.version}` : "", project].filter(Boolean);
  return `${pieces.join("-")}-${locale === "en" ? "attachments" : "adjuntos"}${partSuffix(part, total, locale)}.zip`;
}

/** Fecha en formato YYYY-MM-DD: en la zona horaria indicada (la de la app) o, sin ella, la local del navegador. */
export function isoDate(date = new Date(), timeZone?: string): string {
  if (timeZone) return isoInZone(date, timeZone);
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/**
 * Nombre del .md o .txt de una release, con las mismas piezas que el ZIP de sus adjuntos:
 * `release-2026-11-11-R12-Proyecto.md`. Sin número (aún no se sabe) o sin proyecto, se omiten.
 */
export function releaseFileName(opts: { day: string; number?: number | null; project?: string | null }, ext: "md" | "txt"): string {
  const project = fileNamePart(opts.project ?? "", 60);
  return `${["release", opts.day, opts.number ? `R${opts.number}` : "", project].filter(Boolean).join("-")}.${ext}`;
}

/** Siguiente cadencia de una tarea fija (cada cuántas releases entra: 1 = todas, 2 = las pares, 3 = múltiplos de 3) al pulsar el interruptor: 1 → 2 → 3 → 1. */
export function nextEvergreenEvery(every: number): number {
  return every === 1 ? 2 : every === 2 ? 3 : 1;
}

/** ¿Le toca a una tarea fija con esa cadencia entrar en la release con ese número? */
export function evergreenDue(releaseNumber: number, every: number): boolean {
  return every <= 1 || releaseNumber % every === 0;
}

/** Cuántas releases faltan para que le toque a una tarea fija con esa cadencia: 0 = la release con ese número, 1 = la siguiente… */
export function releasesUntilDue(releaseNumber: number, every: number): number {
  if (every <= 1) return 0;
  return (every - (releaseNumber % every)) % every;
}
