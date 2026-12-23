"use client";

import { keepFocusNear } from "@/components/ui/keep-focus";
import { ArchiveRestore, Loader2, Search } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { getArchivedTasks, restoreTask } from "@/actions/tasks";
import { useIntlLocale, useT } from "@/i18n/client";
import type { ArchivedTask } from "@/lib/types";
import { Modal } from "../ui/Modal";
import { isSessionExpiredMessage, useToast } from "../ui/Toast";
import { TypeBadge } from "../ui/TypeBadge";
import { useBoard } from "./context";
import { formatDate } from "@/lib/format";
import { MentionText } from "../ui/MentionText";
import { mentionsToPlain } from "@/lib/mentions";
import { isNetworkError, loadWhenOnline, reportOffline } from "@/lib/connection";
import { actionThrowMessage, actionThrowResult } from "@/lib/stale-action";
import { ArchivedTaskView } from "./ArchivedTaskView";

/** Tareas archivadas del proyecto: consulta (cada una se abre en solo lectura: ArchivedTaskView) y «Restaurar». */
export function ArchivedDialog({ onClose }: { onClose: () => void }) {
  const board = useBoard();
  const toast = useToast();
  const t = useT();
  const locale = useIntlLocale();
  const dateFmt = (iso: string) => formatDate(iso, "date", locale);
  const [items, setItems] = useState<ArchivedTask[] | null>(null);
  // La lista no se ha podido cargar (con su motivo): no es lo mismo que no haya ninguna.
  const [failed, setFailed] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [next, setNext] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [query, setQuery] = useState("");
  // Las que se están restaurando (pueden ser varias a la vez: al acabar una, el botón de otra no se reactiva antes de tiempo).
  const [busy, setBusy] = useState<ReadonlySet<string>>(() => new Set());
  // Tarea abierta en solo lectura.
  const [viewing, setViewing] = useState<ArchivedTask | null>(null);
  const q = query.trim();
  // Búsqueda vigente: una respuesta de «Ver más» que llega tras cambiar la búsqueda se descarta.
  const qRef = useRef(q);
  useEffect(() => {
    qRef.current = q;
  }, [q]);

  // La búsqueda se hace en el servidor (con una pequeña espera al teclear); el listado va por páginas.
  const reqRef = useRef(0);
  useEffect(() => {
    let alive = true;
    const req = ++reqRef.current;
    // La paginación anterior ya no vale: sin cursor no se puede pedir «Cargar más» de la búsqueda vieja.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setNext(null);
    setLoadingMore(false);
    const fail = (error: string) => {
      // El aviso de sesión caducada trae el botón para volver a entrar.
      if (isSessionExpiredMessage(error, t)) toast(error, "error");
      setFailed(error);
      setItems([]);
    };
    // Sin red, la búsqueda se repite sola al volver la conexión (antes se quedaba cargando para siempre).
    let stop: (() => void) | undefined;
    const timer = setTimeout(() => {
      stop = loadWhenOnline(
        () => getArchivedTasks(board.project.id, { query: q }),
        (res) => {
          if (!alive || reqRef.current !== req) return;
          if (!res.ok) return fail(res.error);
          setFailed(null);
          setItems(res.data.items);
          setNext(res.data.nextCursor);
        },
        (err) => {
          if (!alive || reqRef.current !== req) return;
          fail(actionThrowMessage(err, t));
        },
      );
    }, q ? 250 : 0);
    return () => {
      alive = false;
      clearTimeout(timer);
      stop?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [board.project.id, q, attempt]);

  const loadMore = async () => {
    if (!next) return;
    setLoadingMore(true);
    const asked = q;
    const req = ++reqRef.current;
    // Sin red: el aviso fijo de «Sin conexión» lo explica y «Ver más» sigue ahí para volver a probar.
    const res = await getArchivedTasks(board.project.id, { query: asked, cursor: next }).catch((e: unknown) => (isNetworkError(e) ? (reportOffline(), null) : actionThrowResult(e, t)));
    if (reqRef.current !== req || qRef.current !== asked) return;
    setLoadingMore(false);
    if (!res) return;
    if (!res.ok) return toast(res.error, "error");
    setItems((prev) => {
      const have = new Set((prev ?? []).map((it) => it.id));
      return [...(prev ?? []), ...res.data.items.filter((it) => !have.has(it.id))];
    });
    setNext(res.data.nextCursor);
  };

  // Al restaurar, su fila desaparece con el foco dentro: pasa al «Restaurar» de la siguiente (o la anterior, o al buscador),
  // para seguir con el teclado sin volver a empezar desde arriba. Si la persona ya está en otro sitio, no se le quita.
  const listRef = useRef<HTMLDivElement>(null);
  const focusNext = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    const id = focusNext.current;
    if (id === undefined) return;
    focusNext.current = undefined;
    const active = document.activeElement;
    if (active && active !== document.body && active.isConnected && active.getAttribute("role") !== "dialog") return;
    const box = listRef.current;
    ((id && box?.querySelector<HTMLElement>(`[data-restore="${CSS.escape(id)}"]`)) || box?.querySelector<HTMLElement>("input"))?.focus();
  }, [items]);
  const removeRow = (id: string) => {
    const at = items?.findIndex((it) => it.id === id) ?? -1;
    if (at >= 0) focusNext.current = (items![at + 1] ?? items![at - 1])?.id ?? null;
    setItems((prev) => prev?.filter((it) => it.id !== id) ?? prev);
    setViewing((v) => (v?.id === id ? null : v));
  };
  // La lista puede haber cambiado mientras se restauraba (otra búsqueda, otra fila restaurada): la de ahora, no la del clic.
  const removeRowRef = useRef(removeRow);
  useEffect(() => {
    removeRowRef.current = removeRow;
  });

  const restore = async (id: string) => {
    if (busy.has(id)) return;
    setBusy((b) => new Set(b).add(id));
    const res = await board.track(restoreTask(id));
    setBusy((b) => {
      const n = new Set(b);
      n.delete(id);
      return n;
    });
    if (!res.ok) {
      if (res.error === t("La tarea no está archivada.")) {
        removeRowRef.current(id);
      }
      return toast(res.error, "error");
    }
    board.upsertTask(res.data.task);
    removeRowRef.current(id);
    toast(t("Tarea restaurada en «{name}»", { name: res.data.columnName }));
  };

  return (
    <Modal open onClose={onClose} title={t("Tareas archivadas")} size="lg" panelClassName="sm:h-[40rem]">
      <div ref={listRef}>
      <div className="relative mb-3">
        <Search size={15} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-slate-400" />
        <input
          data-autofocus
          className="input w-full pl-9"
          placeholder={t("Filtrar por título o release…")}
          aria-label={t("Buscar en las archivadas")}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>
      {items === null ? (
        <div className="flex justify-center py-10 text-slate-400"><Loader2 className="animate-spin" size={20} /></div>
      ) : failed !== null ? (
        <div className="flex flex-col items-center gap-3 py-6 text-center text-sm text-slate-500">
          <p role="alert">{failed}</p>
          <button type="button" className="btn-secondary" onClick={() => { setFailed(null); setItems(null); setAttempt((n) => n + 1); }}>{t("Reintentar")}</button>
        </div>
      ) : items.length === 0 ? (
        // Restauradas todas las cargadas y quedando más, «Cargar más» (abajo) lo dice todo.
        next === null && <p className="py-6 text-center text-sm text-slate-500">{q ? t("Ninguna tarea coincide.") : t("No hay tareas archivadas.")}</p>
      ) : (
        <ul className="divide-y divide-slate-200 dark:divide-slate-800">
          {items.map((task) => (
            <li key={task.id} className="flex items-start gap-3 py-2.5">
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex items-start gap-2">
                  <TypeBadge kind={board.kindById.get(task.kindId)} />
                  {/* Dos líneas de título (antes una sola, cortada); al pulsarlo se abre en solo lectura. */}
                  <button
                    type="button"
                    dir="auto"
                    className="line-clamp-2 min-w-0 text-left text-sm font-medium break-words hover:text-brand-600 hover:underline"
                    onClick={() => setViewing(task)}
                    title={t("Ver la tarea archivada «{title}»", { title: mentionsToPlain(task.title) })}
                  >
                    <MentionText text={task.title} />
                  </button>
                </div>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
                  <span>{t("Archivada el {date}", { date: dateFmt(task.archivedAt) })}</span>
                  <span>· {task.columnName ? t("de «{name}»", { name: task.columnName }) : t("columna borrada")}</span>
                  {task.releases.map((r) => (
                    <span key={r.id} className="badge" title={t("Desplegada el {date}", { date: dateFmt(r.deployedAt) })}>{t("En release: {title}", { title: r.title })}</span>
                  ))}
                </div>
              </div>
              <button className="btn-ghost shrink-0 py-1 text-xs" data-restore={task.id} disabled={busy.has(task.id)} onClick={(e) => { keepFocusNear(e.currentTarget); void restore(task.id); }} aria-label={t("Restaurar «{name}»", { name: mentionsToPlain(task.title) })}>
                {busy.has(task.id) ? <Loader2 size={14} className="animate-spin" aria-hidden /> : <ArchiveRestore size={14} aria-hidden />} {t("Restaurar")}
              </button>
            </li>
          ))}
        </ul>
      )}
      {next && (
        <div className="flex justify-center pt-3">
          <button className="btn-ghost text-sm" disabled={loadingMore} onClick={loadMore}>
            {loadingMore && <Loader2 size={14} className="animate-spin" />} {t("Cargar más")}
          </button>
        </div>
      )}
      </div>
      {viewing && <ArchivedTaskView task={viewing} onClose={() => setViewing(null)} onRestore={() => void restore(viewing.id)} restoring={busy.has(viewing.id)} />}
    </Modal>
  );
}
