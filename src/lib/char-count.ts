/**
 * Caracteres de un texto como los cuentan el servidor (zod) y PostgreSQL: un emoji es uno, no los dos de `length`. Contar
 * es más caro que `length`, que siempre es mayor o igual: se mira antes.
 */
export function charCount(text: string): number {
  let n = 0;
  for (const _ of text) n++;
  return n;
}

/** ¿Pasa del máximo que acepta el servidor? */
export function isTooLong(text: string, max: number): boolean {
  return text.length > max && charCount(text) > max;
}
