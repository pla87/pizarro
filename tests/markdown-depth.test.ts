// Markdown tan anidado que cuelga o agota a las bibliotecas que lo pintan: se reconoce en una pasada y sale sin formato.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { tooDeepMarkdown, tooHeavyMarkdown } from "../src/lib/markdown-depth";
import { markdownToHtml } from "../src/lib/markdown-html";
import { markdownToPdfBlocks } from "../src/lib/pdf-markdown";

const DEEP: Record<string, string> = {
  citas: ">".repeat(2000),
  "citas con texto": `${"> ".repeat(900)}hola`,
  listas: `${"- ".repeat(990)}a`,
  numeradas: `${"12. ".repeat(400)}a`,
  mezcladas: ">- ".repeat(600),
  "tras otro texto": `Hola\r\n\r\n${"* ".repeat(300)}a\r\nadiós`,
  escalera: Array.from({ length: 130 }, (_, i) => `${" ".repeat(2 * i)}- a`).join("\n"),
  cursivas: "*a ".repeat(300) + " a*".repeat(300),
  negritas: `${"*".repeat(600)}a${"*".repeat(600)}`,
  tachados: "~~a ".repeat(200) + " a~~".repeat(200),
  imágenes: "![".repeat(300) + "](a)".repeat(300),
};

test("lo reconoce en citas, listas, énfasis e imágenes", () => {
  for (const [name, text] of Object.entries(DEEP)) assert.equal(tooDeepMarkdown(text), true, name);
});

test("lo que se escribe de verdad no: tablas, separadores, código, cuentas y la propia documentación", () => {
  const table = ["| a | b |", "|---|---|", ...Array.from({ length: 400 }, (_, i) => `| **n${i}** | _x_ ~~y~~ [z](https://example.com) |`)].join("\n");
  const fine = [
    "> > > cita\n> - **a** *b*", "- - - - - - - - - - - - - - - -", "*".repeat(80), "_".repeat(80), "~".repeat(40), table,
    `\`\`\`c\n${Array.from({ length: 200 }, (_, i) => `char *p${i}, **q${i};`).join("\n")}\n\`\`\``,
    Array.from({ length: 300 }, (_, i) => `${i}*2*3 = _${i}_`).join(" "), "[ ] ".repeat(500), Array.from({ length: 12 }, (_, i) => `${"  ".repeat(i)}- n${i}`).join("\n"), "`".repeat(500), "",
  ];
  for (const text of fine) assert.equal(tooDeepMarkdown(text), false, text.slice(0, 60));
  // Tampoco un documento largo de verdad: una tabla o una lista de miles de filas, o un registro pegado en un bloque de código.
  const long = [
    ["| a | b |", "|---|---|", ...Array.from({ length: 1500 }, (_, i) => `| **n${i}** | x |`)].join("\n"), Array.from({ length: 1500 }, (_, i) => `- [ ] **p${i}** y`).join("\n"),
    `\`\`\`\n${"- línea\n".repeat(20_000)}\`\`\`\nfin`,
  ];
  for (const text of [...fine, ...long]) assert.equal(tooHeavyMarkdown(text), false, text.slice(0, 60));
  for (const file of ["docs/MANUAL.md", "CHANGELOG.md", "README.md", "LICENSE.md"]) assert.equal(tooHeavyMarkdown(readFileSync(file, "utf8")), false, file);
});

test("tarda lo mismo por carácter, por largo que sea", () => {
  const start = performance.now();
  for (const text of ["[".repeat(1e6), "*a".repeat(5e5), "` `` ".repeat(2e5), " ".repeat(1e6), "[^".repeat(5e5), "1".repeat(1e6), "_ ".repeat(5e5)]) tooDeepMarkdown(text);
  assert.ok(performance.now() - start < 5000);
});

test("miles de líneas o de signos seguidos: sin formato, y los que pasan se leen en un momento", () => {
  for (const text of ["- a\n".repeat(50_000), "# h\n".repeat(50_000), "a\n\n".repeat(60_000), `\`\`\`\n${"a\n".repeat(10)}\`\`\`\n${"- a\n".repeat(12_000)}`]) assert.equal(tooDeepMarkdown(text), true, text.slice(0, 20));
  const signs = "_a_".repeat(66_000);
  assert.deepEqual([tooDeepMarkdown(signs), tooHeavyMarkdown(signs), tooHeavyMarkdown("_a_".repeat(6_600)), tooHeavyMarkdown("_a_".repeat(2_000))], [false, true, true, false]);
  const start = performance.now();
  for (const text of [signs, "[a](b".repeat(40_000), "- a\n".repeat(50_000)]) assert.ok(markdownToHtml(text).includes("<p>"));
  assert.ok(performance.now() - start < 1000);
});

test("copiar la descripción y el PDF: el texto tal cual, sin colgarse", () => {
  for (const [name, text] of Object.entries(DEEP)) {
    const html = markdownToHtml(text);
    assert.ok(html.includes("<p>") && !/<(blockquote|ul|ol|em|strong|del|img)\b/.test(html), name);
    const blocks = markdownToPdfBlocks(text);
    assert.equal(blocks.length, 1, name);
    assert.equal(blocks[0]!.t, "p", name);
  }
});

test("tablas con una cabecera enorme y miles de filas cortas: las celdas de relleno no se pintan", () => {
  const header = (n: number) => `${"|a".repeat(n)}|\n${"|-".repeat(n)}|\n`;
  const wide = [
    header(1500) + "a\n".repeat(6_900), header(1500) + "-|\n".repeat(4_600), header(1500) + "\t\n".repeat(6_900),
    `> ${header(1000).replace(/\n/g, "\n> ")}a\n${"> a\n".repeat(3_000)}`, `- ${header(1000).replace(/\n/g, "\n  ")}a\n${"  a\n".repeat(3_000)}`,
    Array.from({ length: 40 }, () => header(100) + "a\n".repeat(50)).join("\n"),
  ];
  const start = performance.now();
  for (const text of wide) {
    assert.equal(tooDeepMarkdown(text), true, text.slice(-8));
    assert.ok(markdownToHtml(text).length < 200_000);
    markdownToPdfBlocks(text);
  }
  assert.ok(performance.now() - start < 1000);
  // Una tabla ancha de verdad (también con filas a medias) y el texto que se queda pegado debajo sí llevan formato.
  const real = `${header(26)}${`${"| 12 ".repeat(26)}|\n`.repeat(300)}${"| x |\n".repeat(300)}`;
  assert.equal(tooHeavyMarkdown(real), false);
  assert.ok(markdownToHtml(real).includes("<table>"));
});

test("enlaces por referencia: una dirección enorme no se repite miles de veces", () => {
  const use = "[a]\n".repeat(2600);
  const texts = ["&", '"', "é"].map((c) => `[a]: http://e.com/${c.repeat(9000)}\n\n${use}`);
  texts.push(`[a]:\n  <http://e.com/${"& ".repeat(4500)}>\n\n${use}`, `> [a]: http://e.com/${"&".repeat(9000)}\n\n${"![a]".repeat(2600)}`);
  const start = performance.now();
  for (const text of texts) {
    assert.equal(tooDeepMarkdown(text), true);
    assert.ok(markdownToHtml(text).length < 200_000);
  }
  assert.ok(performance.now() - start < 500);
  // Las notas al pie de un documento largo, y un registro pegado con «[INFO]:» en cada línea, llevan su formato.
  const notes = `${"Ver [la norma][n] y [la guía][g]. ".repeat(400)}\n\n[n]: https://example.com/${"a".repeat(150)}\n[g]: https://example.com/g`;
  assert.equal(tooHeavyMarkdown(notes), false);
  assert.ok(markdownToHtml(notes).includes("https://example.com/g"));
  assert.equal(tooHeavyMarkdown("[2026-12-25] [INFO]: servidor en marcha en el puerto 3000\n".repeat(400)), false);
});
