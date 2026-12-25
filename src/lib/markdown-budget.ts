import type { ReactElement } from "react";
import ReactMarkdown, { type Options } from "react-markdown";

// react-markdown (micromark) compara cada signo de énfasis y cada corchete con los anteriores de su mismo párrafo: con miles
// seguidos («*a*a*a…», sin nada anidado) tarda el cuadrado, y un texto de 50.000 caracteres dejaba el servidor (o la
// pestaña de quien lo abre) parado diez segundos. Aquí se cuentan mientras los lee, párrafo a párrafo y celda a celda, y si
// son demasiados se deja de leer: quien lo pinta enseña el texto tal cual, como con el demasiado anidado (markdown-depth.ts).
// Con las citas y los puntos de lista de un documento pasa igual: miles de citas sueltas, una detrás de otra, lo paraban.

/** Suma, de todos los párrafos, del cuadrado de sus signos: 2.000 en un párrafo, o 200 en cada uno de cien. También 2.000 citas. */
const MAX_WORK = 4_000_000;
/** Y un tope de tiempo, para lo que no se cuenta (comentarios HTML o títulos de enlace sin cerrar, listas sueltas). */
const MAX_MS = 4000;

const SIGNS = ["*", "_", "~", "[", "]", "!", "<", "`", "&"];
/** Lo que puede empezar una lista: menos peso, porque también cuentan una línea que empieza por una cifra o por negrita. */
const LISTS = ["*", "+", "-", ..."0123456789"];
const LIST_WEIGHT = 0.25;
/** Ya leído: el cuadrado de los hijos de cada bloque (14.000 puntos en una lista, o saltos de línea en un párrafo). */
const MAX_CHILDREN = 200_000_000;

type State = (code: number | null) => State | undefined;
type Node = { children?: Node[] };
class TooMuch extends RangeError {}

/** Cuenta mientras se lee (extensión de micromark que nunca reconoce nada: el resultado es el mismo) y al acabar de leer. */
function budget() {
  const counts = new WeakMap<object, number>();
  const start = performance.now();
  const late = () => performance.now() - start > MAX_MS;
  let work = 0;
  let checks = 0;
  const count = (weight: number) => ({
    name: "pizarroBudget",
    // `this` es el contexto de lo que se lee: uno por párrafo, título o celda, y otro para las citas y listas del documento.
    tokenize(this: object, _effects: unknown, _ok: State, nok: State): State {
      const n = (counts.get(this) ?? 0) + 1;
      counts.set(this, n);
      work += weight * (2 * n - 1); // de (n-1)² a n²
      if (work > MAX_WORK || (++checks % 16 === 0 && late())) throw new TooMuch();
      return nok;
    },
  });
  const byChar = (chars: string[], weight: number) => Object.fromEntries(chars.map((c) => [c.charCodeAt(0), count(weight)]));
  let children = 0;
  const check = (node: Node) => {
    if (!node.children) return;
    children += node.children.length ** 2;
    if (children > MAX_CHILDREN) throw new TooMuch();
    node.children.forEach(check);
  };
  return {
    syntax: { text: byChar(SIGNS, 1), document: { ...byChar(LISTS, LIST_WEIGHT), ...byChar([">"], 1) } },
    tree(root: Node) {
      check(root);
      if (late()) throw new TooMuch();
    },
  };
}

/** Plugin de remark: va el último de `remarkPlugins`, para que su cuenta sea lo primero que se mira en cada signo. */
function remarkBudget(this: unknown) {
  const data = (this as { data(): { micromarkExtensions?: unknown[] } }).data();
  const { syntax, tree } = budget();
  (data.micromarkExtensions ??= []).push(syntax);
  return tree;
}

/** <ReactMarkdown> con ese tope: `null` si no se puede pintar (demasiado cargado, o tan anidado que agota la pila). */
export function renderMarkdown(options: Options): ReactElement | null {
  try {
    return ReactMarkdown({ ...options, remarkPlugins: [...(options.remarkPlugins ?? []), remarkBudget] });
  } catch {
    return null;
  }
}
