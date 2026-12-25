"use client";

import { useRef } from "react";
import { useT } from "@/i18n/client";
import { useConfirm } from "./ui/ConfirmDialog";
import { useUnsavedChangesGuard } from "./useUnsavedChangesGuard";

/**
 * «Cambios sin guardar» de un diálogo con texto o formulario: devuelve la pregunta de descartarlos (`true` si no hay nada
 * que perder o se acepta) y, mientras `active`, avisa también al recargar, cerrar la pestaña o salir por un enlace
 * (useUnsavedChangesGuard). `message`: qué se ha cambiado, ya traducido. `onDiscard`: al aceptar, también por un enlace (borrar
 * el borrador).
 */
export function useConfirmDiscard(active: boolean, dirty: () => boolean, message: string, onDiscard?: () => void): () => Promise<boolean> {
  const t = useT();
  const confirm = useConfirm();
  // Una sola pregunta a la vez (Escape o clics repetidos no las apilan).
  const asking = useRef(false);
  const confirmDiscard = async (): Promise<boolean> => {
    if (asking.current) return false;
    if (!dirty()) return true;
    asking.current = true;
    const ok = await confirm({
      title: t("Cambios sin guardar"),
      message,
      confirmLabel: t("Descartar cambios"),
      cancelLabel: t("Seguir editando"),
      danger: true,
    }).catch(() => false);
    asking.current = false;
    if (ok) onDiscard?.();
    return ok;
  };
  useUnsavedChangesGuard(active, dirty, confirmDiscard);
  return confirmDiscard;
}
