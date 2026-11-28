"use client";

import { Check, MessageCircleQuestion } from "lucide-react";
import { useState } from "react";
import { requestProjectAccess } from "@/actions/access-requests";
import { useActionTransition } from "@/components/useActionTransition";
import { useT } from "@/i18n/client";
import { taskIdFromHash } from "@/lib/task-link";

/** «Pedir acceso» de la pantalla sin acceso; una vez pedido, el aviso de que se ha pedido (sin botón). */
export function RequestAccessButton({ projectId, taskId, requested: already }: { projectId: string; taskId: string | null; requested: boolean }) {
  const t = useT();
  const [requested, setRequested] = useState(already);
  const [error, setError] = useState<string | null>(null);
  const [pending, run] = useActionTransition(setError);
  if (requested) {
    return (
      <p role="status" className="flex max-w-md items-center gap-2 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-sm text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200">
        <Check size={16} className="shrink-0" /> {t("Ya has pedido acceso. Cuando un miembro lo apruebe, podrás entrar con este mismo enlace.")}
      </p>
    );
  }
  return (
    <div className="flex flex-col items-center gap-2">
      <button
        type="button"
        className="btn-primary"
        disabled={pending}
        onClick={() => {
          setError(null);
          run(async () => {
            const res = await requestProjectAccess(projectId, taskId ?? taskIdFromHash(window.location.hash));
            if (res.ok) setRequested(true);
            else setError(res.error);
          });
        }}
      >
        <MessageCircleQuestion size={16} /> {t("Pedir acceso")}
      </button>
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
    </div>
  );
}
