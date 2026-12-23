import { timingSafeEqual } from "node:crypto";

/**
 * ¿Son iguales dos secretos (huellas, códigos, `state`)? En tiempo constante. Se comparan bytes, no caracteres: con multibyte
 * las longitudes difieren y timingSafeEqual lanzaría.
 */
export function equalConstantTime(a: string, b: string): boolean {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
