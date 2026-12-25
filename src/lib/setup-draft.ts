// Lo escrito en el asistente de instalación, para que recargar la página no obligue a empezar de cero. Se guarda solo en la
// pestaña (sessionStorage: se va al cerrarla) y nunca lleva el código de configuración ni la contraseña: por eso, al volver,
// se pide otra vez el código y se sigue por donde se iba.
import type { Locale } from "@/i18n/core";
import { matchTimeZone } from "./time-zones";

const KEY = "pz-setup";

export interface SetupDraft {
  step: number;
  lang: Locale;
  orgName: string;
  /** null: la propuesta (la del navegador), sin elegir otra. */
  timeZone: string | null;
  adminName: string;
  adminEmail: string;
}

/** Solo estos campos, uno a uno: un campo nuevo del asistente no se guarda sin decidirlo aquí. */
export function setupDraftJson(d: SetupDraft): string {
  return JSON.stringify({ step: d.step, lang: d.lang, orgName: d.orgName, timeZone: d.timeZone, adminName: d.adminName, adminEmail: d.adminEmail });
}

/** Lo guardado, o null si no hay nada que valga. Como mucho, el paso 3: allí hay que volver a escribir la contraseña. */
export function parseSetupDraft(raw: string | null, zones: readonly string[]): SetupDraft | null {
  if (!raw) return null;
  try {
    const d = JSON.parse(raw) as Record<string, unknown>;
    if (typeof d.step !== "number" || !(d.step >= 2)) return null;
    const text = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");
    return {
      step: Math.min(3, Math.floor(d.step)),
      lang: d.lang === "en" ? "en" : "es",
      orgName: text(d.orgName, 80),
      timeZone: matchTimeZone(text(d.timeZone, 100), zones),
      adminName: text(d.adminName, 100),
      adminEmail: text(d.adminEmail, 200),
    };
  } catch {
    return null;
  }
}

export function readSetupDraft(zones: readonly string[]): SetupDraft | null {
  try {
    return parseSetupDraft(sessionStorage.getItem(KEY), zones);
  } catch {
    return null; // sin almacenamiento no hay nada que recuperar
  }
}

/** null lo borra (instalación terminada). */
export function writeSetupDraft(draft: SetupDraft | null): void {
  try {
    if (draft) sessionStorage.setItem(KEY, setupDraftJson(draft));
    else sessionStorage.removeItem(KEY);
  } catch {
    // Sin almacenamiento (modo privado, cuota): recargar empieza de nuevo, como antes.
  }
}

/** La zona horaria del navegador, si está en la lista. */
export function browserTimeZone(zones: readonly string[]): string | null {
  return matchTimeZone(Intl.DateTimeFormat().resolvedOptions().timeZone ?? "", zones);
}
