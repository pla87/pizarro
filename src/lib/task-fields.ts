// Campos opcionales de las tareas: cada proyecto activa los que necesita (Project.taskFields).
// Sin dependencias de Node: lo usan el servidor y el cliente.

export const TASK_FIELDS = ["cost", "hours", "priority", "client", "startDate"] as const;
export type TaskFieldKey = (typeof TASK_FIELDS)[number];

/** Deja solo claves válidas, sin repetir y en el orden canónico. */
export function normalizeTaskFields(keys: readonly string[]): TaskFieldKey[] {
  return TASK_FIELDS.filter((f) => keys.includes(f));
}

export const TASK_FIELD_LABEL: Record<TaskFieldKey, string> = {
  cost: "Coste",
  hours: "Horas estimadas y reales",
  priority: "Prioridad",
  client: "Cliente",
  startDate: "Fecha de inicio",
};

export const TASK_PRIORITIES = ["BAJA", "MEDIA", "ALTA", "URGENTE"] as const;
export type TaskPriorityValue = (typeof TASK_PRIORITIES)[number];

export const PRIORITY_LABEL: Record<TaskPriorityValue, string> = { BAJA: "Baja", MEDIA: "Media", ALTA: "Alta", URGENTE: "Urgente" };
/** Fondo de la insignia (texto blanco encima: todos con 4,5:1 o más); URGENTE y ALTA llaman más la atención. */
export const PRIORITY_COLOR: Record<TaskPriorityValue, string> = { BAJA: "#64748b", MEDIA: "#2563eb", ALTA: "#b45309", URGENTE: "#dc2626" };

/** Nombres de cada prioridad en otras herramientas, en español e inglés: en minúsculas, sin tildes, espacios ni signos. */
const PRIORITY_NAMES = new Map<string, TaskPriorityValue>([
  ...["urgente", "urgent", "critica", "critico", "critical", "bloqueante", "blocker", "maxima", "masalta", "muyalta", "highest", "veryhigh"].map((n) => [n, "URGENTE"] as const),
  ...["alta", "high", "mayor", "major", "importante", "important"].map((n) => [n, "ALTA"] as const),
  ...["media", "medium", "normal", "moderate"].map((n) => [n, "MEDIA"] as const),
  ...["baja", "low", "menor", "minor", "minima", "trivial", "masbaja", "muybaja", "lowest", "verylow"].map((n) => [n, "BAJA"] as const),
]);

/** Prioridad por su nombre («Más alta», «highest», «Low»…), o undefined si no se reconoce. */
export function priorityByName(raw: string): TaskPriorityValue | undefined {
  return PRIORITY_NAMES.get(raw.slice(0, 100).normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]/g, ""));
}

export const MAX_CLIENT = 120;
export const MAX_COST = 9_999_999_999.99;
export const MAX_HOURS = 99_999.99;
/** Paso de los campos de horas (cuartos de hora). */
export const HOURS_STEP = 0.25;

/** Valores opcionales de una tarea (decimales como texto «12.50» para no perder precisión). */
export interface TaskFieldValues {
  cost: string | null;
  costPaid: boolean;
  estimatedHours: string | null;
  actualHours: string | null;
  priority: TaskPriorityValue | null;
  client: string | null;
  startDate: string | null;
}

/** ¿La fecha de inicio es posterior a la fecha límite? (solo si hay las dos). */
export function startAfterDue(start: string | null | undefined, due: string | null | undefined): boolean {
  return Boolean(start && due && start > due);
}

/** Campos de tarea que gobierna cada interruptor. */
export const FIELD_COLUMNS: Record<TaskFieldKey, (keyof TaskFieldValues)[]> = {
  cost: ["cost", "costPaid"],
  hours: ["estimatedHours", "actualHours"],
  priority: ["priority"],
  client: ["client"],
  startDate: ["startDate"],
};

/**
 * Lo escrito en un importe u horas, con punto decimal: admite coma o punto y también separador de miles si hay decimales
 * («1.234,56», «1,234.56»). «1.234» a secas se queda como está (no pasa la validación): puede ser mil doscientos o uno y pico.
 */
export function plainDecimal(raw: string): string {
  const s = raw.trim();
  if (/^\d{1,3}(\.\d{3})+,\d{1,2}$/.test(s)) return s.replaceAll(".", "").replace(",", ".");
  if (/^\d{1,3}(,\d{3})+\.\d{1,2}$/.test(s)) return s.replaceAll(",", "");
  return s.replace(",", ".");
}

/** Importe con símbolo del euro y formato del idioma: 1.234,50 €. */
export function formatEuro(value: string | number | null | undefined, locale = "es-ES"): string {
  if (value === null || value === undefined || value === "") return "";
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return "";
  return new Intl.NumberFormat(locale, { style: "currency", currency: "EUR" }).format(n);
}

/** Suma de importes decimales en céntimos enteros (sin errores de coma flotante). */
export function sumCents(values: readonly (string | number | null | undefined)[]): number {
  let cents = 0;
  for (const v of values) {
    if (v === null || v === undefined || v === "") continue;
    cents += Math.round(Number(v) * 100);
  }
  return cents;
}

export const centsToAmount = (cents: number): string => (cents / 100).toFixed(2);

/** Horas en texto corto: 1,5 / 2. */
export function formatHours(value: string | number | null | undefined, locale = "es-ES"): string {
  if (value === null || value === undefined || value === "") return "";
  const n = Number(value);
  return Number.isFinite(n) ? new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(n) : "";
}

/** Pagado / pendiente / total (céntimos) del coste de unas tareas; las que no tienen coste no cuentan. */
export function budgetSummary(tasks: readonly { cost: string | null; costPaid: boolean }[]): { paid: number; pending: number; total: number; count: number } {
  const priced = tasks.filter((t) => t.cost !== null);
  const total = sumCents(priced.map((t) => t.cost));
  const paid = sumCents(priced.filter((t) => t.costPaid).map((t) => t.cost));
  return { paid, pending: total - paid, total, count: priced.length };
}

/**
 * Campo de media columna que, en la rejilla de dos columnas, se quedaría sin pareja justo antes del Coste (que ocupa la
 * fila entera) y dejaría la celda de su derecha vacía: ese campo pasa a ocupar la fila entera. `before` son los campos de
 * media columna que van delante del grupo en la misma rejilla (en el detalle, la fecha límite: "due"), y `startFirst`,
 * si la fecha de inicio va al principio del grupo (en el detalle) y no al final. null si no queda ninguno suelto. Se
 * calcula por posición, no con grid-flow-dense: ese reordena las celdas a la vista y el tabulador ya no seguiría el orden.
 */
export function loneHalfBeforeCost(enabled: readonly TaskFieldKey[], { before = [], startFirst = false }: { before?: readonly string[]; startFirst?: boolean } = {}): string | null {
  if (!enabled.includes("cost")) return null;
  const halves = [...before, ...(["startDate", "priority", "client"] as const).filter((k) => enabled.includes(k) && (k !== "startDate" || startFirst))];
  return halves.length % 2 ? halves.at(-1)! : null;
}
