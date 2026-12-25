import type { JSONContent } from "@tiptap/core";

// Negrita, cursiva y tachado que no se leerían al volver del Markdown. Markdown solo cierra «**» si detrás de un signo de
// puntuación no viene una letra: «**Nota:**texto» (negrita en «Nota:» y el texto pegado) se veía con los asteriscos. Al
// guardar, el signo del borde queda fuera de la marca («**Nota**:texto»), que se lee igual y siempre vale.

const MARKS = ["bold", "italic", "strike"];
/** Un signo de puntuación, como los cuenta el lector de la descripción: un emoji (dos unidades) no lo es. */
const isSign = (ch: string): boolean => ch.length === 1 && /[\p{P}\p{S}]/u.test(ch);

const has = (n: JSONContent | undefined, mark: string): boolean => n?.type === "text" && !!n.marks?.some((m) => m.type === mark);
const without = (n: JSONContent, mark: string): JSONContent => ({ ...n, marks: n.marks!.filter((m) => m.type !== mark) });
/** Una letra o una cifra (ni espacio ni signo): pegada a una marca, solo admite otra letra al otro lado. */
const isWord = (ch: string | undefined): boolean => !!ch && !/\s/.test(ch) && !isSign(ch);

/** Otra marca que empieza justo ahí y que en Markdown se abre con un signo: `código`, [enlace], ++subrayado++ o ~~tachado~~. */
const opensWithSign = (node: JSONContent, prev: JSONContent, mark: string): boolean =>
  node.marks!.some((m) => m.type !== mark && !has(prev, m.type) && (["code", "link", "underline"].includes(m.type) || (m.type === "strike") !== (mark === "strike")));

/** Saca de la marca el signo (o lo que se abre con uno) de un borde pegado a una letra. */
function trimEdge(nodes: JSONContent[], mark: string, side: "start" | "end"): JSONContent[] {
  const list = side === "start" ? nodes : [...nodes].reverse();
  const out: JSONContent[] = [];
  list.forEach((given, i) => {
    let node = given;
    const prev = list[i - 1];
    const first = has(node, mark) && !has(prev, mark);
    // El espacio del borde, fuera: «** x**» no es negrita.
    const space = first && !has(node, "code") ? (side === "start" ? /^\s+/ : /\s+$/).exec(node.text!)?.[0] : undefined;
    if (space) {
      out.push({ ...without(node, mark), text: space });
      if (space === node.text) return;
      node = { ...node, text: side === "start" ? node.text!.slice(space.length) : node.text!.slice(0, -space.length) };
    }
    const chars = [...(node.text ?? "")];
    const glued = first && !space && prev?.type === "text" && isWord([...prev.text!].at(side === "start" ? -1 : 0));
    if (glued && opensWithSign(node, prev!, mark)) out.push(without(node, mark));
    else if (glued && isSign(chars.at(side === "start" ? 0 : -1)!)) {
      const [sign, rest] = side === "start" ? [chars[0], chars.slice(1)] : [chars.at(-1), chars.slice(0, -1)];
      out.push({ ...without(node, mark), text: sign });
      if (rest.length) out.push({ ...node, text: rest.join("") });
    } else out.push(node);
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

/**
 * Las marcas de cada trozo, de la de fuera a la de dentro: TipTap las cierra al revés de como vienen, y vienen en un orden
 * fijo. «Nota **importante `x`**» subrayada entera cerraba el subrayado antes que la negrita. Los trozos iguales, juntos.
 */
function nested(nodes: JSONContent[]): JSONContent[] {
  const out: JSONContent[] = [];
  let open: string[] = [];
  nodes.forEach((n, i) => {
    if (n.type !== "text") {
      open = [];
      out.push(n);
      return;
    }
    const types = (n.marks ?? []).map((m) => m.type);
    open = open.filter((t) => types.includes(t));
    const next = nodes[i + 1]?.type === "text" ? (nodes[i + 1]!.marks ?? []).map((m) => m.type) : [];
    const order = (t: string) => (next.includes(t) ? 0 : 10) + OUTER_FIRST.indexOf(t);
    open.push(...types.filter((t) => !open.includes(t)).sort((a, b) => order(a) - order(b)));
    const marks = open.map((t) => n.marks!.find((m) => m.type === t)!);
    const prev = out.at(-1);
    if (prev?.type === "text" && same(prev.marks, marks)) prev.text += n.text!;
    else out.push({ ...n, marks });
  });
  return out;
}

/** El contenido de un párrafo o un título, con las marcas donde el Markdown las va a leer. */
export function readableMarks(content: JSONContent[]): JSONContent[] {
  if (!content.some((n) => n.marks?.length)) return content;
  let nodes = wholeLinks(wholeCode(content));
  for (const mark of MARKS) for (const side of ["start", "end"] as const) nodes = trimEdge(nodes, mark, side);
  return nested(nodes);
}
