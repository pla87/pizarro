import type { FormEvent } from "react";

/**
 * Formulario que se puede enviar antes de que cargue el JavaScript (móvil con mala red): con `action`, React guarda ese
 * envío y lo hace al arrancar; solo con `onSubmit`, el navegador recargaba la página y lo escrito se perdía sin decir nada.
 * Lo escrito llega en `data` (el estado de React aún no lo tiene): los campos necesitan `name`.
 */
export function earlyForm(send: (data: FormData) => void) {
  return {
    action: send,
    onSubmit: (e: FormEvent<HTMLFormElement>) => {
      e.preventDefault(); // con la página ya cargada no pasa por `action`: React vaciaría el formulario al terminar
      send(new FormData(e.currentTarget));
    },
  };
}

/** El texto de un campo del formulario. */
export const typed = (data: FormData, name: string): string => {
  const v = data.get(name);
  return typeof v === "string" ? v : "";
};
