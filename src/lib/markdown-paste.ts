// Detecta si un texto plano pegado «parece» Markdown (para convertirlo en el editor con formato).

const MARKDOWN_HINT =
  /(\*\*[^*\n]+\*\*|~~[^~\n]+~~|\+\+[^+\n]+\+\+|(?<![\w*])\*[^*\s][^*\n]*\*(?![\w*])|`[^`\n]+`|\[[^\]\n]+\]\([^)\s]+\)|^ {0,3}#{1,6}[ \t]+\S|^[ \t]*[-*+][ \t]+\S|^[ \t]*\d+[.)][ \t]+\S|^[ \t]*>[ \t]+\S|^ {0,3}(?:```|~~~)|^[ \t]*\|?[ \t]*:?-{3,}:?[ \t]*\|)/m;

export function looksLikeMarkdown(text: string): boolean {
  return MARKDOWN_HINT.test(text);
}

/** Etiquetas que solo envuelven texto: no aportan formato (los teclados y navegadores móviles las añaden al copiar texto plano). */
const WRAPPER_TAGS = new Set(["html", "head", "body", "meta", "title", "div", "span", "p", "br", "font"]);

/** Estilos en línea que sí son formato real (negrita, cursiva, subrayado, tachado). */
const FORMAT_STYLE = /font-weight\s*:\s*(bold|[6-9]00)|font-style\s*:\s*italic|text-decoration[^;"']*(underline|line-through)/i;

/**
 * ¿Este HTML del portapapeles es solo texto envuelto (div/span/p/br/meta) sin formato real?
 * Con listas, títulos, enlaces, negrita, código, tablas o imágenes devuelve false.
 */
export function isPlainWrapperHtml(html: string): boolean {
  const body = html.replace(/<!--[\s\S]*?-->/g, "").replace(/<(style|script)\b[\s\S]*?<\/\1\s*>/gi, "");
  const tag = /<\/?([a-zA-Z][a-zA-Z0-9-]*)\b([^>]*)>/g;
  for (let m = tag.exec(body); m; m = tag.exec(body)) {
    if (!WRAPPER_TAGS.has(m[1]!.toLowerCase())) return false;
    if (FORMAT_STYLE.test(m[2]!)) return false;
  }
  return true;
}

/** Un texto alternativo que es solo emojis (con sus tonos, banderas y teclas numéricas). */
const ONLY_EMOJI = /^(?=.*[\p{Extended_Pictographic}\p{Regional_Indicator}\u20e3])(?:\p{Extended_Pictographic}|\p{Emoji_Component}|[\ufe0e\ufe0f\u200d\u20e3])+$/u;

/**
 * Los emojis que llegan como imágenes (Gmail, WhatsApp Web), como texto: su texto alternativo es el propio emoji. Las
 * demás imágenes no se tocan.
 */
export function emojiImages(html: string): string {
  return html.replace(/<img\b[^>]*>/gi, (img) => {
    const alt = /\salt\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(img);
    const text = (alt?.[1] ?? alt?.[2] ?? "").trim();
    return ONLY_EMOJI.test(text) ? text : img;
  });
}

/** Señas de que una línea sangrada es de un programa (traza, configuración, código) y no de una carta, una firma o un poema. */
const CODE_LINE = new RegExp(
  [
    /^at\s+\S/, // «at connect (db.js:10:5)»
    /^\.\.\. \d+ more$/,
    /^(?:- )?["']?[a-z_$][\w$./-]*["']?\s*(?::(?:\s|$)|=)/, // «puerto: 80», «- name: web», «total = 3»
    /^"[^"]*"\s*:/,
    /^(?:- )?["'][^"']*["'],?$/,
    /^(?:return|elif|echo|const|def|FROM|WHERE|JOIN|VALUES)\b/,
    /[{}\\]$|^\w+;$|^[{}[\])<$]|^\/\/|=>|[=!<>]=|\w\(|\w_\w|[│├└]|[A-Za-z]:\d|\d:\d\d:\d\d|\bline \d/,
  ].map((r) => r.source).join("|"),
);
/** Una línea de traza de error: con dos ya no hay duda, aunque el resto parezca Markdown. */
const TRACE_LINE = /^(?:at [^\s(]+ ?\(|File "[^"]*", line \d)/;
/** Una línea que en Markdown sería de lista. */
const LIST_LINE = /^(?:[-*+]|\d{1,9}[.)])[ \t]/;

const isIndented = (line: string) => /^(?:\t| {2,})/.test(line);
const nonEmptyLines = (text: string) => text.split(/\r\n?|\n/).filter((l) => l.trim());

/**
 * ¿Es texto con sus líneas ya colocadas (un registro, una traza de error, un trozo de configuración)? Varias líneas y,
 * después de la primera, alguna sangrada con un tabulador o dos espacios o más; al menos la mitad de las sangradas, con
 * señas de código (CODE_LINE). No lo son una firma, una dirección, un poema ni los párrafos con sangría.
 */
export function looksPreformatted(text: string): boolean {
  const indented = nonEmptyLines(text).slice(1).filter(isIndented).map((l) => l.trim());
  return indented.length > 0 && indented.filter((l) => CODE_LINE.test(l)).length * 2 >= indented.length;
}

/**
 * Lo mismo para un texto que además parece Markdown: un docker-compose.yml (sus «- "80:80"») o una traza con «* » entraban
 * como listas, con lo demás en una sola línea. Con dos líneas de traza, siempre; si no, cuando no empieza por una lista o un
 * título, no lleva otras marcas y casi todo lo sangrado que no es de lista (dos líneas o más) tiene señas de código.
 */
function looksPreformattedMarkdown(text: string): boolean {
  if (/^ {0,3}(?:```|~~~)/m.test(text)) return false;
  const lines = nonEmptyLines(text);
  const indented = lines.slice(1).filter(isIndented).map((l) => l.trim());
  if (indented.filter((l) => TRACE_LINE.test(l)).length >= 2) return true;
  if (LIST_LINE.test(lines[0]!.trim()) || /\*\*[^*\n]+\*\*|~~[^~\n]+~~|\[[^\]\n]+\]\([^)\s]+\)|^ {0,3}(?:#{1,6}|>)[ \t]/m.test(text)) return false;
  const rest = indented.filter((l) => !LIST_LINE.test(l) || CODE_LINE.test(l));
  return rest.length >= 2 && rest.filter((l) => CODE_LINE.test(l)).length * 4 >= rest.length * 3;
}

/** Principio de un bloque de Markdown (título, cita, lista, línea separadora, HTML): la línea no sigue a la de arriba. */
const BLOCK_START = /^[ \t]*(?:#{1,6}[ \t]|>|[-*+][ \t]|[-*+]$|1[.)][ \t]|<|(?:[-*_][ \t]*){3,}$)/;
const TABLE_RULE = /^[ \t]*\|?[ \t]*:?-+:?[ \t]*(?:\|[ \t]*:?-+:?[ \t]*)*\|?[ \t]*$/;

/**
 * ¿Las líneas de este párrafo están cortadas a un ancho fijo (un .md a 80 columnas)? Entonces los cortes caen donde la palabra
 * siguiente ya no cabía (la mitad como poco: lo retocado después deja alguna corta), y las líneas se juntan. Con dos líneas
 * y un punto al final de la primera, no se sabe: no.
 */
function isWrapped(lines: string[]): boolean {
  const width = Math.max(...lines.map((l) => l.length));
  if (lines.length < 2 || width < 50 || width > 140) return false;
  if (lines.length === 2 && /[.:;!?…]$/.test(lines[0]!.trimEnd())) return false;
  if (lines.slice(0, -1).some((l) => l.trimEnd().length < width * 0.65)) return false;
  return lines.slice(1).filter((l, i) => lines[i]!.trimEnd().length + 1 + (/^\S+/.exec(l.trimStart())?.[0].length ?? 0) > width).length * 2 >= lines.length - 1;
}

/**
 * Los saltos de línea de un texto pegado que parece Markdown, tal como se veían. En Markdown una línea debajo de otra sigue
 * el mismo párrafo, y unos mensajes de WhatsApp con un «*sí*», o una nota con una línea «- pan», acababan en un solo renglón
 * (y lo escrito debajo de una lista, dentro de su último punto). Lo cortado a un ancho fijo se junta, como siempre.
 */
export function keepLineBreaks(text: string): string {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const out: string[] = [];
  let fence = "";
  // Párrafo en curso (sus líneas en `out`) y si cuelga de una lista o de una cita.
  let para: number[] = [];
  let holder = false;
  const close = () => {
    if (para.length > 1 && !isWrapped(para.map((i) => out[i]!))) for (const i of para.slice(0, -1)) if (!/(?: {2,}|\\)$/.test(out[i]!)) out[i] = `${out[i]!.trimEnd()}  `;
    para = [];
    holder = false;
  };
  for (let n = 0; n < lines.length; n++) {
    const line = lines[n]!;
    const mark = /^[ \t]*(?:[-*+][ \t]+|\d{1,9}[.)][ \t]+)?(`{3,}|~{3,})/.exec(line)?.[1];
    if (fence) {
      if (mark && mark[0] === fence[0] && mark.length >= fence.length && !line.trim().slice(mark.length).trim()) fence = "";
      out.push(line);
      continue;
    }
    // Vallas, líneas vacías, tablas y código sangrado: fuera de los párrafos.
    if (mark || !line.trim() || (line.includes("|") && (TABLE_RULE.test(lines[n + 1] ?? "") || TABLE_RULE.test(line))) || (!para.length && /^(?: {4}|\t)/.test(line) && !LIST_LINE.test(line.trim()))) {
      close();
      if (mark) fence = mark;
      out.push(line);
      if (line.includes("|") && !mark && line.trim()) while (n + 1 < lines.length && lines[n + 1]!.trim()) out.push(lines[++n]!);
      continue;
    }
    const inList = para.length > 0 && LIST_LINE.test(out[para[0]!]!.trim());
    if (BLOCK_START.test(line) || (inList && LIST_LINE.test(line.trim()))) {
      close();
      out.push(line);
      if (/^[ \t]*(?:[-*+]|\d{1,9}[.)])[ \t]+\S/.test(line) || /^[ \t]*>[ \t]*[^\s>#]/.test(line)) { para = [out.length - 1]; holder = true; }
      continue;
    }
    // Sin sangría debajo de un punto de una lista o de una cita: es texto de fuera, salvo que esté cortado a un ancho fijo.
    if (holder && !/^[ \t]/.test(line) && !isWrapped([...para.map((i) => out[i]!), line])) {
      close();
      out.push("");
    }
    // «=====» o «-----» debajo de un texto: título (Setext).
    if (para.length && /^ {0,3}(?:=+|-+)[ \t]*$/.test(line)) { para = []; out.push(line); continue; }
    out.push(line);
    para.push(out.length - 1);
  }
  close();
  return out.join("\n");
}

/** El texto en un bloque de código de Markdown, tal cual (con una valla más larga que las que lleve dentro). */
function fenced(text: string): string {
  const body = text.replace(/\r\n?/g, "\n").replace(/^(?:[ \t]*\n)+/, "").trimEnd();
  const longest = Math.max(2, ...[...body.matchAll(/`{3,}/g)].map((m) => m[0].length));
  const fence = "`".repeat(longest + 1);
  return `${fence}\n${body}\n${fence}`;
}

/**
 * Decide si un pegado debe tratarse como Markdown: hay texto plano que lo parece y el HTML (si lo hay)
 * no lleva formato real. Un registro o una traza de error (líneas sangradas) va en un bloque de código: como texto, cada
 * línea quedaba en su propio párrafo, con una en blanco entre medias, y las sangradas se leían como código a trozos.
 * Un Markdown conserva los saltos de línea que se veían (keepLineBreaks).
 * Devuelve el texto a interpretar, o null para dejar el pegado normal.
 */
export function markdownFromPaste(plain: string, html: string): string | null {
  if (!plain || (html && !isPlainWrapperHtml(html))) return null;
  if (looksLikeMarkdown(plain)) return looksPreformattedMarkdown(plain) ? fenced(plain) : keepLineBreaks(plain);
  return looksPreformatted(plain) ? fenced(plain) : null;
}
