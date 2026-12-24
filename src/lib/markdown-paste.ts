// Detecta si un texto plano pegado «parece» Markdown (para convertirlo en el editor con formato).

const MARKDOWN_HINT =
  /(\*\*[^*\n]+\*\*|~~[^~\n]+~~|\+\+[^+\n]+\+\+|(?<![\w*])\*[^*\s][^*\n]*\*(?![\w*])|`[^`\n]+`|\[[^\]\n]+\]\([^)\s]+\)|^\s{0,3}#{1,6}\s+\S|^\s*[-*+]\s+\S|^\s*\d+[.)]\s+\S|^\s*>\s+\S|^\s{0,3}(?:```|~~~)|^\s*\|?\s*:?-{3,}:?\s*\|)/m;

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

/** Una frase: ocho palabras o más y acaba en un signo de puntuación. */
const isSentence = (line: string) => /\p{L}[.,:;!?…]$/u.test(line) && line.split(/\s+/).length >= 8;

/**
 * ¿Es texto con sus líneas ya colocadas (un registro, una traza de error, un trozo de configuración)? Varias líneas y,
 * después de la primera, alguna sangrada con un tabulador o dos espacios o más. No lo son los párrafos con sangría.
 */
export function looksPreformatted(text: string): boolean {
  const lines = text.split(/\r\n?|\n/).filter((l) => l.trim());
  const indented = lines.slice(1).filter((l) => /^(?:\t| {2,})\s*[^\s•·]/.test(l)).map((l) => l.trim());
  return indented.length > 0 && indented.filter(isSentence).length * 2 <= indented.length;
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
 * Devuelve el texto a interpretar, o null para dejar el pegado normal.
 */
export function markdownFromPaste(plain: string, html: string): string | null {
  if (!plain || (html && !isPlainWrapperHtml(html))) return null;
  if (looksLikeMarkdown(plain)) return plain;
  return looksPreformatted(plain) ? fenced(plain) : null;
}
