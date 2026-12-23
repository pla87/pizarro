// Nombres (proyectos, columnas, etiquetas, tipos, personas…): los espacios repetidos o raros (dos espacios, espacio
// duro U+00A0, tabuladores) se guardan como un solo espacio normal. Así lo que se ve es lo que se escribe, p. ej. al
// confirmar el borrado de un proyecto tecleando su nombre. Módulo puro: lo usan el cliente y el servidor.

/**
 * Une cualquier racha de espacios en uno normal y quita los de los extremos. Con las tildes compuestas (NFC): un nombre
 * pegado desde un Mac las trae sueltas, se ve igual y no era el mismo («Café» dos veces, o un proyecto que no se podía borrar).
 * Tampoco valen el espacio de ancho cero (U+200B) ni el U+2060, que no se ven y hacían otro nombre igual a la vista.
 */
export function collapseSpaces(text: string): string {
  return text.normalize("NFC").replace(/[\u200B\u2060]/g, "").replace(/\s+/g, " ").trim();
}

/** ¿Es el mismo nombre? Ignora las diferencias de espacios (los nombres guardados antes pueden tener dos seguidos). */
export function sameName(a: string, b: string): boolean {
  return collapseSpaces(a) === collapseSpaces(b);
}

/**
 * Nombre de una etiqueta para comparar: en un proyecto no puede haber dos que solo cambien en mayúsculas (las tildes sí
 * distinguen). Se compara siempre así, en JavaScript y con las etiquetas leídas bajo el candado del proyecto: el LOWER o el
 * ILIKE de PostgreSQL dependen de la configuración regional de la base y tratan «%» y «_» como comodines.
 */
export function labelKey(name: string): string {
  return collapseSpaces(name).toLowerCase();
}

/** La primera de cada nombre (ver labelKey): los proyectos de antes pueden tener dos que solo cambian en mayúsculas. */
export function uniqueLabels<T extends { name: string }>(labels: readonly T[]): T[] {
  const seen = new Set<string>();
  return labels.filter((l) => !seen.has(labelKey(l.name)) && seen.add(labelKey(l.name)));
}

// Texto guardado de títulos y nombres. Quita siempre los controles bidireccionales (U+202A–U+202E y U+2066–U+2069: con
// ellos un nombre se pinta del revés y suplanta a otro) y rechaza lo que no se ve: queda vacío si no tiene ningún
// carácter visible. Se conservan U+200C y U+200D (el persa y los emojis compuestos los necesitan) siempre que haya otro
// carácter visible. «Invisible» es separador (\p{Z}), control (\p{Cc}), formato (\p{Cf}: ZWSP, ZWNJ, ZWJ, marcas bidi…),
// el braille en blanco U+2800 y los rellenos hangul (U+115F, U+1160, U+3164, U+FFA0), que se pintan en blanco aunque
// Unicode los clasifique como letras: sin ellos, «ㅤ» pasaría por un nombre.
const BIDI = /[\u202A-\u202E\u2066-\u2069]/g;
const VISIBLE = /[^\p{Z}\p{Cc}\p{Cf}\u2800\u115F\u1160\u3164\uFFA0]/u;

/** Quita los controles bidireccionales. */
export function stripBidi(text: string): string {
  return text.replace(BIDI, "");
}

/** ¿Tiene algún carácter que se vea? */
export function hasVisibleChar(text: string): boolean {
  return VISIBLE.test(text);
}

/** Nombre para guardar: sin controles bidi, con los espacios unidos, y "" si no queda nada visible. */
export function cleanName(text: string): string {
  const out = collapseSpaces(stripBidi(text));
  return hasVisibleChar(out) ? out : "";
}

/** Título para guardar (conserva los espacios de dentro): sin controles bidi, recortado, y "" si no queda nada visible. */
export function cleanTitle(text: string): string {
  const out = stripBidi(text).trim();
  return hasVisibleChar(out) ? out : "";
}
