"use client";

import { useEffect, useRef } from "react";
import { useT } from "@/i18n/client";
import { sessionEnded, whatIsLost } from "@/lib/project-access-check";
import { announceUnreadCount } from "@/lib/unread-core";
import { copyTypedAction, typedNow } from "../board/typedText";
import { useToast } from "../ui/Toast";
import { usePageVisible } from "../ui/usePageVisible";
import { useSafeRefresh } from "../useSafeRefresh";

/** Espera antes de volver a abrir el canal que el servidor ha rechazado: cada vez más (la sesión puede haber terminado). */
const REOPEN_MS = [5_000, 15_000, 60_000];

/** Proyectos que la propia persona está borrando o dejando desde aquí: ya lo sabe, no se le avisa. */
const leaving = new Set<string>();

/** Hace la acción con la que la persona deja de ver el proyecto (borrarlo, salir) sin que salte el aviso de acceso perdido. */
export async function whileLeaving<R extends { ok: boolean }>(projectId: string, action: () => Promise<R>): Promise<R> {
  leaving.add(projectId);
  let gone = false;
  try {
    const res = await action();
    gone = res.ok;
    return res;
  } finally {
    if (!gone) leaving.delete(projectId);
  }
}

/**
 * En las páginas sin el canal del tablero (Releases, Documentación, Ajustes y Calendario): si a la persona le quitan el
 * acceso a uno de los proyectos que está viendo (o lo borran), se le dice al momento, con lo que tuviera escrito sin
 * guardar para copiarlo, y se pide la página otra vez, como en el tablero (board/useLostAccess.ts). `name`: solo en el
 * calendario, que junta varios. Por el mismo canal llega el número de avisos sin leer de la cabecera («Mis tareas» y «Avisos»
 * lo abren solo para eso, sin proyectos). Si lo que ha terminado es la sesión (cerrada en otro sitio, cuenta desactivada o
 * borrada), se pide la página otra vez, que lleva al acceso, como en el tablero. No pinta nada.
 */
export function AccessWatch({ projects }: { projects: { id: string; name?: string }[] }): null {
  const t = useT();
  const toast = useToast();
  const refresh = useSafeRefresh();
  const visible = usePageVisible();
  const latest = useRef({ projects, t, toast, refresh });
  useEffect(() => {
    latest.current = { projects, t, toast, refresh };
  });
  /** Ya comprobados o avisados: hasta que la página se vuelve a dibujar sin ellos, no se repite. */
  const told = useRef(new Set<string>());

  useEffect(() => {
    if (!visible || typeof EventSource === "undefined") return;
    let over = false;
    let source: EventSource | null = null;
    let retry: ReturnType<typeof setTimeout> | null = null;
    let rejected = 0;

    const check = async (ids: Set<string>) => {
      // Le han devuelto el acceso (o ha vuelto a entrar): si lo pierde otra vez, se vuelve a decir.
      for (const id of ids) {
        told.current.delete(id);
        leaving.delete(id);
      }
      const lost = latest.current.projects.filter((p) => !ids.has(p.id) && !told.current.has(p.id) && !leaving.has(p.id));
      if (!lost.length) return;
      for (const p of lost) told.current.add(p.id);
      const answers = await Promise.all(lost.map((p) => whatIsLost(p.id)));
      const gone = lost.filter((_, i) => answers[i] === "access");
      for (const p of lost) if (!gone.includes(p)) told.current.delete(p.id);
      if (over || !gone.length) return;
      const { t, toast, refresh } = latest.current;
      const text = typedNow();
      const [first] = gone;
      const message = gone.length > 1 ? t("Ya no tienes acceso a {n} proyectos.", { n: gone.length })
        : first!.name ? t("Ya no tienes acceso al proyecto «{name}».", { name: first!.name }) : t("Ya no tienes acceso a este proyecto.");
      // Con algo que copiar no caduca: el campo donde se escribió desaparece con la página.
      toast(message, "error", text ? copyTypedAction(text, toast, t) : undefined, { sticky: !!text });
      refresh();
    };

    const open = () => {
      const es = new EventSource("/api/access-events");
      source = es;
      const reopenIn = (ms: number) => {
        es.close();
        if (!over) retry = setTimeout(open, ms);
      };
      es.addEventListener("projects", (e) => {
        rejected = 0;
        let ids: unknown;
        try {
          ids = (JSON.parse((e as MessageEvent<string>).data) as { ids?: unknown }).ids;
        } catch {
          return;
        }
        if (Array.isArray(ids)) void check(new Set(ids.filter((x): x is string => typeof x === "string")));
      });
      es.addEventListener("unread", (e) => {
        try {
          announceUnreadCount((JSON.parse((e as MessageEvent<string>).data) as { count: number }).count);
        } catch {
          // Dato ilegible: el siguiente lo corrige.
        }
      });
      es.addEventListener("busy", () => reopenIn(60_000));
      // Un corte lo reabre el navegador solo; si el servidor lo ha rechazado, aquí.
      es.addEventListener("error", () => {
        if (es.readyState !== EventSource.CLOSED) return;
        reopenIn(REOPEN_MS[Math.min(rejected++, REOPEN_MS.length - 1)]!);
        void sessionEnded().then((ended) => {
          if (ended && !over) latest.current.refresh();
        });
      });
    };
    open();
    return () => {
      over = true;
      source?.close();
      if (retry) clearTimeout(retry);
    };
  }, [visible]);

  return null;
}
