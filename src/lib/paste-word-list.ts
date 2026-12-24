// Listas pegadas de Word u Outlook. No las copian como <ul>/<ol>: cada elemento es un párrafo suelto («MsoListParagraph»,
// «mso-list:l0 level2 lfo1») con la viñeta o el número escritos como texto. Aquí pasan a listas de verdad, con sus niveles.
// Sin DOM, para poder probarlo (el lector de etiquetas es el de paste-table.ts).
import { MAX_TABLE_HTML, tokenize, type Token } from "./paste-table";

interface Item {
  level: number;
  /** Número con el que va (solo en las numeradas; con letras o romanos, 1). */
  start: number | null;
  /** La viñeta o el número, tal como están escritos. */
  marker: string;
  html: string;
}

const MAX_LEVEL = 9;
const HAS_LIST = /mso-list\s*:|MsoListParagraph/i;
/** «1.», «2)», «1.3.», «a)», «iv.»: numerada. «o» y «§» sin punto son viñetas de Word. */
const NUMBERED = /^\(?(?:(?:\d{1,4}\.)*(\d{1,4})|[a-z]|[ivxlcdm]{1,7})(?:[.)]|(?<=\.\d{1,4}))$/i;
/**
 * Viñeta o número al principio del texto, cuando quien copia ha quitado la marca de Word («mso-list:Ignore»). La «o» y los
 * números, solo con varios espacios detrás (los pone Word): «A. García dijo…» es texto.
 */
const LEADING = /^\s*([·•▪◦‣§\uf0a7\uf0b7]|(?:o|\(?(?:\d{1,4}|[a-z]|[ivxlcdm]{1,7})[.)])(?=[\s\u00a0]{2}))[\s\u00a0]+/i;

/** Nivel por la sangría (Word pone media pulgada por nivel), si no lo dice «mso-list». */
function levelByIndent(style: string): number {
  const m = /margin-left\s*:\s*(\d+(?:\.\d+)?)\s*(pt|in|cm|mm|px)/.exec(style);
  const pt = m ? Number(m[1]) * { pt: 1, in: 72, cm: 28.35, mm: 2.835, px: 0.75 }[m[2] as "pt" | "in" | "cm" | "mm" | "px"] : 0;
  return Math.max(1, Math.min(MAX_LEVEL, Math.round(pt / 36)));
}

/** El elemento de lista del párrafo `tokens[at]…tokens[end]`, o null si no lo es (párrafo normal o sin viñeta). */
function readItem(html: string, tokens: readonly Token[], at: number, end: number): Item | null {
  const open = tokens[at] as Extract<Token, { kind: "open" }>;
  const style = (open.attrs.style ?? "").toLowerCase();
  const said = /mso-list\s*:\s*l\d+\s+level(\d+)/.exec(style);
  if (!said && !/\bMsoListParagraph/i.test(open.attrs.class ?? "")) return null;
  const level = said ? Math.max(1, Math.min(MAX_LEVEL, Number(said[1]))) : levelByIndent(style);
  const from = open.end, to = tokens[end]!.start;
  const item = (marker: string, rest: string): Item => {
    const n = NUMBERED.exec(marker);
    return { level, marker, start: n ? Number(n[1] ?? 1) : null, html: rest };
  };
  // Lo normal: la viñeta va en un <span style="mso-list:Ignore">, que se quita entero.
  for (let i = at + 1; i < end; i++) {
    const tok = tokens[i]!;
    if (tok.kind !== "open" || !/mso-list\s*:\s*ignore/i.test(tok.attrs.style ?? "")) continue;
    let depth = 1, j = i + 1, marker = "";
    for (; j < end && depth > 0; j++) {
      const x = tokens[j]!;
      if (x.kind === "text") marker += x.text;
      else if (x.name === tok.name) depth += x.kind === "close" ? -1 : x.selfClosing ? 0 : 1;
    }
    if (depth > 0) return null;
    return item(marker.replace(/[\s\u00a0]+/g, ""), html.slice(from, tok.start) + html.slice(tokens[j - 1]!.end, to));
  }
  // Sin esa marca (Outlook en la web la quita): la viñeta es lo primero del texto.
  const texts = tokens.slice(at + 1, end).filter((x) => x.kind === "text");
  const lead = LEADING.exec(texts.map((x) => (x.kind === "text" ? x.text : "")).join("").slice(0, 200));
  if (!lead) return null;
  let left = lead[0].length;
  let out = "", pos = from;
  for (const x of texts) {
    if (x.kind !== "text" || left <= 0) break;
    out += html.slice(pos, x.start) + escapeText(x.text.slice(left));
    left -= x.text.length;
    pos = x.end;
  }
  return item(lead[1]!, out + html.slice(pos, to));
}

const escapeText = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\u00a0/g, "&nbsp;");

/** Elementos seguidos → <ul>/<ol> anidadas por nivel. */
function render(items: readonly Item[]): string {
  let out = "";
  const open: { level: number; tag: "ul" | "ol" }[] = [];
  const close = () => { out += `</li></${open.pop()!.tag}>`; };
  for (const it of items) {
    const tag = it.start === null ? "ul" : "ol";
    while (open.length && open.at(-1)!.level > it.level) close();
    if (open.length && open.at(-1)!.level === it.level && open.at(-1)!.tag !== tag) close();
    if (open.length && open.at(-1)!.level === it.level) out += "</li><li>";
    else {
      open.push({ level: it.level, tag });
      out += `<${tag}${it.start !== null && it.start !== 1 ? ` start="${it.start}"` : ""}><li>`;
    }
    out += `<p>${it.html}</p>`;
  }
  while (open.length) close();
  return out;
}

/** Los grupos de elementos seguidos (solo con espacios entre ellos) y dónde están en el HTML. */
function listRuns(html: string): { start: number; end: number; items: Item[] }[] {
  if (html.length > MAX_TABLE_HTML || !HAS_LIST.test(html)) return [];
  const tokens = tokenize(html);
  const runs: { start: number; end: number; items: Item[] }[] = [];
  let run: (typeof runs)[number] | null = null;
  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i]!;
    if (tok.kind === "text" && !/[^\s]/.test(tok.text.replace(/\u00a0/g, "x"))) continue;
    if (tok.kind === "open" && tok.name === "p" && !tok.selfClosing) {
      let end = i + 1;
      while (end < tokens.length && !(tokens[end]!.kind !== "text" && (tokens[end] as { name: string }).name === "p")) end++;
      const item = tokens[end]?.kind === "close" ? readItem(html, tokens, i, end) : null;
      if (item) {
        if (!run) runs.push((run = { start: tok.start, end: 0, items: [] }));
        run.items.push(item);
        run.end = tokens[end]!.end;
        i = end;
        continue;
      }
    }
    run = null;
  }
  return runs;
}

/** HTML pegado con las listas de Word como <ul>/<ol>; el resto, intacto. */
export function replaceWordLists(html: string): string {
  let out = "", pos = 0;
  for (const run of listRuns(html)) {
    out += html.slice(pos, run.start) + render(run.items);
    pos = run.end;
  }
  return pos ? out + html.slice(pos) : html;
}

/**
 * Lo mismo para el campo de Markdown, que recibe el texto sin formato («·→Uno», con tabulador): cada línea que empieza por la
 * viñeta de su elemento pasa a «- Uno», con la sangría de su nivel. Null si no hay listas de Word o no casan con el texto.
 */
export function wordListMarkdown(plain: string, html: string): string | null {
  const items = listRuns(html).flatMap((r) => r.items);
  if (!items.length) return null;
  let next = 0;
  const lines = plain.replace(/\r\n?/g, "\n").split("\n").map((line) => {
    const item = items[next];
    const m = item && /^\s*(\S+)[\t \u00a0]+(.*)$/.exec(line);
    if (!item || !m || m[1] !== item.marker) return line;
    next++;
    return `${"    ".repeat(item.level - 1)}${item.start === null ? "-" : `${item.start}.`} ${m[2]}`;
  });
  return next === items.length ? lines.join("\n") : null;
}
