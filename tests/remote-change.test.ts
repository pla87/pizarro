// Canal en vivo con acciones propias en vuelo (p. ej. una subida larga): qué cambios de otras personas se anuncian al
// llegar y cuáles esperan a que termine la acción propia (src/components/board/remoteChange.ts).
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { advanceCursor, announceOnArrival, missedByPing, missedWhileClosed, removalOf, settleIncoming, touchesSubtasks, type IncomingChange, type LiveCursor } from "../src/components/board/remoteChange";
import { sessionEnded, whatIsLost } from "../src/lib/project-access-check";
import { mergeSubtasks, rebaseSubtasks, sameSubtasks } from "../src/components/board/subtask-merge";

describe("canal en vivo con acciones propias en vuelo (una subida larga)", () => {
  test("lo de otras personas (o del sistema) se reenvía al llegar; lo propio espera", () => {
    assert.equal(announceOnArrival({ action: "tasks.addComment", taskId: "t1", userId: "bea" }, "ana"), true);
    assert.equal(announceOnArrival({ action: "jobs.reminder", taskId: "t1", userId: null }, "ana"), true);
    assert.equal(announceOnArrival({ action: "tasks.addComment", taskId: "t1", userId: "ana" }, "ana"), false);
  });

  test("al decidir: no se reenvía dos veces lo ya reenviado ni lo de una acción propia; refresca si hay algo ajeno", () => {
    const bea = { action: "tasks.addComment", taskId: "t1", userId: "bea" };
    const otherTab = { action: "tasks.editComment", taskId: "t1", userId: "ana" };
    const mine = { action: "tasks.addComment", taskId: "t1", userId: "ana" };
    const queue: IncomingChange[] = [
      { cid: "c1", change: bea, announced: true },
      { cid: "c2", change: otherTab, announced: false },
      { cid: "c3", change: mine, announced: false },
    ];
    const own = new Set(["c3", "c9"]);
    assert.deepEqual(settleIncoming(queue, own), { announce: [otherTab], refresh: true, changes: [bea, otherTab] });
    assert.deepEqual([...own], ["c9"], "se olvidan los ids ya vistos");
    assert.deepEqual(settleIncoming([{ cid: "c9", change: mine, announced: false }], own), { announce: [], refresh: false, changes: [] });
  });
});

describe("avisos cubiertos por una recarga posterior (Ctrl+Z recargaba dos veces)", () => {
  const undo = { action: "undo.undoLast", taskId: null, userId: "ana" };
  test("un aviso anterior a la recarga pedida se reenvía pero no pide otra", () => {
    const queue: IncomingChange[] = [{ cid: null, change: undo, announced: false, at: 100 }];
    assert.deepEqual(settleIncoming(queue, new Set(), 150), { announce: [undo], refresh: false, changes: [] });
  });
  test("uno posterior a la recarga, o sin hora, sí la pide", () => {
    assert.equal(settleIncoming([{ cid: null, change: undo, announced: false, at: 200 }], new Set(), 150).refresh, true);
    assert.equal(settleIncoming([{ cid: null, change: undo, announced: false }], new Set(), 150).refresh, true);
  });
});

describe("canal cerrado mientras la pestaña está oculta (HTTP/1.1: 6 conexiones por servidor)", () => {
  const hello = (boot: string, seq: number) => JSON.stringify({ boot, seq });
  test("al reabrir, refresca solo si se perdió algún aviso", () => {
    const cursor: { current: LiveCursor | null } = { current: { boot: "b1", seq: 5 } };
    assert.equal(missedWhileClosed(cursor, hello("b1", 5)), false, "nada nuevo: no refresca");
    assert.equal(missedWhileClosed(cursor, hello("b1", 8)), true, "hubo avisos mientras estaba cerrado");
    assert.deepEqual(cursor.current, { boot: "b1", seq: 8 });
    assert.equal(missedWhileClosed(cursor, hello("b1", 8)), false);
    assert.equal(missedWhileClosed(cursor, hello("b2", 0)), true, "servidor reiniciado: no se puede saber, refresca");
    assert.deepEqual(cursor.current, { boot: "b2", seq: 0 });
  });
  test("sin posición previa no refresca (como antes); un saludo ilegible con posición, sí", () => {
    const empty: { current: LiveCursor | null } = { current: null };
    assert.equal(missedWhileClosed(empty, hello("b1", 3)), false);
    assert.deepEqual(empty.current, { boot: "b1", seq: 3 });
    assert.equal(missedWhileClosed(empty, "{roto"), true);
    assert.equal(missedWhileClosed({ current: null }, "{roto"), false);
  });
  test("los datos de la página avanzan la posición (nunca la retroceden)", () => {
    assert.deepEqual(advanceCursor({ boot: "b1", seq: 4 }, { boot: "b1", seq: 9 }), { boot: "b1", seq: 9 });
    assert.deepEqual(advanceCursor({ boot: "b1", seq: 9 }, { boot: "b1", seq: 4 }), { boot: "b1", seq: 9 });
    assert.deepEqual(advanceCursor({ boot: "b1", seq: 9 }, { boot: "b2", seq: 1 }), { boot: "b2", seq: 1 });
    assert.deepEqual(advanceCursor(null, undefined), null);
  });
});

describe("ping con la posición del canal (se ahorra la recarga de respaldo si la pestaña está al día)", () => {
  const ping = (boot: string, seq: number) => JSON.stringify({ at: 1_700_000_000_000, boot, seq });
  test("al día: false y no mueve la posición; aviso perdido: true una sola vez", () => {
    const cursor: { current: LiveCursor | null } = { current: { boot: "b1", seq: 5 } };
    assert.equal(missedByPing(cursor, ping("b1", 5)), false);
    assert.deepEqual(cursor.current, { boot: "b1", seq: 5 });
    assert.equal(missedByPing(cursor, ping("b1", 3)), false, "la pestaña va por delante (datos pedidos después): al día");
    assert.deepEqual(cursor.current, { boot: "b1", seq: 5 }, "nunca retrocede");
    assert.equal(missedByPing(cursor, ping("b1", 7)), true, "se perdió un aviso con el canal abierto: recarga");
    assert.deepEqual(cursor.current, { boot: "b1", seq: 7 });
    assert.equal(missedByPing(cursor, ping("b1", 7)), false, "el mismo hueco no recarga dos veces");
    assert.equal(missedByPing(cursor, ping("b2", 0)), true, "otro proceso del servidor: no se puede saber, recarga");
    assert.deepEqual(cursor.current, { boot: "b2", seq: 0 });
  });
  test("ping de un servidor anterior (solo la hora), ilegible o sin posición previa: no se sabe (null), sin recargar", () => {
    const cursor: { current: LiveCursor | null } = { current: { boot: "b1", seq: 5 } };
    assert.equal(missedByPing(cursor, "1700000000000"), null, "formato antiguo: Date.now()");
    assert.equal(missedByPing(cursor, "{roto"), null);
    assert.equal(missedByPing(cursor, "null"), null);
    assert.equal(missedByPing(cursor, JSON.stringify({ at: 1, boot: "b1" })), null, "sin seq");
    assert.deepEqual(cursor.current, { boot: "b1", seq: 5 });
    const empty: { current: LiveCursor | null } = { current: null };
    assert.equal(missedByPing(empty, ping("b1", 4)), null);
    assert.deepEqual(empty.current, { boot: "b1", seq: 4 }, "toma la posición del ping para los siguientes");
    assert.equal(missedByPing(empty, ping("b1", 4)), false);
  });
  test("el saludo sigue igual con el formato nuevo de mensaje (campos de más)", () => {
    const cursor: { current: LiveCursor | null } = { current: { boot: "b1", seq: 5 } };
    assert.equal(missedWhileClosed(cursor, JSON.stringify({ boot: "b1", seq: 5, stream: "s" })), false);
    assert.equal(missedWhileClosed(cursor, "null"), true, "ilegible con posición: refresca, como antes");
  });
});

describe("tarea abierta que otra persona borra o archiva", () => {
  test("reconoce borrar y archivar (una o varias) y quién lo hizo", () => {
    assert.deepEqual(removalOf({ action: "tasks.deleteTask", taskId: "t1", userId: "bea" }), { kind: "deleted", taskId: "t1", userId: "bea" });
    assert.deepEqual(removalOf({ action: "tasks.archiveTasks", taskId: null, userId: "bea" }), { kind: "archived", taskId: null, userId: "bea" });
    assert.equal(removalOf({ action: "tasks.deleteTaskLink", taskId: "t1", userId: "bea" }), null);
    assert.equal(removalOf({ action: "tasks.updateTask", taskId: "t1", userId: "bea" }), null);
    assert.equal(removalOf(null), null);
  });
});

describe("subtareas del detalle abierto al día con las demás personas", () => {
  const sub = (id: string, position: number, extra: { title?: string; done?: boolean } = {}) => ({ id, title: id, done: false, position, ...extra });
  const ids = (list: { id: string }[]) => list.map((s) => s.id).join();

  test("qué avisos las tocan: los suyos en esta tarea, y deshacer o un aviso perdido (no dicen en cuál)", () => {
    const on = (action: string, taskId: string | null = "t1") => touchesSubtasks({ action, taskId, userId: "bea" }, "t1");
    for (const a of ["addSubtask", "addSubtasks", "updateSubtask", "reorderSubtask", "deleteSubtask", "changeTaskKind", "restoreTaskSnapshot", "pasteTaskJson"]) assert.equal(on(`tasks.${a}`), true, a);
    assert.equal(on("tasks.addSubtask", "t2"), false, "de otra tarea");
    assert.equal(on("tasks.addComment"), false);
    assert.equal(on("tasks.moveTask"), false);
    assert.equal(on("undo.undoLast", null), true);
    assert.equal(on("live.missed", null), true);
    assert.equal(on("tasks.archiveTasks", null), false);
  });

  test("manda la lista del servidor; la que se está renombrando conserva su título y, si la han borrado, su sitio", () => {
    const shown = [sub("a", 1), sub("b", 2), sub("c", 3)];
    const fresh = [sub("c", 0.5), sub("b", 2, { title: "otro", done: true }), sub("d", 4)];
    assert.deepEqual(mergeSubtasks(shown, fresh, null), fresh);
    assert.deepEqual(mergeSubtasks(shown, fresh, "b"), [sub("c", 0.5), sub("b", 2, { done: true }), sub("d", 4)]);
    assert.equal(ids(mergeSubtasks(shown, fresh, "a")), "c,a,b,d", "borrada por otra persona a medio renombrar: sigue en su sitio");
    assert.equal(ids(mergeSubtasks(shown, [], "b")), "b");
    assert.equal(sameSubtasks(shown, mergeSubtasks(shown, shown.map((s) => ({ ...s })), null)), true);
    assert.equal(sameSubtasks(shown, fresh), false);
  });

  test("«Cerrar sin guardar»: lo que cambian otras personas entra en cómo estaba al abrir; lo hecho aquí, no", () => {
    const base = [sub("a", 1), sub("b", 2), sub("borrada-aqui", 3)];
    // Aquí: marcó «a», creó «mia» y borró una. Otra persona: renombró «b», borró nada y añadió «suya».
    const shown = [sub("a", 1, { done: true }), sub("b", 2), sub("mia", 4)];
    const next = [sub("a", 1, { done: true }), sub("b", 2, { title: "B" }), sub("mia", 4), sub("suya", 5)];
    assert.deepEqual(rebaseSubtasks(base, shown, next), [sub("a", 1), sub("b", 2, { title: "B" }), sub("suya", 5), sub("borrada-aqui", 3)]);
    // Sin nada hecho aquí, queda igual que lo que se ve: cerrar no pregunta.
    const untouched = [sub("a", 1), sub("b", 2)];
    const theirs = [sub("b", 0.5, { done: true }), sub("nueva", 3)];
    assert.equal(sameSubtasks(rebaseSubtasks(untouched, untouched, theirs), theirs), true);
  });
});

describe("canal cortado o rechazado: ¿ya no hay acceso al proyecto, o sesión?", () => {
  /** Contesta a cada pregunta con lo siguiente de `answers` y devuelve lo decidido y lo que se pidió. */
  async function ask<T>(decide: () => Promise<T>, answers: (() => Response)[]) {
    const real = globalThis.fetch;
    const urls: string[] = [];
    globalThis.fetch = (async (url: unknown) => {
      urls.push(String(url));
      return answers[urls.length - 1]!();
    }) as typeof fetch;
    try {
      return { decided: await decide(), urls };
    } finally {
      globalThis.fetch = real;
    }
  }
  const lost = async (...answers: (() => Response)[]) => (await ask(() => whatIsLost("p1", 0), answers)).decided;
  const no = () => Response.json({ access: false });
  const yes = () => Response.json({ access: true });
  const out = () => new Response("No autorizado", { status: 401 });
  const offline = () => {
    throw new TypeError("Failed to fetch");
  };

  test("solo si el servidor lo dice dos veces seguidas", async () => {
    assert.deepEqual(await ask(() => whatIsLost("p1", 0), [no, no]), { decided: "access", urls: ["/api/projects/p1/access", "/api/projects/p1/access"] });
    assert.equal(await lost(no, yes), null, "se lo han devuelto entretanto");
    const { decided, urls } = await ask(() => whatIsLost("p1", 0), [yes]);
    assert.deepEqual([decided, urls.length], [null, 1]);
  });

  test("con la sesión cerrada en otro sitio, o la cuenta desactivada o borrada, se sabe que es la sesión", async () => {
    assert.equal(await lost(out, out), "session");
    assert.equal(await lost(out, yes), null, "ha vuelto a entrar entretanto");
    assert.equal(await lost(out, no), null, "ni una cosa ni la otra, sin confirmar");
    assert.equal(await lost(no, out), null);
    // «Mis tareas» y «Avisos» no tienen proyecto: solo miran la sesión.
    const ended = (...answers: (() => Response)[]) => ask(() => sessionEnded(0), answers).then((r) => r.decided);
    assert.deepEqual([await ended(out, out), await ended(out, no), await ended(no, no), await ended(offline)], [true, false, false, false]);
  });

  test("un corte de red, un reinicio o un 404 pasajero no cuentan", async () => {
    const html = () => new Response("<html></html>", { status: 200, headers: { "Content-Type": "text/html" } });
    const status = (n: number) => () => new Response(JSON.stringify({ access: false }), { status: n });
    for (const answer of [offline, html, status(404), status(502), status(503), () => Response.json(null), () => Response.json({})]) {
      assert.equal(await lost(answer), null);
      assert.equal(await lost(no, answer), null, "ni en la segunda");
      assert.equal(await lost(out, answer), null, "ni con la sesión");
    }
  });
});
