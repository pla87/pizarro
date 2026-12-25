// Lo escrito en una página recién cargada antes de que React la hidrate (red lenta: el HTML ya se ve y el JavaScript aún no ha
// llegado). El texto se quedaba en el campo, pero el estado no lo sabía: «Guardar» seguía apagado o guardaba lo de antes, y
// al primer dibujo el campo volvía a lo del servidor. Con Intro, además, el navegador recargaba la página y se perdía todo. Un
// script mínimo en el HTML (con el nonce de la CSP) anota qué campos se han tocado y para esos envíos; al hidratar, AppShell
// se lo cuenta a React como si se acabara de escribir y envía. En las pantallas de entrada lo hace auth/early-form.ts.
// Módulo sin "use client": lo usan el layout (servidor) y AppShell (cliente).

type Field = HTMLInputElement | HTMLTextAreaElement;
/** React apunta aquí el último valor que conoce de cada campo ya hidratado; si coincide con el del campo, no llama a `onChange`. */
type Tracked = Field & { _valueTracker?: { getValue: () => string; setValue: (value: string) => void } };

interface EarlyTyping {
  fields: Set<Field>;
  form: HTMLFormElement | null;
  button: HTMLButtonElement | null;
  off: () => void;
}

/** Los campos de texto (una casilla o un desplegable no se escriben) y los formularios que solo entiende React (sin `action`). */
const FIELDS = "textarea,input:not([type=checkbox]):not([type=radio]):not([type=file])";
export const EARLY_TYPING_SCRIPT = `(function(){var w=window,d=document;if(w.__pzEarlyTyping)return;var i=function(e){if(e.target.matches&&e.target.matches(${JSON.stringify(FIELDS)}))s.fields.add(e.target)};var u=function(e){if(e.target.hasAttribute("action"))return;e.preventDefault();s.form=e.target;s.button=e.submitter};var s={fields:new Set(),form:null,button:null,off:function(){d.removeEventListener("input",i,true);d.removeEventListener("submit",u,true)}};w.__pzEarlyTyping=s;d.addEventListener("input",i,true);d.addEventListener("submit",u,true)})()`;

const RETRY_MS = 100;
/** Una parte de la página puede hidratarse más tarde que el resto (su JavaScript llega después). */
const GIVE_UP_MS = 20_000;

/** Cuenta a React lo que hay en el campo; `false` si aún no está hidratado. */
function handOver(field: Tracked): boolean {
  const type = () => field.dispatchEvent(new Event("input", { bubbles: true }));
  // El primero hace que React hidrate ya esa parte de la página, si puede.
  if (!field._valueTracker) type();
  const tracker = field._valueTracker;
  if (!tracker) return false;
  if (field.value === field.defaultValue) return true;
  tracker.setValue(field.defaultValue);
  type();
  return tracker.getValue() === field.value;
}

/** Al montar la aplicación: entrega lo anotado por el script y retira su escucha. */
export function installEarlyTyping(): void {
  const w = window as unknown as { __pzEarlyTyping?: EarlyTyping };
  const early = w.__pzEarlyTyping;
  if (!early) return;
  early.off();
  delete w.__pzEarlyTyping;
  const { fields, form, button } = early;
  const until = performance.now() + GIVE_UP_MS;
  const run = () => {
    for (const field of fields) if (!field.isConnected || handOver(field)) fields.delete(field);
    if (fields.size) {
      if (performance.now() < until) window.setTimeout(run, RETRY_MS);
      return;
    }
    // Con todo ya en su sitio (React dibuja al terminar el evento), se envía lo que se había pedido, si aún se puede.
    if (form?.isConnected && (!button || (button.form === form && !button.disabled))) form.requestSubmit(button);
  };
  // Fuera del efecto: dentro, React repone antes el valor viejo y el cursor saltaba al final de lo que se está escribiendo.
  window.setTimeout(run, 0);
}
