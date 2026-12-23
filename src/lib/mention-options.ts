// Lo que se puede elegir tras escribir «@» en los editores (con y sin barra). Sin React, para poder probarlo.
import type { GoogleFileKind } from "./google-files";
import { normalizeSearch } from "./search-accents";
import type { UserOption } from "./types";

/**
 * Comandos @docs / @sheets / @slides de los editores (con y sin barra): crean el archivo en Google Drive y lo enlazan a la
 * tarea. `keys`: lo que se puede escribir tras «@» para que aparezca (sin acentos). Las etiquetas se traducen al pintarlas.
 */
const GOOGLE_COMMANDS: { id: GoogleFileKind; label: string; hint: string; keys: string[] }[] = [
  { id: "GOOGLE_SHEET", label: "Crear Google Sheet", hint: "Hoja de cálculo nueva enlazada a la tarea", keys: ["sheets", "sheet", "hoja", "spreadsheet", "excel", "google"] },
  { id: "GOOGLE_DOC", label: "Crear Google Doc", hint: "Documento nuevo enlazado a la tarea", keys: ["docs", "doc", "documento", "google"] },
  { id: "GOOGLE_SLIDES", label: "Crear Google Slides", hint: "Presentación nueva enlazada a la tarea", keys: ["slides", "slide", "presentacion", "presentation", "diapositivas", "powerpoint", "google"] },
];

export type MentionOption =
  | { kind: "user"; id: string; label: string }
  | { kind: "command"; id: GoogleFileKind; label: string; hint: string };

/** Lo que se sugiere con lo escrito tras «@»: hasta 6 personas y, si `commands`, las órdenes de Google. */
export function mentionOptions(query: string, users: readonly UserOption[], commands: boolean): MentionOption[] {
  const q = normalizeSearch(query);
  const cmds: MentionOption[] = commands
    ? GOOGLE_COMMANDS.filter((c) => !q || c.keys.some((k) => k.startsWith(q))).map((c) => ({ kind: "command", id: c.id, label: c.label, hint: c.hint }))
    : [];
  const people: MentionOption[] = users
    .filter((u) => !q || normalizeSearch(u.name).split(/\s+/).some((part) => part.startsWith(q)) || normalizeSearch(u.name).startsWith(q))
    .slice(0, 6)
    .map((u) => ({ kind: "user", id: u.id, label: u.name }));
  return [...people, ...cmds];
}
