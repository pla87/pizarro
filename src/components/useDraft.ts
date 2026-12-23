import { useState } from "react";

/**
 * Campo de un formulario que se guarda con «Guardar»: lo que se escribe, y el valor guardado que se está viendo. Mientras
 * nadie lo toca, sigue al valor guardado cuando la página se refresca (otra persona lo ha cambiado); si se ha tocado, se
 * queda lo escrito. `changed` dice si hay que mandarlo: lo que no se ha tocado no se manda, para no deshacer el cambio de otra persona.
 */
export function useDraft(saved: string): { value: string; set: (v: string) => void; changed: boolean } {
  const [seen, setSeen] = useState(saved);
  const [value, set] = useState(saved);
  if (saved !== seen) {
    setSeen(saved);
    if (value === seen) set(saved);
  }
  return { value, set, changed: value !== saved };
}
