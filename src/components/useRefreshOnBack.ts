"use client";

import { useEffect, useRef } from "react";
import { useSafeRefresh } from "./useSafeRefresh";

/** El tablero ya se pone al día solo al montarse (canal en vivo). */
const BOARD = /^\/p\/[^/]+$/;

/**
 * «Atrás» y «Adelante» del navegador vuelven a la página de antes tal como se dejó, sin pedirla: tras cambiar o cerrar una
 * tarea desde «Mis tareas» o el Calendario, la lista seguía con el título, la fecha y la columna de antes hasta recargar.
 * Al llegar así a otra página se pide otra vez (el desplazamiento y lo desplegado se quedan como estaban).
 */
export function useRefreshOnBack(pathname: string): void {
  const refresh = useSafeRefresh();
  const shown = useRef(pathname);
  const back = useRef(false);
  useEffect(() => {
    const onPop = () => {
      // Los diálogos también usan el historial, sin cambiar de página.
      back.current = window.location.pathname !== shown.current;
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  useEffect(() => {
    if (pathname === shown.current) return;
    shown.current = pathname;
    if (!back.current) return;
    back.current = false;
    if (!BOARD.test(pathname)) refresh();
  }, [pathname, refresh]);
}
