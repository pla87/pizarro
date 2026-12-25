// Subrayado en Markdown: ++texto++. Se transforma en un enlace interno [texto](#u) que el renderizador (Markdown.tsx) pinta
// como <u>. Código y bloques de código no se tocan.
//
// También vale <u>texto</u>, que es como lo escribe el editor con barra (TipTap) y como quedó guardado desde la v1.83.1.
// Al guardar se pasa a ++texto++ (tidyUnderline) y solo se deja <u> donde ++ no serviría: dentro de una palabra
// («sub<u>raya</u>do») o pegado a un «+».

export const UNDERLINE_HREF = "#u";

// Bloques de código (``` o ~~~) y código en línea: se saltan tal cual.
// La valla puede ir dentro de una lista o de una cita. Un acento escapado («\`») no abre código, y el código en línea no salta de un párrafo a otro.
const CODE_RE = /\\[\\`]|((?:^|\n)(?:[ \t>]|[-*+][ \t]|\d{1,9}[.)][ \t])*(```|~~~)[\s\S]*?(?:\n[ \t>]*\2|$)|(`+)(?:[^`\n]|\n(?!\s*\n))+?\3)/g;
// ++x++ sin espacios en los bordes y sin letras/+ pegados por fuera (así «c++» o «a++b++c» no cuentan).
const PLUS_RE = /(?<![\w+])\+\+(?=[^\s+])([^\n]*?[^\s+])\+\+(?![\w+])/g;
/** Enlaces, imágenes, menciones y direcciones sueltas: un enlace no cabe dentro de otro. */
const LINK_RE = /[!@]?\[(?:\\[^\n]|[^[\]\\\n])*\]\((?:<[^<>\n]*>|(?:\\[^\n]|[^()\\\s]|\([^()\s]*\))*)(?:\s+"[^"\n]*")?\)|https?:\/\/[^\s<>[\]]+/g;

interface Span {
  start: number;
  end: number;
  /** Lo de dentro de las marcas. */
  from: number;
  to: number;
}

/** Con una «\\» delante que lo escapa («\\<u>», pero no «\\\\<u>»). */
const escapedAt = (text: string, at: number): boolean => {
  let n = 0;
  while (text[at - 1 - n] === "\\") n++;
  return n % 2 === 1;
};

/** El texto con el código tapado (misma longitud): lo que hay en un `código` no abre ni cierra nada. */
const hideCode = (text: string): string =>
  text.replace(CODE_RE, (m, code?: string, fence?: string) => (code ? (fence || m.includes("\n") ? "\n" : "\uFFFC").repeat(m.length) : m));

/** Lo subrayado, en orden y sin solaparse: <u>…</u> en la misma línea y ++…++. */
function spansOf(shadow: string, tagsOnly = false): Span[] {
  const out: Span[] = [];
  let open: number | null = null;
  for (const m of shadow.matchAll(/\n|<(\/?)u>/gi)) {
    if (m[0] === "\n") open = null;
    else if (!m[1]) {
      if (open === null && !escapedAt(shadow, m.index)) open = m.index;
    } else if (open !== null) {
      if (m.index > open + 3) out.push({ start: open, end: m.index + 4, from: open + 3, to: m.index });
      open = null;
    }
  }
  if (tagsOnly || !shadow.includes("++")) return out;
  const tags = out.length;
  for (const m of shadow.matchAll(PLUS_RE)) {
    const end = m.index + m[0].length;
    if (!out.slice(0, tags).some((s) => m.index < s.end && end > s.start)) out.push({ start: m.index, end, from: m.index + 2, to: end - 2 });
  }
  return out.length > tags && tags ? out.sort((a, b) => a.start - b.start) : out;
}

/**
 * Cambia cada tramo subrayado por lo que diga `wrap` (con el carácter de antes y el de después). Un enlace o una mención
 * dentro del tramo queda como está y se subraya lo de los lados; si una negrita o una cursiva los abarca, el texto queda
 * sin subrayar (partirla la rompería). Dentro del texto de un enlace, sobra: ya se ve subrayado.
 */
function mapUnderline(text: string, wrap: (piece: string, before: string, after: string, line: () => string) => string, tagsOnly = false): string {
  if ((tagsOnly || !text.includes("++")) && !/<u>/i.test(text)) return text;
  const shadow = hideCode(text);
  const spans = spansOf(shadow, tagsOnly);
  if (!spans.length) return text;
  const links = [...shadow.matchAll(LINK_RE)].map((m) => ({ start: m.index, end: m.index + m[0].length }));
  let out = "";
  let last = 0;
  let l = 0;
  for (const s of spans) {
    out += text.slice(last, s.start);
    last = s.end;
    while (l < links.length && links[l]!.end <= s.start) l++;
    const inner = text.slice(s.from, s.to);
    if (l < links.length && links[l]!.start < s.start) {
      out += inner;
      continue;
    }
    const inside: { start: number; end: number }[] = [];
    for (let i = l; i < links.length && links[i]!.start < s.to; i++) if (links[i]!.end <= s.to) inside.push(links[i]!);
    const pieces: { text: string; start: number; end: number; link: boolean }[] = [];
    let at = s.from;
    for (const k of [...inside, { start: s.to, end: s.to }]) {
      if (k.start > at) pieces.push({ text: text.slice(at, k.start), start: at, end: k.start, link: false });
      if (k.end > k.start) pieces.push({ text: text.slice(k.start, k.end), start: k.start, end: k.end, link: true });
      at = k.end;
    }
    if (inside.length && pieces.some((p) => !p.link && /[*_~]/.test(shadow.slice(p.start, p.end)))) {
      out += inner;
      continue;
    }
    const line = () => shadow.slice(shadow.lastIndexOf("\n", s.start) + 1, (shadow.indexOf("\n", s.end) + 1 || shadow.length + 1) - 1);
    for (const p of pieces) {
      const body = p.text.trim();
      if (p.link || !body) {
        out += p.text;
        continue;
      }
      const lead = p.text.length - p.text.trimStart().length;
      const tail = p.text.slice(lead + body.length);
      out += p.text.slice(0, lead);
      const after = tail || (p.end < s.to ? text[p.end]! : (text[s.end] ?? ""));
      const wrapped = wrap(body, out.at(-1) ?? "", after, line);
      // «¡Ojo!++esto++»: el «!» pegado haría una imagen.
      if (wrapped.startsWith("[") && out.endsWith("!") && !escapedAt(out, out.length - 1)) out = `${out.slice(0, -1)}\\!`;
      out += wrapped + tail;
    }
  }
  return out + text.slice(last);
}

/**
 * Donde una negrita y una cursiva se cruzan, el editor con barra (TipTap) reabre la segunda como <em>x</em> o
 * <strong>x</strong>, y así se veía en la tarea guardada. Pasan a _x_ y __x__; pegadas a una letra no valdrían, y se quedan
 * sin formato.
 */
export function emphasisTags(text: string): string {
  if (!/<(?:em|strong)>/i.test(text)) return text;
  const shadow = hideCode(text);
  const cuts: { start: number; end: number; put: string }[] = [];
  let open: { at: number; tag: string }[] = [];
  for (const m of shadow.matchAll(/\n|<(\/?)(em|strong)>/gi)) {
    const tag = m[2]?.toLowerCase();
    if (!tag) open = [];
    else if (!m[1]) {
      if (!escapedAt(shadow, m.index)) open.push({ at: m.index, tag });
    } else if (open.at(-1)?.tag === tag) {
      const { at } = open.pop()!;
      const end = m.index + m[0].length;
      const inner = shadow.slice(at + tag.length + 2, m.index);
      const free = !/[\p{L}\p{N}_]/u.test((shadow[at - 1] ?? "") + (shadow[end] ?? "")) && inner.trim() === inner && inner !== "";
      const put = free ? (tag === "em" ? "_" : "__") : "";
      cuts.push({ start: at, end: at + tag.length + 2, put }, { start: m.index, end, put });
    }
  }
  let out = "";
  let last = 0;
  for (const c of cuts.sort((a, b) => a.start - b.start)) {
    out += text.slice(last, c.start) + c.put;
    last = c.end;
  }
  return out + text.slice(last);
}

export function underlineToLink(source: string): string {
  const text = emphasisTags(source);
  // Un corchete suelto de dentro, escapado: si no, cerraría el enlace antes de tiempo.
  return mapUnderline(text, (piece) => `[${piece.replace(/\\[^\n]|`+[^`\n]*`+|[[\]]/g, (m) => (m === "[" || m === "]" ? `\\${m}` : m))}](${UNDERLINE_HREF})`);
}

/** El <u>…</u> del editor con barra (y su <em> o <strong>), como ++…++ siempre que vaya a leerse igual. */
export function tidyUnderline(source: string): string {
  const text = emphasisTags(source);
  return mapUnderline(text, (piece, before, after, line) =>
    /^\+|\+$/.test(piece) || /[\w+]/.test(before) || /^[\w+]/.test(after) || line().includes("++") ? `<u>${piece}</u>` : `++${piece}++`, true);
}

/** La última línea leída y sus tramos: el lector pregunta por cada marca de la misma línea, que va menguando. */
let lastLine: { read: readonly unknown[] | null; text: string; spans: Map<number, Span> } = { read: null, text: "", spans: new Map() };

/**
 * El tramo subrayado con el que empieza `src`, si lo hay (para el editor con barra). `read`, lo leído antes en el mismo texto
 * (los tokens de marked): dice qué carácter hay delante.
 */
export function underlineAt(src: string, read: readonly { raw?: string }[]): { raw: string; text: string } | null {
  if (!/^(?:\+\+|<u>)/i.test(src)) return null;
  const before = read.at(-1)?.raw?.slice(-1) ?? "";
  const end = src.indexOf("\n");
  const line = end < 0 ? src : src.slice(0, end);
  if (lastLine.read !== read || !lastLine.text.endsWith(before + line)) {
    const text = before + line;
    lastLine = { read, text, spans: new Map(spansOf(hideCode(text)).map((s) => [s.start, s])) };
  }
  const at = lastLine.text.length - line.length;
  const hit = lastLine.spans.get(at);
  return hit ? { raw: line.slice(0, hit.end - at), text: line.slice(hit.from - at, hit.to - at) } : null;
}
