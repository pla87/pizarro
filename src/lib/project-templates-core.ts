// Límites de las plantillas de proyecto, sin zod: los usa el editor de plantillas en el navegador (los esquemas que los
// aplican están en project-templates.ts, solo en el servidor).

import { labelKey } from "./name-spaces";

/** El mismo tope que un proyecto (`columns.ts`): «Crear plantilla desde un proyecto» no deja columnas fuera. */
export const MAX_TEMPLATE_COLUMNS = 30;
export const MAX_TEMPLATE_KINDS = 30;
export const MAX_TEMPLATE_LABELS = 50;
/** Máximo de plantillas (de serie y propias): crear una o recuperar las de serie no pasa de aquí. */
export const MAX_TEMPLATES = 50;

// --- Tipos generales en el editor de plantillas ---
// Se guardan en sentido negativo (los que se ocultan y «ocultar todos»), pero el editor los muestra en positivo, como los
// ajustes del proyecto («Tipos generales que se usan»: marcado = se usa). Con «ocultar todos» la lista de ocultos no
// cuenta (buildTemplateApplication oculta todos): el editor los muestra todos sin marcar, sin contradicciones.

type GeneralKindsChoice = { hiddenGeneralKinds: string[]; hideAllGeneralKinds: boolean };

/** ¿La plantilla usa el tipo general `name`? */
export function generalKindUsed(tpl: GeneralKindsChoice, name: string): boolean {
  return !tpl.hideAllGeneralKinds && !tpl.hiddenGeneralKinds.includes(name);
}

/**
 * Marcar o desmarcar «se usa» en el tipo general `name` (`generals`: los nombres de los tipos generales que existen).
 * Marcar uno con «ocultar todos» deja de ocultarlos todos y oculta los demás (solo se usa ese).
 */
export function setGeneralKindUsed(tpl: GeneralKindsChoice, generals: readonly string[], name: string, used: boolean): GeneralKindsChoice {
  if (!used) {
    if (!generalKindUsed(tpl, name)) return tpl;
    return { hideAllGeneralKinds: false, hiddenGeneralKinds: [...tpl.hiddenGeneralKinds, name] };
  }
  if (tpl.hideAllGeneralKinds) {
    // Los nombres guardados que ya no existen como tipo general se conservan (el editor los muestra aparte).
    const gone = tpl.hiddenGeneralKinds.filter((n) => !generals.includes(n));
    return { hideAllGeneralKinds: false, hiddenGeneralKinds: [...generals.filter((n) => n !== name), ...gone] };
  }
  return { hideAllGeneralKinds: false, hiddenGeneralKinds: tpl.hiddenGeneralKinds.filter((n) => n !== name) };
}

// --- «Tipo por defecto» de las columnas al renombrar o quitar un tipo propio ---
// Las columnas guardan el nombre del tipo: sin esto, al renombrar «Bug» a «Fallo» la columna seguía con «Bug» (un nombre
// que ya no existe y que al aplicar la plantilla se ignoraba sin aviso).

type DefaultKindColumn = { key: string; defaultKind?: string | null };
const kindKey = (name: string | null | undefined) => (name ?? "").trim().toLowerCase();

/**
 * Renombrar un tipo propio de `from` a `to`: las columnas que lo tenían por defecto pasan al nombre nuevo, salvo que otro
 * tipo (`others`: los demás propios y los generales que se usan) se siga llamando como el anterior. Al borrar el nombre
 * entero, esas columnas se quedan sin tipo por defecto y se devuelven en `orphans`, para dárselo de nuevo al escribir el
 * nombre nuevo (pasarlas con `orphans` cuando `from` está vacío).
 */
export function followKindRename<C extends DefaultKindColumn>(columns: C[], from: string, to: string, others: readonly string[], orphans: readonly string[] = []): { columns: C[]; orphans: string[] } {
  // Un nombre a medio escribir que coincide con otro tipo («Bug crítico» → «Bug » con un tipo «Bug») cuenta como vacío: si
  // no, las columnas pasaban a ese otro tipo y ahí se quedaban.
  const typed = to.trim() || null;
  const next = typed && others.some((n) => kindKey(n) === kindKey(typed)) ? null : typed;
  if (orphans.length) {
    if (!next) return { columns, orphans: [...orphans] };
    return { columns: columns.map((c) => (orphans.includes(c.key) && !c.defaultKind ? { ...c, defaultKind: next } : c)), orphans: [] };
  }
  if (!kindKey(from)) return { columns, orphans: [] };
  if (kindKey(from) === kindKey(to) && next === from.trim()) return { columns, orphans: [] };
  if (others.some((n) => kindKey(n) === kindKey(from))) return { columns, orphans: [] };
  const hit = columns.filter((c) => kindKey(c.defaultKind) === kindKey(from)).map((c) => c.key);
  if (!hit.length) return { columns, orphans: [] };
  return { columns: columns.map((c) => (hit.includes(c.key) ? { ...c, defaultKind: next } : c)), orphans: next ? [] : hit };
}

/** Quitar un tipo propio: las columnas que lo tenían por defecto se quedan sin él (salvo que otro tipo se llame igual). */
export function dropColumnDefaultKind<C extends DefaultKindColumn>(columns: C[], name: string, others: readonly string[]): C[] {
  if (!kindKey(name) || others.some((n) => kindKey(n) === kindKey(name))) return columns;
  return columns.map((c) => (kindKey(c.defaultKind) === kindKey(name) ? { ...c, defaultKind: null } : c));
}

// --- Nombres vacíos al guardar ---

/** Fila sin nombre: cuál es (`n`, desde 1, dentro de su lista tal y como se ve) y su clave local (`null`: la plantilla). */
export interface MissingTemplateName {
  what: "template" | "column" | "kind" | "header" | "footer" | "planHeader" | "planFooter" | "label";
  n: number;
  key: string | null;
}

type NamedRow = { name: string; key: string };

/**
 * Primer nombre vacío (o solo espacios) en el orden del formulario: la plantilla, las columnas, los tipos propios, las
 * cabeceras y los pies (de release y del plan para IA) y las etiquetas. El servidor solo decía «El nombre es obligatorio.», sin decir cuál.
 */
export function missingTemplateName(d: { name: string; columns: NamedRow[]; kinds: NamedRow[]; releaseTemplates: (NamedRow & { kind: string })[]; labels: NamedRow[] }): MissingTemplateName | null {
  if (!d.name.trim()) return { what: "template", n: 1, key: null };
  const lists: [MissingTemplateName["what"], NamedRow[]][] = [
    ["column", d.columns],
    ["kind", d.kinds],
    ["header", d.releaseTemplates.filter((r) => r.kind === "HEADER")],
    ["footer", d.releaseTemplates.filter((r) => r.kind === "FOOTER")],
    ["planHeader", d.releaseTemplates.filter((r) => r.kind === "PLAN_HEADER")],
    ["planFooter", d.releaseTemplates.filter((r) => r.kind === "PLAN_FOOTER")],
    ["label", d.labels],
  ];
  for (const [what, list] of lists) {
    const i = list.findIndex((x) => !x.name.trim());
    if (i >= 0) return { what, n: i + 1, key: list[i]!.key };
  }
  return null;
}

// --- Listas con de más o con nombres repetidos al guardar ---

/** Lista que no se puede guardar: con más filas de las que caben (`total` de `max`) o con un nombre repetido (`name`; `key`: la fila que lo repite). */
export type TemplateListProblem =
  | { what: "kind" | "label"; total: number; max: number }
  | { what: "column" | "kind" | "label"; name: string; key: string };

/**
 * Primera lista con de más o con un nombre repetido (comparado como al guardar: labelKey). El servidor solo decía «Máximo
 * 30 tipos propios.» o «Hay etiquetas con el mismo nombre.», sin decir cuántos sobraban ni cuál se repetía.
 */
export function templateListProblem(d: { columns: NamedRow[]; kinds: NamedRow[]; labels: NamedRow[] }): TemplateListProblem | null {
  if (d.kinds.length > MAX_TEMPLATE_KINDS) return { what: "kind", total: d.kinds.length, max: MAX_TEMPLATE_KINDS };
  if (d.labels.length > MAX_TEMPLATE_LABELS) return { what: "label", total: d.labels.length, max: MAX_TEMPLATE_LABELS };
  for (const [what, list] of [["column", d.columns], ["kind", d.kinds], ["label", d.labels]] as const) {
    const seen = new Set<string>();
    const twin = list.find((x) => seen.has(labelKey(x.name)) || !seen.add(labelKey(x.name)));
    if (twin) return { what, name: twin.name.trim(), key: twin.key };
  }
  return null;
}
