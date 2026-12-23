import assert from "node:assert/strict";
import { test } from "node:test";
import { labelNamed, sameNamed } from "../src/lib/closest-name";

const list = ["Ana", "Aña", "Revision", "Revisión", "URGENTE"].map((name) => ({ name }));
const find = (name: string) => sameNamed(list, (x) => x.name, name).map((x) => x.name);

test("sameNamed: primero el nombre exacto (también con las tildes sueltas); si no, sin mayúsculas ni tildes", () => {
  assert.deepEqual(find("Aña"), ["Aña"]);
  assert.deepEqual(find("Revisión".normalize("NFD")), ["Revisión"]);
  assert.deepEqual(find(" urgente "), ["URGENTE"]);
  assert.deepEqual(find("ana"), ["Ana", "Aña"], "dos posibles: que decida quien llama");
  assert.deepEqual(find("nadie"), []);
});

test("labelNamed: «#web» es la etiqueta «#web» si existe y, si no, «web»", () => {
  assert.equal(labelNamed([{ name: "web" }, { name: "#web" }], "#web")?.name, "#web");
  assert.equal(labelNamed([{ name: "Web" }], "#web")?.name, "Web");
  assert.equal(labelNamed([{ name: "web" }], "#"), undefined);
});

test("labelNamed: antes la que cambia solo en mayúsculas que la que cambia en tildes", () => {
  const both = [{ name: "Crítica" }, { name: "critica" }];
  assert.equal(labelNamed(both, "Critica")?.name, "critica");
  assert.equal(labelNamed(both, "#CRÍTICA")?.name, "Crítica");
  assert.equal(labelNamed([{ name: "Crítica" }], "critica")?.name, "Crítica");
});
