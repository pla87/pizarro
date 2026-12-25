// Alta en bloque: convierte un texto pegado en títulos de tarea (una por línea).
import { MAX_TITLE } from "./constants";
import { BOXES, BULLETS } from "./list-marker";
import { cleanTitle } from "./name-spaces";
import { clampTitle } from "./title-clamp";

export const MAX_BULK_TASKS = 100;

// Viñetas y casillas habituales al principio de la línea: "-", "*", "•", "1.", "2)", "[ ]", "- [x]", "☐". Una viñeta sola no es una tarea.
const BULLET_RE = new RegExp(`^\\s*(?:[${BULLETS}](?:\\s+|$)|\\d{1,3}[.)]\\s+)?(?:(?:\\[[ xX]?\\]|[${BOXES}])\\s*)?`);

/**
 * Líneas del texto pegado como títulos; las que superan el máximo se recortan (sin partir emojis) y se cuentan en
 * `clipped`. `limits`: a cuántos caracteres se recortó cada una (menos de 210 si mandó el tope de unidades).
 */
export function parseTaskLinesInfo(text: string): { lines: string[]; clipped: number; limits: number[] } {
  let clipped = 0;
  const limits: number[] = [];
  const lines = text
    .split(/\r\n|\r|\n/)
    .map((line) => line.replace(BULLET_RE, "").replace(/\s+/g, " ").trim())
    // Sin nada visible (solo espacios de ancho cero, BOM, marcas bidi o guion suave): como una línea vacía, no es una tarea.
    .filter((line) => cleanTitle(line) !== "")
    .map((line) => {
      const c = clampTitle(line, MAX_TITLE);
      if (c.clipped) {
        clipped++;
        limits.push(c.limit ?? MAX_TITLE);
      }
      return c.value;
    });
  return { lines, clipped, limits };
}
