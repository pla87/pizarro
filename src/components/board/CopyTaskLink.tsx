"use client";

import { Link2 } from "lucide-react";
import { useT } from "@/i18n/client";
import { taskPath } from "@/lib/task-link";
import { copyText } from "../ui/clipboard";
import { useToast } from "../ui/Toast";

/** «Copiar enlace» de la tarea: la dirección absoluta del tablero con la tarea abierta (`/p/<proyecto>?task=<tarea>`). */
export function CopyTaskLink({ projectId, taskId }: { projectId: string; taskId: string }) {
  const t = useT();
  const toast = useToast();
  const copy = async () => {
    const ok = await copyText(new URL(taskPath(projectId, taskId), window.location.origin).toString());
    toast(ok ? t("Enlace copiado") : t("No se ha podido copiar al portapapeles."), ok ? "success" : "error");
  };
  return (
    <button type="button" className="btn-ghost w-full justify-center py-1.5 text-slate-600 md:py-1 dark:text-slate-300" onClick={() => void copy()} title={t("Copia la dirección de esta tarea: al abrirla, el tablero la muestra abierta")}>
      <Link2 size={15} /> {t("Copiar enlace")}
    </button>
  );
}
