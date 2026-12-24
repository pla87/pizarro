"use client";

import { Clock, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { dismissClockNotice } from "@/actions/clock-notice";
import { useToast } from "@/components/ui/Toast";
import { useActionTransition } from "@/components/useActionTransition";
import { useT } from "@/i18n/client";

/** Aviso de que el reloj del servidor ha dado un salto (lib/clock-watch.ts). Las fechas llegan ya escritas, en la zona de la app. */
export function ClockNotice({ jumps, seen, now }: { jumps: { from: string; to: string }[]; /** Los mismos, como están guardados. */ seen: { from: string; to: string }[]; now: string }) {
  const t = useT();
  const router = useRouter();
  const toast = useToast();
  const [pending, start] = useActionTransition();
  return (
    <div role="alert" data-testid="clock-notice" className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100">
      <Clock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="font-medium">{t("El reloj del servidor ha dado un salto.")}</p>
        <ul className="text-xs">
          {jumps.map((j) => <li key={j.from + j.to}>{t("Tocaba {from} y pasó a marcar {to}.", j)}</li>)}
        </ul>
        <p className="mt-1 text-xs opacity-80">
          {t("Ahora marca {now}. Si no es la hora buena, corrígela en el servidor: los avisos, las copias y los plazos van con ella. Lo que se guardó mientras iba mal conserva esa fecha.", { now })}
        </p>
      </div>
      <button
        type="button"
        className="rounded p-1 hover:bg-amber-100 dark:hover:bg-amber-900/50"
        aria-label={t("Quitar este aviso")}
        title={t("Quitar este aviso")}
        disabled={pending}
        onClick={() => start(async () => {
          const res = await dismissClockNotice(seen);
          if (!res.ok) return toast(res.error, "error");
          router.refresh();
        })}
      >
        <X className="h-4 w-4" aria-hidden />
      </button>
    </div>
  );
}
