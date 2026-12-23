"use client";

import { RefreshCw, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useT } from "@/i18n/client";
import { pageIsHeld } from "@/lib/leave-guard";
import { NEW_VERSION_EVENT } from "@/lib/stale-action";

const CHECK_MS = 5 * 60_000;
/** Al volver a la pestaña: como mucho una comprobación cada 30 s (fuera de la periódica). */
const RETURN_MIN_MS = 30_000;
const BUILD = process.env.NEXT_PUBLIC_BUILD_ID ?? "";

/** ¿Hay algo a medias (un modal abierto, un campo con foco o una subida en cola)? Entonces no se recarga sola. */
export function busy(): boolean {
  const active = document.activeElement as HTMLElement | null;
  return pageIsHeld() || !!document.querySelector("[role=dialog]") || !!active?.closest("input, textarea, select, [contenteditable=true]");
}

/** Recarga la página una vez (no más de una cada 30 s, para no entrar en bucle). */
export function reloadForNewVersion(): boolean {
  try {
    const last = Number(sessionStorage.getItem("pzReloadAt") ?? 0);
    if (Date.now() - last < 30_000) return false;
    sessionStorage.setItem("pzReloadAt", String(Date.now()));
  } catch {
    // Sin sessionStorage se recarga igualmente.
  }
  window.location.reload();
  return true;
}

/** «Ahora no»: el aviso tapa la cabecera del diálogo en el móvil; quitado, vuelve a salir pasado este rato. */
const SNOOZE_MS = 10 * 60_000;

/**
 * Tras un despliegue, una pestaña abierta tiene el código anterior y sus acciones ya no existen en
 * el servidor. Se comprueba la versión al volver a la pestaña (como mucho una vez cada 30 s) y cada 5 minutos: si ha
 * cambiado, se recarga sola cuando no hay nada a medias o se ofrece un botón para hacerlo.
 */
export function VersionWatcher() {
  const t = useT();
  const [outdated, setOutdated] = useState(false);
  const quietUntil = useRef(0);

  useEffect(() => {
    if (!BUILD || BUILD.endsWith("-dev")) return;
    let stale = false;
    // Al volver a la pestaña llegan dos eventos seguidos (visibilitychange y focus), y alternar ventanas los repite: una
    // sola petición a la vez y, al volver, no más de una cada 30 s desde la última respuesta.
    let checking = false;
    let answeredAt = -Infinity;
    const check = async (onReturn = false) => {
      if (document.visibilityState !== "visible") return;
      if (!stale) {
        if (checking || (onReturn && performance.now() - answeredAt < RETURN_MIN_MS)) return;
        checking = true;
        try {
          const res = await fetch("/api/version", { cache: "no-store" });
          const { build } = (await res.json()) as { build: string };
          answeredAt = performance.now();
          stale = !!build && build !== BUILD;
        } catch {
          return;
        } finally {
          checking = false;
        }
      }
      if (!stale) return;
      if (!busy()) reloadForNewVersion();
      else if (Date.now() >= quietUntil.current) setOutdated(true);
    };
    const onReturn = () => void check(true);
    // Una acción ha fallado por ser de una versión anterior: se avisa ya, sin recargar (puede haber texto sin guardar).
    const onStale = () => setOutdated(true);
    window.addEventListener(NEW_VERSION_EVENT, onStale);
    const timer = setInterval(() => void check(), CHECK_MS);
    document.addEventListener("visibilitychange", onReturn);
    window.addEventListener("focus", onReturn);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onReturn);
      window.removeEventListener("focus", onReturn);
      window.removeEventListener(NEW_VERSION_EVENT, onStale);
    };
  }, []);

  if (!outdated) return null;
  // `aria-live`: además de anunciarse, sigue activo con un diálogo abierto (inertBackground, Modal.tsx).
  return (
    <div role="status" aria-live="polite" className="fixed inset-x-3 top-[calc(env(safe-area-inset-top)+0.75rem)] z-[60] mx-auto flex max-w-md items-center gap-2 rounded-xl border border-brand-200 bg-white p-2 pl-3 text-sm shadow-xl dark:border-brand-500/40 dark:bg-slate-900">
      <span className="flex-1">{t("Hay una versión nueva de Pizarro. Recarga para seguir.")}</span>
      <button className="btn-primary px-2.5 py-1.5" onClick={() => window.location.reload()}>
        <RefreshCw size={15} /> {t("Recargar")}
      </button>
      <button type="button" className="btn-icon" aria-label={t("Ahora no")} title={t("Ahora no")} onClick={() => { quietUntil.current = Date.now() + SNOOZE_MS; setOutdated(false); }}>
        <X size={16} />
      </button>
    </div>
  );
}
