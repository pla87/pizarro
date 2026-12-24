import { useSyncExternalStore } from "react";

/**
 * ¿La pestaña está a la vista? Oculta (otra pestaña delante, ventana minimizada) no mantiene abierto el canal en vivo:
 * por HTTP/1.1 (red local sin TLS) el navegador solo abre 6 conexiones por servidor, y con 6 pestañas abiertas cada canal
 * ocupaba una y la séptima ya no cargaba ni guardaba nada.
 */
export function usePageVisible(): boolean {
  return useSyncExternalStore(
    (cb) => {
      document.addEventListener("visibilitychange", cb);
      return () => document.removeEventListener("visibilitychange", cb);
    },
    () => document.visibilityState !== "hidden",
    () => true,
  );
}
