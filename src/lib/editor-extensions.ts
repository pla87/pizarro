import { Extension, Node, markInputRule, markPasteRule, mergeAttributes, type JSONContent, type Mark, type MarkdownParseHelpers, type MarkdownToken } from "@tiptap/core";
import { Code } from "@tiptap/extension-code";
import { CodeBlock } from "@tiptap/extension-code-block";
import { Paragraph } from "@tiptap/extension-paragraph";
import { ListItem, OrderedList, TaskItem, TaskList } from "@tiptap/extension-list";
import StarterKit from "@tiptap/starter-kit";
import { isAttachmentSrc } from "./attachment-refs";
import { namedEntityAt } from "./markdown-entities";
import { readableMarks } from "./editor-marks";
import { underlineAt } from "./markdown-underline";
import { isMarkdownTable, tableRows } from "./paste-table";
import { TextSelection, type Transaction } from "@tiptap/pm/state";
import type { Node as PMNode } from "@tiptap/pm/model";

/** Idioma de la página (las vistas del editor se pintan fuera de React y no tienen `t`). */
const pageIsEnglish = () => typeof document !== "undefined" && document.documentElement.lang.startsWith("en");

/**
 * Código en línea que convive con negrita, cursiva, tachado, subrayado y enlaces (`**`x`**`, `[`npm`](url)`).
 * El de TipTap excluye cualquier otra marca: el Markdown con código dentro de una negrita o de un enlace no cabía en el
 * documento y pegarlo (o abrirlo) lanzaba «Invalid collection of marks for node text: bold,code» sin pegar nada.
 */
const InlineCode = Code.extend({ excludes: "code" });

/**
 * Bloque de código que no gana una línea vacía al final. marked 18 (el de TipTap desde que usa la misma versión que la
 * app, `overrides` en package.json) deja el salto de línea final en el texto de un bloque sangrado con 4 espacios al final
 * del documento («    código\n» → «código\n»; marked 17 lo quitaba): abrir y guardar en el editor con barra añadía una
 * línea vacía dentro del bloque. Por lo demás, como el de TipTap (solo bloques con ``` o ~~~ y sangrados).
 */
const TrimmedCodeBlock = CodeBlock.extend({
  // El lenguaje de un código pegado (su clase `language-…`) no se ve en el editor: con corchetes o paréntesis no es un lenguaje.
  addAttributes() {
    const parent = this.parent?.() as { language: { parseHTML: (el: HTMLElement) => string | null } };
    return { ...parent, language: { ...parent.language, parseHTML: (el: HTMLElement) => (/[[\]()<>]/.test(parent.language.parseHTML(el) ?? "") ? null : parent.language.parseHTML(el)) } };
  },
  parseMarkdown: (token, helpers) => {
    const raw = token.raw;
    // Cercado también con 1 a 3 espacios delante de la valla (CommonMark): antes solo «```» o «~~~» en la columna 0, y un
    // bloque sangrado así se borraba al abrir el editor.
    if (typeof raw === "string" && !FENCE_LINE.test(raw) && token.codeBlockStyle !== "indented") return [];
    const text = token.codeBlockStyle === "indented" ? String(token.text ?? "").replace(/\n+$/, "") : fencedCodeText(String(raw ?? ""), tildeFenceText(String(raw ?? ""), String(token.text ?? "")));
    return helpers.createNode("codeBlock", { language: token.lang || null }, text ? [helpers.createTextNode(text)] : []);
  },
  renderMarkdown: (node, h) => {
    const language = String(node.attrs?.language ?? "");
    const body = node.content ? h.renderChildren(node.content) : "";
    const fence = codeFence(body, language);
    return `${fence}${language}\n${body}\n${fence}`;
  },
});

/**
 * Valla de un bloque de código al guardarlo: acentos graves, uno más que la tira más larga del contenido al principio de
 * una línea (como mínimo 3). Con «```» fijo (el de TipTap), un bloque «~~~» o «````» con «```» dentro se cerraba antes
 * de tiempo y se rompía en cada guardado. Si el lenguaje lleva un acento grave (no cabe tras una valla de acentos), tildes.
 */
function codeFence(body: string, language = ""): string {
  const char = language.includes("`") ? "~" : "`";
  const run = new RegExp(`^ {0,3}(\\${char}{3,})`, "gm");
  let longest = 2;
  for (const m of body.matchAll(run)) longest = Math.max(longest, m[1]!.length);
  return char.repeat(longest + 1);
}

const FENCE_LINE = /^ {0,3}(`{3,}|~{3,})/;

/**
 * marked solo quita a las líneas de dentro la sangría de la valla de apertura cuando es de acentos («  ```»); con tildes
 * («  ~~~») las deja con sus espacios, y el editor los guardaba como parte del código. Aquí se quitan igual (CommonMark).
 */
function tildeFenceText(raw: string, text: string): string {
  const indent = /^( *)~/.exec(raw)?.[1]!.length ?? 0;
  if (!indent) return text;
  const lead = new RegExp(`^ {0,${indent}}`);
  return text.split("\n").map((l) => l.replace(lead, "")).join("\n");
}

/**
 * Texto de un bloque cercado («```») con tantos saltos de línea al final como líneas vacías tiene dentro, ni uno más.
 * marked 18.2 añade un salto al texto de un bloque que acaba en una línea vacía («```\ncódigo\n\n```» da «código\n\n»;
 * antes, «código\n»), y el editor escribe el texto seguido de otro salto y la valla: cada guardado sumaba una línea vacía.
 * Las líneas de dentro se cuentan en el propio Markdown (`raw`), así que vale con cualquier versión de marked. Sin valla
 * de cierre (el bloque sigue hasta el final), sin líneas vacías al final, como el sangrado.
 */
function fencedCodeText(raw: string, text: string): string {
  const lines = raw.replace(/\n+$/, "").split("\n");
  const open = FENCE_LINE.exec(lines[0] ?? "")?.[1];
  const last = lines.length > 1 ? lines[lines.length - 1]!.trim() : "";
  const closed = !!open && last.length >= open.length && last.startsWith(open[0]!) && [...last].every((c) => c === open[0]);
  const body = text.replace(/\n+$/, "");
  if (!closed) return body;
  const content = lines.slice(1, -1);
  // Vacía también si solo tiene los espacios que se quitan por la sangría de la valla de apertura.
  const indent = /^ */.exec(lines[0]!)![0].length;
  const empty = (l: string) => l === "" || (/^ +$/.test(l) && l.length <= indent);
  let blank = 0;
  while (blank < content.length && empty(content[content.length - 1 - blank]!)) blank++;
  // Solo líneas vacías: el texto son sus saltos entre ellas (una sola vacía es un bloque vacío, como lo escribe el editor).
  const newlines = blank === content.length ? Math.max(0, blank - 1) : blank;
  return body + "\n".repeat(newlines);
}

/**
 * Tabla de Markdown (GFM). El editor con barra no edita tablas, pero tampoco puede perderlas: se muestra como tabla (de
 * solo lectura, se edita en el modo Markdown) y se guarda exactamente con el texto original. Sin este nodo, abrir y
 * guardar una descripción con una tabla en el editor con barra la borraba.
 */
const MarkdownTable = Node.create({
  name: "markdownTable",
  group: "block",
  atom: true,
  selectable: true,
  draggable: false,
  addAttributes() {
    return { raw: { default: "", rendered: false } };
  },
  // Solo si el atributo es una tabla entera: con cualquier otro texto, la tabla se lee como una de fuera (sus celdas).
  parseHTML() {
    return [
      {
        tag: "table[data-md-table]",
        getAttrs: (el) => {
          const raw = (el as HTMLElement).getAttribute("data-md-table") ?? "";
          return isMarkdownTable(raw) ? { raw } : false;
        },
      },
    ];
  },
  renderHTML({ node, HTMLAttributes }) {
    const raw = String(node.attrs.raw ?? "");
    const [head = [], ...body] = tableRows(raw);
    return [
      "table",
      mergeAttributes(HTMLAttributes, {
        "data-md-table": raw,
        class: "md-table",
        title: pageIsEnglish() ? "Table: edit it in Markdown mode" : "Tabla: se edita en el modo Markdown",
      }),
      ["thead", ["tr", ...head.map((c) => ["th", c])]],
      ["tbody", ...body.map((r) => ["tr", ...r.map((c) => ["td", c])])],
    ];
  },
  markdownTokenName: "table",
  parseMarkdown: (token, helpers) => helpers.createNode("markdownTable", { raw: String(token.raw ?? "").replace(/\n+$/, "") }),
  renderMarkdown: (node) => String(node.attrs?.raw ?? ""),
});

/** Una imagen que lleva a una dirección: `[![texto](dirección)](https://…)`. Grupo 1: a dónde lleva. */
const LINKED_IMAGE = /^\[!\[(?:\\.|[^\\[\]\n])*\]\([^\s()<>]*\)\]\((https?:\/\/[^\s()<>"]*)(?: "[^"\n]*")?\)$/;

/** Una sola imagen de Markdown, sin título ni nada más: `![texto](dirección)` (los `[` y `]` del texto, escapados). */
const ONE_IMAGE = /^!\[(?:\\.|[^\\[\]\n])*\]\([^\s()<>]*\)$/;

/**
 * Markdown original de una imagen pegada como HTML (`data-md-image`, el que escribe el propio editor al copiar): solo si es
 * exactamente una imagen (o una con su enlace, que se ve al poner el ratón encima). Un HTML de fuera podía traer ahí cualquier texto («@[Ana](user:…) [clic](https://…)»): el editor
 * enseñaba «[imagen: ]» y al guardar quedaba en la descripción una mención o un enlace que nadie había visto. Si no lo es,
 * vacío, y la imagen se vuelve a escribir con su texto y su dirección (imageMarkdownOf).
 */
function pastedImageRaw(raw: string | null): string {
  return raw && (ONE_IMAGE.test(raw) || LINKED_IMAGE.test(raw)) ? raw : "";
}

const percent = (c: string) => encodeURIComponent(c).replace(/[()]/g, (p) => `%${p.charCodeAt(0).toString(16).toUpperCase()}`);

/** `![texto](dirección)` con el texto escapado y la dirección sin espacios, paréntesis ni `<>` que cierren la imagen antes. */
function imageMarkdownOf(alt: string, src: string): string {
  const text = alt.replace(/\s+/g, " ").replace(/[[\]\\]/g, "\\$&");
  const href = src.replace(/[\s()<>]/g, percent);
  return `![${text}](${href})`;
}

/**
 * Imagen de Markdown (`![texto](/api/attachments/…)`): se ve en el editor si es un adjunto (como en la descripción
 * guardada) y se guarda con el texto original. Sin este nodo el editor con barra la convertía en su texto alternativo.
 */
const MarkdownImage = Node.create({
  name: "markdownImage",
  group: "inline",
  inline: true,
  atom: true,
  selectable: true,
  draggable: false,
  addAttributes() {
    return { raw: { default: "", rendered: false }, src: { default: "", rendered: false }, alt: { default: "", rendered: false } };
  },
  parseHTML() {
    return [
      {
        tag: "[data-md-image]",
        getAttrs: (el) => {
          const e = el as HTMLElement;
          return { raw: pastedImageRaw(e.getAttribute("data-md-image")), src: e.getAttribute("data-src") ?? "", alt: e.getAttribute("data-alt") ?? "" };
        },
      },
    ];
  },
  renderHTML({ node, HTMLAttributes }) {
    const { raw, src, alt } = node.attrs as { raw: string; src: string; alt: string };
    const link = LINKED_IMAGE.exec(raw)?.[1];
    const data = { "data-md-image": raw, "data-src": src, "data-alt": alt, ...(link ? { title: link } : {}) };
    if (isAttachmentSrc(src)) return ["img", mergeAttributes(HTMLAttributes, data, { src, alt, class: "max-w-full rounded" })];
    return ["span", mergeAttributes(HTMLAttributes, data, { class: "text-slate-500" }), `[${pageIsEnglish() ? "image" : "imagen"}: ${alt}]`];
  },
  markdownTokenName: "image",
  parseMarkdown: (token, helpers) =>
    helpers.createNode("markdownImage", { raw: String(token.raw ?? ""), src: String(token.href ?? ""), alt: String(token.text ?? "") }),
  renderMarkdown: (node) => {
    const { raw, src, alt } = (node.attrs ?? {}) as { raw?: string; src?: string; alt?: string };
    return raw || imageMarkdownOf(String(alt ?? ""), String(src ?? ""));
  },
});

/**
 * Texto de un párrafo que, al principio de una línea, se leería como otro bloque («# », «- », «+ », «2026. », «---»):
 * se escapa al guardarlo. TipTap no lo hacía y un «\\# no es un título» volvía como título (o «2026\\. Año» como lista).
 */
export function escapeBlockStarts(md: string): string {
  return md
    .split("\n")
    .map((line) =>
      line
        .replace(/^(\s{0,3})(#{1,6}|[-+])(?=\s|$)/, "$1\\$2")
        .replace(/^(\s{0,3}\d{1,9})([.)])(?=\s|$)/, "$1\\$2")
        .replace(/^(\s{0,3})(=+|-{2,})(\s*)$/, "$1\\$2$3"),
    )
    .join("\n");
}

/**
 * Párrafo: con solo una imagen, TipTap la saca del párrafo (espera una imagen de bloque) y una imagen en línea suelta en el
 * documento no es válida; aquí se queda dentro. Al guardar, se escapa lo que parecería otro bloque (escapeBlockStarts).
 */
const SafeParagraph = Paragraph.extend({
  addAttributes() {
    // Nivel del título que abre un elemento de lista (ver HeadingListItem). El elemento que sale al pulsar Intro no lo hereda.
    return {
      itemHeading: { default: null, keepOnSplit: false, parseHTML: () => null, renderHTML: (a: { itemHeading?: number | null }) => (a.itemHeading ? { class: "font-semibold" } : {}) },
    };
  },
  parseMarkdown(token, helpers) {
    const tokens = token.tokens ?? [];
    if (tokens.length === 1 && tokens[0]?.type === "image") return helpers.createNode("paragraph", undefined, helpers.parseInline(tokens));
    return this.parent!(token, helpers);
  },
  renderMarkdown(node, h, ctx) {
    const own = this.parent!({ ...node, content: node.content && readableMarks(node.content) }, h, ctx);
    // Los espacios y saltos de delante no se ven y, en una lista, sacaban de ella lo que sigue.
    const text = escapeBlockStarts(own.trim() ? own.replace(/^[ \t\n]+/, "") : own);
    const level = Number(node.attrs?.itemHeading) || 0;
    return level && text.trim() ? `${"#".repeat(level)} ${text}` : text;
  },
});

/**
 * Elemento de lista que empieza por un título («- ## Alcance»): TipTap solo admite párrafos ahí y al guardar se perdían las
 * almohadillas. Se edita como un párrafo que recuerda su nivel.
 */
const HeadingListItem = ListItem.extend({
  parseMarkdown(token, helpers) {
    const [first, ...rest] = token.tokens ?? [];
    // La línea en blanco tras el título no es un párrafo vacío.
    const own = first?.type === "heading" && rest[0]?.type === "space" ? { ...token, tokens: [first, ...rest.slice(1)] } : token;
    const node = this.parent!(own, helpers) as { content?: { type: string; attrs?: Record<string, unknown> }[] };
    const para = node.content?.[0];
    if (first?.type === "heading" && /^ {0,3}#/.test(first.raw ?? "") && para?.type === "paragraph") para.attrs = { ...para.attrs, itemHeading: first.depth };
    return node as never;
  },
});

/**
 * Lista numerada con el lector de Markdown estándar (CommonMark, el mismo que pinta la descripción guardada). El propio de
 * TipTap tomaba por lista cualquier línea que empezara por una o dos letras y un punto («Sr. García», «Dr. House»,
 * «a) opción») y al guardar se convertían en «1. García» (se perdía el texto); además sangraba de más el código de
 * dentro de un elemento numerado (cada guardado le sumaba un espacio).
 */
const CommonMarkOrderedList = OrderedList.extend({
  markdownTokenizer: null as never,
  // Los elementos, como en la lista con viñetas (ListItem): el lector estándar los da con su formato en línea.
  parseMarkdown: (token, helpers) => {
    if (token.type !== "list" || !token.ordered) return [];
    const start = Number(token.start) || 1;
    // Casilla en una lista numerada («1. [ ] x»): no hay lista de tareas numerada; la casilla se queda como texto.
    type Tok = { type: string; raw?: string; task?: boolean; checked?: boolean; tokens?: Tok[] };
    const items = ((token.items ?? []) as Tok[]).map((item) => {
      if (!item.task) return item;
      const box = item.checked ? "[x] " : "[ ] ";
      const rest = (item.tokens ?? []).filter((t) => t.type !== "checkbox");
      const first = rest[0];
      const lead = { type: "text", raw: box, text: box, escaped: false } as Tok;
      const tokens = first && (first.type === "text" || first.type === "paragraph")
        ? [{ ...first, tokens: [lead, ...(first.tokens ?? [])] }, ...rest.slice(1)]
        : [{ type: "paragraph", raw: box, text: box, tokens: [lead] } as Tok, ...rest];
      return { ...item, task: false, tokens };
    });
    return helpers.createNode("orderedList", start !== 1 ? { start } : undefined, helpers.parseChildren(items as never));
  },
});

/** Dirección de un enlace que se puede escribir tal cual en Markdown: sin espacios ni `<>[]\\` y con los paréntesis por parejas. */
function plainHref(href: string): boolean {
  if (/[\s<>[\]\\]/.test(href)) return false;
  let open = 0;
  for (const c of href) {
    if (c === "(") open++;
    else if (c === ")" && --open < 0) return false;
  }
  return open === 0;
}

/**
 * `[texto](dirección "título")` con la dirección y el título escapados cuando hace falta (el de TipTap los escribe tal
 * cual): una dirección con un espacio o un «)» suelto, o un título con comillas, cerraban el enlace antes de tiempo y el resto
 * quedaba en la descripción como texto. Lo que ya se escribía bien sale igual.
 */
function linkMarkdown(text: string, href: string, title: string): string {
  const url = plainHref(href) ? href : href.replace(/[\s()<>]/g, percent).replace(/\\(?=[!-/:-@[-`{-~]|$)/g, "\\\\");
  const label = title.replace(/\s*\n\s*/g, " ").replace(/["\\]|(?<=@)\[/g, "\\$&");
  return label ? `[${text}](${url} "${label}")` : `[${text}](${url})`;
}

/**
 * Enlace con una imagen dentro (`[![captura](adjunto)](https://…)`): una imagen no puede llevar la marca de enlace en el
 * editor, y al guardar quedaba sin él. La imagen se lo queda en su texto original (`raw`); el resto del enlace, como siempre.
 */
function imageLink(token: MarkdownToken, helpers: MarkdownParseHelpers): JSONContent[] {
  const [href, title] = [String(token.href ?? ""), token.title ? String(token.title) : null];
  return helpers.parseInline(token.tokens ?? []).map((node) =>
    node.type === "markdownImage"
      ? { ...node, attrs: { ...node.attrs, raw: linkMarkdown(String(node.attrs?.raw ?? ""), href, title ?? "") } }
      : { ...node, marks: [...(node.marks ?? []), { type: "link", attrs: { href, title } }] },
  );
}

/**
 * Lo que da formato al escribirlo («*así*», «**así**», «~~así~~»): pegado a lo que marca, como en Markdown. Las reglas de
 * TipTap admitían un espacio por dentro, y «una mesa de 120 * 60 * 75» se quedaba sin asteriscos y con el 60 en cursiva.
 */
const MARKS: Record<string, string[]> = { bold: ["\\*\\*", "__"], italic: ["\\*", "_"], strike: ["~~"] };
export const typedMark = (mark: string) => {
  const char = mark.slice(-1);
  return `(?:^|\\s)(${mark}(?![\\s${char}])((?:[^${char}]*[^${char}\\s]))${mark})`;
};

/** Terminaciones de archivo que también son dominios: «presupuesto.zip», «video.mov», «main.py», «README.md»… */
const FILE_TLD = /\.(?:zip|mov|md|py|sh|rs|pl|ps|so|cc)$/;

/**
 * ¿Se convierte sola en enlace esta dirección al escribirla o pegarla? Con «https://» o «www.», y los emails, siempre. Un
 * dominio a secas («example.com»), salvo que sea otra cosa: un archivo («presupuesto.zip»), un número («3.es») o dos frases sin
 * espacio («a las 9.Me avisas»), que acababan en un enlace a la web de un desconocido.
 */
export function autoLinkable(url: string): boolean {
  if (/^[a-z][a-z0-9+.-]*:(?:\/\/|[^@]*$)|^www\./i.test(url)) return true;
  const host = (url.includes("@") ? url.split("@").pop()! : url).split(/[/?#:]/)[0]!;
  if (!host.includes(".") || /^\d{1,3}(?:\.\d{1,3}){3}$/.test(host)) return false;
  if (url.includes("@")) return true;
  if ((!/\.[^.\p{Lu}]+$/u.test(host) && host !== host.toUpperCase()) || /^\d+\.[^.]+$/.test(host)) return false;
  return /\/./.test(url) || !FILE_TLD.test(host);
}

/** StarterKit con sus enlaces escritos por linkMarkdown y su formato al escribir más estricto (MARKS). */
const FormatKit = StarterKit.extend({
  addExtensions() {
    return this.parent!().map((e) =>
      MARKS[e.name] ? (e as Mark).extend({
        addInputRules() { return MARKS[this.name]!.map((m) => markInputRule({ find: new RegExp(`${typedMark(m)}$`), type: this.type })); },
        addPasteRules() { return MARKS[this.name]!.map((m) => markPasteRule({ find: new RegExp(typedMark(m), "g"), type: this.type })); },
      }) :
      e.name === "link" ? (e as Mark).extend({
        parseMarkdown(token, helpers) {
          return token.tokens?.some((x) => x.type === "image") ? imageLink(token, helpers) : this.parent!(token, helpers);
        },
        renderMarkdown: (node, h) => linkMarkdown(h.renderChildren(node as never), String(node.attrs?.href ?? ""), String(node.attrs?.title ?? "")),
      }) :
      // El de TipTap solo lee <u>…</u>; Pizarro guarda ++…++ (lib/markdown-underline.ts). Al escribir sale <u> y
      // normalizeEditorMarkdown lo pasa a ++, que aquí no se sabe qué tiene a los lados.
      // Bajo un párrafo de una lista, «---» lo convertía en un título.
      e.name === "horizontalRule" ? (e as Node).extend({
        renderMarkdown: (_node, _h, ctx) => (/^(?:listItem|taskItem)$/.test(ctx?.parentType ?? "") ? "***" : "---"),
      }) :
      e.name === "heading" ? (e as Node).extend({
        renderMarkdown(node, h, ctx) { return this.parent!({ ...node, content: node.content && readableMarks(node.content) }, h, ctx); },
      }) :
      e.name === "underline" ? (e as Mark).extend({
        markdownTokenizer: {
          name: "underline",
          level: "inline",
          start: (src: string) => src.search(/\+\+|<u>/i),
          tokenize: (src: string, tokens, lexer) => {
            const hit = underlineAt(src, tokens);
            return hit ? { type: "underline", ...hit, tokens: lexer.inlineTokens(hit.text) } : undefined;
          },
        },
      }) : e,
    );
  },
});

/** Etiqueta, cierre o comentario de HTML dentro de un párrafo, como los reconoce CommonMark. */
const INLINE_HTML = /^<(?:!--[\s\S]*?-->|\/[a-zA-Z][\w-]*\s*>|[a-zA-Z][\w-]*(?:\s+[a-zA-Z:_][\w.:-]*(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*\s*\/?>)/;

/**
 * El HTML de una descripción es texto: así lo enseña la descripción guardada. TipTap, en el navegador, lo interpretaba y
 * al guardar desaparecía lo que no entendía («el campo <input type=text> falla» quedaba en «el campo  falla»; también los
 * comentarios, `<script>` y `<details>`). `<em>` no: es lo que escribe el propio editor cuando una cursiva y una negrita se cruzan.
 */
const LiteralHtml = Extension.create({
  name: "literalHtml",
  markdownTokenName: "html",
  parseMarkdown: (token, helpers) => {
    const text = String(token.raw ?? token.text ?? "").replace(/\s+$/, "");
    return text ? helpers.createNode("paragraph", undefined, [helpers.createTextNode(text)]) : [];
  },
  markdownTokenizer: {
    name: "literalHtml",
    level: "inline",
    start: (src: string) => src.indexOf("<"),
    tokenize: (src: string, tokens, lexer) => {
      // <em>x</em> y <strong>x</strong>, que quedaron en textos guardados (emphasisTags): cursiva y negrita.
      const tag = /^<(em|strong)>/i.exec(src)?.[1];
      const close = tag ? src.toLowerCase().indexOf(`</${tag.toLowerCase()}>`) : -1;
      if (tag && close > tag.length + 2 && !src.slice(0, close).includes("\n")) {
        const text = src.slice(tag.length + 2, close);
        return { type: tag.toLowerCase(), raw: src.slice(0, close + tag.length + 3), text, tokens: lexer.inlineTokens(text) };
      }
      const raw = INLINE_HTML.exec(src)?.[0];
      // «escape»: lo que TipTap deja tal cual, sin leer entidades ni formato.
      return raw && !/^<\/?em>/.test(raw) && !underlineAt(src, tokens) ? { type: "escape", raw, text: raw } : undefined;
    },
  },
});

/**
 * Entidades con nombre escritas a mano («&copy;», «&eacute;»): el editor enseña su carácter, como la descripción guardada.
 * TipTap solo conoce las del Markdown: las demás se veían tal cual y al guardar quedaban en «&amp;copy;».
 */
const NamedEntities = Extension.create({
  name: "namedEntities",
  markdownTokenizer: {
    name: "namedEntity",
    level: "inline",
    start: (src: string) => src.indexOf("&"),
    tokenize: (src: string) => {
      const hit = namedEntityAt(src);
      // Como texto normal: así un «&nbsp;» solo en su línea sigue siendo un párrafo vacío (los guarda así TipTap).
      return hit ? { type: "text", raw: hit.raw, text: hit.char } : undefined;
    },
  },
});

/**
 * Formato del editor con barra (TipTap), sin las menciones: StarterKit (títulos, listas, cita, código, regla, enlace,
 * subrayado…) más listas de tareas («- [ ] x»), y tablas e imágenes de Markdown conservadas tal cual. Vive aparte para
 * que los tests comprueben la ida y vuelta con Markdown.
 * Tab / Mayús+Tab sangran y desangran los elementos de lista (ListItem y TaskItem); en el primer elemento, que no se puede
 * sangrar, Tab no hace nada especial y el foco sigue su camino.
 */
export function formatExtensions() {
  return [
    // La línea de soltar (dropcursor) la pone el editor
    // con barra con su propia versión, que no sale al arrastrar archivos para adjuntar (RichTextEditor).
    FormatKit.configure({ heading: { levels: [1, 2, 3, 4, 5, 6] }, link: { openOnClick: false, shouldAutoLink: autoLinkable }, code: false, codeBlock: false, paragraph: false, orderedList: false, listItem: false, dropcursor: false }),
    LiteralHtml,
    NamedEntities,
    HeadingListItem,
    TrimmedCodeBlock,
    CommonMarkOrderedList,
    SafeParagraph,
    InlineCode,
    TaskList,
    TaskItem.configure({
      nested: true,
      // Etiqueta de la casilla para lectores de pantalla, en el idioma de la página (por defecto sale en inglés).
      a11y: { checkboxLabel: (node) => `${pageIsEnglish() ? "Task" : "Tarea"}: ${node.textContent}` },
    }),
    MarkdownTable,
    MarkdownImage,
  ];
}

/**
 * Inserta imágenes (nodos `markdownImage`) como bloques propios, cada una en su párrafo: ya no quedan en línea dentro del
 * texto del párrafo («…la tabla.![x](…)»), que al guardarse en Markdown unía imagen y texto. Con el cursor en medio de un
 * párrafo se parte en dos y la imagen va entre ambos (el cursor, al principio del segundo trozo); al final de un párrafo con
 * texto (o en un bloque de código), detrás, y el cursor queda en un párrafo vacío nuevo debajo; al principio, delante; en
 * un párrafo vacío, ese párrafo se sustituye. Lo que haya seleccionado se reemplaza. Las descripciones ya guardadas con la
 * imagen dentro del párrafo se siguen leyendo igual (el nodo sigue siendo de línea).
 */
export function insertImageBlocks(tr: Transaction, images: readonly PMNode[]): Transaction {
  if (!images.length) return tr;
  if (!tr.selection.empty) tr.deleteSelection();
  const para = tr.doc.type.schema.nodes.paragraph!;
  const blocks = images.map((img) => para.create(null, img));
  const size = blocks.reduce((n, b) => n + b.nodeSize, 0);
  const { $from } = tr.selection;
  const parent = $from.parent;
  let cursor: number;
  if (!parent.isTextblock) {
    const at = tr.selection.from;
    tr.insert(at, [...blocks, para.create()]);
    cursor = at + size + 1;
  } else if (parent.type === para && parent.content.size === 0) {
    const at = $from.before();
    tr.replaceWith(at, $from.after(), [...blocks, para.create()]);
    cursor = at + size + 1;
  } else if ($from.parentOffset === 0 && !parent.type.spec.code) {
    const at = $from.before();
    tr.insert(at, blocks);
    cursor = at + size + 1;
  } else if ($from.parentOffset === parent.content.size || parent.type.spec.code) {
    const at = $from.after();
    tr.insert(at, [...blocks, para.create()]);
    cursor = at + size + 1;
  } else {
    // En medio: se parte el párrafo; el segundo trozo empieza en pos + 2 (su apertura va en pos + 1).
    // Los espacios y tabuladores del borde de cada trozo se quitan: salían en el Markdown («Antes » y « Despues»).
    const before = tr.doc.textBetween($from.start(), $from.pos, undefined, "\u{fffc}");
    const after = tr.doc.textBetween($from.pos, $from.end(), undefined, "\u{fffc}");
    const lead = /^[ \t]*/.exec(after)![0].length;
    const trail = /[ \t]*$/.exec(before)![0].length;
    const pos = $from.pos - trail;
    if (lead + trail) tr.delete(pos, $from.pos + lead);
    const at = pos + 1;
    tr.split(pos);
    tr.insert(at, blocks);
    cursor = at + size + 1;
  }
  return tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(cursor, tr.doc.content.size)))).scrollIntoView();
}
