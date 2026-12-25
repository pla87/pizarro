// Comentarios: menciones legibles en la caja (modelo texto visible + ids aparte) y borradores locales que caducan al día.
import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";
import {
  addMentions, applyTextChange, changedRange, fitRaw, mentionSuffix, mentionTouching, modelFromRaw, redundantMentionSpace, modelToRaw, normalizeModel, replaceRange, sliceToRaw,
} from "../src/lib/mention-edit";
import { extractMentionIds, mentionToken } from "../src/lib/mentions";
import { touchesComments } from "../src/components/board/remoteChange";

const juan = mentionToken("Juan", "cmve09vwn000501s8nyvcf3du");
const ana = mentionToken("Ana Pérez", "ana1");

describe("menciones legibles mientras se escribe", () => {
  test("se ve @Juan sin el id y se guarda en el formato de siempre", () => {
    const raw = `Hola ${juan}, mira esto con ${ana}.`;
    const m = modelFromRaw(raw);
    assert.equal(m.text, "Hola @Juan, mira esto con @Ana Pérez.");
    assert.deepEqual(m.mentions.map((x) => m.text.slice(x.start, x.end)), ["@Juan", "@Ana Pérez"]);
    assert.equal(modelToRaw(m), raw);
    assert.deepEqual(modelFromRaw("sin menciones"), { text: "sin menciones", mentions: [] });
  });

  test("escribir antes, después o al lado de una mención la conserva (desplazada)", () => {
    const m = modelFromRaw(`${juan} hola`);
    assert.equal(modelToRaw(applyTextChange(m, "Ey @Juan hola", 3)), `Ey ${juan} hola`);
    assert.equal(modelToRaw(applyTextChange(m, "@Juan hola!", 11)), `${juan} hola!`);
    // Justo detrás del nombre, sin espacio: la mención sigue entera y la letra queda fuera.
    assert.equal(modelToRaw(applyTextChange(m, "@Juanx hola", 6)), `${juan}x hola`);
  });

  test("borrar o cambiar parte de una mención la deja como texto, sin id huérfano", () => {
    const m = modelFromRaw(`Hola ${juan} y ${ana}`);
    const cut = applyTextChange(m, "Hola @Jua y @Ana Pérez", 9);
    assert.equal(modelToRaw(cut), `Hola @Jua y ${ana}`);
    assert.deepEqual(extractMentionIds(modelToRaw(cut)), ["ana1"]);
    // Escribir DENTRO del nombre (el cursor lo dice, aunque el texto sea el mismo que escribirlo detrás).
    const ann = modelFromRaw(mentionToken("Ann", "x1"));
    assert.equal(modelToRaw(applyTextChange(ann, "@Annn", 4)), "@Annn");
    assert.equal(modelToRaw(applyTextChange(ann, "@Annn", 5)), `${mentionToken("Ann", "x1")}n`);
    // Seleccionar un trozo que pisa la mención y escribir encima.
    assert.equal(modelToRaw(applyTextChange(m, "Hola XY y @Ana Pérez", 7)), `Hola XY y ${ana}`);
    // Vaciar la caja.
    assert.deepEqual(applyTextChange(m, "", 0).mentions, []);
  });

  test("tramo cambiado: el cursor resuelve los casos ambiguos", () => {
    assert.deepEqual(changedRange("aa", "aaa", 1), { from: 0, toPrev: 0, toNext: 1 });
    assert.deepEqual(changedRange("aa", "aaa", 3), { from: 2, toPrev: 2, toNext: 3 });
    assert.deepEqual(changedRange("abc", "ac", 1), { from: 1, toPrev: 2, toNext: 1 });
  });

  test("elegir a alguien o pegar texto con menciones las coloca en su sitio", () => {
    const m = modelFromRaw("Hola @ju");
    const r = replaceRange(m, 5, 8, `${juan} `);
    assert.equal(r.model.text, "Hola @Juan ");
    assert.equal(r.caret, 11);
    assert.equal(modelToRaw(r.model), `Hola ${juan} `);
    // Como lo haría execCommand: primero cambia el texto y luego se añaden las menciones esperadas.
    const typed = applyTextChange(m, "Hola @Juan ", 11);
    const placed = addMentions(typed, [{ start: 5, end: 10, id: "j", name: "Juan" }]);
    assert.equal(modelToRaw(placed), `Hola ${mentionToken("Juan", "j")} `);
    // Si el texto no coincide (p. ej. el navegador recortó lo pegado), no se inventa la mención.
    assert.deepEqual(addMentions(typed, [{ start: 5, end: 10, id: "j", name: "Juana" }]).mentions, []);
  });

  test("copiar un trozo conserva solo las menciones enteras", () => {
    const m = modelFromRaw(`a ${juan} b ${ana} c`);
    assert.equal(sliceToRaw(m, 0, 9), `a ${juan} b`);
    assert.equal(sliceToRaw(m, 4, 20), `uan b ${ana}`);
  });

  test("un pegado que no cabe entra hasta donde cabe, sin partir una mención ni un emoji", () => {
    const raw = `a ${juan} b 👨‍👩‍👧`; // a la vista: «a @Juan b 👨‍👩‍👧» (18)
    assert.equal(fitRaw(raw, 18), raw);
    assert.equal(fitRaw(raw, 17), `a ${juan} b `);
    assert.equal(fitRaw(raw, 7), `a ${juan}`);
    assert.equal(fitRaw(raw, 6), "a ");
    assert.equal(fitRaw(raw, 0), "");
    assert.equal(fitRaw(raw, -3), "");
  });

  test("Retroceso al final y Supr al principio encuentran la mención entera", () => {
    const m = modelFromRaw(`x ${juan} y`);
    assert.equal(mentionTouching(m, 7, "backward")?.id, "cmve09vwn000501s8nyvcf3du");
    assert.equal(mentionTouching(m, 2, "forward")?.name, "Juan");
    assert.equal(mentionTouching(m, 6, "backward"), undefined);
  });

  test("lo escrito con forma de mención guardada pasa a ser mención", () => {
    const m = applyTextChange(modelFromRaw(""), `hola ${juan}`, 0);
    const n = normalizeModel(m);
    assert.equal(n.text, "hola @Juan");
    assert.equal(n.mentions.length, 1);
    const plain = modelFromRaw("nada raro");
    assert.equal(normalizeModel(plain), plain);
  });
});

describe("refresco en vivo de los comentarios", () => {
  test("solo los cambios de comentarios de esta tarea (o deshacer y un aviso perdido, que no dicen cuál)", () => {
    assert.equal(touchesComments({ action: "live.missed", taskId: null, userId: null }, "t1"), true);
    assert.equal(touchesComments({ action: "tasks.editComment", taskId: "t1", userId: "u" }, "t1"), true);
    assert.equal(touchesComments({ action: "tasks.addComment", taskId: "t2", userId: "u" }, "t1"), false);
    assert.equal(touchesComments({ action: "tasks.moveTask", taskId: "t1", userId: "u" }, "t1"), false);
    assert.equal(touchesComments({ action: "undo.undoLast", taskId: null, userId: "u" }, "t1"), true);
    assert.equal(touchesComments({ action: "tasks.moveTasks", taskId: null, userId: "u" }, "t1"), false);
  });
});

describe("borradores de comentarios", () => {
  const store = new Map<string, string>();
  const ls = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
    clear: () => store.clear(),
    key: (i: number) => [...store.keys()][i] ?? null,
    get length() {
      return store.size;
    },
  };
  // Object.keys(localStorage) lista las claves: se imita con un Proxy.
  const proxy = new Proxy(ls, { ownKeys: () => [...store.keys()], getOwnPropertyDescriptor: (_t, k) => (store.has(k as string) ? { enumerable: true, configurable: true, value: store.get(k as string) } : undefined) });
  (globalThis as unknown as { localStorage: unknown }).localStorage = proxy;
  beforeEach(() => store.clear());

  test("por usuario y tarea; vacío o solo espacios lo borra", async () => {
    const { readCommentDraft, saveCommentDraft, commentDraftKey } = await import("../src/components/board/draft-storage");
    saveCommentDraft("u1", "t1", { text: `Hola ${juan}`, replyTo: { id: "c1", authorName: "Ana", body: "x".repeat(500) } });
    const d = readCommentDraft("u1", "t1");
    assert.equal(d?.text, `Hola ${juan}`);
    assert.equal(d?.replyTo?.id, "c1");
    assert.equal(d?.replyTo?.body.length, 200, "solo lo justo para «Respondiendo a…»");
    assert.equal(readCommentDraft("u2", "t1"), null, "otro usuario no lo ve");
    assert.equal(readCommentDraft("u1", "t2"), null, "otra tarea tampoco");
    saveCommentDraft("u1", "t1", { text: "   " });
    assert.equal(store.has(commentDraftKey("u1", "t1")), false);
  });

  test("dos pestañas en lo mismo: ninguna borra ni pisa lo que se escribe en la otra", async () => {
    const { draftSlot, readDraft, writeDraft } = await import("../src/components/board/draft-storage");
    const K = "pz-draft-edit:u:p:t";
    const text = () => readDraft<{ description: string }>(K)?.description ?? null;
    const now = Date.now;
    let at = now();
    Date.now = () => at++; // cada escritura, su hora
    try {
      // B tiene la tarea abierta sin tocar nada; A escribe.
      const a = draftSlot(K, null, null);
      const b = draftSlot(K, null, null);
      a.save({ description: "uno", base: "v1" });
      b.save(null);
      b.save(null, true);
      assert.equal(text(), "uno", "la que no se toca no borra el de la otra");
      // C se abre con ese borrador; A sigue escribiendo.
      const c = draftSlot(K, readDraft(K), { description: "uno" });
      a.save({ description: "uno y dos", base: "v1" });
      c.save({ description: "uno", base: "v2" });
      c.save({ description: "uno", base: "v2" }, true);
      assert.equal(text(), "uno y dos", "ni le pone encima el texto de antes");
      c.clear();
      assert.equal(text(), "uno y dos", "descartar lo viejo no se lleva lo que no se ha visto");
      // A guarda: el suyo se va, y C no lo resucita.
      a.clear();
      c.save({ description: "uno" });
      c.save({ description: "uno" }, true);
      assert.equal(text(), null, "guardado: no vuelve");

      // Escribir en las dos: queda lo último; si la otra lo quita, lo que sigue a medias se repone.
      const d = draftSlot(K, null, null);
      const e = draftSlot(K, null, null);
      d.save({ description: "de D" });
      e.save({ description: "de E" });
      d.save({ description: "de D" });
      assert.equal(text(), "de E", "sin cambios no se turnan");
      e.clear();
      d.save({ description: "de D" });
      assert.equal(text(), "de D");
      e.save({ description: "de E, más" });
      d.save({ description: "de D" }, true);
      assert.equal(text(), "de D", "al cerrarse esta, lo suyo se guarda");
      d.save(null);
      assert.equal(text(), null, "y vaciarlo lo borra");

      // Recuperado y sin tocar, se conserva; al descartarlo aquí, se va.
      writeDraft(K, { description: "viejo" });
      const f = draftSlot(K, readDraft(K), { description: "viejo" });
      f.save({ description: "viejo" }, true);
      assert.equal(text(), "viejo");
      f.clear();
      assert.equal(text(), null);
    } finally {
      Date.now = now;
    }
  });

  test("clave de reintento junto al borrador: sobrevive a una recarga con el mismo contenido, y no a vaciarlo, enviarlo o un día", async () => {
    const { clearDraftsOnLogout, commentDraftKey, purgeExpiredCommentDrafts, storedRetryKeys, subtaskDraftKey } = await import("../src/components/board/draft-storage");
    const K = commentDraftKey("u1", "t1");
    const keys = () => storedRetryKeys(K); // cada llamada, otra carga de la página
    const first = keys().keyFor({ body: "hola" });
    assert.equal(keys().keyFor({ body: "hola" }), first, "tras recargar, el mismo envío");
    assert.notEqual(storedRetryKeys(subtaskDraftKey("u1", "t1")).keyFor({ body: "hola" }), first, "otra caja, otra clave");
    assert.ok(![...store.values()].some((v) => v.includes("hola")), "se guarda una huella, no el texto");
    const edited = keys().keyFor({ body: "hola a todos" });
    assert.notEqual(edited, first);
    keys().done();
    const after = keys().keyFor({ body: "hola a todos" });
    assert.notEqual(after, edited, "enviado o vaciado: lo mismo otra vez es otro envío");
    clearDraftsOnLogout(false);
    assert.deepEqual([...store.keys()], [], "y al cerrar sesión no queda ninguna");
    keys().keyFor({ body: "hola" });
    purgeExpiredCommentDrafts(Date.now() + 25 * 60 * 60 * 1000);
    assert.deepEqual([...store.keys()], []);
  });

  test("la lista de «Varias tareas»: vuelve entera, y lo guardado a medias o de otra forma no rompe nada", async () => {
    const { bulkDraftKey, readBulkDraft, writeDraft } = await import("../src/components/board/draft-storage");
    const draft = { text: "uno\ndos", columnId: "c", kindId: "k", kindPicked: true, overrides: { uno: "k2" }, assigneeId: "u", dueDate: "2027-05-05", deliverableId: "", labelIds: ["l"], withSubtasks: true, priority: "HIGH", client: "Acme" };
    writeDraft(bulkDraftKey("u1", "p1"), draft);
    assert.deepEqual(readBulkDraft("u1", "p1"), draft);
    assert.equal(readBulkDraft("u1", "p2"), null);
    writeDraft(bulkDraftKey("u1", "p1"), { text: "uno", labelIds: "no", overrides: 3 });
    assert.deepEqual(readBulkDraft("u1", "p1"), { text: "uno", columnId: "", kindId: "", kindPicked: false, overrides: {}, assigneeId: "", dueDate: "", deliverableId: "", labelIds: [], withSubtasks: false, priority: "", client: "" });
    writeDraft(bulkDraftKey("u1", "p1"), { text: "  " });
    assert.equal(readBulkDraft("u1", "p1"), null);
    store.clear();
  });

  test("el texto retocado de «Generar release»: vuelve entero y, a medias, no se recupera", async () => {
    const { readReleaseDraft, releaseDraftKey, writeDraft } = await import("../src/components/board/draft-storage");
    const draft = {
      text: "## Mejoras\n\n- F1: Pagar con tarjeta, retocada", title: "Release", titleEdited: true, headerId: "h", footerId: "", destination: "ARCHIVE", number: 3, taskIds: ["t1", "t2"],
      tasks: [{ taskId: "t1", columnId: "c", title: "Pagar", kindId: "k", evergreen: false }], codes: [{ taskId: "t1", code: "F1" }], zipItems: [{ taskId: "t1", code: "F1", count: 1 }], zipFiles: [["a1", "F1/a.png"]],
    };
    writeDraft(releaseDraftKey("u1", "p1"), draft);
    assert.deepEqual(readReleaseDraft("u1", "p1"), draft);
    assert.deepEqual([readReleaseDraft("u2", "p1"), readReleaseDraft("u1", "p2")], [null, null], "por persona y proyecto");
    // Sin lo que hace falta para desplegarla, o vacía, se genera otra vez.
    for (const broken of [{ ...draft, tasks: undefined }, { ...draft, number: null }, { ...draft, text: "  " }]) {
      writeDraft(releaseDraftKey("u1", "p1"), broken);
      assert.equal(readReleaseDraft("u1", "p1"), null);
    }
  });

  test("el texto retocado de «Generar plan de trabajo»: por persona y columna, y a medias no se recupera", async () => {
    const { planDraftKey, readPlanDraft, writeDraft } = await import("../src/components/board/draft-storage");
    const draft = { text: "# Contexto, retocado", headerId: "h", footerId: "", chosen: ["t1"], zipItems: [{ taskId: "t1", folder: "01-pagar", count: 1 }], zipTooMany: false, moveOn: true, moveTo: "c2" };
    writeDraft(planDraftKey("u1", "c1"), draft);
    assert.deepEqual(readPlanDraft("u1", "c1"), draft);
    assert.deepEqual([readPlanDraft("u2", "c1"), readPlanDraft("u1", "c2")], [null, null]);
    for (const broken of [{ ...draft, chosen: undefined }, { ...draft, moveTo: null }, { ...draft, text: "  " }]) {
      writeDraft(planDraftKey("u1", "c1"), broken);
      assert.equal(readPlanDraft("u1", "c1"), null);
    }
  });

  test("el comentario en edición y la subtarea nueva: por persona y tarea, y sin texto se borran", async () => {
    const { commentEditDraftKey, readCommentEditDraft, readSubtaskDraft, saveCommentEditDraft, saveSubtaskDraft, subtaskDraftKey, writeDraft } = await import("../src/components/board/draft-storage");
    const edit = { id: "c1", createdAt: "2027-01-01T00:00:00.000Z", text: `Hola ${juan}`, base: "abc" };
    saveCommentEditDraft("u1", "t1", edit);
    saveSubtaskDraft("u1", "t1", "Comprar pint");
    assert.deepEqual([readCommentEditDraft("u1", "t1"), readSubtaskDraft("u1", "t1")], [edit, "Comprar pint"]);
    assert.deepEqual([readCommentEditDraft("u2", "t1"), readSubtaskDraft("u2", "t1")], [null, ""], "otra persona en el mismo navegador no los ve");
    assert.deepEqual([readCommentEditDraft("u1", "t2"), readSubtaskDraft("u1", "t2")], [null, ""], "otra tarea tampoco");
    saveCommentEditDraft("u1", "t1", { ...edit, text: " " });
    saveSubtaskDraft("u1", "t1", "  ");
    assert.deepEqual([...store.keys()], []);
    // Incompletos o de otra forma: no se recuperan.
    writeDraft(commentEditDraftKey("u1", "t1"), { id: "c1", text: "sin base" });
    writeDraft(subtaskDraftKey("u1", "t1"), { title: "objeto" });
    assert.deepEqual([readCommentEditDraft("u1", "t1"), readSubtaskDraft("u1", "t1")], [null, ""]);
  });

  test("al cerrar sesión se borran siempre los borradores de comentarios, de notas, de la release y del plan; el resto, solo si se pidió", async () => {
    const { clearDraftsOnLogout, commentDraftKey, commentEditDraftKey, noteDraftKey, planDraftKey, releaseDraftKey, subtaskDraftKey } = await import("../src/components/board/draft-storage");
    const fill = () => {
      store.set(commentDraftKey("u1", "t1"), "{}");
      store.set(commentEditDraftKey("u1", "t1"), "{}");
      store.set(noteDraftKey("u1", "d1"), "{}");
      store.set(releaseDraftKey("u1", "p1"), "{}");
      store.set(planDraftKey("u1", "c1"), "{}");
      store.set(subtaskDraftKey("u1", "t1"), "{}");
      store.set("pz-draft-new:u1:p1", "{}");
      store.set("pz-board-filter", "{}");
    };
    fill();
    clearDraftsOnLogout(false);
    assert.deepEqual([...store.keys()].sort(), ["pz-board-filter", "pz-draft-new:u1:p1", subtaskDraftKey("u1", "t1")]);
    fill();
    clearDraftsOnLogout(true);
    assert.deepEqual([...store.keys()], ["pz-board-filter"]);
  });

  test("el borrador de una tarea en edición es uno por tarea: al volver, el último; los demás, al abrir la suya", async () => {
    const { clearDraft, editDraftKey, latestEditDraft, readEditDraft, writeDraft } = await import("../src/components/board/draft-storage");
    store.clear();
    const all = () => true;
    const at = (taskId: string, ago: number, value: object) => store.set(editDraftKey("u1", "p1", taskId), JSON.stringify({ at: Date.now() - ago, value: { taskId, ...value } }));
    at("a", 60_000, { title: "A a medias" });
    at("b", 5_000, { description: "B a medias" });
    at("viejo", 8 * 24 * 3_600_000, { title: "hace 8 días" });
    at("vacio", 0, {});
    store.set(editDraftKey("u1", "p2", "z"), JSON.stringify({ at: Date.now(), value: { taskId: "z", title: "otro proyecto" } }));
    assert.equal(latestEditDraft("u1", "p1", all)?.taskId, "b");
    assert.equal(store.has(editDraftKey("u1", "p1", "viejo")), false, "los caducados se van");
    assert.equal(latestEditDraft("u1", "p1", (id) => id === "a")?.title, "A a medias", "el de la tarea de la dirección, o el de una que siga en el tablero");
    assert.equal(latestEditDraft("u2", "p1", all), null, "otra persona no los ve");
    assert.equal(readEditDraft("u1", "p1", "vacio"), null);
    clearDraft(editDraftKey("u1", "p1", "b"));
    writeDraft(editDraftKey("u1", "p1", "c"), { taskId: "c", title: "C" });
    assert.equal(readEditDraft("u1", "p1", "a")?.title, "A a medias", "cerrar o editar otra no lo toca");
    // El único por proyecto de las versiones anteriores pasa al sitio de su tarea, sin pisar uno más nuevo.
    store.set("pz-draft-edit:u1:p1", JSON.stringify({ at: Date.now(), value: { taskId: "d", title: "de antes" } }));
    assert.equal(readEditDraft("u1", "p1", "d")?.title, "de antes");
    assert.equal(store.has("pz-draft-edit:u1:p1"), false);
    store.set("pz-draft-edit:u1:p1", JSON.stringify({ at: Date.now(), value: { taskId: "a", title: "de antes" } }));
    assert.equal(readEditDraft("u1", "p1", "a")?.title, "A a medias");
    store.set("pz-draft-edit:u1:p1", "{roto");
    assert.equal(readEditDraft("u1", "p1", "a")?.title, "A a medias");
    store.clear();
  });

  test("caduca al día y al cargar se limpian los caducados de todas las tareas", async () => {
    const { readCommentDraft, purgeExpiredCommentDrafts, commentDraftKey, COMMENT_DRAFT_MAX_AGE_MS } = await import("../src/components/board/draft-storage");
    const now = Date.now();
    store.set(commentDraftKey("u1", "viejo"), JSON.stringify({ at: now - COMMENT_DRAFT_MAX_AGE_MS - 1000, value: { text: "ayer" } }));
    store.set(commentDraftKey("u1", "reciente"), JSON.stringify({ at: now - 60_000, value: { text: "hace un minuto" } }));
    store.set(commentDraftKey("u1", "roto"), "{no es json");
    store.set("pz-draft-new:u1:p1", JSON.stringify({ at: now - COMMENT_DRAFT_MAX_AGE_MS - 1000, value: {} }));
    assert.equal(readCommentDraft("u1", "viejo"), null);
    assert.equal(store.has(commentDraftKey("u1", "viejo")), false, "leer uno caducado lo borra");
    store.set(commentDraftKey("u1", "viejo"), JSON.stringify({ at: now - COMMENT_DRAFT_MAX_AGE_MS - 1000, value: { text: "ayer" } }));
    purgeExpiredCommentDrafts(now);
    assert.deepEqual([...store.keys()].sort(), [commentDraftKey("u1", "reciente"), "pz-draft-new:u1:p1"].sort(), "solo borra comentarios caducados o ilegibles");
    assert.equal(readCommentDraft("u1", "reciente")?.text, "hace un minuto");
    // El comentario en edición, también al día; la subtarea nueva, a los 7 días, como el título.
    const { commentEditDraftKey, readCommentEditDraft, readSubtaskDraft, subtaskDraftKey } = await import("../src/components/board/draft-storage");
    store.clear();
    const at = (key: string, days: number, value: unknown) => store.set(key, JSON.stringify({ at: now - days * 24 * 3_600_000, value }));
    const edit = { id: "c1", createdAt: "2027-01-01T00:00:00.000Z", text: "a medias", base: "abc" };
    at(commentEditDraftKey("u1", "viejo"), 1.1, edit);
    at(commentEditDraftKey("u1", "reciente"), 0.5, edit);
    at(subtaskDraftKey("u1", "viejo"), 7.1, "hace más de una semana");
    at(subtaskDraftKey("u1", "reciente"), 6, "hace seis días");
    purgeExpiredCommentDrafts(now);
    assert.deepEqual([...store.keys()].sort(), [commentEditDraftKey("u1", "reciente"), subtaskDraftKey("u1", "reciente")].sort());
    assert.equal(readCommentEditDraft("u1", "reciente")?.text, "a medias");
    assert.equal(readSubtaskDraft("u1", "reciente"), "hace seis días");
  });
});

describe("espacio detrás de una mención elegida en la lista de «@»", () => {
  const persona = mentionToken("Persona Prueba", "p1");
  test("se pone un espacio detrás, salvo si el texto ya sigue con uno", () => {
    assert.equal(mentionSuffix(""), " ");
    assert.equal(mentionSuffix("para"), " ");
    assert.equal(mentionSuffix(" para"), "");
    assert.equal(mentionSuffix("\u00a0para"), "");
  });
  test("seguir escribiendo con un espacio no deja dos (formato guardado, editor Markdown)", () => {
    const raw = `Hola ${persona} `;
    assert.equal(redundantMentionSpace(raw, raw.length), true);
    // Un espacio normal en otro sitio sí se escribe.
    assert.equal(redundantMentionSpace("Hola ", 5), false);
    assert.equal(redundantMentionSpace(`${persona} para `, `${persona} para `.length), false);
    // Sin espacio detrás de la mención (el cursor justo al final de ella), el espacio se escribe.
    assert.equal(redundantMentionSpace(persona, persona.length), false);
  });
  test("lo mismo con las menciones legibles (comentarios)", () => {
    const model = modelFromRaw(`Hola ${persona} `);
    assert.equal(model.text, "Hola @Persona Prueba ");
    const ends = model.mentions.map((m) => m.end);
    assert.equal(redundantMentionSpace(model.text, model.text.length, ends), true);
    assert.equal(redundantMentionSpace("Hola @Persona Prueba ", 21, []), false);
  });
});
