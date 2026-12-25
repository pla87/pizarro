"use client";

import { ArrowDown, ArrowUp, Check, Pencil, Plus, Trash2, X } from "lucide-react";
import { useRef, useState } from "react";
import { useIntlLocale, useT } from "@/i18n/client";
import { createKind, deleteKind, moveKind, updateKind } from "@/actions/kinds";
import { cn } from "@/components/ui/cn";
import { ColorPicker } from "@/components/ui/ColorPicker";
import { DescriptionField } from "@/components/ui/DescriptionField";
import { DescriptionTools, descriptionTooLong } from "@/components/ui/DescriptionTools";
import { InfoTip } from "@/components/ui/InfoTip";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import { TypeBadge } from "@/components/ui/TypeBadge";
import type { EditorModeValue } from "@/lib/types";
import { MAX_DESCRIPTION, PALETTE } from "@/lib/constants";
import { changedFields } from "@/lib/changed-fields";
import { markdownToPlain } from "@/lib/ics";
import { describeKindAutomation, MAX_KIND_SUBTASKS, parseSubtaskLines } from "@/lib/kinds-special";
import { EditConflictNotice } from "@/components/ui/EditConflictNotice";
import { isEditConflict, seenFields } from "@/lib/edit-conflict-core";
import { storedName } from "@/lib/kinds-localize";
import { SubtaskLinesNote } from "./SubtaskLinesNote";
import { useConfirmDiscard } from "@/components/useConfirmDiscard";
import { useSafeRefresh } from "@/components/useSafeRefresh";
import { useActionTransition } from "@/components/useActionTransition";

export interface KindRow {
  id: string;
  name: string;
  color: string;
  taskCount: number;
  titleTemplate: string;
  descriptionTemplate: string;
  /** Subtareas que se añaden al crear una tarea de este tipo. */
  subtaskTemplate: string[];
}

/** `subtasks`: texto del cuadro, una subtarea por línea. */
const EMPTY_FORM = { name: "", color: "#6366f1", titleTemplate: "", descriptionTemplate: "", subtasks: "" };
const DESC_MAX = MAX_DESCRIPTION;
const NO_USERS: never[] = [];

/** Markdown a texto plano de una línea para la vista previa de la lista (entidades y escapes del editor incluidos). */
function stripMarkdown(md: string): string {
  return markdownToPlain(md).replace(/\s+/g, " ").trim();
}
const COLORS = [...PALETTE, "#84cc16", "#06b6d4", "#d946ef", "#78716c"];

function ColorField({ value, onChange }: { value: string; onChange: (c: string) => void }) {
  const t = useT();
  return <ColorPicker value={value} onChange={(c) => c && onChange(c)} colors={COLORS} allowNone={false} allowCustom label={t("Color")} />;
}

interface Props {
  kinds: KindRow[];
  /** Tipos exclusivos de este proyecto; sin él, tipos generales. */
  projectId?: string;
  /** Otros tipos a los que se pueden pasar las tareas al borrar (los generales, en un proyecto). */
  otherKinds?: { id: string; name: string; codeName?: string }[];
  /** Dentro de otra tarjeta (ajustes del proyecto). */
  embedded?: boolean;
  /** Editor de Markdown elegido en el perfil de la persona. */
  editorMode?: EditorModeValue;
}

export function KindsManager({ kinds, projectId, otherKinds = [], embedded = false, editorMode = "MARKDOWN" }: Props) {
  const t = useT();
  const locale = useIntlLocale();
  const safeRefresh = useSafeRefresh();
  const toast = useToast();
  const [pending, start] = useActionTransition();
  const [editing, setEditing] = useState<string | "new" | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  // Cómo estaba el formulario al abrirlo: cerrar con cambios pregunta antes (Escape, Cancelar, la X o fuera).
  const initial = useRef(EMPTY_FORM);
  // Otra persona ha cambiado lo mismo entretanto: no se ha guardado.
  const [conflict, setConflict] = useState(false);
  const openForm = (id: string | "new", values: typeof EMPTY_FORM) => {
    setConflict(false);
    initial.current = values;
    setForm(values);
    setEditing(id);
  };
  const formChanged = () => {
    const i = initial.current;
    return form.name !== i.name || form.color !== i.color || form.titleTemplate !== i.titleTemplate || form.descriptionTemplate !== i.descriptionTemplate || form.subtasks !== i.subtasks;
  };
  const confirmDiscard = useConfirmDiscard(editing !== null, () => editing !== null && formChanged(), t("Has cambiado este tipo. ¿Cerrar y descartar los cambios?"));
  // Devuelve si se cerró: con «Seguir editando», false, y useBackToClose (Modal) vuelve a poner la entrada del historial
  // para que el siguiente Atrás pregunte otra vez en vez de salir de la página.
  const closeForm = async (): Promise<boolean> => {
    if (!(await confirmDiscard())) return false;
    setEditing(null);
    return true;
  };
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [replacement, setReplacement] = useState("");
  // Los generales no se pueden quedar a cero; los de proyecto sí.
  const canDelete = !!projectId || kinds.length > 1;
  const targets = (k: KindRow) => [...otherKinds, ...kinds.filter((x) => x.id !== k.id)];
  // El tipo que se borra y el de destino salen siempre de la lista de ahora: se manda lo que se ve, con su nombre.
  const deleting = kinds.find((k) => k.id === deletingId) ?? null;
  const target = deleting ? (targets(deleting).find((x) => x.id === replacement) ?? targets(deleting)[0]) : undefined;

  const run = (fn: () => Promise<{ ok: boolean; error?: string; code?: string }>, ok: string, after?: () => void) =>
    start(async () => {
      const res = await fn();
      if (isEditConflict(res)) return setConflict(true);
      if (!res.ok) {
        // La lista puede haberse quedado vieja (un tipo renombrado, tareas nuevas): se pone al día sin cerrar el diálogo.
        safeRefresh();
        return toast(res.error ?? t("Error"), "error");
      }
      setConflict(false);
      toast(ok);
      after?.();
      safeRefresh();
    });

  return (
    <div>
      {kinds.length > 0 && (
        <ul className={cn("divide-y divide-slate-200 dark:divide-slate-800", !embedded && "card")}>
          {kinds.map((k, i) => (
            <li key={k.id} className={cn("flex items-center gap-3", embedded ? "py-2" : "px-4 py-3")}>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <TypeBadge kind={k} />
                  <span className="text-xs text-slate-500">{k.taskCount === 1 ? t("1 tarea") : t("{n} tareas", { n: k.taskCount })}</span>
                </div>
                {(() => {
                  const text = describeKindAutomation({ titleTemplate: k.titleTemplate, descriptionTemplate: stripMarkdown(k.descriptionTemplate) }, t);
                  return text && <p className="mt-1 line-clamp-2 text-xs text-slate-500">{text}</p>;
                })()}
                {k.subtaskTemplate.length > 0 && (
                  <p className="mt-1 text-xs text-slate-500">
                    {k.subtaskTemplate.length === 1 ? t("1 subtarea predefinida") : t("{n} subtareas predefinidas", { n: k.subtaskTemplate.length })}
                  </p>
                )}
              </div>
              <div className="ml-auto flex items-center">
                <button className="btn-icon" disabled={i === 0 || pending} onClick={() => run(() => moveKind(k.id, -1), t("Orden actualizado"))} aria-label={t("Subir {name}", { name: k.name })}><ArrowUp size={15} /></button>
                <button className="btn-icon" disabled={i === kinds.length - 1 || pending} onClick={() => run(() => moveKind(k.id, 1), t("Orden actualizado"))} aria-label={t("Bajar {name}", { name: k.name })}><ArrowDown size={15} /></button>
                <button className="btn-icon" onClick={() => openForm(k.id, { name: k.name, color: k.color, titleTemplate: k.titleTemplate, descriptionTemplate: k.descriptionTemplate, subtasks: k.subtaskTemplate.join("\n") })} aria-label={t("Editar {name}", { name: k.name })}><Pencil size={15} /></button>
                <button
                  className="btn-icon hover:text-red-600"
                  disabled={!canDelete}
                  onClick={() => { setDeletingId(k.id); setReplacement(targets(k)[0]?.id ?? ""); }}
                  aria-label={t("Borrar {name}", { name: k.name })}
                  title={canDelete ? undefined : t("Debe quedar al menos un tipo")}
                >
                  <Trash2 size={15} />
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      <button className={cn("btn-primary", kinds.length > 0 && "mt-3")} onClick={() => openForm("new", EMPTY_FORM)}>
        <Plus size={16} /> {t("Nuevo tipo")}
      </button>

      {editing && (
        <Modal
          open
          onClose={closeForm}
          title={editing === "new" ? t("Nuevo tipo de tarea") : t("Editar tipo de tarea")}
          size="lg"
          footer={
            <>
              <button type="button" className="btn-secondary" onClick={() => void closeForm()}><X size={15} /> {t("Cancelar")}</button>
              <button type="submit" form="kind-form" className="btn-primary" disabled={pending || !form.name.trim() || form.descriptionTemplate.length > DESC_MAX}><Check size={15} /> {t("Guardar")}</button>
            </>
          }
        >
          <form
            id="kind-form"
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              if (form.descriptionTemplate.length > DESC_MAX) return toast(descriptionTooLong(t, locale, DESC_MAX), "error");
              const { subtasks, ...fields } = form;
              const payload = { ...fields, descriptionTemplate: form.descriptionTemplate, subtaskTemplate: parseSubtaskLines(subtasks) };
              const { subtasks: subtasksBefore, ...rest } = initial.current;
              const before = { ...rest, subtaskTemplate: parseSubtaskLines(subtasksBefore) };
              const saving = editing;
              const sent = changedFields(payload, before);
              run(
                () => (saving === "new" ? createKind(payload, projectId ?? null) : updateKind(saving, sent, seenFields(sent, before))),
                saving === "new" ? t("Tipo creado") : t("Tipo actualizado"),
                // Solo cierra el que se guardó: si entretanto se abrió otro, sigue abierto.
                () => setEditing((cur) => (cur === saving ? null : cur)),
              );
            }}
          >
            {conflict && (
              <EditConflictNotice
                draft={[form.name, form.titleTemplate, form.descriptionTemplate, form.subtasks].filter((x) => x.trim()).join("\n\n")}
                onReload={() => { setEditing(null); safeRefresh(); }}
              />
            )}
            <div>
              <label className="label" htmlFor="kind-name">{t("Nombre")}</label>
              <input id="kind-name" className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} maxLength={40} required data-autofocus />
            </div>
            <div>
              <div className="label">{t("Color")}</div>
              <ColorField value={form.color} onChange={(color) => setForm({ ...form, color })} />
            </div>
            <div className="flex items-center gap-2">
              <span className="text-xs text-slate-500">{t("Vista previa:")}</span>
              <TypeBadge kind={{ name: form.name || t("Nombre"), color: form.color }} />
            </div>
            <div className="space-y-3 border-t border-slate-200 pt-3 dark:border-slate-800">
              <h3 className="flex items-center gap-1 text-sm font-semibold">
                {t("Automatización (opcional)")}
                <InfoTip topic={t("Automatización (opcional)")}>{t("Al elegir este tipo en una tarea se rellenan solos el título y el comienzo de la descripción.")}</InfoTip>
              </h3>
              <div>
                <label className="label" htmlFor="kind-title-tpl">{t("Título automático")}</label>
                <input id="kind-title-tpl" className="input" value={form.titleTemplate} onChange={(e) => setForm({ ...form, titleTemplate: e.target.value })} maxLength={200} />
              </div>
              <div>
                <div className="flex items-center justify-between gap-2">
                  <label className="label" htmlFor="kind-desc-tpl">{t("Texto inicial de la descripción")}</label>
                  <DescriptionTools value={form.descriptionTemplate} onClear={() => setForm({ ...form, descriptionTemplate: "" })} className="mb-1" max={DESC_MAX} />
                </div>
                <DescriptionField id="kind-desc-tpl" mode={editorMode} textareaClassName="input field-sizing-content min-h-20" value={form.descriptionTemplate} onValueChange={(v) => setForm({ ...form, descriptionTemplate: v })} users={NO_USERS} />
              </div>
              <div>
                <label className="label" htmlFor="kind-subtasks-tpl">{t("Subtareas predefinidas")}</label>
                <textarea
                  id="kind-subtasks-tpl"
                  className="input field-sizing-content max-h-48 min-h-20"
                  value={form.subtasks}
                  onChange={(e) => setForm({ ...form, subtasks: e.target.value })}
                  placeholder={t("Una por línea")}
                />
                <p className="mt-1 text-xs text-slate-500">
                  {t("Se añaden al crear una tarea de este tipo (máx. {n}).", { n: MAX_KIND_SUBTASKS })}
                </p>
                <SubtaskLinesNote text={form.subtasks} />
              </div>
            </div>
          </form>
        </Modal>
      )}

      {deleting && (
        <Modal
          open
          onClose={() => setDeletingId(null)}
          title={t("Borrar «{name}»", { name: deleting.name })}
          size="sm"
          footer={
            <>
              <button type="button" className="btn-secondary" onClick={() => setDeletingId(null)}>{t("Cancelar")}</button>
              <button
                type="button"
                className="btn-danger"
                disabled={pending || (deleting.taskCount > 0 && !target)}
                // Sin tareas no hay destino: si entretanto se creó alguna, el servidor lo pide («Elige otro tipo…»).
                onClick={() => {
                  const to = deleting.taskCount > 0 ? target : undefined;
                  const seen = Object.fromEntries([deleting, ...(to ? [to] : [])].map((k) => [k.id, storedName(k)]));
                  run(() => deleteKind(deleting.id, to?.id ?? null, seen), t("Tipo borrado"), () => setDeletingId(null));
                }}
              >
                <Trash2 size={15} /> {t("Borrar tipo")}
              </button>
            </>
          }
        >
          {deleting.taskCount === 0 ? (
            <p className="text-sm">{t("No tiene tareas: se borra sin más.")}</p>
          ) : (
            <div className="space-y-3">
              <p className="text-sm">
                {deleting.taskCount === 1 ? t("Su única tarea pasará al tipo:") : t("Sus {n} tareas pasarán al tipo:", { n: deleting.taskCount })}
              </p>
              <select className="input" value={target?.id ?? ""} onChange={(e) => setReplacement(e.target.value)} aria-label={t("Tipo de destino")}>
                {targets(deleting).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
              </select>
            </div>
          )}
        </Modal>
      )}
    </div>
  );
}
