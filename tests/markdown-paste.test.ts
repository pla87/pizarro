import assert from "node:assert/strict";
import { test } from "node:test";
import { isPlainWrapperHtml, looksLikeMarkdown, looksPreformatted, markdownFromPaste } from "../src/lib/markdown-paste";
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
  assert.equal(markdownFromPaste("a ``` b\n    c", ""), "````\na ``` b\n    c\n````");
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
  ]) {
    assert.equal(looksPreformatted(s), false, s);
    assert.equal(markdownFromPaste(s, ""), null, s);
  }
  // Una línea larguísima no cuesta más de la cuenta.
  const long = `a\n  ${"palabra ".repeat(100_000)}`;
  assert.equal(assertFast(500, () => looksPreformatted(long), "línea larguísima"), true);
});
