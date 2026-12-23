"use client";

import { keepFocusNear } from "@/components/ui/keep-focus";
import { Check, MessageCircleQuestion, X } from "lucide-react";
import { useState } from "react";
import { approveAccessRequest, rejectAccessRequest } from "@/actions/access-requests";
import { Avatar } from "@/components/ui/Avatar";
import { useToast } from "@/components/ui/Toast";
import { useActionTransition } from "@/components/useActionTransition";
import { useSafeRefresh } from "@/components/useSafeRefresh";
import { useIntlLocale, useT } from "@/i18n/client";
import { formatDate } from "@/lib/format";

export interface AccessRequestItem {
  id: string;
  createdAt: string;
  user: { id: string; name: string };
  project: { id: string; name: string };
}

/**
 * «Peticiones de acceso» (arriba de Avisos, destacada): quien no ve un proyecto ha pedido entrar y un miembro (o, en uno
 * de equipo, un administrador) lo aprueba o lo rechaza aquí. Aprobar añade a la persona como miembro y le manda el email
 * de «te han añadido»; rechazar borra la petición sin avisarla.
 */
export function AccessRequestsPanel({ requests }: { requests: AccessRequestItem[] }) {
  const t = useT();
  const locale = useIntlLocale();
  const toast = useToast();
  const safeRefresh = useSafeRefresh();
  const [pending, run] = useActionTransition();
  const [gone, setGone] = useState<ReadonlySet<string>>(() => new Set());
  const [busy, setBusy] = useState<string | null>(null);
  const shown = requests.filter((r) => !gone.has(r.id));
  if (shown.length === 0) return null;

  const resolve = (r: AccessRequestItem, approve: boolean, button: HTMLElement) => {
    setBusy(r.id);
    run(async () => {
      try {
        const res = await (approve ? approveAccessRequest(r.id) : rejectAccessRequest(r.id));
        if (res.ok) {
          keepFocusNear(button);
          setGone((s) => new Set(s).add(r.id));
          toast(approve ? t("{name} ya es miembro de «{project}»", { name: r.user.name, project: r.project.name }) : t("Petición rechazada"));
        } else {
          // Ya resuelta por otra persona, o sin permiso: el refresco la quita; un error pasajero la deja para reintentar.
          toast(res.error, "error");
        }
        safeRefresh();
      } finally {
        setBusy(null);
      }
    });
  };

  return (
    <section aria-labelledby="access-requests-title" className="mb-6 rounded-xl border-2 border-amber-400 bg-amber-50 p-3 shadow-sm dark:border-amber-500/70 dark:bg-amber-500/10" data-access-requests>
      <h2 id="access-requests-title" className="mb-2 flex items-center gap-2 text-sm font-semibold text-amber-900 dark:text-amber-200">
        <span className="flex h-7 w-7 items-center justify-center rounded-full bg-amber-400 text-slate-900" aria-hidden><MessageCircleQuestion size={16} /></span>
        {t("Peticiones de acceso")}
        <span className="rounded-full bg-amber-400 px-2 text-xs font-bold text-slate-900">{shown.length}</span>
      </h2>
      <ul className="space-y-2">
        {shown.map((r) => (
          <li key={r.id} className="flex flex-wrap items-center gap-3 rounded-lg bg-white/80 px-3 py-2 dark:bg-slate-900/60" data-access-request={r.id}>
            <Avatar id={r.user.id} name={r.user.name} size="md" />
            <div className="min-w-0 flex-1 basis-48">
              <p className="text-sm">{t("{name} pide acceso a «{project}»", { name: r.user.name, project: r.project.name })}</p>
              <p className="text-xs text-slate-500">{formatDate(r.createdAt, "dateTime", locale)}</p>
            </div>
            <div className="flex shrink-0 gap-2">
              <button type="button" className="btn-primary" disabled={pending && busy === r.id} onClick={(e) => resolve(r, true, e.currentTarget)}>
                <Check size={15} /> {t("Aprobar")}
              </button>
              <button type="button" className="btn-secondary" disabled={pending && busy === r.id} onClick={(e) => resolve(r, false, e.currentTarget)}>
                <X size={15} /> {t("Rechazar")}
              </button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
