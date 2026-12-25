// Texto pegado en «Añadir subtarea» con varias líneas: una subtarea por línea no vacía, sin la viñeta o casilla del
// principio («- », «* », «• », «1. », «2) », «[ ] », «[x] », «- [ ] »…).
import { cutText } from "./graphemes";
import { BOXES, BULLETS } from "./list-marker";
import { cleanTitle } from "./name-spaces";

/** Viñeta de lista y/o casilla de tarea al principio de una línea. */
const MARKER = new RegExp(`^(?:(?:[${BULLETS}]|\\d{1,4}[.)])\\s+)?(?:\\[[ xX]?\\](?:\\s+|$)|[${BOXES}]\\s*)?`);
/** Una viñeta o una casilla sin nada detrás. */
const BARE = new RegExp(`^(?:[${BULLETS}]|\\[[ xX]?\\])$`);

/** Títulos de subtarea de un texto pegado: uno por línea no vacía, sin viñetas y recortados a `maxLength`. */
export function subtaskLines(text: string, maxLength: number): string[] {
  return text
    .split(/\r\n|\r|\n/)
    .map((line) => line.trim().replace(MARKER, "").trim())
    // Una viñeta sola («-», «*») o una casilla vacía no son una subtarea.
    // Las que no tienen nada visible (espacio de ancho cero, BOM, marcas bidi, guion suave) cuentan como vacías.
    .filter((line) => cleanTitle(line) !== "" && !BARE.test(line))
    .map((line) => cutText(line, maxLength).trimEnd());
}

/**
 * Lo que se envía de un pegado de muchas líneas (como mucho `max`, lo que admite el servidor) y cuántas se quedan fuera
 * sin enviar: se suman a las que el servidor no pudo añadir para que el aviso diga cuántas faltan en total.
 */
export function subtaskBatch(lines: readonly string[], max: number): { send: string[]; dropped: number } {
  return { send: lines.slice(0, max), dropped: Math.max(0, lines.length - max) };
}
