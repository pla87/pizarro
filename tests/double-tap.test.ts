// El segundo golpe de un doble clic que ha abierto un diálogo no cae dentro de él (src/components/ui/doubleTap.ts).
import assert from "node:assert/strict";
import { test } from "node:test";
import { DoubleTapRule } from "../src/components/ui/doubleTap";

test("doble toque: el segundo, y el tercero, no cuentan si entretanto se ha abierto un diálogo", () => {
  const r = new DoubleTapRule();
  assert.equal(r.press(1000, 50, 50), false);
  r.opened(1040);
  assert.equal(r.press(1200, 55, 52), true);
  assert.equal(r.press(1400, 55, 52), true, "el tercero");
  assert.equal(r.press(2100, 55, 52), false, "leída la pregunta, sí");
});

test("doble toque: cuenta si no se ha abierto nada, si es en otro sitio o pasado medio segundo", () => {
  const r = new DoubleTapRule();
  r.opened(900);
  assert.equal(r.press(1000, 50, 50), false);
  assert.equal(r.press(1100, 50, 50), false, "el diálogo ya estaba");
  r.opened(1150);
  assert.equal(r.press(1300, 200, 50), false, "en otro sitio");
  r.opened(1350);
  assert.equal(r.press(1801, 200, 50), false, "medio segundo después");
  r.opened(1850);
  r.keyPress(1900, "Escape");
  assert.equal(r.press(2000, 200, 50), false, "cerrado con Escape y vuelto a pulsar");
});

test("dos Intros seguidos: el segundo no acepta la pregunta que ha abierto el primero", () => {
  const r = new DoubleTapRule();
  assert.equal(r.keyPress(1000, "Enter"), false);
  r.opened(1030);
  assert.equal(r.keyPress(1200, "Enter"), true);
  assert.equal(r.keyPress(1900, "Enter"), false);
  r.opened(1950);
  assert.equal(r.keyPress(2000, " "), false, "otra tecla");
});
