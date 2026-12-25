"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { getPersonDuties } from "@/actions/projects";
import type { T } from "@/i18n/shared";
import { safeRefresh } from "@/lib/connection";
import { dutiesResultWarning } from "./personDutiesWarning";

/**
 * Lo que depende de la persona, para el diálogo de borrar su cuenta (la propia o la de otra persona); undefined mientras se
 * mira. `solo`: proyectos privados en los que está sola según la página, de los que avisa el diálogo aparte. Si la página se
 * abrió hace rato y ya son otros, se vuelve a pedir (una vez) antes de dejar borrar: el diálogo decide qué pasa con ellos.
 */
export function useDeletionWarning(t: T, userId: string, solo: number, self = false): string | null | undefined {
  const router = useRouter();
  const [warning, setWarning] = useState<string | null | undefined>(undefined);
  const [refreshing, refresh] = useTransition();
  const refreshed = useRef(false);
  useEffect(() => {
    if (refreshing) return;
    let alive = true;
    void getPersonDuties(userId).catch(() => null).then((res) => {
      if (!alive) return;
      if (res?.ok && (res.data.alone ?? 0) !== solo && !refreshed.current) {
        refreshed.current = true;
        void safeRefresh(() => refresh(() => router.refresh()), router);
        return;
      }
      setWarning(dutiesResultWarning(t, res, self, solo));
    });
    return () => {
      alive = false;
    };
  }, [t, userId, solo, self, refreshing, router]);
  return warning;
}
