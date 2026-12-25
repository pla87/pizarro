// Búsquedas sin distinguir mayúsculas ni tildes, en el navegador (normalizeSearch) y en PostgreSQL sin la extensión
// unaccent (foldedPattern: la columna va en minúsculas y con translate() de las letras acentuadas a su base, que es lo que
// indexan las búsquedas de releases y de archivadas, y se compara con una expresión regular que admite además las letras
// que ese translate() no conoce). Funciones puras, sin dependencias: valen en el cliente.

/** Letras que son dos juntas: «straße» se encuentra con «strasse» y «Kærlighed» con «kaerlighed». */
const JOINED: Record<string, string> = { æ: "ae", œ: "oe", ß: "ss", þ: "th" };
/** Letras que no llevan una marca separable (NFD las deja igual) y su letra base. */
const NO_MARK: Record<string, string> = { ø: "o", ł: "l", đ: "d", ð: "d", ħ: "h", ı: "i", ...JOINED };

/**
 * Minúsculas y sin marcas diacríticas («Canción» → «cancion», «Łukasz Sørensen» → «lukasz sorensen»), para filtrar en el
 * navegador: se aplica igual al texto y a lo buscado. Quita cualquier marca combinante tras NFD, no solo las tildes del español.
 */
export function normalizeSearch(s: string): string {
  return s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[øłđðħıæœßþ]/g, (c) => NO_MARK[c]!);
}

/**
 * Trozo apto para nombres de fichero y anclas: sin tildes, minúsculas, cada tramo de caracteres que no sean letras
 * a-z o cifras pasa a un «-» y sin guiones al principio ni al final («Canción nº 2» → «cancion-n-2»). Puede quedar
 * vacío: cada sitio pone su valor por defecto. Lo usan los nombres de los PDF, del .ics y del .pizarro.zip y los
 * identificadores de los encabezados de la web (site-markdown.ts, que Node carga sin empaquetador).
 */
export function slugify(s: string): string {
  return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

/**
 * Letras acentuadas (también en mayúscula, por si lower() no las baja) y su letra base, posición a posición. No se añaden
 * más: están escritas en los índices de la base (search_fold y Task_title_fold_idx). Las demás van en OTHER.
 */
export const ACCENTED = "áàäâãéèëêíìïîóòöôõúùüûñçÁÀÄÂÃÉÈËÊÍÌÏÎÓÒÖÔÕÚÙÜÛÑÇ";
export const UNACCENTED = "aaaaaeeeeiiiiooooouuuuncaaaaaeeeeiiiiooooouuuunc";

/**
 * Las de otras lenguas europeas (nórdicas, polaco, checo, rumano, turco…), que translate() deja como están en la columna. Son
 * pocas por letra a propósito: con más, cada trío de letras da tantas combinaciones (256 como mucho) que PostgreSQL deja de
 * usar el índice trigram.
 */
export const OTHER = "åāăąćčďđðēėęěğģħıīįķĺľļłńňņøōőŕřśšşșťţțūůűųýźżž";
export const OTHER_BASE = "aaaaccdddeeeegghiiikllllnnnooorrsssstttuuuuyzzz";

const LETTERS = ACCENTED.slice(0, ACCENTED.length / 2) + OTHER;
const BASES = UNACCENTED.slice(0, ACCENTED.length / 2) + OTHER_BASE;
const FOLDABLE = new RegExp(`[${LETTERS}æœßþ]`, "g");

/** El texto en minúsculas y con las letras que conoce la búsqueda del servidor pasadas a su base; las demás, tal cual. */
export function foldAccents(text: string): string {
  return text.normalize("NFC").replace(/İ/g, "i").toLowerCase().replace(FOLDABLE, (c) => JOINED[c] ?? BASES[LETTERS.indexOf(c)]!);
}

/** Expresión regular de PostgreSQL con lo buscado: cada letra vale también por las parecidas que da `alike` (con su posición). */
function patternOf(query: string, alike: (c: string, i: number, last: number) => string): string {
  const chars = [...foldAccents(query)];
  const one = (i: number): string => {
    const c = chars[i]!;
    const others = alike(c, i, chars.length - 1);
    return others ? `[${c}${others}]` : c.replace(/[^\p{L}\p{N}\s]/u, "\\$&");
  };
  let out = "";
  for (let i = 0; i < chars.length; i++) {
    const joined = Object.keys(JOINED).find((j) => JOINED[j] === chars[i]! + chars[i + 1]);
    if (joined) out += `(?:${one(i)}${one(++i)}|${joined})`;
    else out += one(i);
  }
  return out;
}

const alikeIn = (letters: string, bases: string) => (c: string) => [...letters].filter((_, i) => bases[i] === c).join("");

/**
 * Expresión regular (para `~`) que encuentra lo buscado en una columna plegada con translate(lower(columna), ACCENTED,
 * UNACCENTED): «soren» → «[sśšşșß][oøōő]…». Los índices trigram de esas columnas también sirven para `~`.
 */
export function foldedPattern(query: string): string {
  const alike = alikeIn(OTHER, OTHER_BASE);
  // Al principio y al final vale también media letra doble: «stras» encuentra «Straße», como en el navegador.
  const half = (c: string, i: number, last: number) => Object.keys(JOINED).filter((j) => (i === 0 && JOINED[j]![1] === c) || (i === last && JOINED[j]![0] === c)).join("");
  return patternOf(query, (c, i, last) => alike(c) + half(c, i, last));
}

/**
 * Expresión regular (para `~*`) que casa con lo buscado escrito con o sin tildes en un texto sin plegar (Logs): «zoe» →
 * «[zźżž][oóòöôõø][eéèëê]». De las vocales de OTHER, solo «å» y «ø»: con todas se dejaría de usar el índice (ver OTHER).
 */
export function accentPattern(query: string): string {
  const alike = alikeIn(LETTERS, BASES);
  return patternOf(query, (c) => (/[aeiou]/.test(c) ? alike(c).replace(/[āăąēėęěıīįōőūůűų]/g, "") : alike(c)));
}

/** Palabras de una búsqueda que se miran como mucho (cada una es una condición más en la consulta). */
const MAX_SEARCH_WORDS = 12;

/**
 * Las palabras de lo buscado, sin repetir: se encuentran en cualquier orden y sin ir seguidas, como en el buscador del
 * tablero («presupuesto revisar» encuentra «Revisar el presupuesto»).
 */
export function searchWords(query: string): string[] {
  return [...new Set(query.split(/\s+/).filter(Boolean))].slice(0, MAX_SEARCH_WORDS);
}
