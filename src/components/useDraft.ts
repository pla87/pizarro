import { useState, type Dispatch, type SetStateAction } from "react";
import { mergeToggles } from "@/lib/changed-fields";

/**
 * Campo de un formulario que se guarda con «Guardar»: lo que se escribe, y el valor guardado que se está viendo. Mientras
 * nadie lo toca, sigue al valor guardado cuando la página se refresca (otra persona lo ha cambiado); si se ha tocado, se
 * queda lo escrito. `changed` dice si hay que mandarlo: lo que no se ha tocado no se manda, para no deshacer el cambio de otra persona.
 */
export function useDraft<T extends string>(saved: T): { value: T; set: (v: T) => void; changed: boolean } {
  const [seen, setSeen] = useState(saved);
  const [value, set] = useState(saved);
  if (saved !== seen) {
    setSeen(saved);
    if (value === seen) set(saved);
  }
  return { value, set, changed: value !== saved };
}

/**
 * Casillas en grupo que se guardan con «Guardar». Cuando la página se refresca con otras (las ha cambiado otra persona), entran
 * las suyas y se conserva lo marcado aquí sin guardar.
 */
export function useToggleDraft<T>(saved: T[]): [T[], (next: T[]) => void] {
  const [seen, setSeen] = useState(saved);
  const [value, set] = useState(saved);
  if (saved !== seen) {
    setSeen(saved);
    set(mergeToggles(saved, value, seen));
  }
  return [value, set];
}

/** Lista o ajuste que se guarda al momento, sin nada pendiente: se cambia aquí y, al refrescarse la página, manda el servidor. */
export function useServerState<T>(saved: T): [T, Dispatch<SetStateAction<T>>] {
  const [shown, setShown] = useState(saved);
  const [value, set] = useState(saved);
  if (saved !== shown) {
    setShown(saved);
    set(saved);
  }
  return [value, set];
}
