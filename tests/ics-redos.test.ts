import assert from "node:assert/strict";
import { test } from "node:test";
import { markdownToPlain } from "../src/lib/ics";
import { assertFast } from "./timing";

// Entradas preparadas contra las expresiones de markdownToPlain: cada una debe convertirse en tiempo lineal. Antes, «[a](»
// repetido tardaba ~0,24 s con 1500 caracteres y ~37 s con 8000, y el .ics de un feed con muchas tareas congelaba el servidor.
const ADVERSARIAL = ["[a](", "![a](", "[a](b ", "~~a", "`", "```\n", "> ", "- [ ] ", "<a ", "++a", "\\[", "[", "](", "](b", "![", "![a](b(c", "![a](()", "[a](()", "[a](c()", "[a](b(c", "[a](b(c) ", "[a]((b)", "()", "\n", " \n", "\r", "[a](b(c)\n"];

test("markdownToPlain es lineal con entradas adversarias", () => {
  for (const unit of ADVERSARIAL) {
    const input = unit.repeat(Math.ceil(20_000 / unit.length));
    assertFast(500, () => markdownToPlain(input), `«${unit}» repetido tarda`);
  }
  // Y un solo principio de enlace seguido de miles de paréntesis bien cerrados, sin cerrar el enlace.
  for (const start of ["[a](b", "![a](b", "[a](/p("]) {
    for (const unit of ["()", "(x)", "[a](b)", "[a]()", "(x "]) assertFast(500, () => markdownToPlain(start + unit.repeat(20_000 / unit.length)), `«${start}» y «${unit}» repetido tarda`);
  }
});

test("markdownToPlain sigue convirtiendo enlaces normales", () => {
  assert.equal(markdownToPlain("Ver [la guía](https://example.com/guia) ya"), "Ver la guía (https://example.com/guia) ya");
  assert.equal(markdownToPlain('Ver [x](https://example.com "título")'), "Ver x (https://example.com)");
  assert.equal(markdownToPlain("[https://example.com](https://example.com)"), "https://example.com");
  // Con paréntesis en la dirección (un nivel), también con título y seguido de más texto entre paréntesis.
  assert.equal(markdownToPlain("(ver [Madrid](https://example.com/Madrid_(ciudad)) y más)"), "(ver Madrid (https://example.com/Madrid_(ciudad)) y más)");
  assert.equal(markdownToPlain('[x](https://example.com/a_(b)_(c) "título") (nota)'), "x (https://example.com/a_(b)_(c)) (nota)");
  assert.equal(markdownToPlain("![plano](https://example.com/a_(b).png) fin (nota)"), "plano fin (nota)");
  assert.equal(markdownToPlain("![plano](https://example.com/a(b) fin"), "plano fin");
  // Un enlace de la propia app no se puede abrir desde el calendario: solo su texto. «//otra.example» sí es de fuera.
  assert.equal(markdownToPlain("Depende de [ver tarea](/p/abc?task=x)"), "Depende de ver tarea");
  assert.equal(markdownToPlain("[x](//example.com/a)"), "x (//example.com/a)");
});

test("markdownToPlain: citas, viñetas y casillas pierden las líneas en blanco de encima, como siempre", () => {
  assert.equal(markdownToPlain("a\n\n  \n > b\n\n* c\n\n\n- [x] d\n\n\n\ne"), "a\nb\n- c\n[x] d\n\ne");
});
