import type { JSONContent } from "@tiptap/core";

// Negrita, cursiva y tachado que no se leerían al volver del Markdown. Markdown solo cierra «**» si detrás de un signo de
// puntuación no viene una letra: «**Nota:**texto» (negrita en «Nota:» y el texto pegado) se veía con los asteriscos. Al
// guardar, el signo del borde queda fuera de la marca («**Nota**:texto»), que se lee igual y siempre vale.

const MARKS = ["bold", "italic", "strike"];
/** Un emoji entero, con su tono de piel o sus partes unidas («👩🏽‍💻»). */
const EMOJI = "\\p{Regional_Indicator}{2}|\\p{Extended_Pictographic}[\\ufe0f\\p{Emoji_Modifier}]*(?:\\u200d\\p{Extended_Pictographic}[\\ufe0f\\p{Emoji_Modifier}]*)*";
/** Lo que no puede quedar en el borde de una marca pegada a una letra: un signo o un emoji (para unos lectores es un signo). */
const SIGN_AT = { start: new RegExp(`^(?:${EMOJI}|[\\p{P}\\p{S}])`, "u"), end: new RegExp(`(?:${EMOJI}|[\\p{P}\\p{S}])$`, "u") };
/** Un signo de puntuación para todos los lectores: un emoji (dos unidades) no lo es para el de la descripción. */
const isSign = (ch: string): boolean => ch.length === 1 && /[\p{P}\p{S}]/u.test(ch);

const has = (n: JSONContent | undefined, mark: string): boolean => n?.type === "text" && !!n.marks?.some((m) => m.type === mark);
const without = (n: JSONContent, mark: string): JSONContent => ({ ...n, marks: n.marks!.filter((m) => m.type !== mark) });
/** Una letra o una cifra (ni espacio ni signo): pegada a una marca, solo admite otra letra al otro lado. */
const isWord = (ch: string | undefined): boolean => !!ch && !/\s/.test(ch) && !isSign(ch);

/** Otra marca que empieza justo ahí y que en Markdown se abre con un signo: `código`, [enlace], ++subrayado++ o ~~tachado~~. */
const opensWithSign = (node: JSONContent, prev: JSONContent, mark: string): boolean =>
  node.marks!.some((m) => m.type !== mark && !has(prev, m.type) && (["code", "link", "underline"].includes(m.type) || (m.type === "strike") !== (mark === "strike")));

/** Saca de la marca los espacios del borde y el signo (o lo que se abre con uno) pegado a una letra. */
function trimEdge(nodes: JSONContent[], mark: string, side: "start" | "end"): JSONContent[] {
  const list = side === "start" ? nodes : [...nodes].reverse();
  const out: JSONContent[] = [];
  list.forEach((node) => {
    const prev = out.at(-1);
    if (!has(node, mark) || has(prev, mark)) return out.push(node);
    /** Lo que hay al otro lado de la marca: una letra, un signo o un espacio. */
    let beside = prev?.type === "text" ? [...prev.text!].at(side === "start" ? -1 : 0) : undefined;
    let text = node.text!;
    if (isWord(beside) && !/^\s/.test(side === "start" ? text : [...text].reverse().join("")) && opensWithSign(node, prev!, mark)) return out.push(without(node, mark));
    while (text) {
      // El espacio del borde, fuera: «** x**» no es negrita.
      const space = has(node, "code") ? undefined : (side === "start" ? /^\s+/ : /\s+$/).exec(text)?.[0];
      const edge = space ?? (isWord(beside) && !has(node, "code") ? SIGN_AT[side].exec(text)?.[0] : undefined);
      if (!edge) break;
      out.push({ ...without(node, mark), text: edge });
      text = side === "start" ? text.slice(edge.length) : text.slice(0, -edge.length);
      beside = [...edge].at(side === "start" ? -1 : 0);
    }
    if (text) out.push({ ...node, text });
  });
  return side === "start" ? out : out.reverse();
}

/** Un código con solo un trozo en negrita o subrayado se guardaba con las marcas dentro («`d**d**`»), donde se ven tal cual. */
function wholeCode(nodes: JSONContent[]): JSONContent[] {
  const out = [...nodes];
  for (let i = 0; i < out.length; i++) {
    let end = i;
    while (has(out[end], "code")) end++;
    if (end - i > 1) {
      const run = out.slice(i, end);
      const shared = (type: string) => run.every((n) => has(n, type));
      out.splice(i, run.length, ...run.map((n) => ({ ...n, marks: n.marks!.filter((m) => shared(m.type)) })));
    }
    i = Math.max(i, end - 1);
  }
  return out;
}

const linkOf = (n: JSONContent | undefined): string | null => {
  const link = n?.type === "text" ? n.marks?.find((m) => m.type === "link") : undefined;
  return link ? JSON.stringify(link.attrs ?? {}) : null;
};

/**
 * Un enlace al principio de una negrita que sigue detrás de él, y con más formato dentro («**[`npm` docs](…): texto**»):
 * TipTap abría la negrita dentro del enlace y la cerraba fuera, y se rompían los dos. Se queda con el formato que lleva
 * entero. El subrayado de un enlace sobra (ya se ve así) y el de un salto de línea no se ve: también los cruzaban.
 */
function wholeLinks(nodes: JSONContent[]): JSONContent[] {
  const out = nodes.map((n) => (n.type !== "text" ? (n.marks ? { ...n, marks: [] } : n) : linkOf(n) ? without(n, "underline") : n));
  for (let i = 0; i < out.length; i++) {
    const link = linkOf(out[i]);
    if (!link) continue;
    let end = i;
    while (linkOf(out[end]) === link) end++;
    const run = out.slice(i, end);
    if (run.length > 1 && MARKS.some((m) => has(out[end], m) && !has(out[i - 1], m) && run.some((n) => has(n, m)))) {
      out.splice(i, run.length, ...run.map((n) => ({ ...n, marks: n.marks!.filter((m) => m.type === "link" || run.every((x) => has(x, m.type))) })));
    }
    i = end - 1;
  }
  return out;
}

const same = (a: JSONContent["marks"], b: JSONContent["marks"]) => JSON.stringify(a ?? []) === JSON.stringify(b ?? []);

/** Cómo las abre TipTap cuando varias empiezan a la vez, de fuera adentro (el orden de sus extensiones). */
const OUTER_FIRST = ["link", "bold", "italic", "strike", "underline", "code"];

/** Los trozos seguidos con las mismas marcas, juntos. */
function joined(nodes: JSONContent[]): JSONContent[] {
  const out: JSONContent[] = [];
  for (const n of nodes) {
    const prev = out.at(-1);
    if (n.type === "text" && prev?.type === "text" && same(prev.marks, n.marks)) out[out.length - 1] = { ...prev, text: prev.text! + n.text! };
    else out.push(n);
  }
  return out;
}

/** Las marcas de cada trozo, de la de fuera a la de dentro, y desde qué trozo viene cada una. */
function layers(nodes: JSONContent[]): { type: string; since: number }[][] {
  let open: { type: string; since: number }[] = [];
  return nodes.map((n, i) => {
    const types = n.type === "text" ? (n.marks ?? []).map((m) => m.type) : [];
    const next = nodes[i + 1]?.type === "text" ? (nodes[i + 1]!.marks ?? []).map((m) => m.type) : [];
    const order = (t: string) => (next.includes(t) ? 0 : 10) + OUTER_FIRST.indexOf(t);
    open = open.filter((o) => types.includes(o.type));
    const added = types.filter((t) => !open.some((o) => o.type === t)).sort((a, b) => order(a) - order(b));
    return (open = [...open, ...added.map((type) => ({ type, since: i }))]);
  });
}

/**
 * Dos marcas que se cruzan a lo largo de varios trozos («cursiva [las dos] tachado», con una negrita en medio) se guardaban
 * con los signos a la vista: la segunda empieza donde acaba la primera. Si solo comparten un trozo, TipTap se apaña con
 * etiquetas HTML; quien escribe solo Markdown (`always`) tampoco puede con eso.
 */
function uncross(nodes: JSONContent[], always: boolean): JSONContent[] {
  let out = joined(nodes);
  for (let fixed = 1; fixed > 0; out = joined(out)) {
    fixed = 0;
    const levels = layers(out);
    for (let i = 1; i < out.length; i++) {
      const goesOn = (type: string) => levels[i]!.some((o) => o.type === type);
      const ends = levels[i - 1]!.findIndex((o) => !goesOn(o.type));
      const crossed = ends < 0 ? undefined : levels[i - 1]!.slice(ends + 1).find((o) => goesOn(o.type) && (always || o.since < i - 1));
      // Lo que quede más allá de un cruce ya resuelto se mira en la vuelta siguiente, con las marcas que hayan quedado.
      if (!crossed || crossed.since < fixed - 1) continue;
      for (let k = crossed.since; k < i; k++) out[k] = without(out[k]!, crossed.type);
      fixed = i + 1;
    }
  }
  return out;
}

/**
 * TipTap cierra las marcas al revés de como vienen, y vienen en un orden fijo: «Nota **importante `x`**» subrayada entera
 * cerraba el subrayado antes que la negrita. Aquí van en el orden en que se abren.
 */
function nested(nodes: JSONContent[]): JSONContent[] {
  const levels = layers(nodes);
  return nodes.map((n, i) => (n.type === "text" ? { ...n, marks: levels[i]!.map((o) => n.marks!.find((m) => m.type === o.type)!) } : n));
}

/** El contenido de un párrafo o un título, con las marcas donde el Markdown las va a leer. `plain`: se escribirá sin etiquetas HTML. */
export function readableMarks(content: JSONContent[], plain = false): JSONContent[] {
  if (!content.some((n) => n.marks?.length)) return content;
  let nodes = uncross(wholeLinks(wholeCode(content)), plain);
  for (const mark of MARKS) for (const side of ["start", "end"] as const) nodes = trimEdge(nodes, mark, side);
  return nested(uncross(nodes, plain));
}
