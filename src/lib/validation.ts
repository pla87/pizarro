import "./zod-config";
import { z } from "zod";
import { clampTitle } from "./title-clamp";
import { isHttpUrl, normalizeLinkUrl } from "./link-url";
import { cleanName, cleanTitle } from "./name-spaces";
import { isReservedName } from "./reserved-names";
import { ID_RE } from "./row-id";
import { MAX_CLIENT, MAX_COST, MAX_HOURS, plainDecimal, TASK_PRIORITIES } from "./task-fields";
import { FILE_MAX_MAX_MB, FILE_MAX_MIN_MB } from "./upload-size";
import { HEX_COLOR_RE, INPUT_COLUMN_ROLES, liveColumnRole, MAX_DESCRIPTION, MAX_TITLE, PALETTE, RELEASE_ZIP_MAX_MB, RELEASE_ZIP_MIN_MB } from "./constants";

/** Ids de fila: ver `ID_RE` (`row-id.ts`). */
export const id = z.string().regex(ID_RE, "No encontrado o sin acceso.");
export const title = z.string().overwrite(cleanTitle).min(1, "El título es obligatorio.").max(MAX_TITLE, "Máximo 210 caracteres.");
/**
 * Título de tarea: admite menciones @[Nombre](user:ID); el límite de 210 caracteres cuenta el texto visible.
 * Si es más largo no se rechaza: se recorta al máximo (sin partir emojis ni menciones). Quien llama puede saber
 * si se recortó con `clampTitle(original.trim()).clipped` (ver tasks.ts).
 */
export const taskTitle = z
  .string()
  .overwrite(cleanTitle)
  .min(1, "El título es obligatorio.")
  .transform((v) => clampTitle(v).value);
export const attachLimitMb = z
  .number("Tamaño no válido.")
  .int("Tamaño no válido.")
  .min(RELEASE_ZIP_MIN_MB, `El mínimo es ${RELEASE_ZIP_MIN_MB} MB.`)
  .max(RELEASE_ZIP_MAX_MB, `El máximo es ${RELEASE_ZIP_MAX_MB} MB.`);
export const fileMaxMb = z
  .number("Tamaño no válido.")
  .int("Tamaño no válido.")
  .min(FILE_MAX_MIN_MB, `El mínimo es ${FILE_MAX_MIN_MB} MB.`)
  .max(FILE_MAX_MAX_MB, `El máximo es ${FILE_MAX_MAX_MB} MB.`);
/** Nombre (proyecto, columna, etiqueta, tipo, persona…): los espacios repetidos o duros se guardan como uno normal, sin controles bidi, y debe tener algún carácter visible (name-spaces.ts). */
export const name = z.string().overwrite(cleanName).min(1, "El nombre es obligatorio.").max(80, "Máximo 80 caracteres.");
/** Nombre de una persona nueva: como `name`, sin los que imitan al sistema (reserved-names.ts). */
export const personName = name.refine((n) => !isReservedName(n), { message: "Ese nombre está reservado porque podría confundirse con un mensaje de Pizarro. Elige otro." });
export const description = z.string().max(MAX_DESCRIPTION, "La descripción es demasiado larga.");
/** Rol de columna recibido: uno retirado (Agenda, Entrega al cliente) se lee como «Sin rol» (liveColumnRole). */
export const columnRole = z.enum(INPUT_COLUMN_ROLES).transform(liveColumnRole);
export const color = z.enum(PALETTE).nullable();
export const hexColor = z.string().regex(HEX_COLOR_RE, "Color no válido.").transform((c) => c.toLowerCase());
export const email = z.string().trim().toLowerCase().email("Email no válido.").max(200);

/** Solo enlaces http(s): evita javascript: y similares. Sin esquema y con forma de dominio («example.com/x»), se completa con https://. */
export const linkUrl = z
  .string()
  .trim()
  .max(2000)
  .transform((v) => (v === "" ? null : normalizeLinkUrl(v)))
  .refine((v) => v === null || (v.length <= 2000 && isHttpUrl(v)), "El enlace debe empezar por http:// o https://")
  .nullable();

/** Fecha de día YYYY-MM-DD (o null para quitarla). */
export const dayIso = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha no válida.")
  // Ida y vuelta exacta: rechaza 2026-02-31 (que Date convertiría en 3 de marzo) y años absurdos.
  .refine((v) => {
    const d = new Date(`${v}T00:00:00Z`);
    const year = Number(v.slice(0, 4));
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v && year >= 1900 && year <= 2999;
  }, "Fecha no válida.")
  .nullable();

/** Teléfono en formato internacional E.164: +34600111222 (o con el prefijo escrito con «00», que se guarda con «+»). */
export const phoneE164 = z
  .string()
  .trim()
  .transform((v) => v.replace(/[\s()-]/g, "").replace(/^00/, "+"))
  .refine((v) => v === "" || /^\+[1-9]\d{7,14}$/.test(v), "Usa el formato internacional, p. ej. +34600111222.")
  .transform((v) => (v === "" ? null : v));

// --- Campos opcionales de las tareas (lib/task-fields.ts) ---

/** Decimal no negativo con hasta dos decimales (acepta coma o punto); "" o null lo quita. Sale como texto «12.50». */
function decimalField(max: number, message: string) {
  return z
    .union([z.string(), z.number()])
    .nullable()
    .transform((val, ctx) => {
      if (val === null) return null;
      const raw = typeof val === "number" ? String(val) : plainDecimal(val);
      if (raw === "") return null;
      if (!/^\d{1,10}(\.\d{1,2})?$/.test(raw) || Number(raw) > max) {
        ctx.addIssue({ code: "custom", message });
        return z.NEVER;
      }
      return Number(raw).toFixed(2);
    });
}
export const taskCost = decimalField(MAX_COST, "El coste debe ser un importe entre 0 y 9.999.999.999,99, sin símbolos. Por ejemplo: 1234,56.");
export const taskHours = decimalField(MAX_HOURS, "Las horas deben ser un número entre 0 y 99.999,99. Por ejemplo: 7,5.");
export const taskPriority = z.enum(TASK_PRIORITIES).nullable();
export const taskClient = z
  .string()
  .trim()
  .max(MAX_CLIENT, "El cliente admite como máximo 120 caracteres.")
  .transform((c) => (c === "" ? null : c))
  .nullable();
