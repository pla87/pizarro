// «Archivo» y «Subir archivos» en Android: abrir directamente los archivos, sin preguntar antes por la cámara.
import assert from "node:assert/strict";
import { test } from "node:test";
import { filesOnlyAccept } from "../src/lib/file-picker";

const android = (chrome: string, extra = "") => `Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) ${extra}Chrome/${chrome} Mobile Safari/537.36`;

test("filesOnlyAccept: tipo genérico solo en Chrome de Android desde la 131; en los demás, sin límite de tipos", () => {
  assert.equal(filesOnlyAccept(android("143.0.0.0")), "application/octet-stream");
  assert.equal(filesOnlyAccept(android("131.0.0.0")), "application/octet-stream");
  assert.equal(filesOnlyAccept(android("130.0.0.0")), "", "ahí solo dejaría elegir ficheros sin tipo");
  assert.equal(filesOnlyAccept("Mozilla/5.0 (Android 15; Mobile; rv:146.0) Gecko/146.0 Firefox/146.0"), "");
  assert.equal(filesOnlyAccept("Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36"), "");
  assert.equal(filesOnlyAccept("Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/143.0.0.0 Mobile/15E148 Safari/604.1"), "");
});
