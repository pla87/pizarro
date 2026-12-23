import { useEffect, useState } from "react";
import { useT } from "@/i18n/client";
import { useToast } from "../ui/Toast";

interface Pick {
  /** Cómo se llama en el aviso («responsable», «entregable»…), ya traducido. */
  what: string;
  /** Lo elegido ya no está en las opciones del proyecto. */
  gone: boolean;
  /** Lo quita (o lo cambia por otro que exista). */
  drop: () => void;
}

/**
 * Opciones elegidas en «Nueva tarea» o «Varias tareas» que otra persona ha quitado del proyecto con el diálogo abierto (o
 * que traía un borrador antiguo): el selector enseñaba otra cosa, pero se seguía enviando la quitada y crear fallaba
 * siempre. Se quitan durante el dibujo y se dice cuáles. `drop` debe dejar `gone` en falso.
 */
export function useDropGone(picks: Pick[]): void {
  const t = useT();
  const toast = useToast();
  const [lost, setLost] = useState<string[] | null>(null);
  const gone = picks.filter((p) => p.gone);
  if (gone.length) {
    for (const p of gone) p.drop();
    setLost(gone.map((p) => p.what));
  }
  useEffect(() => {
    if (lost) toast(t("Ya no está en el proyecto lo que habías elegido en: {what}. Revísalo antes de crear.", { what: lost.join(", ") }), "error");
  }, [lost, toast, t]);
}
