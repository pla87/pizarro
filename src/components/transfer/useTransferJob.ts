"use client";

import { useEffect, useRef, useState } from "react";
import { useT } from "@/i18n/client";
import { SESSION_EXPIRED } from "@/components/ui/session-expired";
import { useToast } from "@/components/ui/Toast";
import { ackJob, announceQueued, fetchJob, isFinal, watchingJobs, type TransferJobView } from "./client";
import { pollJob, type TransferPollState } from "./pollJob";

const NOTHING: TransferPollState = { job: null, gone: false, trouble: null };

/**
 * Sigue el trabajo hasta que termina (ver pollJob). `onFinal` se llama una vez con el estado final (y se anota que ya
 * se vio, para que el aviso emergente no lo repita). `gone` es que ya no existe (o no es de esta persona) y `trouble`, que
 * no se puede consultar: el panel lo dice (TransferTroubleNote) en vez de dejar la barra parada.
 */
export function useTransferJob(id: string | null, onFinal?: (job: TransferJobView) => void): TransferPollState {
  const t = useT();
  const toast = useToast();
  const [state, setState] = useState<{ id: string | null } & TransferPollState>({ id: null, ...NOTHING });
  const latest = useRef({ onFinal, t, toast });
  useEffect(() => {
    latest.current = { onFinal, t, toast };
  });
  useEffect(() => {
    if (!id) return;
    watchingJobs.add(id);
    const poll = pollJob(() => fetchJob(id), (next) => {
      setState({ id, ...next });
      // Trae el botón «Iniciar sesión».
      if (next.trouble === "session") latest.current.toast(latest.current.t(SESSION_EXPIRED), "error");
      if (next.job && isFinal(next.job.status)) {
        ackJob(id);
        latest.current.onFinal?.(next.job);
      }
    });
    window.addEventListener("online", poll.retryNow);
    return () => {
      poll.stop();
      window.removeEventListener("online", poll.retryNow);
      watchingJobs.delete(id);
      // Si el panel se cierra con el trabajo aún en curso, el vigilante vuelve a consultar: no se le escapa un final justo ahora.
      announceQueued();
    };
  }, [id]);
  return state.id === id ? state : NOTHING;
}
