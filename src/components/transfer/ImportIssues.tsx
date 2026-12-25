"use client";

import { useT } from "@/i18n/client";
import { personLine } from "@/lib/person-line";

/** Lo que una importación no ha podido traer: personas sin emparejar y avisos (ya traducidos). */
export interface ImportIssuesData {
  source?: "pizarro" | "trello" | "csv";
  unmappedUsers: { name: string; email: string }[];
  warnings: string[];
}

export const importIssueCount = (s: ImportIssuesData): number => s.unmappedUsers.length + s.warnings.length;

/** En el resumen de la importación y en «Importaciones recientes» (quien cerró el diálogo solo la ve ahí). */
export function ImportIssues({ summary }: { summary: ImportIssuesData }) {
  const t = useT();
  const foreign = summary.source === "trello" || summary.source === "csv";
  return (
    <>
      {summary.unmappedUsers.length > 0 && (
        <div className="text-sm">
          <p className="font-medium">{foreign ? t("Responsables sin emparejar ({n})", { n: summary.unmappedUsers.length }) : t("Personas sin emparejar ({n})", { n: summary.unmappedUsers.length })}</p>
          <p className="mt-0.5 text-xs text-slate-500">
            {foreign
              ? t("No hay un usuario activo con ese email o nombre (o el proyecto es privado), así que sus tareas quedan sin asignar y el nombre figura en la descripción.")
              : t("No hay un usuario activo con el mismo email (o el proyecto es privado), así que sus tarjetas quedan sin asignar y sus comentarios conservan el nombre original.")}
          </p>
          <ul className="mt-1 max-h-32 list-disc overflow-y-auto pl-5 text-xs">
            {summary.unmappedUsers.map((u, i) => <li key={`${i}|${u.name}|${u.email}`}>{personLine(u)}</li>)}
          </ul>
        </div>
      )}
      {summary.warnings.length > 0 && (
        <div className="text-sm">
          <p className="font-medium">{foreign ? t("Cosas que no se pudieron importar") : t("Advertencias")}</p>
          <ul className="mt-1 max-h-32 list-disc overflow-y-auto pl-5 text-xs">
            {summary.warnings.map((w, i) => <li key={i}>{w}</li>)}
          </ul>
        </div>
      )}
    </>
  );
}
