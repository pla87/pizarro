// Buscar por nombre lo que nombra un JSON pegado o importado (columna, tipo, persona, etiqueta, entregable). Puro: lo usan
// los formularios del navegador (task-json-form.ts) y el servidor (task-json-resolve.ts) con las mismas reglas.
import { normalizeSearch } from "./search-accents";

/** Comparación de nombres sin mayúsculas, tildes ni espacios repetidos. */
export const foldName = (s: string): string => normalizeSearch(s).replace(/\s+/g, " ").trim();
const exact = (s: string): string => s.normalize("NFC").replace(/\s+/g, " ").trim();

/** Los que se llaman exactamente así; si no hay ninguno, los que se llaman igual sin mirar mayúsculas ni tildes («Ana» y «Aña» son dos). */
export function sameNamed<T>(list: readonly T[], nameOf: (x: T) => string, name: string): T[] {
  const same = list.filter((x) => exact(nameOf(x)) === exact(name));
  if (same.length) return same;
  const want = foldName(name);
  return list.filter((x) => foldName(nameOf(x)) === want);
}

/** Etiqueta con ese nombre: tal cual o, si no la hay, sin la almohadilla de delante («#urgente»). */
export function labelNamed<T extends { name: string }>(list: readonly T[], name: string): T | undefined {
  return sameNamed(list, (x) => x.name, name)[0] ?? sameNamed(list, (x) => x.name, withoutHash(name))[0];
}
export const withoutHash = (name: string): string => name.replace(/^#/, "").trim() || name;
