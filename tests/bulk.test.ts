import assert from "node:assert/strict";
import { test } from "node:test";
import { parseTaskLinesInfo } from "../src/lib/bulk";

// Lo que usa el diálogo de alta en bloque (BulkTaskDialog).
const parseTaskLines = (text: string) => parseTaskLinesInfo(text).lines;

test("una tarea por línea, sin vacías ni viñetas", () => {
  const text = "- Primera\r\n\n* Segunda  con   espacios\n  3. Tercera\n• Cuarta\n- [ ] Quinta\n[x] Sexta\n2) Séptima\n   \n";
  assert.deepEqual(parseTaskLines(text), ["Primera", "Segunda con espacios", "Tercera", "Cuarta", "Quinta", "Sexta", "Séptima"]);
});

test("las viñetas de Notas de Apple, Word y Google Docs, y las casillas dibujadas; una viñeta sola no es una tarea", () => {
  assert.deepEqual(parseTaskLines("⁃\tUno\n◦ Dos\n● Tres\n☐ Cuatro\n- ☑ Cinco\n-\n•\n⁃ "), ["Uno", "Dos", "Tres", "Cuatro", "Cinco"]);
});

test("las otras casillas de Google Docs: «❏», y «☑» y «☐» como emoji (con un carácter invisible detrás)", () => {
  assert.deepEqual(parseTaskLines("❏ Uno\n❑\tDos\n☑\ufe0f Tres\n● ☐\ufe0eCuatro\n❏"), ["Uno", "Dos", "Tres", "Cuatro"]);
});

test("respeta números y guiones que forman parte del título", () => {
  assert.deepEqual(parseTaskLines("2026 roadmap\n1.5 release\n-flag nueva\nv2 - login"), ["2026 roadmap", "1.5 release", "-flag nueva", "v2 - login"]);
});

test("recorta títulos demasiado largos", () => {
  assert.equal(parseTaskLines("x".repeat(500))[0]!.length, 210);
});

test("una línea solo con caracteres invisibles no cuenta como tarea (si no, el lote entero fallaba)", () => {
  // Espacio de ancho cero, BOM, LRM/RLM, aislante bidi, guion suave y una viñeta seguida de un espacio de ancho cero.
  const text = "zw uno\n​\n﻿\n‎‏\n⁦⁩\n­\n- ​\nzw dos";
  const info = parseTaskLinesInfo(text);
  assert.deepEqual(info.lines, ["zw uno", "zw dos"]);
  assert.equal(info.clipped, 0);
});
