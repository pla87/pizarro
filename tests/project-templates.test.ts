import assert from "node:assert/strict";
import { test } from "node:test";
import { buildTemplateApplication, templateInputSchema } from "../src/lib/project-templates";
import { POSITION_STEP } from "../src/lib/positions";
import { dropColumnDefaultKind, followKindRename, generalKindUsed, MAX_TEMPLATE_COLUMNS, MAX_TEMPLATE_KINDS, MAX_TEMPLATE_LABELS, missingTemplateName, setGeneralKindUsed, templateListProblem } from "../src/lib/project-templates-core";

const base = {
  name: "Web",
  description: "",
  columns: [
    { name: "Todo", role: "NONE" as const, isDone: false },
    { name: "Hecho", role: "IN_PRODUCTION" as const, isDone: true },
  ],
  kinds: [],
  hiddenGeneralKinds: [],
  labels: [],
};

test("valida plantillas correctas", () => {
  assert.equal(templateInputSchema.safeParse(base).success, true);
});

test("tipo por defecto de una columna: opcional, por nombre, y uno que no vale se ignora sin perder la columna", () => {
  const parse = (defaultKind: unknown) => templateInputSchema.parse({ ...base, columns: [{ ...base.columns[0], defaultKind }, base.columns[1]] }).columns;
  assert.equal(templateInputSchema.parse(base).columns[0]!.defaultKind, undefined);
  assert.equal(parse("  Cita  médica ")[0]!.defaultKind, "Cita médica");
  assert.equal(parse(42)[0]!.defaultKind, null);
  assert.equal(parse("x".repeat(200))[0]!.defaultKind, null);
  assert.equal(buildTemplateApplication(templateInputSchema.parse({ ...base, columns: [{ ...base.columns[0], defaultKind: "Cita" }] }), []).columns[0]!.defaultKind, "Cita");
  // Una versión anterior lee las plantillas con el mismo esquema sin ese campo: zod quita las claves que no conoce (no es
  // estricto), así que una plantilla guardada con él sigue valiendo allí.
  assert.equal("futuro" in templateInputSchema.parse({ ...base, columns: [{ ...base.columns[0], futuro: 1 }, base.columns[1]] }).columns[0]!, false);
});

test("rechaza columnas repetidas, roles repetidos y sin columnas", () => {
  const dup = { ...base, columns: [base.columns[0], { ...base.columns[0], name: " todo " }] };
  assert.equal(templateInputSchema.safeParse(dup).success, false);
  const roles = { ...base, columns: [{ name: "A", role: "NEXT_RELEASE" as const, isDone: false }, { name: "B", role: "NEXT_RELEASE" as const, isDone: false }] };
  assert.equal(templateInputSchema.safeParse(roles).success, false);
  assert.equal(templateInputSchema.safeParse({ ...base, columns: [] }).success, false);
});

test("límites y colores", () => {
  // Tantas columnas como admite un proyecto (30), no más.
  const cols = (n: number) => Array.from({ length: n }, (_, i) => ({ name: `C${i}`, role: "NONE" as const, isDone: false }));
  assert.equal(MAX_TEMPLATE_COLUMNS, 30);
  assert.equal(templateInputSchema.safeParse({ ...base, columns: cols(30) }).success, true);
  assert.equal(templateInputSchema.safeParse({ ...base, columns: cols(31) }).success, false);
  assert.equal(templateInputSchema.safeParse({ ...base, kinds: [{ name: "Bug", color: "rojo" }] }).success, false);
  assert.equal(templateInputSchema.safeParse({ ...base, kinds: [{ name: "Bug", color: "#FF0000" }] }).success, true);
  assert.equal(templateInputSchema.safeParse({ ...base, labels: [{ name: "x", color: "#123456" }] }).success, false);
});

test("aplicar plantilla: posiciones y tipos generales ocultos", () => {
  const t = templateInputSchema.parse({ ...base, kinds: [{ name: "Bug", color: "#ff0000" }], hiddenGeneralKinds: ["mejora", "No existe"] });
  const app = buildTemplateApplication(t, [{ id: "a", name: "Mejora" }, { id: "b", name: "Tarea" }]);
  assert.deepEqual(app.hiddenKindIds, ["a"]);
  assert.equal(app.columns[1]!.position, 2 * POSITION_STEP);
  assert.equal(app.kinds[0]!.position, POSITION_STEP);
});

test("nunca se ocultan todos los tipos si no hay propios", () => {
  const t = templateInputSchema.parse({ ...base, hiddenGeneralKinds: ["Mejora", "Tarea"] });
  const app = buildTemplateApplication(t, [{ id: "a", name: "Mejora" }, { id: "b", name: "Tarea" }]);
  assert.deepEqual(app.hiddenKindIds, ["b"]);
  const withOwn = templateInputSchema.parse({ ...base, kinds: [{ name: "Bug", color: "#ff0000" }], hiddenGeneralKinds: ["Mejora", "Tarea"] });
  assert.equal(buildTemplateApplication(withOwn, [{ id: "a", name: "Mejora" }, { id: "b", name: "Tarea" }]).hiddenKindIds.length, 2);
});

test("plantillas de release: por defecto vacías, topes por tipo y posiciones por tipo", () => {
  assert.deepEqual(templateInputSchema.parse(base).releaseTemplates, []);
  const mk = (kind: "HEADER" | "FOOTER", n: number) => Array.from({ length: n }, (_, i) => ({ kind, name: `R${i}`, content: "- [ ] x" }));
  assert.equal(templateInputSchema.safeParse({ ...base, releaseTemplates: [...mk("HEADER", 20), ...mk("FOOTER", 20)] }).success, true);
  assert.equal(templateInputSchema.safeParse({ ...base, releaseTemplates: mk("HEADER", 21) }).success, false);
  assert.equal(templateInputSchema.safeParse({ ...base, releaseTemplates: [{ kind: "OTRO", name: "x", content: "" }] }).success, false);
  const t = templateInputSchema.parse({ ...base, releaseTemplates: [{ kind: "FOOTER", name: "F1", content: "" }, { kind: "HEADER", name: "H1", content: "a" }, { kind: "HEADER", name: "H2", content: "b" }] });
  const app = buildTemplateApplication(t, []);
  assert.deepEqual(app.releaseTemplates.map((r) => [r.kind, r.name, r.position]), [["HEADER", "H1", POSITION_STEP], ["HEADER", "H2", 2 * POSITION_STEP], ["FOOTER", "F1", POSITION_STEP]]);
});

test("editor de plantillas: tipos generales en positivo sobre el formato guardado (ocultos y «ocultar todos»)", () => {
  const generals = ["Funcionalidad", "Corrección", "Respuesta"];
  const used = (tpl: { hiddenGeneralKinds: string[]; hideAllGeneralKinds: boolean }) => generals.filter((n) => generalKindUsed(tpl, n));
  // Como las de serie: «ocultar todos» y además dos ocultos por nombre. Ninguno sale como usado (antes, con la casilla
  // en negativo, solo esos dos salían marcados y parecía que «Respuesta» sí se usaba).
  const serie = { hiddenGeneralKinds: ["Funcionalidad", "Corrección"], hideAllGeneralKinds: true };
  assert.deepEqual(used(serie), []);
  // Desmarcar uno que ya no se usa no cambia nada.
  assert.equal(setGeneralKindUsed(serie, generals, "Respuesta", false), serie);
  // Marcar uno con «ocultar todos»: solo se usa ese; los nombres que ya no existen se conservan.
  const one = setGeneralKindUsed({ ...serie, hiddenGeneralKinds: [...serie.hiddenGeneralKinds, "Viejo"] }, generals, "Respuesta", true);
  assert.deepEqual(one, { hideAllGeneralKinds: false, hiddenGeneralKinds: ["Funcionalidad", "Corrección", "Viejo"] });
  assert.deepEqual(used(one), ["Respuesta"]);
  // Sin «ocultar todos»: marcar quita de los ocultos y desmarcar añade.
  const none = { hiddenGeneralKinds: [], hideAllGeneralKinds: false };
  assert.deepEqual(used(none), generals);
  const off = setGeneralKindUsed(none, generals, "Corrección", false);
  assert.deepEqual(off.hiddenGeneralKinds, ["Corrección"]);
  assert.deepEqual(setGeneralKindUsed(off, generals, "Corrección", true).hiddenGeneralKinds, []);
  // Lo guardado da el mismo resultado al crear el proyecto que lo que muestra el editor.
  const app = buildTemplateApplication({ ...base, kinds: [{ name: "Propio", color: "#000000", titleTemplate: "", descriptionTemplate: "", subtaskTemplate: [] }], hiddenGeneralKinds: one.hiddenGeneralKinds, hideAllGeneralKinds: one.hideAllGeneralKinds, labels: [] } as never, generals.map((name) => ({ id: name, name })));
  assert.deepEqual(app.hiddenKindIds, ["Funcionalidad", "Corrección"]);
});

// Editor de plantillas: antes, al renombrar o quitar un tipo propio, el «Tipo por defecto» de la columna seguía con el
// nombre anterior (y al aplicar la plantilla se ignoraba sin aviso).
test("renombrar un tipo propio: las columnas que lo usaban pasan al nombre nuevo", () => {
  const cols = [{ key: "a", defaultKind: "Bug" }, { key: "b", defaultKind: "Tarea" }, { key: "c", defaultKind: null }];
  assert.deepEqual(followKindRename(cols, "Bug", "Fallo", ["Tarea"]).columns.map((c) => c.defaultKind), ["Fallo", "Tarea", null]);
  // Sin distinguir mayúsculas ni espacios; el nombre nuevo, sin los espacios de los extremos.
  assert.deepEqual(followKindRename([{ key: "a", defaultKind: " bug " }], "Bug", "Fallo ", []).columns[0]!.defaultKind, "Fallo");
  // Si otro tipo se sigue llamando como el anterior (otro propio o un general que se usa), la columna se queda con él.
  assert.equal(followKindRename(cols, "Bug", "Fallo", ["bug"]).columns, cols);
});

test("borrar el nombre entero y escribir otro: la columna recupera el tipo con el nombre nuevo", () => {
  let cols = [{ key: "a", defaultKind: "Bug" as string | null }, { key: "b", defaultKind: null as string | null }];
  let name = "Bug";
  let orphans: string[] = [];
  for (const next of ["Bu", "B", "", "F", "Fallo"]) {
    const r = followKindRename(cols, name, next, [], orphans);
    cols = r.columns;
    orphans = r.orphans;
    name = next;
    if (next === "") assert.deepEqual([cols[0]!.defaultKind, orphans], [null, ["a"]]);
  }
  assert.deepEqual(cols.map((c) => c.defaultKind), ["Fallo", null]);
  assert.deepEqual(orphans, []);
});

test("quitar un tipo propio: las columnas que lo usaban se quedan sin tipo por defecto", () => {
  const cols = [{ key: "a", defaultKind: "Bug" }, { key: "b", defaultKind: "Tarea" }];
  assert.deepEqual(dropColumnDefaultKind(cols, "BUG", ["Tarea"]).map((c) => c.defaultKind), [null, "Tarea"]);
  assert.equal(dropColumnDefaultKind(cols, "Bug", ["Bug"]), cols, "otro tipo se llama igual");
  assert.equal(dropColumnDefaultKind(cols, " ", []), cols);
});


test("tipo por defecto: un nombre a medio escribir que coincide con otro tipo no se lleva las columnas", () => {
  let cols = [{ key: "c1", defaultKind: "Bug crítico" as string | null }];
  let orphans: string[] = [];
  const others = ["Bug"];
  let from = "Bug crítico";
  for (const typed of ["Bug crític", "Bug ", "Bug u", "Bug urgente"]) {
    const r = followKindRename(cols, from, typed, others, orphans);
    cols = r.columns;
    orphans = r.orphans;
    from = typed;
    if (typed === "Bug ") assert.equal(cols[0]!.defaultKind, null, "con el nombre de otro tipo la columna queda sin tipo, a la espera");
  }
  assert.equal(cols[0]!.defaultKind, "Bug urgente");
});

test("editor de plantillas: dice qué nombre falta (la plantilla, la columna 3, el pie 1…) en el orden del formulario", () => {
  const row = (name: string, key: string) => ({ name, key });
  const draft = {
    name: "Web",
    columns: [row("Todo", "c1"), row("Hecho", "c2")],
    kinds: [row("Error", "k1")],
    releaseTemplates: [{ ...row("Cabecera", "r1"), kind: "HEADER" }, { ...row("Pie", "r2"), kind: "FOOTER" }],
    labels: [row("Urgente", "l1")],
  };
  assert.equal(missingTemplateName(draft), null);
  assert.deepEqual(missingTemplateName({ ...draft, name: "  " }), { what: "template", n: 1, key: null });
  assert.deepEqual(missingTemplateName({ ...draft, columns: [...draft.columns, row(" ", "c3")], labels: [row("", "l1")] }), { what: "column", n: 3, key: "c3" });
  assert.deepEqual(missingTemplateName({ ...draft, kinds: [row("Error", "k1"), row("", "k2")] }), { what: "kind", n: 2, key: "k2" });
  // Cabeceras y pies se cuentan por separado, como se ven en el editor.
  assert.deepEqual(missingTemplateName({ ...draft, releaseTemplates: [{ ...row("", "r9"), kind: "FOOTER" }, ...draft.releaseTemplates] }), { what: "footer", n: 1, key: "r9" });
  assert.deepEqual(missingTemplateName({ ...draft, labels: [row("Urgente", "l1"), row("\t", "l2")] }), { what: "label", n: 2, key: "l2" });
});

test("editor de plantillas: dice cuántos tipos o etiquetas sobran y qué nombre se repite (y en qué fila)", () => {
  const row = (name: string, key: string) => ({ name, key });
  const rows = (n: number, prefix: string) => Array.from({ length: n }, (_, i) => row(`${prefix} ${i}`, `${prefix}${i}`));
  const draft = { columns: rows(3, "c"), kinds: rows(MAX_TEMPLATE_KINDS, "k"), labels: rows(MAX_TEMPLATE_LABELS, "l") };
  assert.equal(templateListProblem(draft), null);
  assert.deepEqual(templateListProblem({ ...draft, kinds: rows(32, "k") }), { what: "kind", total: 32, max: 30 });
  assert.deepEqual(templateListProblem({ ...draft, labels: rows(51, "l") }), { what: "label", total: 51, max: 50 });
  // Se compara como al guardar: sin mirar mayúsculas ni espacios repetidos (las tildes sí distinguen).
  assert.deepEqual(templateListProblem({ ...draft, labels: [row("urgente 🔥", "l1"), row("Web", "l2"), row("Urgente  🔥 ", "l3")] }), { what: "label", name: "Urgente  🔥", key: "l3" });
  assert.deepEqual(templateListProblem({ ...draft, kinds: [row("Bug", "k1"), row("bug", "k2")] }), { what: "kind", name: "bug", key: "k2" });
  assert.deepEqual(templateListProblem({ ...draft, columns: [row("Hecho", "c1"), row("Hecho", "c2")] }), { what: "column", name: "Hecho", key: "c2" });
  assert.equal(templateListProblem({ ...draft, labels: [row("Érase", "l1"), row("Erase", "l2")] }), null);
});

test("etiquetas que solo cambian en mayúsculas: no se guardan dos y una plantilla antigua que las tenga crea una", () => {
  const labels = ["Érase", "éRASE", "Erase"].map((name) => ({ name, color: "#ef4444" as const }));
  assert.match(templateInputSchema.safeParse({ ...base, labels }).error!.issues[0]!.message, /etiquetas con el mismo nombre/);
  assert.equal(templateInputSchema.safeParse({ ...base, labels: labels.slice(1) }).success, true);
  assert.deepEqual(buildTemplateApplication({ ...base, labels } as never, []).labels.map((l) => l.name), ["Érase", "Erase"]);
});

test("cabeceras y pies del plan para IA: caben junto a las de release y una sin nombre se dice cuál es", () => {
  const rows = [{ kind: "PLAN_FOOTER", name: "Entrega", content: "" }, { kind: "HEADER", name: "Release", content: "" }, { kind: "PLAN_HEADER", name: "Contexto", content: "" }];
  const app = buildTemplateApplication(templateInputSchema.parse({ name: "T", columns: [{ name: "A", role: "NONE", isDone: false }], kinds: [], hiddenGeneralKinds: [], labels: [], releaseTemplates: rows }), []);
  assert.deepEqual(app.releaseTemplates.map((r) => [r.kind, r.name]), [["HEADER", "Release"], ["PLAN_HEADER", "Contexto"], ["PLAN_FOOTER", "Entrega"]]);
  const draft = { name: "T", columns: [], kinds: [], labels: [] };
  assert.deepEqual(missingTemplateName({ ...draft, releaseTemplates: [{ kind: "HEADER", name: "x", key: "r1" }, { kind: "PLAN_HEADER", name: " ", key: "r2" }] }), { what: "planHeader", n: 1, key: "r2" });
  assert.deepEqual(missingTemplateName({ ...draft, releaseTemplates: [{ kind: "PLAN_FOOTER", name: "", key: "r3" }] }), { what: "planFooter", n: 1, key: "r3" });
});
