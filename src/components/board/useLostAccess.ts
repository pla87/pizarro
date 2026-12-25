"use client";

import { useCallback, useEffect, useRef } from "react";
import { useT } from "@/i18n/client";
import { whatIsLost } from "@/lib/project-access-check";
import { useToast } from "../ui/Toast";
import { copyTypedAction, typedNow } from "./typedText";

/** Si el tablero sigue ahí tanto rato después de avisar (le han devuelto el acceso), se puede volver a avisar. */
const TOLD_MS = 30_000;

/**
 * Devuelve la comprobación que hace el tablero cuando su canal en vivo se corta o se rechaza: si el servidor confirma que
 * la persona ya no tiene acceso al proyecto (se lo han quitado o lo han borrado), se le dice, con lo que tuviera escrito
 * sin guardar para copiarlo, y se pide la página otra vez: el servidor la cambia por «No tienes acceso a este proyecto».
 * Sin sesión (la ha cerrado en otro sitio, o han desactivado o borrado su cuenta), también se pide: lleva al acceso o, con
 * algo a medias, avisa de que la sesión ha caducado y espera (lib/connection.ts). Si no, el tablero seguía a la vista.
 */
export function useLostAccess(projectId: string, refresh: () => void): () => void {
  const t = useT();
  const toast = useToast();
  const busy = useRef(false);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  return useCallback(() => {
    if (busy.current) return;
    busy.current = true;
    void whatIsLost(projectId).then((lost) => {
      if (!lost || !alive.current) {
        busy.current = false;
        return;
      }
      setTimeout(() => (busy.current = false), TOLD_MS);
      if (lost === "session") return refresh();
      const text = typedNow();
      // Con algo que copiar no caduca: el campo donde se escribió desaparece con el tablero.
      toast(t("Ya no tienes acceso a este proyecto."), "error", text ? copyTypedAction(text, toast, t) : undefined, { sticky: !!text });
      refresh();
    });
  }, [projectId, refresh, t, toast]);
}
