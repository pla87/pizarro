// Buscar por nombre lo que nombra un JSON pegado o importado (columna, tipo, persona, etiqueta, entregable). Puro: lo usan
// los formularios del navegador (task-json-form.ts) y el servidor (task-json-resolve.ts) con las mismas reglas.
import { labelKey } from "./name-spaces";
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

/** ¿Cuenta como terminada la columna que se llama así? (Para leer un CSV con tareas ya completadas: lib/foreign-import/tasks.ts.) */
export const isDoneColumnOf = (columns: readonly { name: string; isDone: boolean }[]) => (name: string): boolean => sameNamed(columns, (c) => c.name, name)[0]?.isDone ?? false;

/**
 * Etiqueta con ese nombre: tal cual o, si no la hay, sin la almohadilla de delante («#urgente»). Entre las que solo se
 * parecen, antes la que cambia solo en mayúsculas que la que cambia en tildes.
 */
export function labelNamed<T extends { name: string }>(list: readonly T[], name: string): T | undefined {
  const find = (want: string) => {
    const same = sameNamed(list, (x) => x.name, want);
    return same.find((x) => exact(x.name) === exact(want)) ?? same.find((x) => labelKey(x.name) === labelKey(want)) ?? same[0];
  };
  return find(name) ?? find(withoutHash(name));
}
export const withoutHash = (name: string): string => name.replace(/^#/, "").trim() || name;
