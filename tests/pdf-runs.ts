// Ayuda de las pruebas: textos que pinta un PDF generado (para comprobar su contenido sin herramientas externas).
import { inflateSync } from "node:zlib";

/** Textos que pinta un PDF de @react-pdf: cada operador TJ (cadenas hexadecimales en WinAnsi) de los flujos comprimidos. */
export function pdfRuns(pdf: Uint8Array): string[] {
  return pdfPageRuns(pdf).flat();
}

/** Lo mismo, por página (cada página de @react-pdf es un flujo; los que no pintan texto, como las fuentes, no cuentan). */
export function pdfPageRuns(pdf: Uint8Array): string[][] {
  return pdfStreams(pdf).map((content) => [...content.matchAll(/\[([^\]]*)\]\s*TJ/g)].map((tj) => tjText(tj[1]!))).filter((runs) => runs.length);
}

const winAnsi = new TextDecoder("windows-1252");
const tjText = (operand: string) => winAnsi.decode(Buffer.from([...operand.matchAll(/<([0-9a-fA-F]*)>/g)].map((h) => h[1]).join(""), "hex"));

/** Los flujos comprimidos del PDF, en orden. */
function pdfStreams(pdf: Uint8Array): string[] {
  const buf = Buffer.from(pdf);
  const raw = buf.toString("latin1");
  const out: string[] = [];
  for (const m of raw.matchAll(/stream\r?\n/g)) {
    const start = m.index + m[0].length;
    try {
      out.push(inflateSync(buf.subarray(start, raw.indexOf("endstream", start))).toString("latin1"));
    } catch {
      // Un flujo que no va comprimido (una imagen).
    }
  }
  return out;
}

/**
 * Los mismos textos con el punto donde empiezan, desde la esquina de abajo a la izquierda de la hoja (en un A4, `y` de 0 a
 * 842; fuera de ahí no se ven). Sigue las matrices del flujo (`cm`, `Tm`, `q` y `Q`).
 */
export function pdfPlacedRuns(pdf: Uint8Array): { text: string; x: number; y: number }[][] {
  type M = [number, number, number, number, number, number];
  const mul = (a: M, b: M): M => [a[0] * b[0] + a[1] * b[2], a[0] * b[1] + a[1] * b[3], a[2] * b[0] + a[3] * b[2], a[2] * b[1] + a[3] * b[3], a[4] * b[0] + a[5] * b[2] + b[4], a[4] * b[1] + a[5] * b[3] + b[5]];
  return pdfStreams(pdf).map((content) => {
    let ctm: M = [1, 0, 0, 1, 0, 0];
    let tm: M = [1, 0, 0, 1, 0, 0];
    const saved: M[] = [];
    const runs: { text: string; x: number; y: number }[] = [];
    for (const m of content.matchAll(/((?:-?[\d.]+\s+){6})(cm|Tm)\b|\[([^\]]*)\]\s*TJ|(?<![^\s])([qQ])(?![^\s])/g)) {
      if (m[2]) {
        const n = m[1]!.trim().split(/\s+/).map(Number) as M;
        if (m[2] === "cm") ctm = mul(n, ctm);
        else tm = n;
      } else if (m[4] === "q") saved.push(ctm);
      else if (m[4] === "Q") ctm = saved.pop() ?? ctm;
      else {
        const at = mul(tm, ctm);
        runs.push({ text: tjText(m[3]!), x: at[4], y: at[5] });
      }
    }
    return runs;
  }).filter((runs) => runs.length);
}
