import assert from "node:assert/strict";
import { test } from "node:test";
import { cleanName, cleanTitle, collapseSpaces, hasVisibleChar, sameName, stripBidi } from "../src/lib/name-spaces";
import { name, taskTitle, title } from "../src/lib/validation";

test("los nombres se guardan con un solo espacio normal entre palabras", () => {
  assert.equal(collapseSpaces("  Proyecto   nuevo  "), "Proyecto nuevo");
  assert.equal(collapseSpaces("Proyecto nuevo"), "Proyecto nuevo"); // espacio duro
  assert.equal(collapseSpaces("Proyecto  \t nuevo"), "Proyecto nuevo");
  // El validador de nombres (proyectos, columnas, etiquetas, tipos…) aplica lo mismo, también con un máximo propio.
  assert.equal(name.parse("  Mi  proyecto web "), "Mi proyecto web");
  assert.equal(name.max(40).parse("Etiqueta   urgente"), "Etiqueta urgente");
  assert.throws(() => name.parse("   "), /obligatorio/);
});

test("al confirmar un borrado se compara sin las diferencias de espacios", () => {
  // Un nombre guardado antes con dos espacios o uno duro se ve con uno: escribir lo que se ve basta.
  assert.equal(sameName("Proyecto  doble", "Proyecto doble"), true);
  assert.equal(sameName("Proyecto duro", "Proyecto duro"), true);
  assert.equal(sameName("Proyecto", "Proyecto "), true);
  assert.equal(sameName("Proyecto", "proyecto"), false);
  assert.equal(sameName("Proyecto A", "Proyecto B"), false);
});

test("un nombre o título sin ningún carácter visible se rechaza", () => {
  for (const raw of ["\u2800", "\u3164", "\u115F\u1160\uFFA0", " \u00A0\u2003\u200B\u2060\uFEFF", "\u2800 \u3164", "\u202E\u2066", "\u200D"]) {
    assert.throws(() => name.parse(raw), /obligatorio/, JSON.stringify(raw));
    assert.throws(() => taskTitle.parse(raw), /obligatorio/, JSON.stringify(raw));
    assert.throws(() => title.parse(raw), /obligatorio/, JSON.stringify(raw));
    assert.equal(cleanName(raw), "");
    assert.equal(cleanTitle(raw), "");
  }
});

test("los controles bidi se quitan siempre del texto guardado", () => {
  assert.equal(name.parse("\u202Eabc\u202C"), "abc");
  assert.equal(name.parse("Ana\u2066 Pérez\u2069"), "Ana Pérez");
  assert.equal(taskTitle.parse("\u202Dcorregir\u202A error\u2067"), "corregir error");
  assert.equal(stripBidi("a\u202Ab\u202Bc\u202Cd\u202De\u202Ef\u2066g\u2067h\u2068i\u2069"), "abcdefghi");
});

test("ZWJ de los emojis y ZWNJ del persa se conservan", () => {
  const family = "👨\u200D👩\u200D👧";
  assert.equal(name.parse(family), family);
  assert.equal(taskTitle.parse(`${family} fiesta`), `${family} fiesta`);
  const persian = "می\u200Cخواهم";
  assert.equal(name.parse(persian), persian);
  assert.equal(taskTitle.parse(persian), persian);
});

test("un nombre normal no cambia y un relleno entre palabras no lo vacía", () => {
  assert.equal(name.parse("Proyecto Ñandú 2"), "Proyecto Ñandú 2");
  assert.equal(taskTitle.parse("Revisar  el  informe"), "Revisar  el  informe");
  assert.equal(hasVisibleChar("a\u3164"), true);
  assert.equal(hasVisibleChar("\u3164"), false);
});
