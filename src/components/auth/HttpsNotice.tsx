"use client";

import { useSyncExternalStore } from "react";
import { useT } from "@/i18n/client";
import { insecureHere } from "./insecure-here";

const never = () => () => {};

export function HttpsNotice({ url }: { url: string }) {
  const t = useT();
  const show = useSyncExternalStore(never, () => insecureHere(window.location, window.isSecureContext), () => false);
  if (!show) return null;
  return (
    <p role="alert" className="mb-4 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
      {t("Has abierto Pizarro sin https y aquí el navegador no puede guardar la sesión: no podrás entrar. Ábrelo en")} <a className="font-medium underline" href={url}>{url}</a>.
    </p>
  );
}
