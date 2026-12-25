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

/** Líneas con texto, fuera de los bloques de código, que se leen con formato: 50.000 puntos en una lista paraban la pestaña cinco segundos. */
const MAX_LINES = 10_000;

function tooManyLines(lines: string[]): boolean {
  if (lines.length <= MAX_LINES) return false;
  let count = 0;
  let fence = "";
  for (const line of lines) {
    const mark = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1];
    if (mark) fence = !fence ? mark : mark[0] === fence[0] && mark.length >= fence.length ? "" : fence;
    else if (fence) continue;
    if (line.trim() && ++count > MAX_LINES) return true;
  }
  return false;
}

/**
 * Celdas vacías con las que se completan las filas cortas de las tablas: quien lee el Markdown da a cada fila tantas celdas
 * como columnas tiene la cabecera, aunque estén vacías. Una tabla de verdad casi no tiene.
 */
const MAX_FILL_CELLS = 20_000;

function tooManyFillCells(lines: string[]): boolean {
  const pipes = (line: string) => line.split("|").length;
  let columns = 0;
  let fill = 0;
  for (const line of lines) {
    // La tabla llega, como mucho, hasta la siguiente línea en blanco (una con solo un tabulador es otra fila para marked).
    if (/^ *$/.test(line)) {
      columns = 0;
      continue;
    }
    const cells = pipes(line);
    // La fila de guiones dice las columnas. Otra parecida después («-|») es una fila más: también se completa.
    if (cells > columns && line.includes("-") && !/[^\s>|:-]/.test(line)) columns = cells;
    if (columns > 2 && (fill += Math.max(0, columns - cells)) > MAX_FILL_CELLS) return true;
  }
  return false;
}

/** Lo que ocuparían las direcciones de los enlaces por referencia («[a]»), que salen enteras cada vez que se usan. */
const MAX_REFERENCE_CHARS = 2_000_000;

function tooManyReferences(markdown: string): boolean {
  let longest = 0;
  // La dirección va detrás de «]:», en la misma línea o en la siguiente; entre «<» y «>» puede llevar espacios.
  for (const m of markdown.matchAll(/\]:\s*(<[^\n]*|\S+)/g)) longest = Math.max(longest, m[1]!.length);
  return longest > 0 && longest * (markdown.split("[").length - 1) > MAX_REFERENCE_CHARS;
}

/** ¿Está tan anidado, o tiene tantas líneas, celdas de relleno o enlaces repetidos, que hay que enseñarlo sin formato? */
export function tooDeepMarkdown(markdown: string): boolean {
  const lines = markdown.split(/\r\n|\r|\n/);
  if (tooManyLines(lines) || tooManyFillCells(lines) || tooManyReferences(markdown) || lines.some((l) => blockDepth(l) > MAX_BLOCKS)) return true;
  // Un énfasis no pasa de un párrafo a otro. Con pocos signos no hace falta mirar.
  return markdown.split(/(?:\r\n|\r|\n)[ \t]*(?:\r\n|\r|\n)/).some((b) => (b.match(/[*_~[]/g)?.length ?? 0) > MAX_INLINE && inlineDepth(b) > MAX_INLINE);
}

/** Signos de énfasis y corchetes de un mismo bloque (hasta una línea en blanco o el siguiente punto de una lista): los que lee marked en una décima de segundo. */
const MAX_SIGNS = 8_000;

/**
 * Lo mismo para lo que lee marked (la página de «Compartir fuera», el portapapeles, los PDF y el editor con barra), que
 * compara cada signo de énfasis con los demás de su bloque: con 130.000 seguidos («_a__a_…») el editor tardaba medio minuto
 * en abrirse. react-markdown lleva su propia cuenta, más fina (markdown-budget.ts).
 */
export function tooHeavyMarkdown(markdown: string): boolean {
  return tooDeepMarkdown(markdown) || markdown.split(/(?:\r\n|\r|\n)(?:[ \t]*(?:\r\n|\r|\n)|(?= {0,3}[-+*][ \t]+\S))/).some((b) => b.length > MAX_SIGNS && (b.match(/[*_~[\]`<]/g)?.length ?? 0) > MAX_SIGNS);
}
