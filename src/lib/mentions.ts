// Menciones: se guardan en el texto como @[Nombre](user:ID).
import { decodeEntities } from "./markdown-entities";
import { ellipsize } from "./graphemes";

/** El nombre dentro de una mención: hasta 80 caracteres sin corchetes sueltos; emparejados sí («Zoë [QA]»). */
const MENTION_NAME = String.raw`(?:[^\[\]\n]|\[[^\[\]\n]{0,78}\](?!\()){1,80}`;
/** Una mención guardada (texto de la expresión regular): grupo 1 = nombre, grupo 2 = id. Es el único sitio que la define. */
export const MENTION_SOURCE = String.raw`@\[(${MENTION_NAME})\]\(user:([a-z0-9]{1,40})\)`;
const MENTION_RE = new RegExp(MENTION_SOURCE, "gi");
const BANG_MENTION_RE = new RegExp(String.raw`(\\?!)?${MENTION_SOURCE}`, "gi");
const WHOLE_NAME = new RegExp(`^${MENTION_NAME}$`);

/** Expresión nueva (con el estado a cero) que reconoce una mención; grupo 1 = nombre, grupo 2 = id. */
export function mentionRegex(): RegExp {
  return new RegExp(MENTION_RE.source, MENTION_RE.flags);
}

/** La mención de una persona, como se guarda. Los corchetes del nombre que no van emparejados se quitan (la romperían). */
export function mentionToken(name: string, userId: string): string {
  const line = name.replace(/\n/g, "");
  return `@[${WHOLE_NAME.test(line) ? line : line.replace(/[\[\]]/g, "")}](user:${userId})`;
}

export function extractMentionIds(text: string): string[] {
  return [...new Set([...text.matchAll(MENTION_RE)].map((m) => m[2]!))];
}

/** Texto legible para emails, WhatsApp y extractos: @[Ana](user:x) → @Ana. */
export function mentionsToPlain(text: string, withAt = true): string {
  return text.replace(MENTION_RE, withAt ? "@$1" : "$1");
}

/** Para renderizar con Markdown: la mención pasa a ser un enlace interno #mention-ID. Los signos del nombre se ven tal cual («Ana *QA*»). */
export function mentionsToMarkdown(text: string): string {
  // «¡Hola!@Ana»: el «!» pegado al corchete haría una imagen, y se escapa.
  return text.replace(BANG_MENTION_RE, (_m, bang: string | undefined, name: string, id: string) =>
    `${bang === "!" ? "\\!" : (bang ?? "")}[@${name.replace(/[\\`*_~[\]<>&|!]/g, "\\$&")}](#mention-${id})`);
}

/** Sin menciones de verdad: solo «@Nombre». Se repite hasta que no quede ninguna, por si una va dentro de otra. */
export function withoutMentions(text: string): string {
  for (let next = mentionsToPlain(text); ; next = mentionsToPlain(text)) {
    if (next === text) return text;
    text = next;
  }
}

/**
 * Extracto de un texto para avisos y emails, en texto plano: las entidades que guarda el editor (`&lt;`, `&amp;`,
 * `&nbsp;`…) pasan a su carácter, porque el extracto se muestra (y se escapa) como texto, no como HTML. Los saltos de
 * línea y tabuladores pasan a espacios y los demás caracteres de control (C0 y DEL) se quitan: el separador `\u001E` de
 * los avisos de lo hecho desde fuera (notification-text.ts) no se puede colar en un comentario normal.
 */
export function excerpt(text: string, max = 180): string {
  const plain = decodeEntities(mentionsToPlain(text)).replace(/\s+/g, " ").replace(/[\u0000-\u001F\u007F]/g, "").trim();
  return ellipsize(plain, max);
}

/** Trozos de un texto con menciones: texto suelto o {name, id}. Sirve para pintar las menciones como etiquetas. */
export function splitMentions(text: string): (string | { name: string; id: string })[] {
  const out: (string | { name: string; id: string })[] = [];
  let last = 0;
  for (const m of text.matchAll(MENTION_RE)) {
    if (m.index > last) out.push(text.slice(last, m.index));
    out.push({ name: m[1]!, id: m[2]! });
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}
