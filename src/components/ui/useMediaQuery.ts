"use client";

import { useSyncExternalStore } from "react";

/** ¿Se cumple la consulta de medios? Se actualiza sola al cambiar. `onServer`: lo que se supone en el servidor. */
export function useMediaQuery(query: string, onServer = false): boolean {
  return useSyncExternalStore(
    (cb) => {
      const mq = window.matchMedia(query);
      mq.addEventListener("change", cb);
      return () => mq.removeEventListener("change", cb);
    },
    () => window.matchMedia(query).matches,
    () => onServer,
  );
}
