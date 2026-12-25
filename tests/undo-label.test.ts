import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { assignedLabel, decodeLabel, deliverablesN, encodeLabel, filesN, quotedList, renderLabel, renderLabelEs, renderStoredLabel, tasksN, undoneLabel, withPerson, LABEL_MAX } from "../src/lib/undo-label";
import { makeT } from "../src/i18n/core";

const es = makeT("es");
const en = makeT("en");
const sub = { k: "Añadió la subtarea «{subtask}» en «{task}»", p: { subtask: "asdasd", task: "Tarea X" } };

test("etiqueta: se muestra en el idioma de quien la lee", () => {
  const raw = encodeLabel(sub);
  assert.equal(renderStoredLabel(raw, es), "Añadió la subtarea «asdasd» en «Tarea X»");
  assert.equal(renderStoredLabel(raw, en), "Added the subtask “asdasd” in “Tarea X”");
  assert.equal(renderLabelEs(sub), "Añadió la subtarea «asdasd» en «Tarea X»");
});

test("etiqueta: plantillas anidadas y listas", () => {
  const l = { k: "Modificó «{title}»: {changes}", p: { title: "T", changes: { k: "{list} y {last}", p: { list: [{ k: "tipo" }, { k: "color" }], last: { k: "fecha límite" } } } } };
  assert.equal(renderLabelEs(l), "Modificó «T»: tipo, color y fecha límite");
  assert.equal(renderStoredLabel(encodeLabel(l), en), "Edited “T”: type, color and due date");
  assert.equal(renderStoredLabel(encodeLabel({ k: "Archivó {count}", p: { count: tasksN(3) } }), en), "Archived 3 tasks");
});

test("ronda 94: las líneas de Logs con recuentos no dicen «(1 tareas, …)»", () => {
  const feed = (tasks: number, deliverables: number) => ({ k: "Calendario suscrito consultado ({tasks}, {deliverables})", p: { tasks: tasksN(tasks), deliverables: deliverablesN(deliverables) } });
  assert.equal(renderLabel(feed(1, 1), es), "Calendario suscrito consultado (1 tarea, 1 entregable)");
  assert.equal(renderLabel(feed(2, 0), en), "Subscribed calendar fetched (2 tasks, 0 deliverables)");
  const backup = { k: "Copia de seguridad creada: {file} ({size}, {rows} filas, {files})", p: { file: "a", size: "1 KB", rows: 9, files: filesN(1) } };
  assert.equal(renderLabel(backup, es), "Copia de seguridad creada: a (1 KB, 9 filas, 1 fichero)");
  assert.equal(renderLabel(backup, en), "Backup created: a (1 KB, 9 rows, 1 file)");
  // Ninguna acción que se apunte en Logs lleva el recuento pegado a «tareas»: usa tasksN.
  const src = new URL("../src/", import.meta.url).pathname;
  const files = readdirSync(src, { recursive: true, encoding: "utf8" }).filter((f) => /\.tsx?$/.test(f) && !f.startsWith("i18n") && !f.startsWith("generated"));
  const bad = files.filter((f) => /k: "[^"]*\(\{\w+\} tareas/.test(readFileSync(`${src}${f}`, "utf8")));
  assert.deepEqual(bad, []);
});

test("etiqueta: el contenido del usuario no se traduce ni se interpreta", () => {
  const raw = encodeLabel({ k: "Comentó en «{title}»", p: { title: "{x} tipo" } });
  assert.equal(renderStoredLabel(raw, en), "Commented on “{x} tipo”");
});

test("etiqueta: valores largos se acortan y el JSON sigue siendo válido", () => {
  const raw = encodeLabel({ k: "Borró {count}: {titles}", p: { count: tasksN(2), titles: "x".repeat(2000) } });
  assert.ok(raw.length <= LABEL_MAX);
  assert.ok(decodeLabel(raw));
  assert.match(renderStoredLabel(raw, en), /^Deleted 2 tasks: x+…$/);
});

test("etiqueta: las entradas antiguas (texto plano) se muestran tal cual", () => {
  assert.equal(renderStoredLabel("Añadió la subtarea «a» en «b»", en), "Añadió la subtarea «a» en «b»");
  assert.equal(renderStoredLabel("{no es json", en), "{no es json");
  assert.equal(renderStoredLabel('{"otra":1}', en), '{"otra":1}');
});

test("etiqueta: restaurar una archivada dice «Restauró», y las guardadas con «Recuperó» se siguen traduciendo", () => {
  const now = encodeLabel({ k: "Restauró «{title}» en «{col}»", p: { title: "T", col: "Hecho" } });
  assert.equal(renderStoredLabel(now, es), "Restauró «T» en «Hecho»");
  assert.equal(renderStoredLabel(now, en), "Restored “T” in “Hecho”");
  const old = encodeLabel({ k: "Recuperó «{title}» en «{col}»", p: { title: "T", col: "Hecho" } });
  assert.equal(renderStoredLabel(old, en), "Restored “T” in “Hecho”");
});

test("quotedList: títulos entre comillas, con «y» y resumidos si son muchos", () => {
  const r = (xs: string[]) => renderLabelEs({ k: "{x}", p: { x: quotedList(xs) } });
  assert.equal(r([]), "");
  assert.equal(r(["a"]), "«a»");
  assert.equal(r(["a", "b"]), "«a» y «b»");
  assert.equal(r(["a", "b", "c"]), "«a», «b» y «c»");
  assert.equal(r(["a", "b", "c", "d", "e"]), "«a», «b», «c» y 2 más");
  assert.equal(renderLabel({ k: "{x}", p: { x: quotedList(["a", "b"]) } }, en), "“a” and “b”");
});

test("undoneLabel: las tarjetas que ya no existen no se cuentan entre las que vuelven", () => {
  const moved = { k: "Movió {count} a «{col}»", p: { count: tasksN(5), col: "Hecho" } };
  assert.equal(renderLabel(undoneLabel(moved, false, 3)!, es), "Deshecho: 3 tareas vuelven a su columna");
  assert.equal(renderLabel(undoneLabel(moved, false, 1)!, es), "Deshecho: 1 tarea vuelve a su columna");
  assert.equal(renderLabel(undoneLabel(moved, true, 3)!, en), "Redone: 3 tasks moved to “Hecho”");
  assert.equal(undoneLabel(moved, false, 0), null);
});

test("undoneLabel: texto natural tras deshacer un cambio de tipo o una modificación; null en las demás", () => {
  const kind = { k: "Cambió el tipo de «{title}» a «{kind}»", p: { title: "Mirar el tiempo", kind: "Casa" } };
  assert.equal(renderLabelEs(undoneLabel(kind, false)!), "Deshecho el cambio de tipo de «Mirar el tiempo»");
  assert.equal(renderLabelEs(undoneLabel(kind, true)!), "Rehecho el cambio de tipo de «Mirar el tiempo»");
  assert.equal(renderLabel(undoneLabel(kind, false)!, en), "Undid the type change of “Mirar el tiempo”");
  const mod = { k: "Modificó «{title}»: {changes}", p: { title: "T", changes: { k: "{list} y {last}", p: { list: [{ k: "título" }, { k: "descripción" }], last: { k: "color" } } } } };
  assert.equal(renderLabelEs(undoneLabel(mod, false)!), "Deshecho el cambio de título, descripción y color en «T»");
  assert.equal(renderLabel(undoneLabel(mod, true)!, en), "Redid changes to title, description and color in “T”");
  assert.equal(undoneLabel({ k: "Modificó «{title}»: {changes}", p: { title: "T", changes: { k: "sin cambios" } } }, false), null);
  assert.equal(undoneLabel(sub, false), null);
});

test("undoneLabel: mover tareas dice adónde vuelven (sin mezclar «tarjetas» y «tareas»), también con etiquetas guardadas antes", () => {
  // Etiquetas tal como las guardan moveTasks y moveTask (y las de versiones anteriores, que son las mismas plantillas).
  const many = decodeLabel(encodeLabel({ k: "Movió {count} a «{col}»", p: { count: tasksN(2), col: "Hecho" } }))!;
  assert.equal(renderLabelEs(undoneLabel(many, false)!), "Deshecho: 2 tareas vuelven a su columna");
  assert.equal(renderLabelEs(undoneLabel(many, true)!), "Rehecho: 2 tareas movidas a «Hecho»");
  assert.equal(renderLabel(undoneLabel(many, false)!, en), "Undone: 2 tasks are back in their column");
  const one = { k: "Movió {count} a «{col}»", p: { count: tasksN(1), col: "Hecho" } };
  assert.equal(renderLabelEs(undoneLabel(one, false)!), "Deshecho: 1 tarea vuelve a su columna");
  assert.equal(renderLabelEs(undoneLabel(one, true)!), "Rehecho: 1 tarea movida a «Hecho»");
  const single = { k: "Movió «{title}» de «{from}» a «{to}»", p: { title: "Pan", from: "Por hacer", to: "Hecho" } };
  assert.equal(renderLabelEs(undoneLabel(single, false)!), "Deshecho: «Pan» vuelve a «Por hacer»");
  assert.equal(renderLabelEs(undoneLabel(single, true)!), "Rehecho: «Pan» otra vez en «Hecho»");
  assert.equal(renderLabel(undoneLabel(single, false)!, en), "Undone: “Pan” is back in “Por hacer”");
  // El registro (Logs) no cambia: sigue guardando y mostrando la etiqueta de siempre.
  assert.equal(renderLabelEs(many), "Movió 2 tareas a «Hecho»");
});

test("un lote en inglés: los títulos, guardados con las comillas del español, salen con las suyas", () => {
  const raw = encodeLabel({ k: "Archivó {count}: {titles}", p: { count: tasksN(2), titles: "«Uno», «Dice «hola», y ya»" } });
  assert.match(renderStoredLabel(raw, en), /“Uno”, “Dice «hola”, y ya”|“Uno”, “Dice «hola», y ya”/);
  assert.match(renderStoredLabel(raw, es), /«Uno», «Dice «hola», y ya»/);
});

test("«Asignó la tarea a…» lleva el id de la persona sin enseñarlo, y en un archivo exportado sale con su referencia o sin nada", () => {
  const raw = encodeLabel(assignedLabel("Ana «A» \"B\"", "cmabc123"));
  assert.equal(renderStoredLabel(raw, es), "Asignó la tarea a Ana «A» \"B\"");
  assert.equal(withPerson(raw, () => null), encodeLabel({ k: "Asignó la tarea a {name}", p: { name: "Ana «A» \"B\"" } }));
  assert.equal(withPerson(raw, (id) => (id === "cmabc123" ? "u1" : null)), encodeLabel(assignedLabel("Ana «A» \"B\"", "u1")));
  for (const other of [encodeLabel(sub), encodeLabel({ k: "Quitó el responsable" }), "texto plano de antes"]) assert.equal(withPerson(other, () => "u1"), other);
  // Con el nombre más largo posible, el id llega entero (es lo que permite quitar el nombre al borrar la cuenta).
  assert.ok(encodeLabel(assignedLabel("\"".repeat(120), "c".repeat(25))).startsWith(encodeLabel(assignedLabel("", "c".repeat(25))).slice(0, -4)));
});
