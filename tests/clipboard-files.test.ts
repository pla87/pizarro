// Archivos de un pegado: una sola lectura, sin duplicados entre `files` e `items`, y sin la «foto» del texto de Office.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { makeT } from "../src/i18n/core";
import { captureName, dedupeFiles, htmlHasText, isEmptyImage, isTextSnapshot, pickClipboardFiles, type ClipboardItemLike } from "../src/lib/clipboard-files";
import { installStrayFileDrops } from "../src/components/ui/strayFileDrops";

const png = (bytes: number, name = "image.png") => new File([new Uint8Array(bytes)], name, { type: "image/png" });
/** Item de portapapeles que cuenta sus lecturas (en Chrome cada getAsFile() vuelve a leer el portapapeles). */
function item(file: File | null, kind = "file") {
  const it = { kind, type: file?.type ?? "text/plain", reads: 0, getAsFile: () => (it.reads++, file) };
  return it satisfies ClipboardItemLike & { reads: number };
}

test("captura: `files` e `items` traen la misma imagen (dos File distintos en Chrome) → una sola, sin leer `items`", () => {
  const it = item(png(88));
  const files = pickClipboardFiles([png(88)], [it]);
  assert.equal(files.length, 1);
  assert.equal(files[0]!.size, 88);
  assert.equal(it.reads, 0, "con `files` completo no se vuelve a leer el portapapeles");
});

test("Safari: sin `files`, se toman de `items` (solo los de tipo archivo)", () => {
  const files = pickClipboardFiles([], [item(null, "string"), item(png(10))]);
  assert.deepEqual(files.map((f) => f.size), [10]);
});

test("imagen vacía en `files` y con contenido en `items`: queda la que tiene contenido; vacía en los dos: una sola vacía", () => {
  assert.deepEqual(pickClipboardFiles([png(0)], [item(png(50))]).map((f) => f.size), [50]);
  assert.deepEqual(pickClipboardFiles([png(0)], [item(png(0))]).map((f) => f.size), [0]);
});

test("dedupeFiles: mismo nombre, tipo y tamaño cuentan una vez; archivos distintos se conservan", () => {
  const a = new File(["abc"], "a.txt", { type: "text/plain" });
  const a2 = new File(["xyz"], "a.txt", { type: "text/plain" });
  const b = new File(["abcd"], "a.txt", { type: "text/plain" });
  assert.deepEqual(dedupeFiles([a, a2, b]).length, 2);
  assert.deepEqual(dedupeFiles([png(0), png(5)]).map((f) => f.size), [5]);
});

test("texto copiado de Word/Excel con su imagen: en una caja de texto se pega el texto, no la foto", () => {
  const html = "<html><body><!--StartFragment--><table><tr><td>a</td></tr></table><!--EndFragment--></body></html>";
  assert.equal(isTextSnapshot(png(500), "a\tb", html), true);
  // Captura o «Copiar imagen» (HTML con solo <img>, sin texto): se adjunta.
  assert.equal(isTextSnapshot(png(500), "", '<img src="https://example.com/a.png">'), false);
  assert.equal(isTextSnapshot(png(500), "https://example.com/a.png", '<meta charset="utf-8"><img src="https://example.com/a.png">'), false);
  // Un archivo de verdad (copiado en el explorador) con su nombre como texto: se adjunta.
  assert.equal(isTextSnapshot(png(500, "plano.png"), "plano.png", "<p>plano.png</p>"), false);
});

test("htmlHasText e isEmptyImage", () => {
  assert.equal(htmlHasText("<style>p{}</style><img src=x><!-- c --> &nbsp; "), false);
  assert.equal(htmlHasText("<p>hola</p>"), true);
  assert.equal(isEmptyImage(png(0)), true);
  assert.equal(isEmptyImage(png(1)), false);
  assert.equal(isEmptyImage(new File([], "vacio.txt", { type: "text/plain" })), false);
});

test("captureName: el nombre de la captura lleva la hora del dispositivo, no la de Londres", () => {
  const before = process.env.TZ;
  try {
    process.env.TZ = "America/Bogota";
    assert.equal(captureName(makeT("es"), new Date("2026-12-24T01:05:09Z")), "captura-2026-12-23-20-05-09.png");
    process.env.TZ = "Europe/Madrid";
    assert.equal(captureName(makeT("en"), new Date("2026-07-01T22:30:00Z")), "screenshot-2026-07-02-00-30-00.png");
  } finally {
    if (before === undefined) delete process.env.TZ;
    else process.env.TZ = before;
  }
});

test("archivo soltado donde nadie lo recoge: el navegador no lo abre y se avisa (salvo un campo de archivo o una imagen de la página)", () => {
  class FakeElement {
    constructor(private readonly input = false) {}
    closest(selector: string) {
      return this.input && selector === "input[type=file]:enabled" ? this : null;
    }
  }
  const g = globalThis as unknown as { document?: unknown; Element?: unknown };
  const before = { document: g.document, Element: g.Element };
  const doc = new EventTarget();
  g.document = doc;
  g.Element = FakeElement;
  let told = 0;
  let free = true;
  const uninstall = installStrayFileDrops(() => free, () => told++);
  const fire = (type: string, { types = ["Files"], target = new FakeElement() as unknown, handled = false } = {}) => {
    const e = new Event(type, { cancelable: true });
    Object.defineProperties(e, { dataTransfer: { value: { types, dropEffect: "" } }, target: { value: target } });
    if (handled) e.preventDefault();
    doc.dispatchEvent(e);
    return { stopped: e.defaultPrevented, effect: (e as unknown as { dataTransfer: { dropEffect: string } }).dataTransfer.dropEffect };
  };
  try {
    // Con «none» el navegador no lanza `drop` y no se podría avisar.
    assert.deepEqual(fire("dragover"), { stopped: true, effect: "copy" });
    assert.equal(fire("drop").stopped, true);
    assert.equal(told, 1);
    // Lo que ya ha recogido otro, un texto y un campo de archivo se quedan como están.
    fire("drop", { handled: true });
    assert.equal(fire("drop", { types: ["text/plain"] }).stopped, false);
    assert.equal(fire("drop", { target: new FakeElement(true) }).stopped, false);
    free = false;
    assert.equal(fire("drop").stopped, false, "un diálogo con zona de soltado los recoge él");
    free = true;
    assert.equal(told, 1);
    // Una imagen arrastrada de la propia página: se frena sin decir nada.
    fire("dragstart");
    assert.deepEqual(fire("dragover"), { stopped: true, effect: "none" });
    assert.equal(fire("drop").stopped, true);
    fire("dragend");
    assert.equal(told, 1);
    uninstall();
    assert.equal(fire("drop").stopped, false);
  } finally {
    g.document = before.document;
    g.Element = before.Element;
  }
});

test("los archivos sueltos se frenan en toda la aplicación, no solo en el tablero", () => {
  assert.match(readFileSync(new URL("../src/components/AppShell.tsx", import.meta.url), "utf8"), /useEffect\(\(\) => installStrayFileDrops\(/);
});
