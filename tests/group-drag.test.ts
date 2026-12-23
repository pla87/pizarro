// Arrastrar (o mover con Alt+flechas) una tarjeta de una selección múltiple mueve toda la selección: reglas puras del
// cliente (groupDrag.ts), posiciones del bloque (positions.ts) y avisos del lector de pantalla (drag-a11y.ts).
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { Announcements } from "@dnd-kit/core";
import { PENDING_COPY_PREFIX, keyboardBlock, placeBlock, realPlacement, sameOrder, selectionGroup, stepWithin, withoutPendingCopies } from "../src/components/board/groupDrag";
import { boardDragA11y } from "../src/components/board/drag-a11y";
import { extendRange, rangeTo, type RangeStep, type SelectionRange } from "../src/components/board/rangeSelect";
import { blockNeedsRebalance, spreadPositions, POSITION_STEP } from "../src/lib/positions";
import { esT, makeTWith } from "../src/i18n/shared";
import { EN } from "../src/i18n/en";

const COLS = ["todo", "doing", "done"];
const items = { todo: ["a", "b", "c", "d"], doing: ["e", "f"], done: [] as string[] };

describe("selectionGroup", () => {
  test("la selección en orden de tablero si la cogida está en ella y hay dos o más", () => {
    assert.deepEqual(selectionGroup(new Set(["f", "c", "a"]), "c", COLS, items), ["a", "c", "f"]);
  });
  test("una sin seleccionar, o una selección de una, se mueve sola", () => {
    assert.equal(selectionGroup(new Set(["a", "c"]), "b", COLS, items), null);
    assert.equal(selectionGroup(new Set(["a"]), "a", COLS, items), null);
  });
  test("las seleccionadas que no están en las listas (fijas, ya no existen) no cuentan", () => {
    assert.equal(selectionGroup(new Set(["a", "x"]), "a", COLS, items), null);
    assert.deepEqual(selectionGroup(new Set(["a", "x", "e"]), "e", COLS, items), ["a", "e"]);
  });
});

describe("placeBlock", () => {
  test("a otra columna: todas seguidas en el hueco de la cogida, en el orden del grupo", () => {
    // Se arrastra «c» (con «a» y «f») entre «e» y el final de «doing»; «f» sigue donde estaba (atenuada).
    const r = placeBlock(["e", "c", "f"], "c", ["a", "c", "f"]);
    assert.deepEqual(r, { list: ["e", "a", "c", "f"], prevId: "e", nextId: null });
  });
  test("dentro de la misma columna, el resto no cambia de orden", () => {
    // [A*, B, C*, D] y A soltada entre C y D: queda tras B (el hueco entre las no seleccionadas).
    assert.deepEqual(placeBlock(["b", "c", "a", "d"], "a", ["a", "c"]), { list: ["b", "a", "c", "d"], prevId: "b", nextId: "d" });
    assert.deepEqual(placeBlock(["a", "b", "c", "d"], "a", ["a", "c"]), { list: ["a", "c", "b", "d"], prevId: null, nextId: "b" });
  });
  test("columna vacía", () => {
    assert.deepEqual(placeBlock(["b"], "b", ["b", "e"]), { list: ["b", "e"], prevId: null, nextId: null });
  });
  test("soltar el bloque donde ya estaba no cambia nada", () => {
    const r = placeBlock(["a", "b", "c"], "b", ["a", "b"]);
    assert.ok(sameOrder(r.list, ["a", "b", "c"]));
    assert.ok(!sameOrder(["a", "b"], ["b", "a"]));
  });
});

describe("keyboardBlock", () => {
  test("Alt+→: todo el grupo al final de la columna siguiente a la de la que tiene el foco", () => {
    assert.deepEqual(keyboardBlock(items, COLS, ["a", "c", "f"], "c", "right"), { columnId: "doing", list: ["e", "a", "c", "f"], prevId: "e", nextId: null });
    assert.deepEqual(keyboardBlock(items, COLS, ["a", "e"], "e", "right"), { columnId: "done", list: ["a", "e"], prevId: null, nextId: null });
    assert.equal(keyboardBlock(items, COLS, ["a", "c"], "a", "left"), null);
  });
  test("Alt+↑/↓: el bloque, junto, un puesto arriba o abajo", () => {
    const col = { todo: ["x", "a", "b", "y", "z"] };
    assert.deepEqual(keyboardBlock(col, ["todo"], ["a", "b"], "a", "up")?.list, ["a", "b", "x", "y", "z"]);
    assert.deepEqual(keyboardBlock(col, ["todo"], ["a", "b"], "b", "down")?.list, ["x", "y", "a", "b", "z"]);
    // Arriba del todo: no cambia (el tablero no hace nada).
    assert.deepEqual(keyboardBlock({ todo: ["a", "b", "x"] }, ["todo"], ["a", "b"], "a", "up")?.list, ["a", "b", "x"]);
    // Separadas: se juntan al subir.
    assert.deepEqual(keyboardBlock({ todo: ["x", "a", "y", "b"] }, ["todo"], ["a", "b"], "b", "up")?.list, ["a", "b", "x", "y"]);
  });
  test("con un filtro, el puesto se cuenta entre las que se ven (las ocultas no cambian de orden)", () => {
    const col = { todo: ["x", "h1", "a", "b", "h2", "h3", "y", "z"] };
    const seen = new Set(["x", "a", "b", "y", "z"]);
    assert.deepEqual(keyboardBlock(col, ["todo"], ["a", "b"], "b", "down", seen)?.list, ["x", "h1", "h2", "h3", "y", "a", "b", "z"]);
    assert.deepEqual(keyboardBlock(col, ["todo"], ["a", "b"], "a", "up", seen)?.list, ["a", "b", "x", "h1", "h2", "h3", "y", "z"]);
    // Sin ninguna a la vista en esa dirección, se queda donde está.
    const lonely = { todo: ["h1", "a", "b", "h2"] };
    assert.deepEqual(keyboardBlock(lonely, ["todo"], ["a", "b"], "a", "up", new Set(["a", "b"]))?.list, lonely.todo);
    assert.deepEqual(keyboardBlock(lonely, ["todo"], ["a", "b"], "a", "down", new Set(["a", "b"]))?.list, lonely.todo);
  });
});

describe("stepWithin (Alt+↑/↓ con una sola)", () => {
  const L = ["a", "h1", "b", "h2", "h3", "c"];
  test("sin filtro, se cruza con la de al lado", () => {
    assert.deepEqual(stepWithin(L, "b", -1, null), { prevId: "a", nextId: "h1" });
    assert.deepEqual(stepWithin(L, "b", 1, null), { prevId: "h2", nextId: "h3" });
    assert.equal(stepWithin(L, "a", -1, null), null);
    assert.equal(stepWithin(L, "c", 1, null), null);
    assert.equal(stepWithin(L, "zz", 1, null), null);
  });
  test("con filtro, se cruza con la siguiente que se ve y las vecinas que se envían son las reales", () => {
    const seen = new Set(["a", "b", "c"]);
    assert.deepEqual(stepWithin(L, "b", -1, seen), { prevId: null, nextId: "a" });
    assert.deepEqual(stepWithin(L, "b", 1, seen), { prevId: "c", nextId: null });
    // Solo quedan ocultas en esa dirección: no se mueve.
    assert.equal(stepWithin(["h1", "b", "h2"], "b", 1, new Set(["b"])), null);
    assert.equal(stepWithin(["h1", "b", "h2"], "b", -1, new Set(["b"])), null);
  });
});

describe("posiciones del bloque", () => {
  test("repartidas en el hueco, o de paso en paso al final o al principio", () => {
    assert.deepEqual(spreadPositions(1000, 2000, 3), [1250, 1500, 1750]);
    assert.deepEqual(spreadPositions(1000, null, 2), [1000 + POSITION_STEP, 1000 + 2 * POSITION_STEP]);
    assert.deepEqual(spreadPositions(null, 3000, 2), [3000 - 2 * POSITION_STEP, 3000 - POSITION_STEP]);
    assert.deepEqual(spreadPositions(null, null, 2), [POSITION_STEP, 2 * POSITION_STEP]);
  });
  test("sin sitio para todas hay que renumerar", () => {
    assert.equal(blockNeedsRebalance(1000, 2000, 500), false);
    assert.equal(blockNeedsRebalance(1000, 1000 + 1e-6, 3), true);
    assert.equal(blockNeedsRebalance(2000, 1000, 1), true);
    assert.equal(blockNeedsRebalance(null, 1000, 50), false);
  });
});

describe("avisos del lector de pantalla", () => {
  const where = (id: string) => (id.startsWith("ever:") ? { evergreen: "Release" } : { column: id === "col:2" || id === "c" ? "Hecho" : "Por hacer" });
  const announce = (count: number, t = esT) => boardDragA11y(t, () => "Uno", where, () => count).announcements as Required<Announcements>;
  const active = { id: "a" } as never;
  test("con una selección dicen cuántas son", () => {
    const a = announce(3);
    assert.equal(a.onDragStart({ active } as never), "Has cogido 3 tarjetas («Uno» y 2 más), en la columna Por hacer.");
    assert.equal(a.onDragOver({ active, over: { id: "col:2" } } as never), "Las 3 tarjetas están sobre la columna Hecho.");
    assert.equal(a.onDragEnd({ active, over: { id: "c" } } as never), "Has soltado 3 tarjetas en la columna Hecho.");
    // Sobre el panel de fijas una selección va a la columna (como tareas normales).
    assert.equal(a.onDragEnd({ active, over: { id: "ever:x" } } as never), "Has soltado 3 tarjetas en la columna Release.");
    assert.equal(a.onDragCancel({ active } as never), "Arrastre cancelado: las 3 tarjetas vuelven a su sitio.");
  });
  test("con una sola, como siempre", () => {
    const a = announce(1);
    assert.equal(a.onDragStart({ active } as never), "Has cogido «Uno», en la columna Por hacer.");
    assert.equal(a.onDragEnd({ active, over: null } as never), "Has soltado «Uno» fuera de las columnas: no se mueve.");
  });
  test("en inglés", () => {
    const a = announce(2, makeTWith(EN));
    assert.equal(a.onDragStart({ active } as never), "Picked up 2 cards (“Uno” and 1 more), in the Por hacer column.");
  });
});

describe("copias provisionales de un arrastre con Ctrl (no van nunca al servidor)", () => {
  const P = `${PENDING_COPY_PREFIX}1`;
  test("las vecinas de un bloque se saltan la provisional: la siguiente de verdad o ninguna", () => {
    // Soltado justo detrás de la provisional, al final de la columna.
    const placed = placeBlock(["a", P, "x", "y"], "x", ["x", "y"]);
    assert.equal(placed.prevId, P);
    const { placement, group } = realPlacement(placed, ["x", "y"]);
    assert.deepEqual(group, ["x", "y"]);
    assert.deepEqual(placement, { list: ["a", "x", "y"], prevId: "a", nextId: null });
    // Delante de la provisional, que era la primera.
    assert.deepEqual(realPlacement({ list: ["x", P, "b"], prevId: null, nextId: P }, ["x"]).placement, { list: ["x", "b"], prevId: null, nextId: "b" });
  });
  test("una provisional en el grupo se quita; sin provisionales no cambia nada", () => {
    assert.deepEqual(realPlacement({ list: ["a", P, "x"], prevId: "a", nextId: null }, [P, "x"]).group, ["x"]);
    const plain = placeBlock(["a", "x", "b"], "x", ["x"]);
    assert.deepEqual(realPlacement(plain, ["x"]).placement, plain);
  });
  test("withoutPendingCopies conserva la tarjeta que se mueve", () => {
    assert.deepEqual(withoutPendingCopies(["a", P, "b"]), ["a", "b"]);
    assert.deepEqual(withoutPendingCopies(["a", P, "b"], P), ["a", P, "b"]);
  });
});

describe("extendRange (Mayús+↓/↑)", () => {
  const L = ["a", "b", "c", "d", "e"];
  /** Aplica una serie de pasos y devuelve la selección y el foco finales. */
  function run(start: string, dirs: (-1 | 1)[], selected: string[] = []) {
    const sel = new Set(selected);
    let range: SelectionRange | null = null;
    let at = start;
    for (const dir of dirs) {
      const step: RangeStep = extendRange(L, range, at, dir, sel)!;
      for (const x of step.select) sel.add(x);
      for (const x of step.deselect) sel.delete(x);
      range = step.range;
      at = step.focus;
    }
    return { selected: L.filter((x) => sel.has(x)), focus: at };
  }
  test("desde una sin seleccionar marca la de partida y la siguiente", () => {
    assert.deepEqual(run("b", [1]), { selected: ["b", "c"], focus: "c" });
    assert.deepEqual(run("b", [1, 1]), { selected: ["b", "c", "d"], focus: "d" });
  });
  test("al volver hacia el ancla se desmarca la que se deja; pasado el ancla, crece al otro lado", () => {
    assert.deepEqual(run("b", [1, 1, -1]), { selected: ["b", "c"], focus: "c" });
    assert.deepEqual(run("b", [1, -1]), { selected: ["b"], focus: "b" });
    assert.deepEqual(run("b", [1, -1, -1]), { selected: ["a", "b"], focus: "a" });
    assert.deepEqual(run("c", [-1, -1, 1, 1, 1]), { selected: ["c", "d"], focus: "d" });
  });
  test("lo que ya estaba seleccionado antes del rango no se desmarca", () => {
    assert.deepEqual(run("b", [1, 1, -1, -1], ["d", "e"]), { selected: ["b", "d", "e"], focus: "b" });
  });
  test("en un extremo de la columna no se mueve, pero la de partida queda marcada", () => {
    assert.deepEqual(run("e", [1]), { selected: ["e"], focus: "e" });
    assert.deepEqual(run("a", [-1, -1], ["a"]), { selected: ["a"], focus: "a" });
  });
  test("empieza un rango nuevo si el foco no está en el extremo del anterior o si se ha desmarcado", () => {
    const first = extendRange(L, null, "a", 1, new Set())!;
    // El usuario lleva el foco a «d» a mano: el ancla pasa a ser «d».
    const again = extendRange(L, first.range, "d", -1, new Set(["a", "b"]))!;
    assert.equal(again.range.anchor, "d");
    assert.deepEqual([again.select, again.deselect], [["d", "c"], []]);
    // Se vació la selección (Esc, acción en bloque): rango nuevo desde «b».
    const fresh = extendRange(L, first.range, "b", 1, new Set())!;
    assert.equal(fresh.range.anchor, "b");
    assert.deepEqual(fresh.select, ["b", "c"]);
  });
  test("con el foco de camino (tecla mantenida), las pulsaciones desde la tarjeta que se deja siguen el rango", () => {
    // Tres Mayús+↓ desde «b» llegan todas a «b» antes de que el foco baje: avanzan como si llegaran al extremo.
    const sel = new Set<string>();
    const apply = (st: RangeStep) => {
      for (const x of st.select) sel.add(x);
      for (const x of st.deselect) sel.delete(x);
      return { ...st.range, leaving: "b" };
    };
    let range: SelectionRange = apply(extendRange(L, null, "b", 1, sel)!);
    range = apply(extendRange(L, range, "b", 1, sel)!);
    const third = extendRange(L, range, "b", 1, sel)!;
    assert.equal(third.focus, "e");
    range = apply(third);
    assert.deepEqual(L.filter((x) => sel.has(x)), ["b", "c", "d", "e"]);
    // Y al volver, también desde «b» con el foco de camino, se desmarcan hasta el ancla.
    for (let k = 0; k < 3; k++) range = apply(extendRange(L, range, "b", -1, sel)!);
    assert.deepEqual(L.filter((x) => sel.has(x)), ["b"]);
    assert.equal(range.focus, "b");
    // Sin `leaving` (el foco ya llegó y el usuario lo devolvió a «b» a mano), «b» empieza un rango nuevo.
    const fresh = extendRange(L, { anchor: "a", focus: "c", added: new Set(["c"]) }, "b", 1, new Set(["a", "b", "c"]))!;
    assert.equal(fresh.range.anchor, "b");
  });
  test("una tarjeta que no está en la lista (oculta por el filtro) no hace nada", () => {
    assert.equal(extendRange(L, null, "x", 1, new Set()), null);
  });
});

describe("rangeTo (Mayús+clic)", () => {
  const L = ["a", "b", "c", "d", "e"];
  const ticked = (id: string): SelectionRange => ({ anchor: id, focus: id, added: new Set([id]) });
  test("desde la última marcada hasta la pulsada, en las dos direcciones", () => {
    assert.deepEqual(rangeTo(L, ticked("b"), "d", new Set(["b"]))!.select, ["c", "d"]);
    assert.deepEqual(rangeTo(L, ticked("d"), "a", new Set(["d"]))!.select, ["a", "b", "c"]);
  });
  test("otro Mayús+clic cambia el extremo: desmarca solo las que había marcado el rango", () => {
    // «e» estaba marcada de antes.
    const first = rangeTo(L, ticked("b"), "e", new Set(["b", "e"]))!;
    assert.deepEqual(first.select, ["c", "d"]);
    const second = rangeTo(L, first.range, "c", new Set(["b", "c", "d", "e"]))!;
    assert.deepEqual([second.select, second.deselect], [[], ["d"]]);
    const other = rangeTo(L, second.range, "a", new Set(["b", "c", "e"]))!;
    assert.deepEqual([other.select, other.deselect, other.range.anchor], [["a"], ["c"], "b"]);
  });
  test("sin partida en la columna (nada marcado, desmarcada u otra columna) marca solo la pulsada", () => {
    for (const [prev, sel] of [[null, []], [ticked("b"), []], [ticked("z"), ["z"]]] as [SelectionRange | null, string[]][]) {
      const step = rangeTo(L, prev, "c", new Set(sel))!;
      assert.deepEqual([step.select, step.deselect, step.range.anchor], [["c"], [], "c"]);
    }
    assert.equal(rangeTo(L, null, "z", new Set()), null);
  });
});
