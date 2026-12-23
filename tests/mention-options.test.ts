// Lo que sugiere la lista de «@» en los dos editores (con barra y campo de texto).
import assert from "node:assert/strict";
import { test } from "node:test";
import { mentionOptions } from "../src/lib/mention-options";
import type { UserOption } from "../src/lib/types";

const users = ["Ana López", "Luis Gil", "Andrés Ángel", "Marta Anaya", "Sofía R.", "Óscar", "Zoe", "Iris"].map((name, i) => ({ id: `u${i}`, name })) as UserOption[];
const labels = (q: string, commands = true) => mentionOptions(q, users, commands).map((o) => (o.kind === "user" ? o.label : o.id));

test("personas: por el principio de cualquier parte del nombre, sin acentos, y como mucho seis", () => {
  assert.deepEqual(labels("an"), ["Ana López", "Andrés Ángel", "Marta Anaya"]);
  assert.deepEqual(labels("lop"), ["Ana López"]);
  assert.deepEqual(labels("osc"), ["Óscar"]);
  assert.deepEqual(labels("pez"), []);
  assert.deepEqual(labels("", false).length, 6);
});

test("órdenes de Google: detrás de las personas, y solo donde se pueden usar", () => {
  assert.deepEqual(labels("").slice(6), ["GOOGLE_SHEET", "GOOGLE_DOC", "GOOGLE_SLIDES"]);
  assert.deepEqual(labels("hoja"), ["GOOGLE_SHEET"]);
  // También por su nombre en inglés.
  assert.deepEqual(["spreadsheet", "document", "presentation"].map((q) => labels(q)), [["GOOGLE_SHEET"], ["GOOGLE_DOC"], ["GOOGLE_SLIDES"]]);
  assert.deepEqual(labels("hoja", false), []);
});
