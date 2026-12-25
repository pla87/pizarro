// Ida y vuelta Markdown ↔ TipTap de los formatos de la barra (sin DOM: solo el gestor de Markdown) y su render seguro.
import assert from "node:assert/strict";
import { test } from "node:test";
import { getSchema, type JSONContent } from "@tiptap/core";
import { MarkdownManager } from "@tiptap/markdown";
import { EditorState, TextSelection } from "@tiptap/pm/state";
import { autoLinkable, escapeBlockStarts, formatExtensions, insertImageBlocks, typedMark } from "../src/lib/editor-extensions";
import { readableMarks } from "../src/lib/editor-marks";
import { MentionChip } from "../src/lib/editor-mention";
import { emptyBoxes } from "../src/lib/list-marker";
import { extractMentionIds } from "../src/lib/mentions";
import { normalizeEditorMarkdown } from "../src/lib/markdown-entities";
import { underlineToLink } from "../src/lib/markdown-underline";
import { assertFast } from "./timing";
import { markdownToHtml } from "../src/lib/markdown-html";
import { tableRows } from "../src/lib/paste-table";
import { editorMarkdown } from "../src/lib/editor-markdown";

const manager = new MarkdownManager({ extensions: formatExtensions() as never });
const roundTrip = (md: string) => manager.serialize(manager.parse(md)).trim();

test("la lista de tareas, anidada, vuelve igual", () => {
  const md = "- [ ] uno\n- [x] dos\n  - [ ] anidada\n  - [x] hecha";
  assert.equal(roundTrip(md), md);
});

test("un título dentro de un elemento de lista conserva sus almohadillas", () => {
  for (const md of ["- ## Alcance\n- normal", "- # Uno\n  - #### Dos", "1. ### Paso\n2. otro", "> - ###### Nota\n> - otra", "- ## Alcance\n\n  Texto debajo.", "- ## Con **negrita** y `código`"]) {
    assert.equal(editorMarkdown(md), md);
    assert.equal(editorMarkdown(editorMarkdown(md)), md);
  }
  // Al partir el elemento, el nuevo es normal; y un «#» escrito como texto no pasa a título.
  assert.equal(editorMarkdown("- \\## no es título"), "- \\## no es título");
});

test("cita, código en línea, bloque de código, regla y enlace se conservan", () => {
  assert.equal(roundTrip("> una cita"), "> una cita");
  assert.equal(roundTrip("texto con `código` dentro"), "texto con `código` dentro");
  assert.equal(roundTrip("```js\nlet a = 1;\n```"), "```js\nlet a = 1;\n```");
  assert.equal(roundTrip("antes\n\n---\n\ndespués"), "antes\n\n---\n\ndespués");
  assert.equal(roundTrip("[enlace](https://example.com)"), "[enlace](https://example.com)");
});

test("un bloque sangrado (4 espacios) al final no gana una línea vacía (marked 18 deja el salto final en su texto)", () => {
  for (const md of ["    código", "    código\n", "    código\n\n", "texto\n\n    a\n\n    b\n"]) {
    const block = manager.parse(md).content!.findLast((n) => n.type === "codeBlock");
    assert.ok(block, JSON.stringify(md));
    assert.doesNotMatch(block.content![0]!.text!, /\n$/, JSON.stringify(md));
  }
  assert.equal(roundTrip("    código\n"), "```\ncódigo\n```");
  assert.equal(roundTrip("texto\n\n    a\n\n    b\n"), "texto\n\n```\na\n\nb\n```");
  // Los cercados conservan su texto tal cual (también las líneas vacías del final, que son contenido).
  assert.equal(roundTrip("```\ncódigo\n\n```"), "```\ncódigo\n\n```");
});

test("un bloque cercado que acaba en líneas vacías no gana otra en cada guardado (marked 18.2 añade un salto)", () => {
  // Ida y vuelta completa (Markdown → documento del editor → Markdown) cuatro veces seguidas: como abrir y guardar.
  const cases = [
    "```\ncódigo\n\n```",
    "```js\na\n\n```\n\ntexto",
    "```\na\n\n\n```",
    "texto\n\n```\nb\n\n```\n",
    "~~~\na\n\n~~~",
    "```\n```",
    "```\n\n```",
    "```\n\n\n```",
    "- x\n\n  ```\n  c\n\n  ```",
    "> ```\n> d\n>\n> ```",
    "```\nsin cerrar\n\n",
    "```\na\n  \n```",
  ];
  for (const md of cases) {
    const first = editorMarkdown(md);
    let now = first;
    for (let i = 0; i < 4; i++) now = editorMarkdown(now);
    assert.equal(now, first, JSON.stringify(md));
  }
  // Lo que se conserva: las líneas vacías de dentro, tal cual.
  assert.equal(editorMarkdown("```\ncódigo\n\n```"), "```\ncódigo\n\n```");
  assert.equal(editorMarkdown("```\na\n\n\n```"), "```\na\n\n\n```");
  assert.equal(editorMarkdown("~~~\na\n\n~~~"), "```\na\n\n```");
});

test("sangría de listas: viñetas y numeradas anidadas se conservan", () => {
  assert.equal(roundTrip("- a\n  - b\n    - c"), "- a\n  - b\n    - c");
  assert.equal(roundTrip("1. a\n   1. b"), "1. a\n   1. b");
});

test("el render seguro (HTML de «Copiar descripción») admite casillas, citas, código y regla", () => {
  const html = markdownToHtml("- [x] hecho\n- [ ] falta\n\n> cita\n\n```\ncódigo\n```\n\n---\n\n`en línea`", "https://example.com");
  assert.match(html, /<input[^>]*type="checkbox"/);
  assert.match(html, /<blockquote>/);
  assert.match(html, /<pre><code>/);
  assert.match(html, /<hr/);
  assert.match(html, /<code>en línea<\/code>/);
});

test("el render seguro no deja pasar HTML ni enlaces peligrosos", () => {
  const html = markdownToHtml("<script>alert(1)</script>\n\n[x](javascript:alert(1))", "https://example.com");
  assert.doesNotMatch(html, /<script/);
  assert.doesNotMatch(html, /javascript:/);
});

// --- Lo que el editor guarda de verdad: el documento pasa por el esquema (como al pegar o abrir), y la salida por
// normalizeEditorMarkdown (como en onUpdate). `check()` es lo que lanzaba al pegar Markdown con código dentro de una negrita.
const editorExtensions = [...formatExtensions(), MentionChip] as never;
const full = new MarkdownManager({ extensions: editorExtensions });
const schema = getSchema(editorExtensions);
const toDoc = (md: string) => {
  const node = schema.nodeFromJSON(full.parse(md));
  node.check();
  return node;
};
const saved = (md: string) => normalizeEditorMarkdown(full.serialize(toDoc(md).toJSON())).trim();

test("R42C1: una lista con negrita y código en línea dentro se pega (cabe en el documento) y se guarda igual", () => {
  const md = "* **Guardado Local en Borrador (`localStorage`):**";
  const doc: JSONContent = toDoc(md).toJSON();
  const text = doc.content?.[0]?.content?.[0]?.content?.[0]?.content ?? [];
  assert.equal(doc.content?.[0]?.type, "bulletList");
  assert.deepEqual(text.find((n) => n.text === "localStorage")?.marks?.map((m) => m.type).sort(), ["bold", "code"]);
  assert.equal(saved(md), "- **Guardado Local en Borrador (`localStorage`):**");
});

test("el código en línea convive con cursiva, tachado, subrayado y enlaces", () => {
  for (const md of ["*cursiva `x`*", "~~tachado `x`~~", "++sub `x`++", "[`npm`](https://example.com)", "**a `b` c** y [`x` **y**](https://example.com)", "> **Nota (`x`):** algo", "1. **Paso (`npm i`)**"]) {
    assert.equal(saved(md), md, md);
  }
});

/** Lo que guarda el editor con barra cuando el documento tiene ese contenido, y cómo se ve después. */
const savedFrom = (content: JSONContent[]) => {
  const md = normalizeEditorMarkdown(mentionManager.serialize({ type: "doc", content: [{ type: "paragraph", content }] }));
  return [md, seen(md)];
};
const mentionManager = new MarkdownManager({ extensions: [...formatExtensions(), MentionChip] as never });
const seen = (md: string) => markdownToHtml(md).replace(/^<div[^>]*>|<\/div>$/g, "").trim();

test("subrayado con el botón o Ctrl+U: se guarda como ++texto++ (o <u> donde ++ no sirve) y se ve subrayado", () => {
  const u = [{ type: "underline" }];
  const link = { type: "link", attrs: { href: "https://example.com" } };
  const text = (t: string, marks: JSONContent["marks"] = u) => ({ type: "text", text: t, ...(marks?.length ? { marks } : {}) });
  const cases: [JSONContent[], string, string][] = [
    [[text("Hola ", []), text("importante")], "Hola ++importante++", "<p>Hola <u>importante</u></p>"],
    [[text("im", []), text("por"), text("tante", [])], "im<u>por</u>tante", "<p>im<u>por</u>tante</p>"],
    [[text("C++")], "<u>C++</u>", "<p><u>C++</u></p>"],
    [[text("a "), text("n", [...u, { type: "bold" }]), text(" c")], "++a **n** c++", "<p><u>a <strong>n</strong> c</u></p>"],
    // Un enlace o una mención dentro de lo subrayado siguen siéndolo.
    [[text("ver "), text("web", [...u, link]), text(" ya")], "++ver++ [web](https://example.com) ++ya++", '<p><u>ver</u> <a href="https://example.com">web</a> <u>ya</u></p>'],
    [[text("hola "), { type: "mention", attrs: { id: "c1", label: "Ana" }, marks: u }], "++hola++ @[Ana](user:c1)", "<p><u>hola</u> <strong>@Ana</strong></p>"],
    [[text("uno"), { type: "hardBreak", marks: u }, text("dos")], "++uno++  \n++dos++", "<p><u>uno</u><br><u>dos</u></p>"],
  ];
  for (const [content, md, html] of cases) {
    assert.deepEqual(savedFrom(content), [md, html]);
    assert.equal(editorMarkdown(md), md, "abrir y guardar no lo cambia");
  }
});

test("negrita, cursiva y tachado pegados a una letra: el signo del borde queda fuera y no se ven los asteriscos", () => {
  const text = (t: string, ...marks: string[]) => ({ type: "text", text: t, ...(marks.length ? { marks: marks.map((type) => ({ type })) } : {}) });
  const cases: [JSONContent[], string, string][] = [
    [[text("Nota:", "bold"), text("el lunes")], "**Nota**:el lunes", "<p><strong>Nota</strong>:el lunes</p>"],
    [[text("palabra"), text("(sin prisa)", "italic")], "palabra(*sin prisa)*", "<p>palabra(<em>sin prisa)</em></p>"],
    [[text("son "), text("20 €", "bold"), text("al mes")], "son **20** €al mes", "<p>son <strong>20</strong> €al mes</p>"],
    [[text("usa"), text("npm", "bold", "code")], "usa`npm`", "<p>usa<code>npm</code></p>"],
    // Con un espacio al lado no se toca nada.
    [[text("Nota:", "bold"), text(" el lunes")], "**Nota:** el lunes", "<p><strong>Nota:</strong> el lunes</p>"],
    // Un trozo de un código no puede ir en negrita ni subrayado: se veían las marcas.
    [[text("npm ", "code"), text("ci", "code", "bold")], "`npm ci`", "<p><code>npm ci</code></p>"],
    // Negrita y cursiva cruzadas: TipTap reabre la segunda con <em>, que se veía tal cual.
    [[text("uno ", "bold"), text("dos", "bold", "italic"), text(" tres", "italic")], "**uno *dos*** _tres_", "<p><strong>uno <em>dos</em></strong> <em>tres</em></p>"],
    [[text("uno,", "bold"), text("dos", "bold", "italic"), text(",tres", "italic")], "**uno,*dos***_,tres_", "<p><strong>uno,<em>dos</em></strong><em>,tres</em></p>"],
  ];
  for (const [content, md, html] of cases) assert.deepEqual(savedFrom(content), [md, html]);
  // Lo que ya quedó guardado así también se ve bien, y el editor lo lee como cursiva o negrita.
  assert.equal(seen("**uno,*dos***<em>,tres</em> y `<em>x</em>`"), "<p><strong>uno,<em>dos</em></strong><em>,tres</em> y <code>&lt;em&gt;x&lt;/em&gt;</code></p>");
  assert.equal(editorMarkdown("a <strong>b</strong> c"), "a **b** c");
});

test("una dirección escrita sin que sea enlace todavía no se corta en el «_» escapado; una mención tras «!» no es una imagen", () => {
  assert.deepEqual(savedFrom([{ type: "text", text: "mira https://example.com/mi_página_2" }]), ["mira https://example.com/mi_página_2", '<p>mira <a href="https://example.com/mi_página_2">https://example.com/mi_página_2</a></p>']);
  assert.equal(savedFrom([{ type: "text", text: "un_nombre y `https://a_b`" }])[0], "un\\_nombre y \\`https://a_b\\`");
  assert.equal(seen("¡Hola!@[Ana](user:c1)"), "<p>¡Hola!<strong>@Ana</strong></p>");
});

test("dentro de una lista: una línea separadora no convierte en título el párrafo de encima, y un «>» suelto no desaparece", () => {
  const list = (...content: JSONContent[]) => normalizeEditorMarkdown(mentionManager.serialize({ type: "doc", content: [{ type: "bulletList", content: [{ type: "listItem", content }] }] }));
  const p = (text: string) => ({ type: "paragraph", content: [{ type: "text", text }] });
  assert.equal(list(p("uno"), { type: "horizontalRule" }), "- uno\n  ***");
  assert.equal(list(p(" uno"), { type: "bulletList", content: [{ type: "listItem", content: [p("dos")] }] }), "- uno\n  - dos");
  const quoted = normalizeEditorMarkdown(mentionManager.serialize({ type: "doc", content: [{ type: "blockquote", content: [{ type: "bulletList", content: [{ type: "listItem", content: [p("> 5 días")] }] }] }] }));
  assert.equal(quoted, "> - \\> 5 días");
});

test("subrayado: el editor lo lee como la tarea ya guardada, también los <u> que se guardaron desde la v1.83.1", () => {
  const underlined = (md: string) => JSON.stringify(mentionManager.parse(md)).includes('"underline"');
  for (const [md, on, html] of [
    ["++x++", true, "<p><u>x</u></p>"], ["Hola <u>importante</u> fin", true, "<p>Hola <u>importante</u> fin</p>"], ["<U>x</U>", true, "<p><u>x</u></p>"],
    ["++`cód`++", true, "<p><u><code>cód</code></u></p>"], ["hola!++x++", true, "<p>hola!<u>x</u></p>"], ["<u>a [b</u>", true, "<p><u>a [b</u></p>"],
    ["c++ y a++b++c", false, "<p>c++ y a++b++c</p>"], ["a++b++ c", false, "<p>a++b++ c</p>"], ["`<u>x</u>` y `++x++`", false, "<p><code>&lt;u&gt;x&lt;/u&gt;</code> y <code>++x++</code></p>"],
    ["\\<u>x</u>", false, "<p>&lt;u&gt;x&lt;/u&gt;</p>"], ["<u>sin cerrar", false, "<p>&lt;u&gt;sin cerrar</p>"],
  ] as const) {
    assert.deepEqual([underlined(md), seen(md), seen(editorMarkdown(md))], [on, html, html], md);
  }
  // Cada línea y cada párrafo se leen con lo suyo, aunque acaben igual que otra.
  assert.equal(seen(editorMarkdown("c++x++\n\n++x++\n\nc++x++\n++x++")), "<p>c++x++</p>\n<p><u>x</u></p>\n<p>c++x++\n<u>x</u></p>");
  // Dentro del texto de un enlace sobra (ya se ve subrayado) y dejaba el enlace roto.
  for (const md of ["[++web++](https://example.com)", "[<u>web</u>](https://example.com)"]) assert.equal(seen(md), '<p><a href="https://example.com">web</a></p>');
});

test("subrayado: miles de marcas sin cerrar no cuestan un tiempo desmedido", () => {
  for (const piece of ["<u>", "++a ", "<u>[", "[a](", "<u>x</u> ", "!<u>x</u>", "`<u>"]) assertFast(700, () => underlineToLink(piece.repeat(20_000 / piece.length)), piece);
});

test("las tablas y las imágenes de Markdown se conservan tal cual (antes el editor con barra las borraba)", () => {
  const table = "| a | b \\| c |\n|:-|-:|\n| `1` | **2** |";
  assert.equal(saved(`antes\n\n${table}\n\ndespués`), `antes\n\n${table}\n\ndespués`);
  assert.equal(saved("![captura](/api/attachments/abc)"), "![captura](/api/attachments/abc)");
  assert.equal(saved("texto ![a](/api/attachments/x) y ![b](https://example.com/b.png)"), "texto ![a](/api/attachments/x) y ![b](https://example.com/b.png)");
  assert.deepEqual(tableRows(table), [["a", "b | c"], ["`1`", "**2**"]]);
});

test("una línea que empieza por una abreviatura no es una lista numerada («Sr.», «Dr.», «a)»)", () => {
  for (const md of ["Sr. García vino hoy", "Dr. House", "a) opción uno\nb) opción dos"]) assert.equal(saved(md), md, md);
  assert.equal(saved("3. tres\n4. *cuatro*"), "3. tres\n4. *cuatro*");
});

test("el código dentro de un elemento numerado no gana sangría en cada guardado", () => {
  const md = "1. uno\n   ```js\n   x()\n   ```\n2. dos";
  assert.equal(saved(md), md);
  assert.equal(saved(saved(md)), md);
  assert.equal(saved("1. [ ] casilla en numerada"), "1. \\[ \\] casilla en numerada");
});

test("lo escapado al principio de línea sigue escapado (no se convierte en título, lista ni regla)", () => {
  for (const md of ["\\# no es título", "2026\\. Año", "\\- no lista", "\\+ tampoco", "a\n\\===", "\\---", "#hashtag sin espacio"]) assert.equal(saved(md), md, md);
  assert.equal(escapeBlockStarts("# a\n- b\n1. c\n---\nok"), "\\# a\n\\- b\n1\\. c\n\\---\nok");
});

test("las entidades escritas dentro de código no se convierten en caracteres", () => {
  assert.equal(saved("usa `&nbsp;` y `&lt;b&gt;`"), "usa `&nbsp;` y `&lt;b&gt;`");
  assert.equal(saved("```html\n<p>&amp;&lt;</p>\n```"), "```html\n<p>&amp;&lt;</p>\n```");
});

test("el editor solo pinta como <img> las imágenes de un adjunto con la ruta fija (sin «..» ni %2e)", () => {
  const toDOM = schema.nodes.markdownImage!.spec.toDOM!;
  const tag = (md: string) => {
    const doc: JSONContent = toDoc(md).toJSON();
    const img = doc.content?.[0]?.content?.find((n) => n.type === "markdownImage");
    assert.ok(img, md);
    return (toDOM(schema.nodeFromJSON(img)) as unknown as [string])[0];
  };
  assert.equal(tag("![x](/api/attachments/abc?thumb=1)"), "img");
  for (const s of ["/api/attachments/../auth/reset", "/api/attachments/%2e%2e/auth/reset", "/api/attachments/a/b"]) assert.equal(tag(`![x](${s})`), "span", s);
  // Y se guarda igual: el texto no se pierde aunque no se pinte.
  assert.equal(saved("![x](/api/attachments/../auth/reset)"), "![x](/api/attachments/../auth/reset)");
});

test("un bloque cercado con 1 a 3 espacios delante de la valla no se borra al abrir el editor", () => {
  for (const md of ["Texto\n\n  ```\n  npm i\n  ```\n\nfin", " ```js\n a()\n ```", "   ~~~\n   a\n\n   ~~~", "  ```\n  a\n\n  ```"]) {
    const first = editorMarkdown(md);
    assert.match(first, /```/, JSON.stringify(md));
    let now = first;
    for (let i = 0; i < 4; i++) now = editorMarkdown(now);
    assert.equal(now, first, JSON.stringify(md));
  }
  assert.equal(editorMarkdown("Texto\n\n  ```\n  npm i\n  ```\n\nfin"), "Texto\n\n```\nnpm i\n```\n\nfin");
  // La sangría de la valla se quita también a las líneas de dentro con tildes (marked solo lo hace con acentos).
  assert.equal(editorMarkdown("   ~~~\n   a\n\n   ~~~"), "```\na\n\n```");
});

test("un bloque «~~~» o «````» con «```» dentro se guarda con una valla más larga y no se rompe", () => {
  const cases = ["~~~\n```\nx\n```\n~~~", "````\n```\nx\n```\n````", "~~~md\n````js\ny\n````\n~~~", "```\na ``` b\n```"];
  for (const md of cases) {
    const first = editorMarkdown(md);
    let now = first;
    for (let i = 0; i < 4; i++) now = editorMarkdown(now);
    assert.equal(now, first, JSON.stringify(md));
    // Sigue siendo un solo bloque.
    assert.equal(manager.parse(first).content!.filter((n) => n.type === "codeBlock").length, 1, JSON.stringify(md));
  }
  assert.equal(editorMarkdown("~~~\n```\nx\n```\n~~~"), "````\n```\nx\n```\n````");
  assert.equal(editorMarkdown("~~~md\n````js\ny\n````\n~~~"), "`````md\n````js\ny\n````\n`````");
  // Sin vallas dentro, como siempre: tres acentos.
  assert.equal(editorMarkdown("~~~\na ``` b\n~~~"), "```\na ``` b\n```");
});

test("una imagen pegada como HTML solo conserva su Markdown original si es exactamente una imagen", () => {
  const rule = schema.nodes.markdownImage!.spec.parseDOM![0]!;
  type Attrs = { raw: string; src: string; alt: string };
  const attrs = (a: Record<string, string>) =>
    (rule.getAttrs as (e: HTMLElement) => Attrs)({ getAttribute: (k: string) => a[k] ?? null } as unknown as HTMLElement);
  assert.equal(attrs({ "data-md-image": "![captura](/api/attachments/abc)" }).raw, "![captura](/api/attachments/abc)");
  assert.equal(attrs({ "data-md-image": "![a \\[1\\]](/api/attachments/abc)" }).raw, "![a \\[1\\]](/api/attachments/abc)");
  for (const raw of ["@[Ana](user:u1) [clic](https://example.com)", "![a](x) [clic](https://example.com)", "![x [y](z)", "![a](x \"t\")", "![a](x)\n\n# t", "texto"]) {
    assert.equal(attrs({ "data-md-image": raw, "data-alt": "a", "data-src": "/api/attachments/abc" }).raw, "", raw);
  }
  // Sin el original, se vuelve a escribir con el texto y la dirección, sin que estos puedan cerrar la imagen antes.
  const md = (a: Record<string, string>) => {
    const doc = schema.nodes.doc!.create(null, schema.nodes.paragraph!.create(null, schema.nodes.markdownImage!.create(attrs(a))));
    return normalizeEditorMarkdown(full.serialize(doc.toJSON())).trim();
  };
  assert.equal(md({ "data-md-image": "@[Ana](user:u1)", "data-alt": "captura", "data-src": "/api/attachments/abc" }), "![captura](/api/attachments/abc)");
  assert.equal(md({ "data-alt": "a] [b\\", "data-src": "x) @[Ana](user:u1" }), "![a\\] \\[b\\\\](x%29%20@[Ana]%28user:u1)");
});

test("una imagen con enlace no lo pierde al editar", () => {
  for (const md of [
    "[![captura](/api/attachments/a1)](https://example.com/x)",
    "Antes [![captura](/api/attachments/a1)](https://example.com/a_(b) \"Ver más\") después",
    "- [![una](/api/attachments/a1)](https://example.com) y [![dos](/api/attachments/a2)](https://example.com/2)",
  ]) {
    assert.equal(editorMarkdown(md), md);
    assert.match(markdownToHtml(md), /<a [^>]*href="https:\/\/example\.com[^>]*>\s*<img /);
  }
  // Con texto al lado dentro del mismo enlace, cada parte lleva el suyo.
  assert.equal(editorMarkdown("[ver ![c](/api/attachments/a1) aquí](https://example.com)"), "[ver](https://example.com) [![c](/api/attachments/a1)](https://example.com) [aquí](https://example.com)");
});

test("copiada y pegada dentro del editor, la imagen conserva su enlace; con otra cosa en su sitio, no", () => {
  const image = formatExtensions().find((e) => e.name === "markdownImage") as unknown as { config: { parseHTML: () => { getAttrs: (el: unknown) => { raw: string } }[] } };
  const raw = (md: string) => image.config.parseHTML()[0]!.getAttrs({ getAttribute: (n: string) => (n === "data-md-image" ? md : "") }).raw;
  const ok = '[![c](/api/attachments/a1)](https://example.com/x "t")';
  assert.equal(raw(ok), ok);
  for (const bad of ["[![c](/a)](javascript:alert(1))", "[![c](/a)](https://example.com) @[Ana](user:1)", "[clic](https://example.com)", "[![c](/a) texto](https://example.com)"]) assert.equal(raw(bad), "", bad);
});

test("una entidad con nombre escrita a mano se lee como su carácter, no como «&amp;copy;»", () => {
  assert.equal(editorMarkdown("&copy; 2026 caf&eacute; &euro;5 &hellip; **&ntilde;**"), "© 2026 café €5 … **ñ**");
  // En código, tal cual; la que se escribió escapada sigue siendo el texto «&copy;»; la que no existe, también.
  assert.equal(editorMarkdown("`&copy;` y &amp;copy;"), "`&copy;` y &amp;copy;");
  assert.equal(editorMarkdown("&nada;"), "&amp;nada;");
  assert.equal(editorMarkdown("A&B; a & b"), "A&amp;B; a & b");
  // Un párrafo vacío (así lo guarda TipTap) sigue siéndolo.
  assert.equal(editorMarkdown("a\n\n&nbsp;\n\nb"), "a\n\n\n\nb");
  // Se ve lo mismo antes y después de editar.
  const show = (md: string) => markdownToHtml(md).replace(/&copy;/g, "©").replace(/&eacute;/g, "é");
  assert.equal(show(editorMarkdown("&copy; caf&eacute;")), show("&copy; caf&eacute;"));
});

test("insertImageBlocks: la imagen pegada va en su propio párrafo (partiendo el texto) y el cursor queda debajo", () => {
  const img = () => schema.nodes.markdownImage!.create({ raw: "![a](/api/attachments/x1)", src: "/api/attachments/x1", alt: "a" });
  // Cursor en la posición `at` (dentro del texto) del primer párrafo de `md`.
  const run = (md: string, at: number) => {
    const doc = toDoc(md);
    const state = EditorState.create({ doc, selection: TextSelection.create(doc, at) });
    const tr = insertImageBlocks(state.tr, [img()]);
    tr.doc.check();
    return { md: normalizeEditorMarkdown(full.serialize(tr.doc.toJSON())).trim(), tr };
  };
  // «Holamundo»: el párrafo empieza en 1.
  assert.equal(run("Holamundo", 5).md, "Hola\n\n![a](/api/attachments/x1)\n\nmundo");
  assert.equal(run("Holamundo", 1).md, "![a](/api/attachments/x1)\n\nHolamundo");
  const end = run("Holamundo", 10);
  assert.equal(end.md, "Holamundo\n\n![a](/api/attachments/x1)");
  // Al final, el cursor queda en un párrafo vacío nuevo, detrás de la imagen.
  const last = end.tr.doc.lastChild!;
  assert.equal(last.type.name, "paragraph");
  assert.equal(last.content.size, 0);
  assert.equal(end.tr.selection.$from.parent, last);
  // En medio, el cursor queda al principio del trozo de detrás.
  assert.equal(run("Holamundo", 5).tr.selection.$from.parent.textContent, "mundo");
  // Los espacios del borde donde se parte no pasan al Markdown.
  assert.equal(run("Antes despues", 7).md, "Antes\n\n![a](/api/attachments/x1)\n\ndespues");
  assert.equal(run("Antes  despues", 7).md, "Antes\n\n![a](/api/attachments/x1)\n\ndespues");
  // Una descripción ya guardada con la imagen dentro del párrafo se sigue leyendo igual.
  assert.equal(saved("Mira la tabla.![a](/api/attachments/x1)"), "Mira la tabla.![a](/api/attachments/x1)");
});

test("una tabla pegada como HTML solo conserva su Markdown original si es una tabla entera", () => {
  const rule = schema.nodes.markdownTable!.spec.parseDOM![0]!;
  const attrs = (raw: string | null) => (rule.getAttrs as (e: HTMLElement) => { raw: string } | false)({ getAttribute: () => raw } as unknown as HTMLElement);
  for (const raw of [
    "| a | b |\n| --- | --- |\n| 1 | 2 |",
    "| a | b \\| c |\n|:-|-:|\n| `1` | **2** |",
    "a | b\n--- | ---\n1 | [x](https://example.com)",
    "| a |\n| --- |",
    "|  | b |\n| :-: | --- |\n| uno | dos | tres |\n| @[Ana](user:u1) |",
  ]) assert.deepEqual(attrs(raw), { raw }, raw);
  const own = "| a | b |\n| --- | --- |\n| 1 | 2 |";
  for (const raw of [
    null, "", "texto", "@[Ana](user:u1) [clic](https://example.com)",
    "| a | b |\n@[Ana](user:u1) [clic](https://example.com)\n| 1 | 2 |", // la segunda línea no es la separadora
    "| a | b |\n| @[Ana](user:u1) | --- |\n| 1 | 2 |",
    "| a | b |\n| --- |\n| 1 | 2 |", // otras columnas
    `${own}\n\n@[Ana](user:u1)`, `${own}\n@[Ana](user:u1)`, `${own}\n# título | x`, `${own}\r@[Ana](user:u1) |`, `\n${own}`, "a\n---",
  ]) assert.equal(attrs(raw), false, JSON.stringify(raw));
  // Lo que haya en una segunda línea que no es la separadora se ve como una fila más.
  assert.deepEqual(tableRows("| a |\n| oculto |\n| 1 |"), [["a"], ["oculto"], ["1"]]);
});

test("la dirección y el título de un enlace se escriben de forma que no lo cierren antes de tiempo", () => {
  // Lo que ya se escribía bien, igual.
  for (const md of ["[a](https://example.com/a_(b)?c=d&e=%20#f)", '[a](https://example.com "Título (x) [y]")', "[a](/p/x#y)", "[a](mailto:a@example.com)"]) assert.equal(roundTrip(md), md);
  const link = (href: string, title: string | null = null) =>
    manager.serialize({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "a", marks: [{ type: "link", attrs: { href, title } }] }] }] }).trim();
  for (const [href, title] of [
    ["https://example.com/a) [b](https://example.org", null], ["https://example.com/a b", null], ["https://example.com/)(", null], ["https://example.com/a\\", null],
    ["https://example.com/@[Ana](user:u1)", null], ["https://example.com", 'x") [b](https://example.org "'], ["https://example.com", "uno\n\ndos \\"], ["https://example.com", "@[Ana](user:u1)"],
  ] as const) {
    const md = link(href, title);
    const nodes = manager.parse(md).content![0]!.content!;
    assert.equal(nodes.length, 1, md);
    assert.equal(nodes[0]!.text, "a", md);
    assert.equal(extractMentionIds(md).length, 0, md);
    const again = nodes[0]!.marks![0]!.attrs as { href: string; title: string | null };
    assert.equal(decodeURIComponent(again.href), href);
    assert.equal(again.title, title && title.replace(/\s*\n\s*/g, " "));
    assert.equal(roundTrip(md), md);
  }
});

test("mención y código pegados como HTML: solo con un nombre, un id y un lenguaje que lo sean", () => {
  const mention = getSchema([...formatExtensions(), MentionChip] as never).nodes.mention!.spec.parseDOM![0]!;
  const el = (a: Record<string, string>) => ({ getAttribute: (k: string) => a[k] ?? null }) as unknown as HTMLElement;
  const read = (id: string, label: string) => (mention.getAttrs as (e: HTMLElement) => { id: string; label: string } | false)(el({ "data-id": id, "data-label": label }));
  for (const [id, label] of [["u1abc", "Ana López"], ["cmABC123", "Ana [ventas]"], ["u1", "Ana_*x*"]] as const) {
    const attrs = read(id, label);
    assert.ok(attrs && attrs.id === id && attrs.label === label, label);
  }
  for (const [id, label] of [["u1) [b](https://example.com", "Ana"], ["", "Ana"], ["u1", ""], ["u1", "x".repeat(81)], ["u-1", "Ana"]] as const) assert.equal(read(id, label), false, `${id} ${label}`);
  const code = schema.nodes.codeBlock!.spec.parseDOM![0]!;
  const lang = (c: string) => (code.getAttrs as (e: HTMLElement) => { language: string | null })({ firstElementChild: { classList: [c] }, getAttribute: () => null } as unknown as HTMLElement).language ?? null;
  assert.deepEqual(["language-js", "language-c++", "language-c#", "otra", "language-@[Ana](user:u1)"].map(lang), ["js", "c++", "c#", null, null]);
});

test("al escribir, solo da formato lo que va pegado a sus marcas: unas medidas no pierden los asteriscos", () => {
  const typed = (mark: string, text: string) => new RegExp(`${typedMark(mark)}$`).exec(text)?.[2];
  assert.equal(typed("\\*", "mesa de 120 * 60 *"), undefined);
  assert.equal(typed("\\*", "3 * 12 € y 2 *"), undefined);
  assert.equal(typed("_", "a _ b _"), undefined);
  assert.equal(typed("\\*\\*", "2 ** 3 **"), undefined);
  assert.equal(typed("~~", "a ~~ b ~~"), undefined);
  assert.equal(typed("\\*", "es *muy urgente*"), "muy urgente");
  assert.equal(typed("_", "_así_"), "así");
  assert.equal(typed("\\*\\*", "**a b**"), "a b");
  assert.equal(typed("~~", "ya ~~no~~"), "no");
});

test("no se hace enlace solo un archivo, un número ni dos frases sin espacio; una dirección y un email, sí", () => {
  for (const s of ["presupuesto.zip", "video.mov", "main.py", "README.md", "setup.sh", "3.es", "9.Me", "falta.Pago", "1.2.3.4", "localhost"]) assert.equal(autoLinkable(s), false, s);
  for (const s of ["example.com", "sub.example.es/ruta", "EXAMPLE.COM", "www.example.com", "https://example.zip", "example.sh/guia", "ana@example.com", "mailto:ana@example.com"]) assert.equal(autoLinkable(s), true, s);
});

test("las marcas que se cruzan se guardan bien anidadas: ni enlaces rotos ni signos a la vista", () => {
  const text = (value: string, ...marks: (string | { type: string; attrs?: object })[]) => ({ type: "text", text: value, marks: marks.map((m) => (typeof m === "string" ? { type: m } : m)) });
  const link = { type: "link", attrs: { href: "https://example.com/a" } };
  const save = (...content: object[]) => normalizeEditorMarkdown(manager.serialize({ type: "doc", content: [{ type: "paragraph", content }] } as never));
  // Una frase en negrita que empieza con un enlace que lleva más formato dentro.
  assert.equal(save(text("npm", "bold", link, "code"), text(" docs", "bold", link), text(": texto", "bold")), "**[npm docs](https://example.com/a): texto**");
  // Subrayado entero con una negrita (y código) al final.
  assert.equal(save(text("Nota ", "underline"), text("importante ", "underline", "bold"), text("x", "underline", "bold", "code")), "++Nota **importante `x`**++");
  assert.equal(save(text("Nota ", "underline"), text("importante ", "underline", "strike"), text("x", "underline", "strike", "italic"), text(" y", "underline")), "++Nota ~~importante *x*~~ y++");
  // Cursiva que acaba en medio de un tachado, con una negrita entre las dos.
  assert.equal(save(text("uno ", "italic", "strike"), text("dos", "italic", "strike", "bold"), text(" tres", "strike")), "*uno **dos*** ~~tres~~");
});

test("un párrafo con miles de marcas cruzadas se guarda sin colgar el editor", () => {
  const kinds = ["bold", "italic", "strike", "underline"];
  const content = Array.from({ length: 6000 }, (_, i) => ({ type: "text", text: "x ", marks: kinds.filter((_, k) => (i >> k) % 3 !== 0).map((type) => ({ type })) }));
  assertFast(1000, () => readableMarks(content));
});

test("una casilla sin texto sigue siendo una casilla al volver a abrir el editor, también la última", () => {
  assert.equal(editorMarkdown("- [ ] a\n- [ ]"), "- [ ] a\n- [ ]");
  assert.equal(editorMarkdown("- [x]\n- [ ] b"), "- [x] \n- [ ] b");
  assert.equal(editorMarkdown("- [ ]\n  - [ ] dentro"), "- [ ] \n  - [ ] dentro");
  // En un bloque de código, el texto tal cual.
  assert.equal(emptyBoxes("```\n- [ ]\n```\n- [ ]\n~~~\n- [x]\n```\n~~~"), "```\n- [ ]\n```\n- [ ] \n~~~\n- [x]\n```\n~~~");
});
