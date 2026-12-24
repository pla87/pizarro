// Apartados del formulario de un tipo de tarea («**Por qué:**», «**Quién:**»…) en una descripción en Markdown: quitar los que
// siguen sin responder. Lo usan el plan de trabajo para IA (ai-plan.ts) y el PDF «Generar plan» (column-assign-core.ts).
// Sin zod: también va al navegador.
import { BARE_MARKER } from "./kinds-special";

/**
 * Sigue los bloques de código («```», «~~~») línea a línea, también dentro de listas, como CommonMark: el bloque de un punto
 * de la lista acaba en su cierre o en la primera línea que se sale del punto (menos sangría que su texto). Sin eso, un «```»
 * sin sangría parecía cerrar el de la lista cuando en realidad abre otro, que se tragaba el resto del plan o de la release.
 */
interface FenceTracker {
  /** ¿Es esta línea parte de un bloque de código (también su apertura y su cierre)? Hay que pasarlas todas, en orden. */
  next(line: string): boolean;
  /** Cierre que falta (con su sangría), o null si no hay ningún bloque abierto. */
  closing(): string | null;
}

const LIST_MARKER = /^([-*+]|\d{1,9}[.)])( +|$)/;
/** Línea horizontal («* * *», «---»): no es una viñeta, aunque empiece igual. */
const RULE = /^([-*_])(?: *\1){2,} *$/;

/** La sangría en espacios (un tabulador llega hasta la columna siguiente múltiplo de 4), para que mida lo mismo con más delante. */
export function spacesIndent(line: string): string {
  return line.replace(/^[ \t]+/, (m) => {
    let n = 0;
    for (const c of m) n += c === "\t" ? 4 - (n % 4) : 1;
    return " ".repeat(n);
  });
}

export function fenceTracker(): FenceTracker {
  /** Sangría del texto de cada punto de lista abierto, del de fuera al de dentro. */
  const items: number[] = [];
  let fence: { mark: string; base: number; indent: number } | null = null;
  /** La línea de encima es texto de un párrafo (del mismo punto): una viñeta vacía o un «2.» debajo no empiezan una lista. */
  let text = false;
  return {
    next(raw) {
      const line = spacesIndent(raw);
      let at = line.length - line.trimStart().length;
      let rest = line.slice(at);
      if (!rest.trim()) {
        text = false;
        return fence !== null;
      }
      if (fence) {
        if (at >= fence.base) {
          const close = at - fence.base <= 3 ? /^(`{3,}|~{3,})\s*$/.exec(rest)?.[1] : undefined;
          if (close && close[0] === fence.mark[0] && close.length >= fence.mark.length) fence = null;
          return true;
        }
        fence = null;
      }
      while (items.length && items.at(-1)! > at) {
        items.pop();
        text = false;
      }
      let base = items.at(-1) ?? 0;
      if (at - base > 3) return false; // código por sangría o la continuación de un párrafo
      const marker = () => {
        const m = RULE.test(rest) ? null : LIST_MARKER.exec(rest);
        return m && text && (!m[2] || (/^\d/.test(m[1]!) && Number.parseInt(m[1]!, 10) !== 1)) ? null : m;
      };
      for (let m = marker(); m; m = marker()) {
        text = false;
        const wide = m[1]!.length + (m[2]!.length > 4 || !m[2] ? 1 : m[2]!.length);
        at = base = at + wide;
        items.push(base);
        rest = rest.slice(wide);
      }
      const open = /^(`{3,}|~{3,})(.*)$/.exec(rest);
      if (!open || (open[1]![0] === "`" && open[2]!.includes("`"))) {
        text = !!rest.trim() && !RULE.test(rest) && !/^(?:#{1,6}(?: |$)|(?:=+|-+) *$)/.test(rest);
        return false;
      }
      text = false;
      fence = { mark: open[1]!, base, indent: at };
      return true;
    },
    closing: () => (fence ? `${" ".repeat(fence.indent)}${fence.mark}` : null),
  };
}

/** Etiqueta de formulario sola en su línea («**Por qué:**» o «**Por qué**:»), como las de los tipos. */
export const FORM_LABEL_ONLY = /^\*\*[^*\n]+(?::\*\*|\*\*:)$/;
/** Etiqueta de formulario, sola o con la respuesta detrás («**Riesgo:** ninguno»); no una negrita sin «:» («**1.** Abrir»). */
const FORM_LABEL = /^\*\*[^*\n]+(?::\*\*|\*\*:)/;

/**
 * Sin los apartados del formulario del tipo que siguen sin responder: una línea que es solo una etiqueta en negrita
 * («**Por qué:**») y lo que tenga debajo hasta la siguiente etiqueta, si son solo líneas en blanco o viñetas y casillas
 * vacías (el criterio de `switchKindDescription`). No dicen nada a la IA, que además no sabe si debe rellenarlos. Los
 * apartados con algo escrito (también en la misma línea: «**Riesgo:** sin cambios…») se quedan, y dentro de un bloque
 * de código no se toca nada.
 */
export function withoutEmptyFormSections(lines: readonly string[]): string[] {
  const out: string[] = [];
  const code = fenceTracker();
  /** Dónde empieza en `out` el apartado sin respuesta en curso (su etiqueta). */
  let pending: number | null = null;
  for (const raw of lines) {
    const l = raw.trim();
    const inside = code.closing() !== null;
    const isCode = code.next(raw);
    if (inside && isCode) {
      out.push(raw);
      continue;
    }
    if (pending !== null) {
      if (!l || BARE_MARKER.test(l)) {
        out.push(raw);
        continue;
      }
      // La siguiente etiqueta cierra el apartado vacío (se quita); cualquier otra cosa (también un texto que empieza en
      // negrita, «**1.** Abrir ajustes») es su respuesta.
      if (FORM_LABEL.test(l)) out.length = pending;
      pending = null;
    }
    if (!isCode && FORM_LABEL_ONLY.test(l)) pending = out.length;
    out.push(raw);
  }
  if (pending !== null) out.length = pending;
  return out;
}
