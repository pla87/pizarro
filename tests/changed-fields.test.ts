import assert from "node:assert/strict";
import { test } from "node:test";
import { changedFields, mergeToggles, onlySent } from "../src/lib/changed-fields";
import { inTurn } from "../src/lib/in-turn";

test("changedFields: solo lo que cambia, también en listas; nada si es igual", () => {
  const before = { name: "A", list: ["x"], date: null as string | null };
  assert.deepEqual(changedFields({ ...before, list: ["x"] }, before), {});
  assert.deepEqual(changedFields({ name: "B", list: ["x", "y"], date: "" }, before), { name: "B", list: ["x", "y"], date: "" });
});

test("onlySent: los valores por defecto de lo que no venía no se guardan; vaciar sí", () => {
  assert.deepEqual(onlySent({ name: "A", description: "", dueDate: null }, { dueDate: null }), { dueDate: null });
});

test("mergeToggles: aplica la diferencia sobre lo que hay ahora", () => {
  assert.deepEqual(mergeToggles(["b", "c"], ["a"], ["b"]), ["c", "a"]);
  assert.deepEqual(mergeToggles(["b"], ["b"], ["b"]), ["b"]);
});

test("mergeToggles: al llegar datos nuevos, lo marcado sin guardar se conserva y guardar no deshace lo de otra persona", () => {
  // Se veía [horas]; aquí se marca prioridad; otra persona apaga horas y enciende cliente.
  const fresh = ["client"];
  const draft = mergeToggles(fresh, ["hours", "priority"], ["hours"]);
  assert.deepEqual(draft, ["client", "priority"]);
  assert.deepEqual(mergeToggles(fresh, draft, fresh), ["client", "priority"]);
});

test("inTurn: de uno en uno por nombre, también si uno falla", async () => {
  const log: string[] = [];
  const step = (id: string, ms: number, fail = false) => inTurn("x", async () => {
    log.push(`+${id}`);
    await new Promise((r) => setTimeout(r, ms));
    log.push(`-${id}`);
    if (fail) throw new Error(id);
    return id;
  });
  const res = await Promise.allSettled([step("a", 20, true), step("b", 1), inTurn("y", async () => log.push("y"))]);
  assert.deepEqual(res.map((r) => r.status), ["rejected", "fulfilled", "fulfilled"]);
  assert.deepEqual(log.filter((x) => x !== "y"), ["+a", "-a", "+b", "-b"]);
});
