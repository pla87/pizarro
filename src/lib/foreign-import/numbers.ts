// Importes y horas de un CSV de otra herramienta o de una hoja de cálculo: «1.234,56 €», «$1,200», «7,5 h», «2h 30m», «1:30».
import { MAX_COST, MAX_HOURS } from "../task-fields";

type Mark = "." | ",";

/** Una celda más larga no es una cifra. */
const MAX_CELL = 60;
/** Celdas que se miran para saber con qué signo van los decimales. */
const MARK_SAMPLE = 5000;

/** Celda vacía a efectos de una cifra («-», «n/a»). */
export const isBlankNumber = (raw: string): boolean => /^\s*(?:[-–—]|n\/?a|s\/?d)?\s*$/i.test(raw);

const CURRENCY = /^(?:[a-z]{0,3}\p{Sc}|[a-z]{3}(?=\d))|(?:\p{Sc}|(?<=\d)(?:euros?|[a-z]{3}))$/iu;

/** La cifra sin espacios, apóstrofos de miles ni moneda; `foreign`: la moneda no es el euro. */
function bare(raw: string): { digits: string; foreign: boolean } {
  let foreign = false;
  const digits = raw.slice(0, MAX_CELL + 1).replace(/[\s'’]/g, "").replace(CURRENCY, (m) => {
    foreign = !/^(?:€|eur|euros?)$/i.test(m);
    return "";
  });
  return { digits, foreign };
}

/** Con un solo punto o coma y tres cifras detrás no se sabe si separa miles o decimales («1.234»); en lo demás, sí. */
const AMBIGUOUS = /^[1-9]\d{0,2}[.,]\d{3}$/;

/**
 * Signo de los decimales de toda una columna, o null si ninguna celda lo deja claro (o se contradicen). Se decide una vez
 * para todas: «1.234» y «12,5» en la misma columna son mil doscientos treinta y cuatro y doce y medio.
 */
export function decimalMark(cells: readonly string[]): Mark | null {
  const votes = new Set<Mark>();
  for (const cell of cells.slice(0, MARK_SAMPLE)) {
    const { digits: s } = bare(cell.replace(/[a-z\s]+$/i, ""));
    if (!/^\d+(?:[.,]\d+)+$/.test(s) || AMBIGUOUS.test(s)) continue;
    const seps = [...s.matchAll(/[.,]/g)].map((m) => m[0] as Mark);
    const last = seps.at(-1)!;
    votes.add(seps.length > 1 && new Set(seps).size === 1 ? (last === "." ? "," : ".") : last);
  }
  return votes.size === 1 ? [...votes][0]! : null;
}

/** Cifra con separadores → número; null si no se entiende. `threeDigits`: qué es «1.234» cuando la columna no lo aclara. */
function toNumber(s: string, mark: Mark | null, threeDigits: "thousands" | "decimals"): number | null {
  if (!/^\d+(?:[.,]\d+)*$/.test(s)) return null;
  const seps = [...s.matchAll(/[.,]/g)].map((m) => m[0]);
  if (!seps.length) return Number(s);
  const last = seps.at(-1)!;
  const thousands = seps.length > 1 ? new Set(seps).size === 1 : AMBIGUOUS.test(s) && (mark ? mark !== last : threeDigits === "thousands");
  if (seps.length === 1 && !thousands) return Number(s.replace(last, "."));
  const [whole, decimals] = thousands ? [s, ""] : [s.slice(0, s.lastIndexOf(last)), s.slice(s.lastIndexOf(last) + 1)];
  // Los miles, siempre de tres en tres y con el mismo signo («1.234,567.8» o «1,00,000» no se adivinan).
  return /^\d{1,3}(?:\.\d{3})+$|^\d{1,3}(?:,\d{3})+$/.test(whole!) && !(decimals && whole!.includes(last)) ? Number(`${whole!.replace(/[.,]/g, "")}.${decimals || 0}`) : null;
}

const stored = (n: number | null, max: number): string | null => (n === null || !Number.isFinite(n) || n > max ? null : n.toFixed(2));

/** Importe como se guarda («1234.56»), o null si no se entiende (negativo, porcentaje, texto…). */
export function parseAmount(raw: string, mark: Mark | null): { value: string | null; foreign: boolean } {
  const { digits, foreign } = bare(raw);
  return { value: raw.length > MAX_CELL ? null : stored(toNumber(digits, mark, "thousands"), MAX_COST), foreign };
}

const N = "\\d+(?:[.,]\\d+)?";
const DURATION = new RegExp(`^(?:(${N})(?:h|hs|hrs?|horas?|hours?))?(?:(${N})(?:m|mins?|minutos?|minutes?))?$`, "i");

/** Horas como se guardan («2.50»): una cifra, «7,5 h», «2h 30m», «90 min» o «1:30»; null si no se entiende («3d»). */
export function parseHours(raw: string, mark: Mark | null): string | null {
  const s = raw.replace(/\s/g, "");
  if (!s || s.length > MAX_CELL) return null;
  const clock = /^(\d{1,5}):([0-5]\d)(?::[0-5]\d)?$/.exec(s);
  if (clock) return stored(Number(clock[1]) + Number(clock[2]) / 60, MAX_HOURS);
  const units = DURATION.exec(s);
  if (units) {
    const [h, m] = [units[1], units[2]].map((x) => (x === undefined ? 0 : toNumber(x, mark, "decimals")));
    return h === null || m === null ? null : stored(h! + m! / 60, MAX_HOURS);
  }
  return stored(toNumber(s, mark, "decimals"), MAX_HOURS);
}
