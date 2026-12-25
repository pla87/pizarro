import assert from "node:assert/strict";
import { test } from "node:test";
import { emojiImages, isPlainWrapperHtml, looksLikeMarkdown, looksPreformatted, markdownFromPaste } from "../src/lib/markdown-paste";
import { assertFast } from "./timing";

const MD = "## Título\n\n- uno\n- **dos**";

test("looksLikeMarkdown: detecta Markdown y descarta prosa", () => {
  assert.equal(looksLikeMarkdown(MD), true);
  assert.equal(looksLikeMarkdown("Hola, esto es un texto normal."), false);
});

test("HTML de Gboard (div por línea) cuenta como texto plano", () => {
  const html = "<div>## Título</div><div><br></div><div>- uno</div><div>- **dos**</div>";
  assert.equal(isPlainWrapperHtml(html), true);
  assert.equal(markdownFromPaste(MD, html), MD);
});

test("HTML de iOS (span con estilo) cuenta como texto plano", () => {
  const html = '<span style="font-family: -apple-system; font-size: 17px; color: rgb(0, 0, 0);">## Título<br>- uno<br>- **dos**</span>';
  assert.equal(isPlainWrapperHtml(html), true);
  assert.equal(markdownFromPaste(MD, html), MD);
});

test("prefijo <meta charset> y comentarios de fragmento se ignoran", () => {
  assert.equal(isPlainWrapperHtml('<meta charset="utf-8"><p>- uno</p>'), true);
  assert.equal(isPlainWrapperHtml("<html><body><!--StartFragment--><span>- uno</span><!--EndFragment--></body></html>"), true);
});

test("HTML con formato real mantiene la ruta HTML", () => {
  for (const html of [
    "<ul><li>uno</li></ul>",
    "<h2>Título</h2>",
    '<a href="https://example.com">enlace</a>',
    "<strong>dos</strong>",
    "<em>dos</em>",
    "<code>x</code>",
    "<table><tr><td>a</td></tr></table>",
    '<img src="x.png">',
    '<meta charset="utf-8"><b>negrita</b>',
    '<span style="font-weight: 700">negrita</span>',
    '<span style="font-style:italic">cursiva</span>',
  ]) {
    assert.equal(isPlainWrapperHtml(html), false, html);
    assert.equal(markdownFromPaste(MD, html), null, html);
  }
});

test("sin HTML o sin aspecto de Markdown", () => {
  assert.equal(markdownFromPaste(MD, ""), MD);
  assert.equal(markdownFromPaste("texto normal", "<div>texto normal</div>"), null);
  assert.equal(markdownFromPaste("", "<div>- uno</div>"), null);
});

test("R42C1: la línea de un .txt con viñeta, negrita y código se trata como Markdown", () => {
  const line = "* **Guardado Local en Borrador (`localStorage`):**";
  assert.equal(markdownFromPaste(line, ""), line);
  assert.equal(markdownFromPaste(line, `<meta charset="utf-8"><div><span>${line}</span></div>`), line);
});

test("un registro o una traza con líneas sangradas se pega en un bloque de código, línea a línea", () => {
  const trace = "Error: no hay conexión\n    at connect (db.js:10:5)\n    at main (app.js:3:1)\n\nReintento en 5 s";
  assert.equal(markdownFromPaste(`${trace}\n`, ""), `\`\`\`\n${trace}\n\`\`\``);
  // Con el envoltorio de un teclado o de un editor de código, y con saltos de línea de Windows.
  assert.equal(markdownFromPaste("servicio:\r\n\tpuerto: 80\r\n", "<div>servicio:</div><div>puerto: 80</div>"), "```\nservicio:\n\tpuerto: 80\n```");
  // Con comillas de código dentro, la valla es más larga.
  assert.equal(markdownFromPaste("a ``` b\n    c()", ""), "````\na ``` b\n    c()\n````");
  // Con formato de verdad en el HTML, el pegado de siempre.
  assert.equal(markdownFromPaste(trace, "<p><b>Error</b></p>"), null);
});

test("el texto corriente no pasa a bloque de código", () => {
  for (const s of [
    "una línea",
    "    una sola línea sangrada",
    "uno\ndos\ntres",
    " uno\n dos",
    "Primer párrafo de la carta.\n   El segundo empieza con sangría y sigue con varias palabras más.",
    "Lista:\n  • uno\n  • dos",
    "Quedamos así entonces.\n\n    Ana García\n    Tel. 600 000 000",
    "Envío a:\n    Juan Pérez\n    C/ Mayor 5, 3.º B\n    28001 Madrid",
    "Caminante, son tus huellas\n   el camino y nada más;\nCaminante, no hay camino,\n   se hace camino al andar.",
    "Temas:\n  – presupuesto\n  – plazos",
  ]) {
    assert.equal(looksPreformatted(s), false, s);
    assert.equal(markdownFromPaste(s, ""), null, s);
  }
  // Una línea larguísima no cuesta más de la cuenta.
  const long = `a\n  ${"palabra ".repeat(100_000)}`;
  assert.equal(assertFast(500, () => looksPreformatted(long), "línea larguísima"), false);
});

test("una configuración o una traza con «- » o «* » no se lee como una lista: bloque de código con su sangría", () => {
  for (const s of [
    'services:\n  web:\n    image: nginx\n    ports:\n      - "80:80"\n  db:\n    image: postgres',
    'Exception in thread "main"\n\tat com.x.Y.z(Y.java:10)\n\tat com.x.Z.run(Z.java:12)\n * nota',
  ]) assert.equal(markdownFromPaste(s, ""), `\`\`\`\n${s}\n\`\`\``);
  for (const s of ["- Tarea:\n  estado: hecho\n  quién: Ana", "Temas:\n  - presupuesto\n  - plazos", "## Plan\n- uno\n  estado: hecho\n  quien: ana"]) {
    assert.doesNotMatch(markdownFromPaste(s, "")!, /```/, s);
  }
});

test("lo pegado que parece Markdown conserva las líneas que se veían", () => {
  const cases: [string, string][] = [
    // Unos mensajes de WhatsApp Web con negrita suya, y una nota con una línea que empieza por «- » o «2) ».
    ["Hola *Ana*\nTe paso esto\nGracias", "Hola *Ana*  \nTe paso esto  \nGracias"],
    ["Comprar:\r\n- pan\r\n- leche\r\nGracias\r\nLuis", "Comprar:\n- pan\n- leche\n\nGracias  \nLuis"],
    ["Hola\n2) llamar\n3) escribir", "Hola  \n2) llamar  \n3) escribir"],
    ["1. uno\n   sigue\n2. dos", "1. uno  \n   sigue\n2. dos"],
    // Lo que tiene su propio bloque se queda igual: títulos, tablas, código, citas.
    ["Título\n---\n- uno", "Título\n---\n- uno"],
    ["| a | b |\n|---|---|\n| 1 | 2 |\n\n- x", "| a | b |\n|---|---|\n| 1 | 2 |\n\n- x"],
    ["```js\nuno\ndos\n```\n- x", "```js\nuno\ndos\n```\n- x"],
    ["- x\n\n    uno\n    dos", "- x\n\n    uno\n    dos"],
  ];
  for (const [plain, md] of cases) assert.equal(markdownFromPaste(plain, ""), md);
  // Un .md cortado a 80 columnas: sus líneas siguen siendo un párrafo.
  const wrapped = "Esta guía explica **cómo** instalar el programa en un servidor propio, qué hace\nfalta tener antes de empezar y qué hacer si algo no sale a la primera, paso a\npaso y sin dar nada por sabido.";
  assert.equal(markdownFromPaste(wrapped, ""), wrapped);
});

test("miles de líneas vacías o seguidas no congelan la página", () => {
  for (const s of [`a${"\n   ".repeat(5_000)}\n- b`, `a${"\n".repeat(50_000)}x`, `${"b\n".repeat(50_000)}- a`, `- a\n${"b\n".repeat(50_000)}`]) {
    assertFast(500, () => markdownFromPaste(s, ""), JSON.stringify(s.slice(0, 12)));
  }
});

test("los emojis que llegan como imágenes (Gmail, WhatsApp Web) se quedan como texto; las demás imágenes, no", () => {
  assert.equal(emojiImages(`<span>Listo <img src="data:," alt="🙂" draggable="false"> nos vemos <IMG alt='🎉🎉' src=x></span>`), "<span>Listo 🙂 nos vemos 🎉🎉</span>");
  for (const e of ["👨‍👩‍👧", "👍🏽", "🇪🇸", "1️⃣", "❤️"]) assert.equal(emojiImages(`<img alt="${e}">`), e);
  for (const img of ['<img src="foto.png" alt="Pie de foto 🙂">', '<img src="1.png" alt="12">', '<img alt="">', '<img src="x">', '<img alt="#">']) assert.equal(emojiImages(img), img);
});
