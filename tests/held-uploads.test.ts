// Capturas pegadas sin conexión: se conservan en memoria, se reintentan a mano o solas (una vez) al volver la red y
// «Cerrar sin guardar» las descarta.
import assert from "node:assert/strict";
import { afterEach, describe, test } from "node:test";
import { discardHeldUploads, holdUpload, openUploader, type HeldUpload } from "../src/components/board/heldUploads";
import { isOffline, reportReachable, resetConnectionForTests } from "../src/lib/connection";
import { pageIsHeld } from "../src/lib/leave-guard";
import { esT } from "../src/i18n/shared";

type Shown = { message: string; action?: { label: string; onClick: () => void } };
const tick = () => new Promise((r) => setTimeout(r, 0));

function setup() {
  const shown: Shown[] = [];
  const ui = { t: esT, toast: (message: string, _kind?: string, action?: Shown["action"]) => void shown.push({ message, action }) };
  return { shown, ui };
}
const held = (requestKey: string, extra: Partial<HeldUpload> = {}): HeldUpload => ({ file: new File(["x"], "captura.png", { type: "image/png" }), requestKey, ...extra });

describe("capturas sin conexión", () => {
  afterEach(() => resetConnectionForTests());

  test("se reintenta sola una vez al volver la red, con la misma clave, y se inserta donde se pegó", async () => {
    const { shown, ui } = setup();
    const sent: string[] = [];
    const inserted: string[] = [];
    let fail = true;
    const item = held("k1", { insert: (images) => inserted.push(images[0]!.id) });
    const send = async (x: HeldUpload) => {
      sent.push(x.requestKey);
      if (!fail) return { id: "a1", name: "captura.png" };
      holdUpload("t1", x, ui, send);
      return null;
    };
    holdUpload("t1", item, ui, send);
    assert.equal(shown.at(-1)!.message, "Sin conexión: no se ha subido «captura.png»");
    assert.ok(pageIsHeld(), "recargar avisa mientras espera");
    assert.equal(shown.at(-1)!.action!.label, "Reintentar");
    assert.ok(isOffline());
    // Vuelve la red, pero vuelve a fallar: ya no se reintenta sola otra vez; queda el botón.
    reportReachable();
    await tick();
    assert.deepEqual(sent, ["k1"]);
    assert.equal(shown.at(-1)!.action!.label, "Reintentar");
    reportReachable();
    await tick();
    assert.equal(sent.length, 1);
    fail = false;
    shown.at(-1)!.action!.onClick();
    await tick();
    assert.deepEqual(sent, ["k1", "k1"]);
    assert.deepEqual(inserted, ["a1"]);
    assert.equal(shown.at(-1)!.message, "Archivo adjuntado");
    assert.ok(!pageIsHeld());
  });

  test("con el detalle abierto sube por él; descartada no se sube", async () => {
    const { shown, ui } = setup();
    const sent: string[] = [];
    const close = openUploader("t2", async (x) => (sent.push(`abierto ${x.requestKey}`), { id: "a", name: "n" }));
    const later = async (x: HeldUpload) => (sent.push(`cerrado ${x.requestKey}`), { id: "a", name: "n" });
    holdUpload("t2", held("k2"), ui, later);
    shown.at(-1)!.action!.onClick();
    await tick();
    close();
    holdUpload("t2", held("k3"), ui, later);
    shown.at(-1)!.action!.onClick();
    await tick();
    assert.deepEqual(sent, ["abierto k2", "cerrado k3"]);

    const item = held("k4");
    holdUpload("t2", item, ui, later);
    discardHeldUploads("t2", ui);
    assert.ok(item.signal!.aborted);
    assert.equal(shown.at(-1)!.message, "Lo que faltaba por subir se ha descartado");
    assert.ok(!pageIsHeld());
    reportReachable();
    await tick();
    assert.equal(sent.length, 2);
  });

  test("con varios archivos dice cuáles faltan por subir", () => {
    const { shown, ui } = setup();
    const send = async () => null;
    const file = (name: string) => held(name, { file: new File(["x"], name) });
    holdUpload("t3", file("acta.pdf"), ui, send);
    holdUpload("t3", file("captura.png"), ui, send);
    assert.equal(shown.at(-1)!.message, "Sin conexión: no se han subido «acta.pdf», «captura.png»");
    holdUpload("t3", file("c"), ui, send);
    holdUpload("t3", file("d"), ui, send);
    assert.match(shown.at(-1)!.message, /«c»… \+1$/);
    discardHeldUploads("t3", ui);
  });
});
