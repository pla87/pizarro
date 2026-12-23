"use client";

import { useT } from "@/i18n/client";
import { MAX_KIND_SUBTASKS, MAX_SUBTASK_LEN, subtaskLinesOver } from "@/lib/kinds-special";

/** Bajo un cuadro de «Subtareas predefinidas»: qué líneas no se guardarán enteras. Nada si caben todas. */
export function SubtaskLinesNote({ text }: { text: string }) {
  const t = useT();
  const { extra, long } = subtaskLinesOver(text);
  if (!extra && !long) return null;
  return (
    <p className="mt-1 text-xs text-red-600 dark:text-red-400" role="alert" data-subtask-lines-note>
      {extra > 0 && (extra === 1 ? t("Sobra 1 subtarea: solo se guardan las {max} primeras.", { max: MAX_KIND_SUBTASKS }) : t("Sobran {n} subtareas: solo se guardan las {max} primeras.", { n: extra, max: MAX_KIND_SUBTASKS }))}
      {extra > 0 && long > 0 && " "}
      {long > 0 && (long === 1 ? t("1 línea pasa de {max} caracteres y se guardará cortada.", { max: MAX_SUBTASK_LEN }) : t("{n} líneas pasan de {max} caracteres y se guardarán cortadas.", { n: long, max: MAX_SUBTASK_LEN }))}
    </p>
  );
}
