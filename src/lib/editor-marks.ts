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

/** El contenido de un párrafo o un título, con las marcas donde el Markdown las va a leer. */
export function readableMarks(content: JSONContent[]): JSONContent[] {
  if (!content.some((n) => n.marks?.length)) return content;
  let nodes = wholeCode(content);
  for (const mark of MARKS) for (const side of ["start", "end"] as const) nodes = trimEdge(nodes, mark, side);
  return nodes;
}
