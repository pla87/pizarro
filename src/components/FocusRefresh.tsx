"use client";

import { useEffect, useRef } from "react";
import { shouldRefreshOnFocus } from "@/lib/focus-refresh";
import { useSafeRefresh } from "./useSafeRefresh";

/**
 * Páginas sin canal en vivo (Releases, Mis tareas, Calendario, Documentación): al volver a la pestaña o a la ventana se piden otra vez, por
 * si otra persona ha cambiado algo, con el mínimo de un minuto del tablero sin canal (lib/focus-refresh.ts). Es un
 * `router.refresh()`: los filtros, el desplazamiento, lo desplegado y lo que se está escribiendo se quedan como están. Con un
 * diálogo abierto no se refresca, como en el tablero; `withDialog`: sí (el visor de Documentación es un diálogo, y su título
 * y sus fechas salen de la lista). No pinta nada; va en la página de servidor, así que se vuelve a
 * dibujar cada vez que llegan datos (también por un guardado de aquí).
 */
export function FocusRefresh({ withDialog = false }: { withDialog?: boolean }): null {
  const refresh = useSafeRefresh();
  // Con la hora del reloj: `performance.now()` se para mientras el equipo está suspendido, y volver de ahí es lo corriente.
  const syncedAt = useRef(0);
  useEffect(() => {
    syncedAt.current = Date.now();
  });
  useEffect(() => {
    const onReturn = () => {
      if (document.visibilityState !== "visible" || (!withDialog && document.querySelector("[role=dialog]"))) return;
      if (!shouldRefreshOnFocus({ sinceSyncMs: Math.abs(Date.now() - syncedAt.current), channelOpen: false, channelGap: false })) return;
      // Ya, sin esperar a los datos: al volver llegan los dos eventos seguidos.
      syncedAt.current = Date.now();
      refresh();
    };
    window.addEventListener("focus", onReturn);
    document.addEventListener("visibilitychange", onReturn);
    return () => {
      window.removeEventListener("focus", onReturn);
      document.removeEventListener("visibilitychange", onReturn);
    };
  }, [refresh, withDialog]);
  return null;
}
