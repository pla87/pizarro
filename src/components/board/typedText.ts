// Lo escrito que no se ha podido guardar no se pierde: el aviso del fallo lleva «Copiar tu texto».
import type { T } from "@/i18n/shared";
import type { useToast } from "@/components/ui/Toast";
import { copyText } from "@/components/ui/clipboard";
import { isSessionExpiredMessage } from "@/components/ui/session-expired";

type ShowToast = ReturnType<typeof useToast>;

/** Botón «Copiar tu texto» de un aviso. */
export const copyTypedAction = (text: string, toast: ShowToast, t: T) => ({
  label: t("Copiar tu texto"),
  onClick: () => void copyText(text).then((ok) => ok && toast(t("Copiado al portapapeles"))),
});

/** Aviso de un guardado rechazado cuyo campo ya se ha cerrado (renombrar en la tarjeta o en la lista de subtareas). */
export function toastTypedNotSaved(text: string, error: string, toast: ShowToast, t: T): void {
  const action = copyTypedAction(text, toast, t);
  // El de sesión caducada lleva siempre «Iniciar sesión» en lugar de otro botón: el texto va en un aviso aparte.
  if (isSessionExpiredMessage(error, t)) {
    toast(error, "error");
    toast(t("Lo que has escrito no se ha guardado."), "error", action);
  } else toast(error, "error", action);
}
