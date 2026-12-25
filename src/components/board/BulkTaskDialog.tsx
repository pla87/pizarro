"use client";

import { useUnsavedChangesGuard } from "@/components/useUnsavedChangesGuard";
import { ChevronRight, Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, useRef, useState } from "react";
import { createTasks } from "@/actions/tasks";
import type { ProjectFormData } from "@/lib/types";
import { MAX_BULK_TASKS, parseTaskLinesInfo } from "@/lib/bulk";
import { retryKeys } from "@/lib/retry-key";
import { parseTasksText } from "@/lib/task-json";
import { useT } from "@/i18n/client";
import { DictationButton, insertIntoField } from "../ui/DictationButton";
import { useConfirm } from "../ui/ConfirmDialog";
import { Modal } from "../ui/Modal";
import { cn } from "../ui/cn";
import { useToast } from "../ui/Toast";
import { DateInput } from "../ui/typedDate";
import { useDropGone } from "./useDropGone";
import { useBoard } from "./context";
import { useLostColumn, useProjectForm } from "./useProjectForm";
import { TypeSelector } from "./TaskDialog";
import { ColumnAssignsNote, columnDefaultKind, columnPerson } from "./NewTaskDialog";
import { ProjectPicker } from "./ProjectPicker";
import { useTypedText } from "./typedText";
import { bulkDraftKey, storedRetryKeys, useDraftAutosave, type BulkTaskDraft } from "./drafts";
import { MAX_TASK_LABELS, MAX_TITLE } from "@/lib/constants";
import { LabelToggles } from "./LabelToggles";
import { MAX_CLIENT, PRIORITY_LABEL, TASK_PRIORITIES } from "@/lib/task-fields";
import { actionThrowResult } from "@/lib/stale-action";

interface Props {
  initialColumnId?: string;
  onClose: () => void;
  /** Escritorio: posición cuando hay dos modales a la vez. */
  side?: "left" | "right" | "center";
  /** Muestra el selector de proyecto (el diálogo abierto al lado de otro): las tareas se crean en el elegido. */
  pickProject?: boolean;
  /** Borrador recuperado y si se guarda (el diálogo abierto al lado de otro, no). */
  draft?: BulkTaskDraft;
  autosave?: boolean;
  /** Abre «Importar tareas» (JSON) en su lugar, con el texto pegado si lo que se pegó era JSON de tareas. */
  onImport?: (text: string) => void;
}

export function BulkTaskDialog({ initialColumnId, onClose: close, side, pickProject = false, draft, autosave = false, onImport }: Props) {
  const board = useBoard();
  const toast = useToast();
  const t = useT();
  const confirm = useConfirm();
  const router = useRouter();
  const { projectId, form, loading, boardForm, selectProject, refreshForm } = useProjectForm();
  const kindById = useMemo(() => new Map(form.kinds.map((k) => [k.id, k])), [form.kinds]);
  const [columnId, setColumnId] = useState(draft?.columnId || (initialColumnId ?? board.columns[0]?.id ?? ""));
  /** Tipo inicial: el tipo por defecto de la columna (como en «Nueva tarea») o, si no hay alternativa, el único. */
  const startKind = (f: Pick<ProjectFormData, "columns" | "kinds">, colId: string) => columnDefaultKind(f, colId) ?? (f.kinds.length === 1 ? f.kinds[0]!.id : "");
  // Se eligió el tipo a mano: cambiar de columna ya no lo sustituye por el tipo por defecto de la columna.
  const kindPicked = useRef(draft?.kindPicked ?? false);
  const [text, setText] = useState(draft?.text ?? "");
  const textRef = useRef<HTMLTextAreaElement>(null);
  // Hay que elegir el tipo; se preselecciona el de la columna o, si no hay alternativa, el único.
  const [kindId, setKindId] = useState(() => draft?.kindId ?? startKind(boardForm, columnId));
  // Tipo distinto para líneas concretas (por título y número de aparición: dos líneas iguales tienen cada una el suyo).
  const [overrides, setOverrides] = useState<Record<string, string>>(draft?.overrides ?? {});
  // Columna «Asignación a persona»: el servidor asigna las tareas a su persona; se propone como responsable (como en «Nueva tarea»).
  const [assigneeId, setAssigneeId] = useState(() => draft?.assigneeId ?? columnPerson(boardForm, columnId)?.id ?? "");
  const [dueDate, setDueDate] = useState(draft?.dueDate ?? "");
  const [deliverableId, setDeliverableId] = useState(draft?.deliverableId ?? "");
  const [labelIds, setLabelIds] = useState<string[]>(draft?.labelIds ?? []);
  const [withSubtasks, setWithSubtasks] = useState(draft?.withSubtasks ?? false);
  const [priority, setPriority] = useState(draft?.priority ?? "");
  const [client, setClient] = useState(draft?.client ?? "");
  const [busy, setBusy] = useState(false);
  // Borrador, como en «Nueva tarea»: si caduca la sesión, se recarga o se cierra la página, la lista vuelve. Crear o descartar
  // lo borra.
  const draftKey = bulkDraftKey(board.currentUserId, board.project.id);
  const discardDraft = useDraftAutosave(draftKey, draft, () =>
    !autosave ? undefined : !text.trim() ? null : ({ text, columnId, kindId, kindPicked: kindPicked.current, overrides, assigneeId, dueDate, deliverableId, labelIds, withSubtasks, priority, client } satisfies BulkTaskDraft));
  // Clave de reintento: si la conexión se cortó después de guardar, volver a pulsar (también tras recargar) no crea la lista otra vez.
  const [retry] = useState(() => (autosave ? storedRetryKeys(draftKey) : retryKeys()));
  const onClose = () => {
    if (autosave) {
      discardDraft();
      retry.done();
    }
    close();
  };

  /** Ajusta las opciones al proyecto de `f`: la columna, el tipo, etc. del proyecto anterior no valen. */
  const applyForm = (f: ProjectFormData) => {
    const col = f.project.id === board.project.id ? (initialColumnId ?? f.columns[0]?.id ?? "") : (f.lastColumnId ?? f.columns[0]?.id ?? "");
    setColumnId(col);
    kindPicked.current = false;
    setKindId(startKind(f, col));
    setOverrides({});
    setAssigneeId(columnPerson(f, col)?.id ?? "");
    setDeliverableId("");
    setLabelIds([]);
    setWithSubtasks(false);
    setPriority("");
    setClient("");
  };
  /**
   * Otra columna: si tiene tipo por defecto y el tipo no se eligió a mano, pasa a ese (las líneas cambiadas a mano, no). Si
   * asigna a una persona, la propone como responsable; al salir de una que asignaba, si seguía la suya, «Sin responsable».
   */
  const changeColumn = (id: string) => {
    setColumnId(id);
    const kind = kindPicked.current ? undefined : columnDefaultKind(form, id);
    if (kind) setKindId(kind);
    const person = columnPerson(form, id);
    if (person) setAssigneeId(person.id);
    else if (assigneeId && assigneeId === columnPerson(form, columnId)?.id) setAssigneeId("");
  };
  useLostColumn({ form, loading, columnId, setColumnId, initialColumnId, several: true });
  const isKind = (id: string) => form.kinds.some((k) => k.id === id);
  const lostOverrides = !loading && Object.values(overrides).some((id) => id && !isKind(id));
  useDropGone(loading ? [] : [
    { what: t("Tipo"), gone: (!!kindId && !isKind(kindId)) || lostOverrides, drop: () => {
      if (kindId && !isKind(kindId)) setKindId(startKind(form, columnId));
      if (lostOverrides) setOverrides((o) => Object.fromEntries(Object.entries(o).filter(([, id]) => isKind(id))));
    } },
    { what: t("Responsable"), gone: !!assigneeId && !form.users.some((u) => u.id === assigneeId), drop: () => setAssigneeId("") },
    { what: t("Entregable"), gone: !!deliverableId && !form.deliverables.some((x) => x.id === deliverableId), drop: () => setDeliverableId("") },
  ]);

  const { lines, limits } = useMemo(() => parseTaskLinesInfo(text), [text]);
  const looksJson = useMemo(() => !!onImport && /^\s*[[{]/.test(text) && parseTasksText(text).tasks.length > 0, [onImport, text]);
  const tooMany = lines.length > MAX_BULK_TASKS;
  // «Llamar», «Llamar#2»…: la clave de cada línea para su tipo propio.
  const lineKeys = useMemo(() => {
    const seen = new Map<string, number>();
    return lines.map((l) => {
      const n = (seen.get(l) ?? 0) + 1;
      seen.set(l, n);
      return n === 1 ? l : `${l}#${n}`;
    });
  }, [lines]);
  const kindOf = (key: string) => overrides[key] || kindId;
  const missingKind = lineKeys.some((l) => !kindOf(l));
  // «Tipo para todas» resalta el tipo solo si todas las líneas lo tienen; con alguna cambiada a otro, ninguno («varios»).
  const mixedKinds = lineKeys.some((l) => kindOf(l) !== kindId);
  // Solo se ofrece si algún tipo elegido tiene subtareas predefinidas.
  const templated = lineKeys.some((l) => (kindById.get(kindOf(l))?.subtaskTemplate.length ?? 0) > 0);
  const priorityOn = form.project.taskFields.includes("priority");
  const clientOn = form.project.taskFields.includes("client");
  const extras = [assigneeId, dueDate, deliverableId, priorityOn && priority, clientOn && client.trim()].filter(Boolean).length + (labelIds.length ? 1 : 0);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || loading || !lines.length || tooMany || missingKind || !columnId) return;
    setBusy(true);
    const payload: Parameters<typeof createTasks>[0] = {
      projectId,
      columnId,
      tasks: lines.map((title, i) => ({ title, kindId: kindOf(lineKeys[i]!) })),
      assigneeId: assigneeId || null,
      dueDate: dueDate || null,
      deliverableId: deliverableId || null,
      labelIds: labelIds.filter((id) => form.labels.some((l) => l.id === id)),
      applySubtaskTemplates: templated && withSubtasks,
      ...(priorityOn && priority ? { priority: priority as (typeof TASK_PRIORITIES)[number] } : {}),
      ...(clientOn && client.trim() ? { client: client.trim() } : {}),
    };
    const res = await board.track(createTasks(payload, retry.keyFor(payload))).catch((e) => actionThrowResult(e, t));
    if (!res.ok) {
      setBusy(false);
      void refreshForm();
      return toast(res.error, "error");
    }
    // En otro proyecto las tarjetas no son de este tablero: no se añaden (se avisa con un enlace al proyecto).
    const elsewhere = projectId !== board.project.id;
    if (!elsewhere) res.data.forEach(board.upsertTask);
    const done = res.data.length === 1 ? t("1 tarea creada") : t("{n} tareas creadas", { n: res.data.length });
    if (elsewhere) toast(`${done} · ${form.project.name}`, "success", { label: t("Ir al proyecto"), onClick: () => router.push(`/p/${projectId}`) });
    else toast(done);
    // Los títulos más largos que el máximo se han creado recortados (ya cortados aquí; el servidor también corta lo que llegue largo).
    // Cada uno, a cuántos caracteres se recortó: 210, o menos con emojis muy compuestos (manda el tope de unidades).
    const serverCut = res.data.flatMap((x) => (x.titleClipped ? [x.titleClipped] : []));
    const cut = limits.length >= serverCut.length ? limits : serverCut;
    if (cut.length === 1) toast(t("Título recortado a {max} caracteres", { max: cut[0]! }));
    else if (cut.length) toast(cut.every((n) => n === MAX_TITLE) ? t("{n} títulos recortados a {max} caracteres", { n: cut.length, max: MAX_TITLE }) : t("{n} títulos recortados: eran demasiado largos", { n: cut.length }));
    onClose();
    if (!elsewhere && res.data[0]) board.revealTask(res.data[0].id);
  };

  // Con la lista escrita, cerrar (Escape, clic fuera, X o «Cancelar») pide confirmación; mientras se crea, no se cierra.
  const confirming = useRef(false);
  const requestClose = async (): Promise<boolean> => {
    if (busy) return false;
    if (text.trim()) {
      if (confirming.current) return false;
      confirming.current = true;
      const ok = await confirm({ title: t("Descartar las tareas"), message: t("Hay tareas sin crear. ¿Descartarlas?"), confirmLabel: t("Descartar"), cancelLabel: t("Seguir editando"), danger: true }).catch(() => false);
      confirming.current = false;
      if (!ok) return false;
    }
    onClose();
    return true;
  };
  useUnsavedChangesGuard(!!text.trim(), () => !!text.trim(), requestClose);
  useTypedText(() => [text]);

  const label = !lines.length
    ? t("Crear tareas")
    : tooMany
      ? t("Máximo {n} tareas", { n: MAX_BULK_TASKS })
      : missingKind
        ? t("Elige el tipo")
        : lines.length === 1
          ? t("Crear 1 tarea")
          : t("Crear {n} tareas", { n: lines.length });

  return (
    <Modal
      open
      onClose={requestClose}
      side={side}
      title={
        <span className="-m-1 flex min-w-0 items-center gap-2 p-1">
          <span className="shrink-0">{t("Crear varias tareas")}</span>
          {pickProject && <ProjectPicker value={projectId} onChange={(id) => void selectProject(id, applyForm)} loading={loading} />}
        </span>
      }
      size="md"
      placement="top"
      // Crece hacia abajo al escribir (centrado crecía hacia arriba y el botón se movía bajo el ratón).
      topOnDesktop
      footer={
        <>
          <button type="button" className="btn-secondary" onClick={() => void requestClose()}>{t("Cancelar")}</button>
          <button type="submit" form="bulk-tasks" className="btn-primary" disabled={busy || loading || !lines.length || tooMany || missingKind}>
            {busy && <Loader2 size={16} className="animate-spin" />} {label}
          </button>
        </>
      }
    >
      <form id="bulk-tasks" onSubmit={submit} className="space-y-3" onKeyDown={(e) => {
        // Ctrl/⌘+Intro en cualquier campo las crea, como en «Nueva tarea».
        if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && !e.nativeEvent.isComposing) {
          e.preventDefault();
          e.currentTarget.requestSubmit();
        }
      }}>
        <div>
          <label className="label" htmlFor="bt-column">{t("Columna")}</label>
          <select id="bt-column" className="input" value={columnId} onChange={(e) => changeColumn(e.target.value)}>
            {form.columns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <ColumnAssignsNote form={form} columnId={columnId} />
        </div>
        <div>
          <div className="flex items-center justify-between gap-2">
            <label className="label" htmlFor="bt-text">{t("Tareas (una por línea)")}</label>
            {/* Cada frase dictada (hasta una pausa) es una tarea nueva. */}
            <DictationButton onText={(s) => insertIntoField(textRef.current, s, setText, true)} within={() => textRef.current?.parentElement ?? null} className="-mt-1" />
          </div>
          <textarea
            ref={textRef}
            id="bt-text"
            className="input field-sizing-content max-h-60 min-h-28"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={t("Pega aquí la lista")}
            data-autofocus
          />
          {/* Tareas en JSON (exportadas o de una IA): se importan con todos sus campos, no como una lista de títulos. */}
          {onImport && (
            <button type="button" className={cn("mt-1 text-xs underline-offset-2 hover:underline", looksJson ? "font-medium text-brand-700 dark:text-brand-300" : "text-slate-500")} onClick={() => {
              // El JSON pasa al otro diálogo; una lista a medias se queda en su borrador.
              if (looksJson && autosave) discardDraft();
              onImport(looksJson ? text : "");
            }} data-bulk-import>
              {looksJson ? t("Esto parece JSON de tareas: importarlas con todos sus campos") : t("¿Tienes tareas en JSON? Importarlas")}
            </button>
          )}
        </div>

        {lines.length > 0 && (
          <div className="space-y-2">
            <div className={cn("text-sm font-medium", tooMany && "text-red-600")}>
              {lines.length === 1 ? t("1 tarea detectada") : t("{n} tareas detectadas", { n: lines.length })}
              {tooMany && ` · ${t("máximo {n}", { n: MAX_BULK_TASKS })}`}
            </div>
            <div>
              <div className="label">
                {t("Tipo para todas")}
                {mixedKinds && <span className="ml-1 font-normal text-slate-500" data-bulk-mixed-kinds>{t("(ahora hay varios)")}</span>}
              </div>
              <TypeSelector
                kinds={form.kinds}
                value={mixedKinds ? "" : kindId}
                onChange={(id) => {
                  // El tipo común se aplica a todas las líneas, también a las cambiadas a mano.
                  kindPicked.current = true;
                  setKindId(id);
                  setOverrides({});
                }}
              />
            </div>
            {templated && (
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" className="h-4 w-4 accent-brand-600" checked={withSubtasks} onChange={(e) => setWithSubtasks(e.target.checked)} />
                {t("Añadir las subtareas predefinidas de cada tipo")}
              </label>
            )}
            <ul className="max-h-48 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200 dark:divide-slate-800 dark:border-slate-700">
              {lines.map((title, i) => {
                const key = lineKeys[i]!;
                const kind = kindById.get(kindOf(key));
                return (
                  <li key={`${i}-${title}`} className="flex items-center gap-2 px-2 py-1">
                    <span className="min-w-0 flex-1 truncate text-sm">{title}</span>
                    <select
                      className="shrink-0 rounded-md border border-slate-300 bg-white py-0.5 pr-6 pl-1.5 text-xs font-medium focus-visible:outline-offset-0 dark:border-slate-700 dark:bg-slate-900"
                      style={kind ? { color: kind.color } : undefined}
                      value={kindOf(key)}
                      onChange={(e) => setOverrides((o) => ({ ...o, [key]: e.target.value }))}
                      aria-label={t("Tipo de «{title}»", { title })}
                    >
                      {!kindOf(key) && <option value="">{t("Tipo…")}</option>}
                      {form.kinds.map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}
                    </select>
                  </li>
                );
              })}
            </ul>
          </div>
        )}

        <details className="group rounded-lg border border-slate-200 dark:border-slate-700">
          <summary className="flex cursor-pointer list-none items-center gap-1.5 px-3 py-2 text-sm font-medium select-none">
            <ChevronRight size={16} className="transition-transform group-open:rotate-90" />
            {t("Campos extra")}
            <span className="text-xs font-normal text-slate-500">{extras ? `(${extras})` : t("(opcional, para todas)")}</span>
          </summary>
          <div className="grid grid-cols-2 gap-3 border-t border-slate-200 p-3 dark:border-slate-700">
            <div className="min-w-0">
              <label className="label truncate" htmlFor="bt-assignee">{t("Responsable")}</label>
              <select id="bt-assignee" className="input" value={assigneeId} onChange={(e) => setAssigneeId(e.target.value)}>
                <option value="">{t("Sin responsable")}</option>
                {form.users.map((u) => <option key={u.id} value={u.id}>{u.id === board.currentUserId ? t("{name} (yo)", { name: u.name }) : u.name}</option>)}
              </select>
            </div>
            <div className="min-w-0">
              <label className="label truncate" htmlFor="bt-due">{t("Fecha límite")}</label>
              <DateInput id="bt-due" className="input" value={dueDate} onDay={setDueDate} />
            </div>
            <div className="col-span-2">
              <label className="label" htmlFor="bt-deliverable">{t("Entregable")}</label>
              <select id="bt-deliverable" className="input" value={deliverableId} onChange={(e) => setDeliverableId(e.target.value)}>
                <option value="">{t("Sin entregable")}</option>
                {form.deliverables.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
            </div>
            {priorityOn && (
              <div className="min-w-0">
                <label className="label truncate" htmlFor="bt-priority">{t("Prioridad")}</label>
                <select id="bt-priority" className="input" value={priority} onChange={(e) => setPriority(e.target.value)}>
                  <option value="">{t("Sin prioridad")}</option>
                  {TASK_PRIORITIES.map((p) => <option key={p} value={p}>{t(PRIORITY_LABEL[p])}</option>)}
                </select>
              </div>
            )}
            {clientOn && (
              <div className="min-w-0">
                <label className="label truncate" htmlFor="bt-client">{t("Cliente")}</label>
                <input id="bt-client" className="input" value={client} maxLength={MAX_CLIENT} list="bt-clients" autoComplete="off" onChange={(e) => setClient(e.target.value)} />
                <datalist id="bt-clients">{form.clients.map((c) => <option key={c} value={c} />)}</datalist>
              </div>
            )}
            {form.labels.length > 0 && (
              <div className="col-span-2">
                <div className="label">{t("Etiquetas")}</div>
                <LabelToggles labels={form.labels} selected={labelIds} onToggle={(id, on) => setLabelIds((ids) => (on ? [...ids, id] : ids.filter((x) => x !== id)))} max={MAX_TASK_LABELS} />
              </div>
            )}
          </div>
        </details>
      </form>
    </Modal>
  );
}
