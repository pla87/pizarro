// Lo escrito (y enviado) en una página recién cargada antes de que React la hidrate: src/components/early-typing.ts.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, test } from "node:test";
import { EARLY_TYPING_SCRIPT, installEarlyTyping } from "../src/components/early-typing";

/** Un campo como los que pinta el servidor: React lo conoce (`hydrate`) después, con el valor que tenga entonces. */
class Field extends EventTarget {
  isConnected = true;
  /** Lo que ha oído el `onChange` de React. */
  heard: string[] = [];
  _valueTracker?: { getValue: () => string; setValue: (v: string) => void };
  constructor(public defaultValue: string, public value = defaultValue, private readonly text = true) {
    super();
  }
  matches() {
    return this.text;
  }
  /** `area`: un campo de varias líneas, donde React repone el texto del servidor al hidratar. */
  hydrate(area = false) {
    if (area) this.value = this.defaultValue;
    let known = this.value;
    this._valueTracker = { getValue: () => known, setValue: (v) => (known = v) };
    this.addEventListener("input", () => {
      if (known === this.value) return;
      known = this.value;
      this.heard.push(this.value);
    });
  }
}

/** El EventTarget de Node no quita una escucha puesta con `true` a secas; el navegador, sí. */
class Doc extends EventTarget {
  override removeEventListener(type: string, f: EventListener, capture?: boolean) {
    super.removeEventListener(type, f, { capture });
  }
}

const g = globalThis as unknown as { window?: unknown; document?: unknown };
const before = { window: g.window, document: g.document };
let doc: EventTarget;
let later: (() => void)[] = [];
/** Lo que haría el navegador: el evento llega a `document` con el campo o el formulario de destino. */
const fire = (type: string, target: unknown, extra: object = {}) => {
  const e = new Event(type, { cancelable: true });
  Object.defineProperties(e, Object.fromEntries(Object.entries({ target, ...extra }).map(([k, value]) => [k, { value }])));
  doc.dispatchEvent(e);
  return e.defaultPrevented;
};
const nextTurn = () => later.splice(0).forEach((f) => f());

beforeEach(() => {
  later = [];
  doc = new Doc();
  g.document = doc;
  g.window = { setTimeout: (f: () => void) => later.push(f) };
  new Function(EARLY_TYPING_SCRIPT)();
});
afterEach(() => {
  g.window = before.window;
  g.document = before.document;
});

test("lo escrito antes de hidratar llega a React; lo que se hidrata más tarde, cuando le toca", () => {
  const [name, late, untouched] = [new Field("Ana", "Ana María"), new Field("", "nota"), new Field("igual")];
  for (const f of [name, late, untouched]) fire("input", f);
  fire("input", new Field("", "casilla", false));
  name.hydrate();
  untouched.hydrate();
  installEarlyTyping();
  assert.deepEqual(name.heard, [], "fuera del efecto: dentro, React movía el cursor");
  nextTurn();
  assert.deepEqual([name.heard, late.heard, untouched.heard], [["Ana María"], [], []]);
  late.hydrate();
  nextTurn();
  assert.deepEqual([name.heard, late.heard], [["Ana María"], ["nota"]], "cada uno, una vez");
  assert.equal(later.length, 0, "y ya no se vuelve a mirar");
});

test("en un campo de varias líneas, lo escrito vuelve aunque React reponga el texto del servidor al hidratar", () => {
  const [now, late] = [new Field("Texto", "Texto retocado"), new Field("Nota", "Nota a me")];
  for (const f of [now, late]) fire("input", f);
  now.hydrate(true);
  installEarlyTyping();
  nextTurn();
  assert.deepEqual([now.value, now.heard], ["Texto retocado", ["Texto retocado"]]);
  // Lo que se sigue escribiendo en uno que aún no se ha hidratado también cuenta.
  late.value = "Nota a medias";
  fire("input", late);
  // El que ya es de React, no: lo que ponga él (vaciarlo al enviar) se queda.
  now.value = "enviado";
  fire("input", now);
  now.value = "";
  late.hydrate(true);
  nextTurn();
  assert.deepEqual([late.value, late.heard, now.value], ["Nota a medias", ["Nota a medias"], ""]);
});

test("lo enviado antes de hidratar no recarga la página: se envía al llegar lo escrito; un formulario con `action` va solo", () => {
  const sent: unknown[] = [];
  const form = (action: boolean) => ({ isConnected: true, hasAttribute: () => action, requestSubmit: (b: unknown) => sent.push(b) });
  assert.equal(fire("submit", form(true), { submitter: null }), false);
  const mine = form(false);
  const button = { form: mine, disabled: true };
  const field = new Field("", "clave");
  fire("input", field);
  assert.equal(fire("submit", mine, { submitter: button }), true);
  installEarlyTyping();
  nextTurn();
  assert.deepEqual(sent, [], "falta lo escrito");
  field.hydrate();
  button.disabled = false;
  nextTurn();
  assert.deepEqual(sent, [button]);
  // Hidratada la página, el script ya no para nada.
  assert.equal(fire("submit", mine, { submitter: button }), false);
});

test("las páginas de dentro llevan el script y AppShell entrega lo anotado", () => {
  const read = (file: string) => readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8");
  assert.match(read("app/(app)/layout.tsx"), /<script nonce=\{nonce\} dangerouslySetInnerHTML=\{\{ __html: EARLY_TYPING_SCRIPT \}\} \/>\s*<AppShell /);
  assert.match(read("components/AppShell.tsx"), /useEffect\(\(\) => installEarlyTyping\(\), \[\]\);/);
});
