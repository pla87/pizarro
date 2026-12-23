// Guardar solo lo que se ha tocado: un formulario abierto hace rato no devuelve a su valor de antes lo que otra persona
// ha cambiado entretanto. Módulo puro (cliente y servidor).

/** Los campos de `form` que no son iguales que en `before` (listas y objetos, por contenido). */
export function changedFields<T extends object>(form: T, before: T): Partial<T> {
  return Object.fromEntries(Object.entries(form).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(before[k as keyof T]))) as Partial<T>;
}

/** De lo ya validado, solo lo que venía en la petición (los valores por defecto de lo que no venía no se guardan). */
export function onlySent<T extends object>(parsed: T, input: object): Partial<T> {
  return Object.fromEntries(Object.entries(parsed).filter(([k]) => (input as Record<string, unknown>)[k] !== undefined)) as Partial<T>;
}

/** Una lista de marcas tras aplicar lo que se ha cambiado respecto a lo que se veía (`seen`), sobre lo que hay ahora. */
export function mergeToggles<T>(now: readonly T[], wanted: readonly T[], seen: readonly T[]): T[] {
  const out = new Set(now);
  for (const x of wanted) if (!seen.includes(x)) out.add(x);
  for (const x of seen) if (!wanted.includes(x)) out.delete(x);
  return [...out];
}
