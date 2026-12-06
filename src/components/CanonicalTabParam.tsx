"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/**
 * La página se abrió con otro nombre de una pestaña («?tab=board», «?tab=plantillas»): ya se pinta la buena, y aquí solo
 * se corrige la dirección a su id conservando el resto de parámetros y el ancla (`#labels`). Un redirect del servidor no
 * ve el ancla y la perdía.
 *
 * Con el enrutador de Next (`router.replace`) y no con `history.replaceState`: cambiar la búsqueda por fuera deja al
 * enrutador con la página guardada para `?tab=board` y la dirección en `?tab=tablero`, y el siguiente `router.refresh()`
 * (guardar cualquier cosa de la pestaña) no casaba: volvía a montar la página arriba del todo y, si a la vez se cerraba
 * un diálogo, recargaba el documento entero. `scroll: false`: el ancla ya la ha llevado el navegador a su sitio.
 */
export function CanonicalTabParam({ tab }: { tab: string }) {
  const router = useRouter();
  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.get("tab") === tab) return;
    url.searchParams.set("tab", tab);
    router.replace(`${url.pathname}${url.search}${url.hash}`, { scroll: false });
  }, [tab, router]);
  return null;
}
