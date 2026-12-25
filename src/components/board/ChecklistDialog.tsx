"use client";

import { Copy, FileDown, Loader2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRadioGroup } from "@/components/ui/useRadioGroup";
import { getColumnChecklist } from "@/actions/column-views";
import { updateSubtask } from "@/actions/tasks";
import { checklistMarkdown, groupChecklist, type ChecklistGroupBy, type ChecklistItem } from "@/lib/checklist";
import { loadWhenOnline } from "@/lib/connection";
import { actionThrowMessage } from "@/lib/stale-action";
import type { BoardColumn } from "@/lib/types";
import { useT } from "@/i18n/client";
import { cn } from "../ui/cn";
import { copyText } from "../ui/clipboard";
import { Modal } from "../ui/Modal";
import { useToast } from "../ui/Toast";
import { useBoard, useTasks } from "./context";
import { downloadFile, useDownloadBusy } from "./columnDownload";
import { REMOTE_CHANGE_EVENT, touchesSubtasks, type RemoteChange } from "./remoteChange";

/**
 * «Ver lista» de una columna con rol Lista consolidada: las subtareas de todas sus tarjetas en una sola lista,
 * por tarjeta o por tipo. Marcar una casilla marca la subtarea original (acción deshacible).
 */
export function ChecklistDialog({ column, onClose }: { column: BoardColumn; onClose: () => void }) {
  const { project, patchTask, track } = useBoard();
  const toast = useToast();
  const t = useT();
  const [items, setItems] = useState<ChecklistItem[] | null>(null);
  const [by, setBy] = useState<ChecklistGroupBy>("card");
  const [error, setError] = useState<string | null>(null);

  // Lo que se ve de las tarjetas de la columna en el tablero en vivo: si cambia (otra persona marca, añade o quita una
  // subtarea, o entra otra tarjeta), la lista se vuelve a leer. Con dos personas en la compra, cada una veía la suya.
  const tasks = useTasks();
  const version = useMemo(() => tasks.filter((x) => x.columnId === column.id).map((x) => `${x.id}:${x.subtaskDone}/${x.subtaskTotal}:${x.title}`).join("\n"), [tasks, column.id]);
  // Renombrar o reordenar una subtarea no cambia nada de la tarjeta: se sabe por el aviso del canal en vivo.
  const [changes, setChanges] = useState(0);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onChange = (e: Event) => {
      const change = (e as CustomEvent<RemoteChange>).detail;
      if (!tasks.some((x) => x.columnId === column.id && touchesSubtasks(change, x.id))) return;
      clearTimeout(timer);
      timer = setTimeout(() => setChanges((n) => n + 1), 250);
    };
    window.addEventListener(REMOTE_CHANGE_EVENT, onChange);
    return () => {
      clearTimeout(timer);
      window.removeEventListener(REMOTE_CHANGE_EVENT, onChange);
    };
  }, [tasks, column.id]);
  // Mientras se guarda una marca propia no se lee (traería lo de antes): al terminar, una vez.
  const [saving, setSaving] = useState(0);
  const loadedOnce = useRef(false);

  // Sin red se lee al volver la conexión (antes se quedaba cargando para siempre).
  useEffect(() => {
    if (saving) return;
    return loadWhenOnline(
      () => getColumnChecklist(project.id, column.id),
      (res) => {
        if (!res.ok) return loadedOnce.current ? undefined : setError(res.error);
        loadedOnce.current = true;
        setItems(res.data.items);
        // El contador de cada tarjeta, el de verdad (sumar uno a ciegas contaba dos veces lo que marcan dos a la vez).
        const done = new Map<string, number>();
        for (const i of res.data.items) done.set(i.taskId, (done.get(i.taskId) ?? 0) + (i.done ? 1 : 0));
        for (const [taskId, n] of done) patchTask(taskId, (task) => (task.subtaskDone === n ? {} : { subtaskDone: n }));
      },
      (err) => { if (!loadedOnce.current) setError(actionThrowMessage(err, t)); },
    );
  }, [project.id, column.id, t, version, changes, saving, patchTask]);

  const groups = useMemo(() => groupChecklist(items ?? [], by), [items, by]);
  const done = (items ?? []).filter((i) => i.done).length;

  const toggle = async (item: ChecklistItem) => {
    const next = !item.done;
    const set = (value: boolean) => setItems((list) => list?.map((i) => (i.id === item.id ? { ...i, done: value } : i)) ?? list);
    const count = (delta: number) => patchTask(item.taskId, (task) => ({ subtaskDone: Math.max(0, task.subtaskDone + delta) }));
    set(next);
    count(next ? 1 : -1);
    setSaving((n) => n + 1);
    const res = await track(updateSubtask(item.id, { done: next }));
    setSaving((n) => n - 1);
    if (!res.ok) {
      set(item.done);
      count(next ? -1 : 1);
      toast(res.error, "error");
    }
  };

  const copy = async () => {
    const ok = await copyText(checklistMarkdown(groups, by, column.name));
    toast(ok ? t("Lista copiada") : t("No se pudo copiar"), ok ? "success" : "error");
  };
  // El PDF se descarga sin salir del tablero (columnDownload.ts): uno a la vez, con el botón ocupado, y un error en un aviso.
  const pdfKey = `checklist:${column.id}`;
  const pdfBusy = useDownloadBusy(pdfKey);
  const pdf = () => void downloadFile(pdfKey, `/api/projects/${project.id}/columns/${column.id}/checklist?by=${by}`, {
    fallbackName: t("lista.pdf"),
    failed: t("No se pudo generar el PDF de la lista."),
    offline: t("Sin conexión: no se ha podido generar el PDF de la lista."),
  }, t, toast);

  const modes: [ChecklistGroupBy, string][] = [["card", t("Por tarjeta")], ["kind", t("Por tipo de tarea")]];
  const group = useRadioGroup(modes.length, modes.findIndex(([v]) => v === by), (i) => setBy(modes[i]![0]));

  return (
    <Modal
      open
      onClose={onClose}
      size="md"
      title={`${t("Lista consolidada")} · ${column.name}`}
      footer={
        <div className="flex w-full flex-wrap items-center gap-2">
          <span className="mr-auto text-xs text-slate-500">{items ? t("{done} de {total} hechas", { done, total: items.length }) : ""}</span>
          <button className="btn-secondary min-h-10" onClick={copy} disabled={!items?.length}><Copy size={15} /> {t("Copiar como texto")}</button>
          <button className="btn-secondary min-h-10 aria-busy:cursor-progress" onClick={pdfBusy ? undefined : pdf} disabled={!items?.length} aria-busy={pdfBusy || undefined}>{pdfBusy ? <Loader2 size={15} className="animate-spin" aria-hidden /> : <FileDown size={15} />} PDF</button>
        </div>
      }
    >
      <div {...group.groupProps} aria-label={t("Agrupar")} className="mb-3 inline-flex rounded-lg bg-slate-100 p-0.5 dark:bg-slate-800">
        {modes.map(([value, label], i) => (
          <button
            key={value}
            type="button"
            {...group.radioProps(i)}
            onClick={() => setBy(value)}
            className={cn("min-h-9 rounded-md px-3 text-sm", by === value ? "bg-white font-medium shadow-sm dark:bg-slate-700" : "text-slate-600 dark:text-slate-400")}
          >
            {label}
          </button>
        ))}
      </div>
      {error && <p className="text-sm text-red-600">{error}</p>}
      {!error && items === null && <p className="py-6 text-center text-sm text-slate-500">{t("Cargando…")}</p>}
      {items && items.length === 0 && <p className="py-6 text-center text-sm text-slate-500">{t("No hay subtareas en esta columna.")}</p>}
      <div className="space-y-4">
        {groups.map((g) => (
          <section key={g.key} aria-label={g.label}>
            <h3 className="mb-1 flex items-baseline gap-2 text-sm font-semibold">
              <span className="min-w-0 truncate">{g.label}</span>
              <span className="text-xs font-normal text-slate-500">{g.items.filter((i) => i.done).length}/{g.items.length}</span>
            </h3>
            <ul>
              {g.items.map((it) => (
                <li key={it.id}>
                  <label className="flex min-h-11 cursor-pointer items-start gap-3 rounded-md px-1 py-2 hover:bg-slate-50 dark:hover:bg-slate-800/60">
                    <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0 accent-brand-600" checked={it.done} onChange={() => toggle(it)} />
                    <span className={cn("min-w-0 text-sm [overflow-wrap:anywhere]", it.done && "text-slate-500 line-through")}>
                      {it.title}
                      {by === "kind" && <span className="block text-xs text-slate-500 no-underline">{it.taskTitle}</span>}
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </Modal>
  );
}
