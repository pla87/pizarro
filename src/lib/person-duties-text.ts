// Lo que deja de funcionar al quitar, desactivar o borrar a alguien (getPersonDuties), en frases. Puro: cliente y pruebas.
import type { T } from "@/i18n/shared";

export interface PersonDuties {
  /** Columnas «Asignación a persona» a su nombre. */
  columns: { column: string; project: string }[];
  /** Proyectos cuyo informe semanal recibe. */
  reports: string[];
  /** Proyectos cuyo informe semanal programó (para otra dirección): sin su acceso tampoco sale. */
  scheduled: string[];
  /** Hay algo más en proyectos privados que quien pregunta no ve (sin nombres). */
  hidden: boolean;
  /** Proyectos privados en los que es la última persona activa: sin ella no puede entrar nadie. */
  alone?: number;
  /** Su email es el contacto público de esta instalación (Textos legales): se queda publicado. */
  contact?: boolean;
}

/** El aviso, o null si no hay nada que avisar. `self`: es quien pregunta (sale de un proyecto). */
export function dutiesWarning(t: T, duties: PersonDuties, self = false): string | null {
  const alone = duties.alone ?? 0;
  const parts = [
    stops(t, duties, self),
    alone === 1 ? t("Es la única persona activa de 1 proyecto privado: nadie podrá abrirlo mientras su cuenta y las de sus demás miembros sigan desactivadas.")
      : alone > 1 ? t("Es la única persona activa de {n} proyectos privados: nadie podrá abrirlos mientras su cuenta y las de sus demás miembros sigan desactivadas.", { n: alone })
      : null,
    !duties.contact ? null
      : self ? t("Tu email es el contacto público de la política de privacidad y seguirá publicado: cámbialo antes en Administración → Textos legales, o pídeselo a un administrador.")
        : t("Su email es el contacto público de la política de privacidad: si se va, cámbialo en Administración → Textos legales."),
  ].filter((x) => x !== null);
  return parts.length ? parts.join(" ") : null;
}

/** Lo que deja de funcionar: columnas a su nombre e informes semanales. */
function stops(t: T, duties: PersonDuties, self: boolean): string | null {
  const list = (items: string[]) => (items.length < 2 ? items.join("") : t("{a} y {b}", { a: items.slice(0, -1).join(", "), b: items[items.length - 1]! }));
  const columns = list(duties.columns.map((c) => t("«{column}» ({project})", c)));
  const projects = (names: string[]) => list(names.map((project) => t("«{project}»", { project })));
  const clauses: string[] = [];
  if (duties.columns.length === 1) clauses.push(self ? t("eres la persona de la columna {columns}", { columns }) : t("es la persona de la columna {columns}", { columns }));
  if (duties.columns.length > 1) clauses.push(self ? t("eres la persona de las columnas {columns}", { columns }) : t("es la persona de las columnas {columns}", { columns }));
  if (duties.reports.length) {
    const p = { projects: projects(duties.reports) };
    clauses.push(self ? t("recibes el informe semanal de {projects}", p) : t("recibe el informe semanal de {projects}", p));
  }
  if (duties.scheduled.length) {
    const p = { projects: projects(duties.scheduled) };
    clauses.push(self ? t("programaste el informe semanal de {projects}", p) : t("programó el informe semanal de {projects}", p));
  }
  if (!clauses.length && !duties.hidden) return null;
  let text = list(clauses);
  if (!text) text = self ? t("tienes columnas o informes semanales en proyectos que no ves") : t("tiene columnas o informes semanales en proyectos que no ves");
  else if (duties.hidden) text = t("{text} y en otros proyectos que no ves", { text });
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}. ${t("Eso dejará de funcionar hasta que se vuelva a configurar.")}`;
}
