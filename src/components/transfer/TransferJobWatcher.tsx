"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { useT } from "@/i18n/client";
import { useToast } from "@/components/ui/Toast";
import { TRANSFER_QUEUED_EVENT, ackJob, claimNotice, isFinal, shownJobs, watchingJobs, type TransferJobView } from "./client";
import { importIssueCount } from "./ImportIssues";
import { downloadUrl } from "./TransferJobs";
import { useSafeRefresh } from "@/components/useSafeRefresh";

const POLL_MS = 4000;

/**
 * Avisa con un aviso emergente de que una exportación o importación terminó cuando la persona ya cerró su diálogo (o
 * cambió de página). Al cargar, mira lo pendiente; mientras algo siga en curso, consulta cada pocos segundos.
 */
export function TransferJobWatcher() {
  const t = useT();
  const toast = useToast();
  const router = useRouter();
  const safeRefresh = useSafeRefresh();
  const latest = useRef({ t, toast, router });
  useEffect(() => {
    latest.current = { t, toast, router };
  });
  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    // Fallos seguidos (sin red, un 503 durante un despliegue): se reintenta, cada vez más despacio y no para siempre.
    let failures = 0;
    const check = async () => {
      clearTimeout(timer);
      let jobs: TransferJobView[] = [];
      let failed = false;
      try {
        const res = await fetch("/api/transfer-jobs?pending=1", { cache: "no-store" });
        if (res.ok) jobs = ((await res.json()) as { jobs: TransferJobView[] }).jobs;
        else failed = res.status >= 500;
      } catch {
        failed = true;
      }
      if (stopped) return;
      if (failed) {
        // Sin esto, tras un fallo nadie avisaba de que la exportación estaba lista hasta recargar.
        if (++failures <= 10) timer = setTimeout(check, POLL_MS * Math.min(2 ** failures, 16));
        return;
      }
      failures = 0;
      const { t, toast, router } = latest.current;
      for (const job of jobs) {
        if (!isFinal(job.status) || job.notified || shownJobs.has(job.id) || watchingJobs.has(job.id) || job.status === "EXPIRED") continue;
        // Con varias pestañas abiertas, solo una enseña el aviso.
        if (!(await claimNotice(job.id))) continue;
        if (stopped) return;
        ackJob(job.id);
        if (job.status === "FAILED") {
          // Un fallo inesperado guarda como error el mismo texto del aviso: no se repite.
          const head = job.kind === "EXPORT" ? t("No se pudo exportar el proyecto.") : t("No se pudo importar el proyecto.");
          toast(job.error && job.error !== head ? `${head} ${job.error}` : head, "error");
        } else if (job.kind === "EXPORT") {
          toast(t("Exportación lista: ya puedes descargarla."), "success", { label: t("Descargar"), onClick: () => { window.location.href = downloadUrl(job.id); } });
        } else {
          const name = job.result && "counts" in job.result ? job.result.name : "";
          safeRefresh();
          // Lo que no ha entrado se lee en la lista de importaciones: con el diálogo cerrado no se había dicho.
          const issues = job.result && "warnings" in job.result ? importIssueCount(job.result) : 0;
          toast(issues ? t("Proyecto «{name}» importado, pero algo no ha entrado. Está en Nuevo proyecto → Importar desde un archivo → Importaciones recientes.", { name }) : t("Proyecto «{name}» importado.", { name }), issues ? "info" : "success", job.projectId ? { label: t("Abrir proyecto"), onClick: () => router.push(`/p/${job.projectId}`) } : undefined);
        }
      }
      if (jobs.some((j) => !isFinal(j.status))) timer = setTimeout(check, POLL_MS);
    };
    void check();
    const onQueued = () => void check();
    window.addEventListener(TRANSFER_QUEUED_EVENT, onQueued);
    return () => {
      stopped = true;
      clearTimeout(timer);
      window.removeEventListener(TRANSFER_QUEUED_EVENT, onQueued);
    };
  }, [safeRefresh]);
  return null;
}
