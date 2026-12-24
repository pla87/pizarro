// Markdown tan anidado que cuelga o agota a las bibliotecas que lo pintan: se reconoce en una pasada y sale sin formato.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { tooDeepMarkdown } from "../src/lib/markdown-depth";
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
  for (const file of ["docs/MANUAL.md", "CHANGELOG.md", "README.md", "LICENSE.md"]) assert.equal(tooDeepMarkdown(readFileSync(file, "utf8")), false, file);
});

test("tarda lo mismo por carácter, por largo que sea", () => {
  const start = performance.now();
  for (const text of ["[".repeat(1e6), "*a".repeat(5e5), "` `` ".repeat(2e5), " ".repeat(1e6), "[^".repeat(5e5), "1".repeat(1e6), "_ ".repeat(5e5)]) tooDeepMarkdown(text);
  assert.ok(performance.now() - start < 5000);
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
