// Listas pegadas de Word y de Outlook: párrafos con la viñeta escrita → <ul>/<ol> con sus niveles.
import assert from "node:assert/strict";
import { test } from "node:test";
import { replaceWordLists, wordListMarkdown } from "../src/lib/paste-word-list";
import { assertFast } from "./timing";

/** Un elemento de lista como lo copia Word. */
const item = (text: string, marker = "·", level = 1, cls = "MsoListParagraphCxSpMiddle") =>
  `<p class=${cls} style='margin-left:${36 * level}.0pt;text-indent:-18.0pt;mso-list:l0 level${level} lfo1'><![if !supportLists]><span style='font-family:Symbol;mso-fareast-font-family:Symbol'><span style='mso-list:Ignore'>${marker}<span style='font:7.0pt "Times New Roman"'>&nbsp;&nbsp;&nbsp;&nbsp; </span></span></span><![endif]>${text}<o:p></o:p></p>`;
/** Sin lo que no se ve (avisos condicionales, <o:p>, los <span> de Word), para comparar la estructura. */
const clean = (html: string) => html.replace(/<!\[(?:if [^\]]*|endif)\]>|<!--\[(?:if [^\]]*|endif)\]-->|<\/?(?:o:p|span)\b[^>]*>|\r?\n/g, "");
const convert = (html: string) => clean(replaceWordLists(html));

test("viñetas de Word: una lista con sus niveles y el formato de cada elemento; lo de alrededor, igual", () => {
  const html = `<p class=MsoNormal>Antes</p>\n${item("Uno")}\n${item("Dentro", "o", 2)}\r\n${item("Más <b>dentro</b>", "§", 3)}\n${item("Dos")}\n<p class=MsoNormal>Después</p>`;
  assert.equal(convert(html), "<p class=MsoNormal>Antes</p><ul><li><p>Uno</p><ul><li><p>Dentro</p><ul><li><p>Más <b>dentro</b></p></li></ul></li></ul></li><li><p>Dos</p></li></ul><p class=MsoNormal>Después</p>");
});

test("numeradas: <ol>, con el número por el que empiezan; «1.2.» y las letras también cuentan", () => {
  assert.equal(convert(item("Uno", "1.") + item("Dos", "2.")), "<ol><li><p>Uno</p></li><li><p>Dos</p></li></ol>");
  assert.equal(convert(item("Tres", "3)") + `<p class=MsoNormal>Un inciso</p>` + item("Cuatro", "4)")), '<ol start="3"><li><p>Tres</p></li></ol><p class=MsoNormal>Un inciso</p><ol start="4"><li><p>Cuatro</p></li></ol>');
  assert.equal(convert(item("Uno", "1.") + item("Uno dos", "1.2.", 2) + item("Letra", "a)", 3)), '<ol><li><p>Uno</p><ol start="2"><li><p>Uno dos</p><ol><li><p>Letra</p></li></ol></li></ol></li></ol>');
  // De numerada a viñetas en el mismo nivel: dos listas.
  assert.equal(convert(item("Uno", "1.") + item("Punto")), "<ol><li><p>Uno</p></li></ol><ul><li><p>Punto</p></li></ul>");
});

test("comentarios condicionales (<!--[if…]-->), un nivel que empieza dentro y el último sin cerrar", () => {
  const word = item("Uno", "·", 2).replace("<![if !supportLists]>", "<!--[if !supportLists]-->").replace("<![endif]>", "<!--[endif]-->");
  assert.equal(convert(word + item("Fuera")), "<ul><li><p>Uno</p></li></ul><ul><li><p>Fuera</p></li></ul>");
  assert.equal(convert(item("Uno").replace("</p>", "")), clean(item("Uno").replace("</p>", "")));
});

test("Outlook en la web quita las marcas de Word: la viñeta se reconoce por el texto y el nivel por la sangría", () => {
  const web = (text: string, marker: string, margin: string) => `<p class="MsoListParagraph" style="margin-left:${margin};text-indent:-18pt"><span style="font-family:Symbol"><span>${marker}<span style="font:7pt &quot;Times New Roman&quot;">&nbsp;&nbsp;&nbsp; </span></span></span>${text}</p>`;
  assert.equal(convert(web("Uno &amp; medio", "·", "36pt") + web("Dentro", "o", "1in")), "<ul><li><p>Uno &amp; medio</p><ul><li><p>Dentro</p></li></ul></li></ul>");
  assert.equal(convert(web("Uno", "1.", "36pt") + web("Dos", "2.", "36pt")), "<ol><li><p>Uno</p></li><li><p>Dos</p></li></ol>");
});

test("lo que no es una lista no se toca: párrafo de lista sin viñeta, títulos numerados, «mso-list:none» y HTML de otros", () => {
  for (const html of [
    `<p class=MsoListParagraph>Sin viñeta</p>`,
    `<p class=MsoListParagraph>o sea, un párrafo normal</p>`,
    `<p class=MsoListParagraph>A. García dijo que sí</p>`,
    `<p class=MsoNormal style='mso-list:none'>Texto</p>`,
    `<h1 style='mso-list:l0 level1 lfo1'><span style='mso-list:Ignore'>1.</span>Título</h1>`,
    `<ul><li>uno</li></ul><p>· dos</p>`,
  ]) assert.equal(replaceWordLists(html), html);
});

test("campo de Markdown: «·», un tabulador y el texto pasan a «- texto» con su nivel; si no casan, null", () => {
  const html = item("Uno") + item("Dentro", "o", 2) + `<p class=MsoNormal>Texto</p>` + item("Primero", "1.");
  assert.equal(wordListMarkdown("·\tUno\r\no\tDentro\r\nTexto\r\n1.\tPrimero", html), "- Uno\n    - Dentro\nTexto\n1. Primero");
  assert.equal(wordListMarkdown("Otra cosa", html), null);
  assert.equal(wordListMarkdown("- Uno", "<ul><li>Uno</li></ul>"), null);
});

test("un pegado enorme no se atasca", () => {
  assertFast(1500, () => replaceWordLists(item("Uno").repeat(5000)), "5.000 elementos");
  assertFast(1500, () => replaceWordLists("<p class=MsoListParagraph style='mso-list:l0 level1 lfo1'>".repeat(20_000)), "etiquetas sin cerrar");
  assertFast(1500, () => replaceWordLists(`<p class=MsoListParagraph>${" ".repeat(200_000)}x</p>`), "espacios");
});
