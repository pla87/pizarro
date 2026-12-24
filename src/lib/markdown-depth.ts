// Markdown demasiado anidado para pintarlo: las bibliotecas que lo leen (marked, react-markdown) entran un nivel más por cada
// cita, lista o énfasis dentro de otro y, con cientos, agotan la pila o tardan minutos. Nadie escribe así: ese texto se
// enseña tal cual, sin formato, y el resto de la página sale. Una sola pasada, sin leer el Markdown de verdad.

/** Niveles de cita o lista que puede abrir una línea (contando los que vienen de su sangría). */
const MAX_BLOCKS = 60;
/** Negritas, cursivas, tachados o imágenes, una dentro de otra. */
const MAX_INLINE = 60;

const MARKER = /[ \t]*(?:>|(?:[-+*]|\d{1,9}[.)])(?:[ \t]|$)|\[\^[^\]\s]+\]:)/y;

function blockDepth(line: string): number {
  let depth = 0;
  for (MARKER.lastIndex = 0; MARKER.test(line); ) if (++depth > MAX_BLOCKS) return depth;
  if (!depth) return 0;
  return depth + Math.floor((/^[ \t]*/.exec(line)![0].replace(/\t/g, "    ").length) / 2);
}

const isSpace = (c: string | undefined) => c === undefined || /\s/.test(c);

/**
 * Lo más anidado que queda un énfasis o una imagen en ese bloque. Un signo abre si lo sigue texto y cierra si lo precede;
 * un `**` o un `***` cuentan por sus signos. Lo escapado y lo que va entre comillas invertidas no cuenta.
 */
function inlineDepth(block: string): number {
  /** Por cada signo abierto, lo más hondo de lo que ya se ha cerrado dentro. */
  const open: number[] = [0];
  let max = 0;
  const close = () => {
    const inner = open.pop()! + 1;
    open[open.length - 1] = Math.max(open[open.length - 1]!, inner);
    max = Math.max(max, inner);
  };
  for (let i = 0; i < block.length; ) {
    const c = block[i]!;
    if (c === "\\") {
      i += 2;
      continue;
    }
    if (c === "`") {
      const ticks = /^`+/.exec(block.slice(i, i + 200))![0];
      const end = block.indexOf(ticks, i + ticks.length);
      i = end < 0 ? i + ticks.length : end + ticks.length;
      continue;
    }
    if (c === "[") open.push(0);
    else if (c === "]" && open.length > 1) close();
    else if (c === "*" || c === "_" || c === "~") {
      let n = 1;
      while (block[i + n] === c) n++;
      const before = block[i - 1];
      const after = block[i + n];
      let left = n;
      if (!isSpace(before)) for (; left > 0 && open.length > 1; left--) close();
      if (!isSpace(after)) for (; left > 0; left--) open.push(0);
      i += n;
      if (max > MAX_INLINE) return max;
      continue;
    }
    i++;
    if (max > MAX_INLINE) return max;
  }
  return max;
}

/** ¿Está tan anidado que hay que enseñarlo sin formato? */
export function tooDeepMarkdown(markdown: string): boolean {
  const lines = markdown.split(/\r\n|\r|\n/);
  if (lines.some((l) => blockDepth(l) > MAX_BLOCKS)) return true;
  // Un énfasis no pasa de un párrafo a otro. Con pocos signos no hace falta mirar.
  return markdown.split(/(?:\r\n|\r|\n)[ \t]*(?:\r\n|\r|\n)/).some((b) => (b.match(/[*_~[]/g)?.length ?? 0) > MAX_INLINE && inlineDepth(b) > MAX_INLINE);
}
