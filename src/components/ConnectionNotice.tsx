"use client";

import { Wifi, WifiOff } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { useT } from "@/i18n/client";
import { isOffline, SESSION_LOST_EVENT, subscribeConnection } from "@/lib/connection";
import { SESSION_EXPIRED } from "./ui/session-expired";
import { useToast } from "./ui/Toast";

const RESTORED_MS = 4000;

/**
 * Aviso fijo «Sin conexión» mientras el servidor no responde (sin red, servidor caído o reiniciándose) y «Conexión
 * recuperada» unos segundos al volver. Lo que se hace sin conexión no se guarda (cada acción lo avisa); los refrescos
 * esperan a que vuelva (lib/connection.ts).
 */
export function ConnectionNotice() {
  const t = useT();
  const toast = useToast();
  // Un refresco se ha encontrado la sesión caducada con algo a medias en la página: el aviso con «Iniciar sesión».
  useEffect(() => {
    const onLost = () => toast(t(SESSION_EXPIRED), "error");
    window.addEventListener(SESSION_LOST_EVENT, onLost);
    return () => window.removeEventListener(SESSION_LOST_EVENT, onLost);
  }, [toast, t]);
  const offline = useSyncExternalStore(subscribeConnection, isOffline, () => false);
  const [seen, setSeen] = useState(offline);
  // Vueltas de la conexión: el aviso «Conexión recuperada» de cada una dura lo suyo aunque vuelva dos veces seguidas.
  const [returns, setReturns] = useState(0);
  const [restored, setRestored] = useState(0);
  if (seen !== offline) {
    setSeen(offline);
    if (offline) setRestored(0);
    else {
      setReturns(returns + 1);
      setRestored(returns + 1);
    }
  }
  useEffect(() => {
    if (!restored) return;
    const timer = setTimeout(() => setRestored(0), RESTORED_MS);
    return () => clearTimeout(timer);
  }, [restored]);
  // Lo que ocupa (su alto y un hueco de 0,5rem), en `--connection-notice-space` de la raíz: en móvil los avisos (Toast.tsx)
  // se colocan por encima.
  const ref = useRef<HTMLDivElement>(null);
  const visible = offline || !!restored;
  useLayoutEffect(() => {
    const el = ref.current;
    if (!visible || !el) return;
    const root = document.documentElement.style;
    root.setProperty("--connection-notice-space", `${el.offsetHeight + 8}px`);
    return () => void root.removeProperty("--connection-notice-space");
  }, [visible, offline]);
  if (!visible) return null;
  // Solo informa (no hay nada que pulsar): no recibe toques, que pasan a lo que tenga debajo (tarjetas, asas, casillas).
  // En móvil va por encima de los botones flotantes de crear («+» y «Crear varias tareas», hasta 8,25rem del pie). Con
  // la barra de selección (que va a 1rem del pie y retira esos botones), por encima de ella en cualquier ancho: lo que
  // ocupa lo publica SelectionBar en `--selection-bar-space`.
  return (
    <div
      className="pointer-events-none fixed inset-x-0 bottom-[calc(env(safe-area-inset-bottom)+1rem+max(var(--selection-bar-space,0px),var(--keyboard-inset,0px)))] z-[80] flex justify-center px-4 max-md:bottom-[calc(env(safe-area-inset-bottom)+max(var(--notice-base,9rem),1rem+var(--selection-bar-space,0px),1rem+var(--keyboard-inset,0px)))]"
      role="status"
      aria-live="polite"
    >
      <div
        ref={ref}
        data-connection={offline ? "offline" : "restored"}
        className={
          offline
            ? "flex max-w-md items-center gap-2 rounded-lg bg-amber-700 px-4 py-2.5 text-sm font-medium text-white shadow-lg"
            : "flex max-w-md items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2.5 text-sm font-medium text-white shadow-lg"
        }
      >
        {offline ? <WifiOff size={16} className="shrink-0" aria-hidden /> : <Wifi size={16} className="shrink-0" aria-hidden />}
        <span>{offline ? t("Sin conexión. Lo que cambies no se guardará hasta que vuelva.") : t("Conexión recuperada")}</span>
      </div>
    </div>
  );
}
