"use client";

import { retryKeys } from "@/lib/retry-key";
import { ArrowDown, ArrowUp, Check, Copy, Pencil, Plus, RotateCcw, Trash2, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { deleteTemplate, resetTemplate, restoreDefaultTemplates, saveTemplate, templateFromProject } from "@/actions/templates";
import { TaskFieldToggles } from "@/components/TaskFieldToggles";
import { cn } from "@/components/ui/cn";
import { ColorPicker } from "@/components/ui/ColorPicker";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { DescriptionField } from "@/components/ui/DescriptionField";
import { TooLongNotice } from "@/components/ui/DescriptionTools";
import { EditConflictNotice } from "@/components/ui/EditConflictNotice";
import { InfoTip } from "@/components/ui/InfoTip";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import { useT } from "@/i18n/client";
import type { T } from "@/i18n/core";
import type { EditorModeValue } from "@/lib/types";
import { DEFAULT_WAITING_DAYS, isUniqueColumnRole, MAX_DESCRIPTION, MAX_RELEASE_TEMPLATES_PER_KIND, MAX_TEMPLATE, MAX_WAITING_DAYS, COLUMN_ROLES, liveColumnRole, PALETTE, PLAN_TEMPLATE_KINDS, RELEASE_TEMPLATE_KINDS, type ColumnRoleValue, type TemplateKindValue } from "@/lib/constants";
import { labelKey } from "@/lib/name-spaces";
import { parseSubtaskLines } from "@/lib/kinds-special";
import { SubtaskLinesNote } from "@/components/kinds/SubtaskLinesNote";
import { normalizeTaskFields, type TaskFieldKey } from "@/lib/task-fields";
import { dropColumnDefaultKind, followKindRename, generalKindUsed, missingTemplateName, type MissingTemplateName, MAX_TEMPLATE_COLUMNS, MAX_TEMPLATE_KINDS, MAX_TEMPLATE_LABELS, MAX_TEMPLATES, setGeneralKindUsed, templateListProblem, type TemplateListProblem } from "@/lib/project-templates-core";
import type { TemplateDto, TemplateInput } from "@/lib/project-templates";
import { useActionTransition } from "@/components/useActionTransition";
import { useUnsavedChangesGuard } from "@/components/useUnsavedChangesGuard";
import { isEditConflict } from "@/lib/edit-conflict-core";
import { MAX_ASSIGN_DUE_DAYS, parseAssignDays } from "@/lib/column-assign-core";

const KIND_COLORS = [...PALETTE, "#84cc16", "#06b6d4", "#d946ef", "#78716c"];
// Nombre corto de cada rol en el editor de plantillas.
const ROLE_LABEL: Record<ColumnRoleValue, string> = { NONE: "Ninguno", NEXT_RELEASE: "Siguiente salto", IN_PRODUCTION: "En producción", WAITING: "Esperando", WEEKLY_PLAN: "Planificación semanal", CHECKLIST: "Lista consolidada", REVIEW: "Revisión con requisitos", ROUTINES: "Rutinas", BUDGET: "Presupuesto", PROGRAM: "Programa", AI_PLAN: "Plan de trabajo para IA" };

/** Valor del selector de rol para una columna «Asignación a persona» (rol NONE con plazo). */
const ASSIGN = "ASSIGN";
/** Plazo con que empieza una columna de plantilla al elegir «Asignación a persona» (en una plantilla, sin plazo no lo es). */
const DEFAULT_TEMPLATE_ASSIGN_DAYS = 7;

/** Días del plazo de una columna «Asignación a persona» de la plantilla: guarda solo un número válido (1-365). */
function AssignDaysInput({ value, onChange, label, column }: { value: number; onChange: (n: number) => void; label: string; column: number }) {
  const [text, setText] = useState(String(value));
  const invalid = typeof parseAssignDays(text) !== "number";
  return (
    <input
      className="input w-16"
      type="number"
      inputMode="numeric"
      min={1}
      max={MAX_ASSIGN_DUE_DAYS}
      required
      value={text}
      onChange={(e) => {
        setText(e.target.value);
        const n = parseAssignDays(e.target.value);
        if (typeof n === "number") onChange(n);
      }}
      aria-invalid={invalid || undefined}
      aria-label={label}
      title={label}
      data-assign-column={column}
    />
  );
}

/** Días de espera de una columna «Esperando» de la plantilla: vacío, los de por defecto; si no, un número válido (1-365). */
function WaitingDaysInput({ value, onChange, label }: { value: number | null; onChange: (n: number | null) => void; label: string }) {
  const [text, setText] = useState(value === null ? "" : String(value));
  const parsed = parseAssignDays(text);
  return (
    <input
      className="input w-16"
      type="number"
      inputMode="numeric"
      min={1}
      max={MAX_WAITING_DAYS}
      placeholder={String(DEFAULT_WAITING_DAYS)}
      value={text}
      onChange={(e) => {
        setText(e.target.value);
        const n = parseAssignDays(e.target.value);
        if (n !== undefined) onChange(n);
      }}
      aria-invalid={parsed === undefined || undefined}
      aria-label={label}
      title={label}
    />
  );
}

/** Resumen de una línea: «5 columnas · 2 tipos propios · 3 etiquetas · 1 general oculto». */
function summarizeTemplate(tpl: Pick<TemplateDto, "columns" | "kinds" | "labels" | "hiddenGeneralKinds" | "hideAllGeneralKinds">, t: T): string {
  const n = (count: number, one: string, many: string) => (count === 1 ? t(one) : t(many, { n: count }));
  const parts = [
    n(tpl.columns.length, "1 columna", "{n} columnas"),
    n(tpl.kinds.length, "1 tipo propio", "{n} tipos propios"),
    n(tpl.labels.length, "1 etiqueta", "{n} etiquetas"),
  ];
  if (tpl.hideAllGeneralKinds) parts.push(t("todos los generales ocultos"));
  else if (tpl.hiddenGeneralKinds.length) parts.push(n(tpl.hiddenGeneralKinds.length, "1 general oculto", "{n} generales ocultos"));
  return parts.join(" · ");
}

/** Clave local estable de cada fila de las listas que se reordenan o se quitan (no se guarda): con el índice como clave,
 *  al subir, bajar o quitar una fila React reutilizaba los campos de otra (foco, texto a medio escribir del editor). */
type Keyed<T> = T & { key: string };
let keySeq = 0;
const newKey = () => `r${++keySeq}`;
const withKey = <T,>(item: T): Keyed<T> => ({ ...item, key: newKey() });
const withoutKeys = <T,>(list: Keyed<T>[]): T[] => list.map(({ key, ...rest }) => rest as T);

type Draft = {
  name: string;
  description: string;
  /** `assignDueDays`: columna «Asignación a persona» (rol NONE con plazo; la persona no viaja en las plantillas). */
  /** `defaultKind`: nombre del «Tipo por defecto» de la columna (uno propio de la plantilla o un general que usa). */
  /** `routineTarget`: aquí, la clave de la fila de destino (no su nombre): cambiarle el nombre o el orden no la pierde. */
  columns: Keyed<{ name: string; role: ColumnRoleValue; isDone: boolean; wipLimit?: number | null; assignDueDays?: number | null; waitingDays?: number | null; defaultKind?: string | null; routineTarget?: string | null }>[];
  kinds: Keyed<{ name: string; color: string; titleTemplate: string; descriptionTemplate: string; subtaskTemplate: string[] }>[];
  hiddenGeneralKinds: string[];
  hideAllGeneralKinds: boolean;
  labels: Keyed<{ name: string; color: (typeof PALETTE)[number] }>[];
  taskFields: TaskFieldKey[];
  releaseTemplates: Keyed<{ kind: TemplateKindValue; name: string; content: string }>[];
};

const emptyDraft = (): Draft => ({
  name: "",
  description: "",
  columns: [withKey({ name: "", role: "NONE", isDone: false })],
  kinds: [],
  hiddenGeneralKinds: [],
  hideAllGeneralKinds: false,
  labels: [],
  taskFields: [],
  releaseTemplates: [],
});

function ColorField({ value, onChange, colors }: { value: string; onChange: (c: string) => void; colors: readonly string[] }) {
  const t = useT();
  return <ColorPicker value={value} onChange={(c) => c && onChange(c)} colors={colors} allowNone={false} allowCustom={colors.length > PALETTE.length} label={t("Color")} />;
}

function move<T>(list: T[], i: number, dir: -1 | 1): T[] {
  const j = i + dir;
  if (j < 0 || j >= list.length) return list;
  const copy = [...list];
  const tmp = copy[i];
  copy[i] = copy[j]!;
  copy[j] = tmp!;
  return copy;
}

/** Intercambia dos elementos de la lista (para subir y bajar dentro de un mismo tipo). */
function swapWith<T>(list: T[], i: number, j: number): T[] {
  const copy = [...list];
  [copy[i], copy[j]] = [copy[j]!, copy[i]!];
  return copy;
}

interface Props {
  templates: TemplateDto[];
  generalKinds: string[];
  /** Nombre guardado de un tipo general → cómo se enseña en el idioma de quien mira. */
  kindLabels: Record<string, string>;
  projects: { id: string; name: string }[];
  /** Plantillas de serie que se borraron y se pueden recuperar. */
  missingBuiltins: number;
  /** Editor de descripciones del administrador (Markdown o con barra), para los textos de las plantillas. */
  editorMode: EditorModeValue;
}

const NO_USERS: never[] = [];

/** «Falta el nombre de la columna 3.»: qué fila impidió guardar. */
function missingNameMessage({ what, n }: MissingTemplateName, t: T): string {
  switch (what) {
    case "template": return t("Falta el nombre de la plantilla.");
    case "column": return t("Falta el nombre de la columna {n}.", { n });
    case "kind": return t("Falta el nombre del tipo {n}.", { n });
    case "header": return t("Falta el nombre de la cabecera {n}.", { n });
    case "footer": return t("Falta el nombre del pie {n}.", { n });
    case "planHeader": return t("Falta el nombre de la cabecera {n} del plan para IA.", { n });
    case "planFooter": return t("Falta el nombre del pie {n} del plan para IA.", { n });
    case "label": return t("Falta el nombre de la etiqueta {n}.", { n });
  }
}

/** «Sobran 2 tipos propios: hay 32 y caben 30.» o «La etiqueta «Urgente» está repetida…»: qué impidió guardar. */
function listProblemMessage(p: TemplateListProblem, t: T): string {
  if ("max" in p) {
    const n = p.total - p.max;
    const v = { n, total: p.total, max: p.max };
    if (p.what === "kind") return n === 1 ? t("Sobra 1 tipo propio: hay {total} y caben {max}.", v) : t("Sobran {n} tipos propios: hay {total} y caben {max}.", v);
    return n === 1 ? t("Sobra 1 etiqueta: hay {total} y caben {max}.", v) : t("Sobran {n} etiquetas: hay {total} y caben {max}.", v);
  }
  switch (p.what) {
    case "column": return t("La columna «{name}» está repetida: cambia el nombre de una o quítala.", { name: p.name });
    case "kind": return t("El tipo «{name}» está repetido: cambia el nombre de uno o quítalo.", { name: p.name });
    case "label": return t("La etiqueta «{name}» está repetida: cambia el nombre de una o quítala.", { name: p.name });
  }
}

/** Las columnas como las edita el formulario: con su clave y el destino de las rutinas por la clave de su fila. */
function draftColumns(columns: TemplateInput["columns"]): Draft["columns"] {
  const rows = columns.map((c) => withKey({ ...c, role: liveColumnRole(c.role) }));
  return rows.map((c) => ({ ...c, routineTarget: c.routineTarget ? (rows.find((x) => labelKey(x.name) === labelKey(c.routineTarget!))?.key ?? null) : null }));
}

/** ¿Puede ser el destino de la siguiente aparición? Como al elegirlo en el tablero: ni terminada ni otra de rutinas. */
const isRoutineTarget = (c: Draft["columns"][number]) => !c.isDone && c.role !== "ROUTINES";

/** Las columnas como se guardan: sin claves, y cada ajuste solo con su rol. */
function savedColumns(rows: Draft["columns"]) {
  return rows.map(({ key: _key, waitingDays, routineTarget, ...c }) => {
    const target = c.role === "ROUTINES" ? rows.find((x) => x.key === routineTarget && isRoutineTarget(x)) : undefined;
    return { ...c, ...(c.role === "WAITING" && waitingDays ? { waitingDays } : {}), ...(target ? { routineTarget: target.name.trim() } : {}) };
  });
}

/** El borrador sin las claves locales de las filas, para saber si ha cambiado desde que se abrió. */
function draftKey(d: Draft): string {
  return JSON.stringify({ ...d, columns: withoutKeys(d.columns), kinds: withoutKeys(d.kinds), labels: withoutKeys(d.labels), releaseTemplates: withoutKeys(d.releaseTemplates) });
}

/** Id del campo del nombre de cada fila (para llevarle el foco si falta). */
const nameFieldId = (key: string) => `tpl-item-${key}`;

export function TemplatesAdmin({ templates, generalKinds, kindLabels, projects, missingBuiltins, editorMode }: Props) {
  const t = useT();
  const kindLabel = (name: string) => kindLabels[name] ?? name;
  const router = useRouter();
  const toast = useToast();
  const confirm = useConfirm();
  const [pending, start] = useActionTransition();
  // `version`: la de la plantilla que se abrió (para no pisar el cambio de otro administrador); `conflict`: cuántas veces
  // se ha intentado guardar y otra persona la había cambiado (cada intento vuelve a llevar el aviso a la vista).
  const [editing, setEditing] = useState<{ id: string | null; draft: Draft; version?: string; conflict?: number } | null>(null);
  // El aviso va arriba del cuerpo del modal, que tiene scroll propio, y «Guardar» está en el pie fijo: quien guarda tras
  // bajar hasta el final no lo veía. Se desplaza a la vista al aparecer.
  const conflictRef = useRef<HTMLDivElement>(null);
  const conflictCount = editing?.conflict ?? 0;
  useEffect(() => {
    if (conflictCount) conflictRef.current?.scrollIntoView({ block: "nearest" });
  }, [conflictCount]);
  const [deleting, setDeleting] = useState<TemplateDto | null>(null);
  const [picking, setPicking] = useState(false);
  const [sourceId, setSourceId] = useState("");

  // Campo de nombre vacío que impidió guardar (se marca como no válido hasta que se escriba).
  const [invalid, setInvalid] = useState<string | null>(null);

  // Cómo estaba la plantilla al abrir el editor: cerrar con cambios (Escape, Cancelar, la X, fuera o Atrás) pregunta antes,
  // como el editor de tipos de tarea.
  const initialDraft = useRef("");
  const asking = useRef(false);
  const openEditor = (e: { id: string | null; draft: Draft; version?: string }) => {
    initialDraft.current = draftKey(e.draft);
    setInvalid(null);
    setEditing(e);
  };
  const closeEditor = async (): Promise<boolean> => {
    if (asking.current || !editing) return false;
    if (draftKey(editing.draft) !== initialDraft.current) {
      asking.current = true;
      const ok = await confirm({
        title: t("Cambios sin guardar"),
        message: t("Has cambiado esta plantilla. ¿Cerrar y descartar los cambios?"),
        confirmLabel: t("Descartar cambios"),
        cancelLabel: t("Seguir editando"),
        danger: true,
      }).catch(() => false);
      asking.current = false;
      if (!ok) return false;
    }
    setEditing(null);
    return true;
  };
  // Y al recargar o cerrar la pestaña (el aviso del navegador), como el editor de plantillas de release.
  useUnsavedChangesGuard(editing !== null, () => editing !== null && draftKey(editing.draft) !== initialDraft.current, closeEditor);
  const draft = editing?.draft;
  const patch = (p: Partial<Draft>) => setEditing((e) => (e ? { ...e, draft: { ...e.draft, ...p } } : e));
  // Campo de nombre de una fila: obligatorio (el navegador lleva a él al guardar) y marcado si fue el que impidió guardar.
  const nameProps = (key: string) => {
    const id = nameFieldId(key);
    return { id, required: true, "aria-invalid": invalid === id ? true : undefined, onInput: () => invalid === id && setInvalid(null) };
  };
  // Columnas que se quedaron sin «Tipo por defecto» al borrar entero el nombre de un tipo (por la clave del tipo): lo
  // recuperan al escribir el nombre nuevo.
  const orphanColumns = useRef(new Map<string, string[]>());

  const toDraft = (tpl: TemplateInput): Draft => ({
    name: tpl.name,
    description: tpl.description ?? "",
    columns: draftColumns(tpl.columns),
    kinds: (tpl.kinds ?? []).map((k) => withKey({ name: k.name, color: k.color, titleTemplate: k.titleTemplate ?? "", descriptionTemplate: k.descriptionTemplate ?? "", subtaskTemplate: k.subtaskTemplate ?? [] })),
    hiddenGeneralKinds: tpl.hiddenGeneralKinds,
    hideAllGeneralKinds: tpl.hideAllGeneralKinds ?? false,
    labels: tpl.labels.map(withKey),
    taskFields: normalizeTaskFields(tpl.taskFields ?? []),
    releaseTemplates: (tpl.releaseTemplates ?? []).map((r) => withKey({ kind: r.kind, name: r.name, content: r.content ?? "" })),
  });

  const [retry] = useState(retryKeys);
  const save = () => {
    if (!editing) return;
    // Un nombre vacío (o solo espacios) en una columna, un tipo, una plantilla de release o una etiqueta: se dice cuál y se
    // lleva el foco a su campo (el servidor solo decía «El nombre es obligatorio.»).
    const missing = missingTemplateName(editing.draft);
    if (missing) {
      const id = missing.key ? nameFieldId(missing.key) : "tpl-name";
      setInvalid(id);
      toast(missingNameMessage(missing, t), "error");
      document.getElementById(id)?.focus();
      return;
    }
    // El formulario va sin la comprobación del navegador (noValidate): un campo que no la pasa (el plazo de una columna
    // «Asignación a persona» vacío o fuera de 1-365) se guardaría con su último valor válido. Se dice cuál y se lleva el foco.
    const bad = document.getElementById("template-form")?.querySelector<HTMLInputElement>("input:invalid, select:invalid, textarea:invalid");
    if (bad) {
      const column = Number(bad.dataset.assignColumn);
      toast(
        column
          ? t("El plazo de la columna {n} debe estar entre 1 y {max} días.", { n: column, max: MAX_ASSIGN_DUE_DAYS })
          : t("Revisa el campo «{name}»: {reason}", { name: bad.getAttribute("aria-label") ?? bad.labels?.[0]?.textContent ?? bad.name, reason: bad.validationMessage }),
        "error",
      );
      bad.focus();
      return;
    }
    // Un texto demasiado largo: el recuento sale bajo el suyo, pero el formulario es largo; se lleva la vista a su nombre.
    const longKind = editing.draft.kinds.find((k) => k.descriptionTemplate.length > MAX_DESCRIPTION);
    const long = longKind ?? editing.draft.releaseTemplates.find((r) => r.content.length > MAX_TEMPLATE);
    if (long) {
      toast(`${long.name}: ${longKind ? t("El texto inicial es demasiado largo.") : t("La plantilla es demasiado larga.")}`, "error");
      document.getElementById(nameFieldId(long.key))?.focus();
      return;
    }
    const problem = templateListProblem(editing.draft);
    if (problem) {
      toast(listProblemMessage(problem, t), "error");
      if ("key" in problem) {
        const id = nameFieldId(problem.key);
        setInvalid(id);
        document.getElementById(id)?.focus();
      }
      return;
    }
    // La respuesta de un guardado solo cierra su formulario, no el que se haya abierto después.
    const mine = initialDraft.current;
    start(async () => {
      // Sin líneas vacías ni repetidas en las subtareas predefinidas.
      const d = editing.draft;
      const body = {
        ...d,
        columns: savedColumns(d.columns),
        kinds: withoutKeys(d.kinds).map((k) => ({ ...k, subtaskTemplate: parseSubtaskLines(k.subtaskTemplate.join("\n")) })),
        labels: withoutKeys(d.labels),
        releaseTemplates: withoutKeys(d.releaseTemplates),
      };
      const res = await saveTemplate(body, editing.id, editing.version, editing.id ? undefined : retry.keyFor(body));
      if (isEditConflict(res)) return setEditing((e) => (e && initialDraft.current === mine ? { ...e, conflict: (e.conflict ?? 0) + 1 } : e));
      if (!res.ok) return toast(res.error, "error");
      retry.done();
      toast(editing.id ? t("Plantilla actualizada") : t("Plantilla creada"));
      if (initialDraft.current === mine) setEditing(null);
      router.refresh();
    });
  };

  const fromProject = () => {
    start(async () => {
      const res = await templateFromProject(sourceId);
      if (!res.ok) return toast(res.error, "error");
      setPicking(false);
      openEditor({ id: null, draft: toDraft(res.data) });
    });
  };

  const reset = async (tpl: TemplateDto) => {
    const ok = await confirm({
      title: t("Restablecer «{name}»", { name: tpl.name }),
      message: t("Se perderán los cambios hechos a esta plantilla y volverá a su contenido original. Los proyectos ya creados no cambian."),
      confirmLabel: t("Restablecer"),
      danger: true,
    });
    if (!ok) return;
    start(async () => {
      const res = await resetTemplate(tpl.id);
      if (!res.ok) return toast(res.error, "error");
      toast(t("Plantilla restablecida"));
      router.refresh();
    });
  };

  const restoreDefaults = () => {
    start(async () => {
      const res = await restoreDefaultTemplates();
      if (!res.ok) return toast(res.error, "error");
      const { restored, left } = res.data;
      if (left) toast(t("Recuperadas {n} de {total}: las demás no caben (máximo {max} plantillas).", { n: restored, total: restored + left, max: MAX_TEMPLATES }), "error");
      else toast(restored === 1 ? t("1 plantilla recuperada") : t("{n} plantillas recuperadas", { n: restored }));
      router.refresh();
    });
  };

  const remove = () => {
    if (!deleting) return;
    start(async () => {
      const res = await deleteTemplate(deleting.id);
      if (!res.ok) return toast(res.error, "error");
      toast(t("Plantilla borrada"));
      setDeleting(null);
      router.refresh();
    });
  };

  return (
    <div>
      <div className="mb-4">
        <h2 className="text-lg font-semibold">{t("Plantillas de proyecto")}</h2>
        <p className="flex items-center gap-1 text-sm text-slate-500">
          {t("Con qué columnas, tipos y etiquetas arranca un proyecto nuevo.")}
          <InfoTip topic={t("Plantillas de proyecto")}>{t("Se elige una al crear el proyecto. Cambiar una plantilla no afecta a los proyectos ya creados.")}</InfoTip>
        </p>
        <p className="text-sm text-slate-500">{t("Todas las personas pueden usar las plantillas propias para sus proyectos privados.")}</p>
      </div>

      {templates.length > 0 && (
        <ul className="card mb-3 divide-y divide-slate-200 dark:divide-slate-800">
          {templates.map((tpl) => (
            <li key={tpl.id} className="flex items-center gap-3 px-4 py-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="truncate font-medium">{tpl.name}</span>
                  {tpl.builtinKey && <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600 dark:bg-slate-800 dark:text-slate-300">{t("De serie")}</span>}
                  {tpl.builtinModified && <span className="shrink-0 text-xs text-amber-700 dark:text-amber-300">{t("modificada")}</span>}
                </div>
                {tpl.description && <div className="truncate text-sm text-slate-500">{tpl.description}</div>}
                <div className="text-xs text-slate-500">{summarizeTemplate(tpl, t)}</div>
              </div>
              <div className="ml-auto flex shrink-0 items-center">
                {tpl.builtinModified && (
                  <button className="btn-secondary mr-1" disabled={pending} onClick={() => void reset(tpl)} aria-label={t("Restablecer {name}", { name: tpl.name })}>
                    <RotateCcw size={14} /> <span className="hidden sm:inline">{t("Restablecer")}</span>
                  </button>
                )}
                <button className="btn-icon" onClick={() => openEditor({ id: tpl.id, draft: toDraft(tpl), version: tpl.version })} aria-label={t("Editar {name}", { name: tpl.name })}><Pencil size={15} /></button>
                <button className="btn-icon hover:text-red-600" onClick={() => setDeleting(tpl)} aria-label={t("Borrar {name}", { name: tpl.name })}><Trash2 size={15} /></button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {templates.length === 0 && <p className="mb-3 text-sm text-slate-500">{t("Aún no hay plantillas.")}</p>}

      <div className="flex flex-wrap gap-2">
        <button className="btn-primary" onClick={() => openEditor({ id: null, draft: emptyDraft() })}><Plus size={16} /> {t("Nueva plantilla")}</button>
        {/* Apagado, el motivo se ve al lado y es su descripción (con `title`, algunas herramientas nombraban el botón con él). */}
        <button className="btn-secondary" onClick={() => { setSourceId(projects[0]?.id ?? ""); setPicking(true); }} disabled={projects.length === 0} aria-describedby={projects.length === 0 ? "template-from-project-why" : undefined}>
          <Copy size={15} /> {t("Crear desde un proyecto…")}
        </button>
        {projects.length === 0 && <span id="template-from-project-why" className="self-center text-xs text-slate-500">{t("No hay proyectos.")}</span>}
        {missingBuiltins > 0 && (
          <button className="btn-secondary" disabled={pending} onClick={restoreDefaults}>
            <RotateCcw size={15} /> {t("Recuperar plantillas de serie")}
          </button>
        )}
      </div>

      {picking && (
        <Modal open onClose={() => setPicking(false)} title={t("Crear desde un proyecto")} size="sm">
          <div className="space-y-3">
            <p className="text-sm">{t("Se copiarán sus columnas, tipos propios, tipos generales ocultos, etiquetas y plantillas de release.")}</p>
            <select className="input" value={sourceId} onChange={(e) => setSourceId(e.target.value)} aria-label={t("Proyecto")}>
              {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            <div className="flex justify-end gap-2">
              <button className="btn-secondary" onClick={() => setPicking(false)}>{t("Cancelar")}</button>
              <button className="btn-primary" disabled={pending || !sourceId} onClick={fromProject}>{t("Continuar")}</button>
            </div>
          </div>
        </Modal>
      )}

      {editing && draft && (
        <Modal
          open
          onClose={closeEditor}
          title={editing.id ? t("Editar plantilla") : t("Nueva plantilla")}
          size="lg"
          footer={
            <>
              <button type="button" className="btn-secondary" onClick={() => void closeEditor()}><X size={15} /> {t("Cancelar")}</button>
              <button type="submit" form="template-form" className="btn-primary" disabled={pending || !draft.name.trim()}><Check size={15} /> {t("Guardar")}</button>
            </>
          }
        >
          {/* Lo editado sigue en el formulario; «Recargar» lo cierra y trae la lista con lo que guardó la otra persona. */}
          {!!editing.conflict && <div ref={conflictRef} className="mb-4 scroll-mt-2"><EditConflictNotice onReload={() => { setEditing(null); router.refresh(); }} /></div>}
          {/* Sin la comprobación del navegador: la propia dice qué fila es («Falta el nombre de la columna 3.»). */}
          <form id="template-form" className="space-y-6" noValidate onSubmit={(e) => { e.preventDefault(); save(); }}>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="label" htmlFor="tpl-name">{t("Nombre")}</label>
                <input id="tpl-name" className="input" value={draft.name} onChange={(e) => patch({ name: e.target.value })} maxLength={80} required aria-invalid={invalid === "tpl-name" ? true : undefined} onInput={() => invalid === "tpl-name" && setInvalid(null)} data-autofocus />
              </div>
              <div>
                <label className="label" htmlFor="tpl-desc">{t("Descripción")}</label>
                <input id="tpl-desc" className="input" value={draft.description} onChange={(e) => patch({ description: e.target.value })} maxLength={500} />
              </div>
            </div>

            <section>
              <h3 className="mb-2 text-sm font-semibold">{t("Columnas")}</h3>
              <ul className="space-y-2">
                {draft.columns.map((c, i) => {
                  // Los tipos que tendrá el proyecto: los propios de la plantilla y los generales que usa (y el guardado,
                  // aunque ya no esté entre ellos, para no perderlo sin querer).
                  const kindNames = [...new Set([
                    ...draft.kinds.map((k) => k.name.trim()).filter(Boolean),
                    ...generalKinds.filter((n) => generalKindUsed(draft, n)),
                    ...(c.defaultKind ? [c.defaultKind] : []),
                  ])];
                  const setCol = (p: Partial<typeof c>) => patch({ columns: draft.columns.map((x, j) => (j === i ? { ...x, ...p } : x)) });
                  const taken = (r: ColumnRoleValue) => isUniqueColumnRole(r) && draft.columns.some((x, j) => j !== i && x.role === r);
                  const assignDays = c.role === "NONE" ? (c.assignDueDays ?? null) : null;
                  return (
                    <li key={c.key} className="flex flex-wrap items-center gap-2">
                      {/* Con el plazo al lado, el nombre cede algo de ancho en escritorio para que la fila no se parta. */}
                      <input {...nameProps(c.key)} className={cn("input min-w-0 flex-1 basis-40", assignDays != null && "sm:basis-28")} value={c.name} onChange={(e) => setCol({ name: e.target.value })} maxLength={80} placeholder={t("Nombre")} aria-label={t("Nombre de la columna {n}", { n: i + 1 })} />
                      <select
                        className="input w-auto"
                        value={assignDays != null ? ASSIGN : c.role}
                        // «Asignación a persona» es rol NONE con plazo; cualquier otro rol (o «Ninguno») quita el plazo.
                        onChange={(e) => setCol(e.target.value === ASSIGN ? { role: "NONE", assignDueDays: assignDays ?? DEFAULT_TEMPLATE_ASSIGN_DAYS } : { role: e.target.value as ColumnRoleValue, assignDueDays: null })}
                        aria-label={t("Rol especial")}
                      >
                        {COLUMN_ROLES.flatMap((r) => [
                          <option key={r} value={r} disabled={taken(r)}>{t(ROLE_LABEL[r])}</option>,
                          ...(r === "NONE" ? [
                            // Solo el nombre: el plazo va en el campo de al lado (con él dentro, el selector partía la fila).
                            <option key={ASSIGN} value={ASSIGN}>{t("Asignación a persona")}</option>,
                          ] : []),
                        ])}
                      </select>
                      {assignDays != null && (
                        <span className="flex items-center gap-1 whitespace-nowrap text-sm">
                          <AssignDaysInput value={assignDays} onChange={(n) => setCol({ assignDueDays: n })} label={t("Días del plazo de la columna {n}", { n: i + 1 })} column={i + 1} />
                          {assignDays === 1 ? t("día") : t("días")}
                        </span>
                      )}
                      {c.role === "WAITING" && (
                        <span className="flex items-center gap-1 whitespace-nowrap text-sm">
                          <WaitingDaysInput value={c.waitingDays ?? null} onChange={(waitingDays) => setCol({ waitingDays })} label={t("Días de espera de la columna {n} antes de recordárselo a la persona asignada", { n: i + 1 })} />
                          {c.waitingDays === 1 ? t("día") : t("días")}
                        </span>
                      )}
                      {c.role === "ROUTINES" && (
                        <select
                          className="input w-auto max-w-56"
                          value={draft.columns.some((x) => x.key === c.routineTarget && isRoutineTarget(x)) ? c.routineTarget! : ""}
                          onChange={(e) => setCol({ routineTarget: e.target.value || null })}
                          aria-label={t("Destino de la siguiente aparición de la columna {n}", { n: i + 1 })}
                          title={t("Destino de la siguiente aparición")}
                        >
                          <option value="">{t("La siguiente, en esta columna")}</option>
                          {draft.columns.filter((x) => x.key !== c.key && isRoutineTarget(x) && x.name.trim()).map((x) => <option key={x.key} value={x.key}>{t("La siguiente, en «{name}»", { name: x.name.trim() })}</option>)}
                        </select>
                      )}
                      <select
                        className="input w-auto max-w-40"
                        value={c.defaultKind ?? ""}
                        onChange={(e) => setCol({ defaultKind: e.target.value || null })}
                        aria-label={t("Tipo por defecto de la columna {n}", { n: i + 1 })}
                        title={t("Tipo con el que se abre «Nueva tarea» desde esta columna")}
                      >
                        <option value="">{t("Sin tipo por defecto")}</option>
                        {kindNames.map((n) => <option key={n} value={n}>{kindLabel(n)}</option>)}
                      </select>
                      <label className="flex items-center gap-1 text-sm">
                        <input type="checkbox" checked={c.isDone} onChange={(e) => setCol({ isDone: e.target.checked })} /> {t("Cuenta como terminada")}
                      </label>
                      <button type="button" className="btn-icon" disabled={i === 0} onClick={() => patch({ columns: move(draft.columns, i, -1) })} aria-label={t("Subir la columna {n}", { n: i + 1 })}><ArrowUp size={15} /></button>
                      <button type="button" className="btn-icon" disabled={i === draft.columns.length - 1} onClick={() => patch({ columns: move(draft.columns, i, 1) })} aria-label={t("Bajar la columna {n}", { n: i + 1 })}><ArrowDown size={15} /></button>
                      <button type="button" className="btn-icon hover:text-red-600" disabled={draft.columns.length <= 1} onClick={() => patch({ columns: draft.columns.filter((_, j) => j !== i) })} aria-label={t("Quitar la columna {n}", { n: i + 1 })}><Trash2 size={15} /></button>
                    </li>
                  );
                })}
              </ul>
              <button type="button" className="btn-secondary mt-2" disabled={draft.columns.length >= MAX_TEMPLATE_COLUMNS} onClick={() => patch({ columns: [...draft.columns, withKey({ name: "", role: "NONE", isDone: false })] })}>
                <Plus size={15} /> {t("Añadir columna")}
              </button>
            </section>

            <section>
              <h3 className="mb-2 text-sm font-semibold">{t("Tipos de tarea propios del proyecto")}</h3>
              <ul className="space-y-3">
                {draft.kinds.map((k, i) => {
                  const setKind = (p: Partial<typeof k>) => patch({ kinds: draft.kinds.map((x, j) => (j === i ? { ...x, ...p } : x)) });
                  // Los otros tipos que tendrá el proyecto: si alguno se llama como este, las columnas siguen con él.
                  const others = [...draft.kinds.filter((_, j) => j !== i).map((x) => x.name), ...generalKinds.filter((n) => generalKindUsed(draft, n))];
                  const rename = (name: string) => {
                    const r = followKindRename(draft.columns, k.name, name, others, orphanColumns.current.get(k.key));
                    if (r.orphans.length) orphanColumns.current.set(k.key, r.orphans);
                    else orphanColumns.current.delete(k.key);
                    patch({ kinds: draft.kinds.map((x, j) => (j === i ? { ...x, name } : x)), columns: r.columns });
                  };
                  const remove = () => {
                    orphanColumns.current.delete(k.key);
                    patch({ kinds: draft.kinds.filter((_, j) => j !== i), columns: dropColumnDefaultKind(draft.columns, k.name, others) });
                  };
                  return (
                    <li key={k.key} className="space-y-2 rounded-lg border border-slate-200 p-3 dark:border-slate-700">
                      <div className="flex items-center gap-2">
                        <input {...nameProps(k.key)} className="input min-w-0 flex-1" value={k.name} onChange={(e) => rename(e.target.value)} maxLength={40} placeholder={t("Nombre")} aria-label={t("Nombre del tipo {n}", { n: i + 1 })} />
                        <button type="button" className="btn-icon" disabled={i === 0} onClick={() => patch({ kinds: move(draft.kinds, i, -1) })} aria-label={t("Subir el tipo {n}", { n: i + 1 })}><ArrowUp size={15} /></button>
                        <button type="button" className="btn-icon" disabled={i === draft.kinds.length - 1} onClick={() => patch({ kinds: move(draft.kinds, i, 1) })} aria-label={t("Bajar el tipo {n}", { n: i + 1 })}><ArrowDown size={15} /></button>
                        <button type="button" className="btn-icon hover:text-red-600" onClick={remove} aria-label={t("Quitar el tipo {n}", { n: i + 1 })}><Trash2 size={15} /></button>
                      </div>
                      <ColorField value={k.color} onChange={(color) => setKind({ color })} colors={KIND_COLORS} />
                      <input className="input" value={k.titleTemplate} onChange={(e) => setKind({ titleTemplate: e.target.value })} maxLength={200} placeholder={t("Título automático (opcional)")} aria-label={t("Título automático")} />
                      <DescriptionField mode={editorMode} textareaClassName="input field-sizing-content min-h-14" value={k.descriptionTemplate} onValueChange={(v) => setKind({ descriptionTemplate: v })} users={NO_USERS} placeholder={t("Texto inicial de la descripción (opcional)")} />
                      <TooLongNotice value={k.descriptionTemplate} max={MAX_DESCRIPTION} text={t("El texto inicial es demasiado largo.")} />
                      <textarea className="input" rows={2} value={k.subtaskTemplate.join("\n")} onChange={(e) => setKind({ subtaskTemplate: e.target.value.split("\n") })} placeholder={t("Subtareas predefinidas (una por línea, opcional)")} aria-label={t("Subtareas predefinidas")} />
                      <SubtaskLinesNote text={k.subtaskTemplate.join("\n")} />
                    </li>
                  );
                })}
              </ul>
              <button type="button" className="btn-secondary mt-2" disabled={draft.kinds.length >= MAX_TEMPLATE_KINDS} onClick={() => patch({ kinds: [...draft.kinds, withKey({ name: "", color: "#6366f1", titleTemplate: "", descriptionTemplate: "", subtaskTemplate: [] })] })}>
                <Plus size={15} /> {t("Añadir tipo")}
              </button>
            </section>

            <section>
              {/* En positivo, como en los ajustes del proyecto (marcado = se usa); se guarda como «ocultos» y «ocultar
                  todos» (project-templates-core.ts). Antes decía «que no se usarán» (marcado = oculto) y, con «ocultar
                  todos», seguían marcados solo algunos: parecía que los demás sí se usaban. */}
              <h3 className="mb-1 text-sm font-semibold">{t("Tipos generales que se usan")}</h3>
              <p className="mb-2 text-xs text-slate-500">{t("Si no hay tipos propios, siempre queda al menos uno visible.")}</p>
              <div className="flex flex-wrap gap-x-4 gap-y-1">
                {generalKinds.map((name) => (
                  <label key={name} className="flex items-center gap-1.5 text-sm">
                    <input
                      type="checkbox"
                      checked={generalKindUsed(draft, name)}
                      onChange={(e) => patch(setGeneralKindUsed(draft, generalKinds, name, e.target.checked))}
                    />
                    {kindLabel(name)}
                  </label>
                ))}
                <label className="flex items-center gap-1.5 text-sm font-medium">
                  <input type="checkbox" checked={draft.hideAllGeneralKinds} onChange={(e) => patch({ hideAllGeneralKinds: e.target.checked })} />
                  {t("Ninguno (ocultar todos los tipos generales)")}
                </label>
              </div>
              {/* Nombres guardados como ocultos que ya no existen como tipo general: se pueden quitar de la lista. */}
              {draft.hiddenGeneralKinds.some((n) => !generalKinds.includes(n)) && (
                <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
                  <span>{t("Ocultos que ya no existen:")}</span>
                  {draft.hiddenGeneralKinds.filter((n) => !generalKinds.includes(n)).map((name) => (
                    <span key={name} className="inline-flex items-center gap-0.5">
                      {t("{name} (ya no existe)", { name })}
                      <button type="button" className="btn-icon h-6 w-6" onClick={() => patch({ hiddenGeneralKinds: draft.hiddenGeneralKinds.filter((n) => n !== name) })} aria-label={t("Quitar «{name}»", { name })}>
                        <X size={13} />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </section>

            <section>
              <h3 className="mb-1 text-sm font-semibold">{t("Campos opcionales de las tareas")}</h3>
              <TaskFieldToggles
                value={draft.columns.some((c) => c.role === "BUDGET") ? normalizeTaskFields([...draft.taskFields, "cost"]) : draft.taskFields}
                onChange={(taskFields) => patch({ taskFields })}
                lockedCost={draft.columns.some((c) => c.role === "BUDGET") ? t("Hay una columna de presupuesto: el coste siempre se activa.") : null}
              />
            </section>

            {/* Las del plan para IA, solo si la plantilla tiene una columna de ese rol (o ya trae alguna). */}
            {[RELEASE_TEMPLATE_KINDS, PLAN_TEMPLATE_KINDS].map((kinds) => kinds === PLAN_TEMPLATE_KINDS && !draft.columns.some((c) => c.role === "AI_PLAN") && !draft.releaseTemplates.some((r) => r.kind.startsWith("PLAN_")) ? null : (
            <section key={kinds[0]}>
              <h3 className="mb-1 text-sm font-semibold">{kinds === PLAN_TEMPLATE_KINDS ? t("Plantillas del plan de trabajo para IA") : t("Plantillas de release notes")}</h3>
              <p className="mb-2 text-xs text-slate-500">{t("Cabeceras y pies; admiten Markdown.")}</p>
              {kinds.map((kind) => {
                const forPlan = kinds === PLAN_TEMPLATE_KINDS;
                const isHeader = kind === "HEADER" || kind === "PLAN_HEADER";
                const items = draft.releaseTemplates.map((r, index) => ({ r, index })).filter((x) => x.r.kind === kind);
                const setRel = (index: number, p: Partial<Draft["releaseTemplates"][number]>) => patch({ releaseTemplates: draft.releaseTemplates.map((x, j) => (j === index ? { ...x, ...p } : x)) });
                const title = isHeader ? t("Cabeceras") : t("Pies");
                return (
                  <div key={kind} className="mb-3">
                    <h4 className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">{title}</h4>
                    <ul className="space-y-3">
                      {items.map(({ r, index }, pos) => (
                        <li key={r.key} className="space-y-2 rounded-lg border border-slate-200 p-3 dark:border-slate-700">
                          <div className="flex items-center gap-2">
                            <input {...nameProps(r.key)} className="input min-w-0 flex-1" value={r.name} onChange={(e) => setRel(index, { name: e.target.value })} maxLength={60} placeholder={t("Nombre")} aria-label={forPlan ? t("Nombre de la plantilla del plan {n}", { n: pos + 1 }) : t("Nombre de la plantilla de release {n}", { n: pos + 1 })} />
                            <button type="button" className="btn-icon" disabled={pos === 0} onClick={() => patch({ releaseTemplates: swapWith(draft.releaseTemplates, index, items[pos - 1]!.index) })} aria-label={forPlan ? t("Subir la plantilla del plan {n}", { n: pos + 1 }) : t("Subir la plantilla de release {n}", { n: pos + 1 })}><ArrowUp size={15} /></button>
                            <button type="button" className="btn-icon" disabled={pos === items.length - 1} onClick={() => patch({ releaseTemplates: swapWith(draft.releaseTemplates, index, items[pos + 1]!.index) })} aria-label={forPlan ? t("Bajar la plantilla del plan {n}", { n: pos + 1 }) : t("Bajar la plantilla de release {n}", { n: pos + 1 })}><ArrowDown size={15} /></button>
                            <button type="button" className="btn-icon hover:text-red-600" onClick={() => patch({ releaseTemplates: draft.releaseTemplates.filter((_, j) => j !== index) })} aria-label={forPlan ? t("Quitar la plantilla del plan {n}", { n: pos + 1 }) : t("Quitar la plantilla de release {n}", { n: pos + 1 })}><Trash2 size={15} /></button>
                          </div>
                          <DescriptionField mode={editorMode} textareaClassName="input field-sizing-content min-h-20 font-mono text-[13px]" value={r.content} onValueChange={(v) => setRel(index, { content: v })} users={NO_USERS} placeholder={t("Contenido (Markdown)")} />
                          <TooLongNotice value={r.content} max={MAX_TEMPLATE} text={t("La plantilla es demasiado larga.")} />
                        </li>
                      ))}
                    </ul>
                    <button type="button" className="btn-secondary mt-2" disabled={items.length >= MAX_RELEASE_TEMPLATES_PER_KIND} onClick={() => patch({ releaseTemplates: [...draft.releaseTemplates, withKey({ kind, name: "", content: "" })] })}>
                      <Plus size={15} /> {isHeader ? t("Añadir cabecera") : t("Añadir pie")}
                    </button>
                  </div>
                );
              })}
            </section>
            ))}

            <section>
              <h3 className="mb-2 text-sm font-semibold">{t("Etiquetas")}</h3>
              <ul className="space-y-2">
                {draft.labels.map((l, i) => {
                  const setLabel = (p: Partial<typeof l>) => patch({ labels: draft.labels.map((x, j) => (j === i ? { ...x, ...p } : x)) });
                  return (
                    <li key={l.key} className="flex flex-wrap items-center gap-2">
                      <input {...nameProps(l.key)} className="input min-w-0 flex-1 basis-40" value={l.name} onChange={(e) => setLabel({ name: e.target.value })} maxLength={40} placeholder={t("Nombre")} aria-label={t("Nombre de la etiqueta {n}", { n: i + 1 })} />
                      <ColorField value={l.color} onChange={(color) => setLabel({ color: color as typeof l.color })} colors={PALETTE} />
                      <button type="button" className="btn-icon hover:text-red-600" onClick={() => patch({ labels: draft.labels.filter((_, j) => j !== i) })} aria-label={t("Quitar la etiqueta {n}", { n: i + 1 })}><Trash2 size={15} /></button>
                    </li>
                  );
                })}
              </ul>
              <button type="button" className="btn-secondary mt-2" disabled={draft.labels.length >= MAX_TEMPLATE_LABELS} onClick={() => patch({ labels: [...draft.labels, withKey({ name: "", color: PALETTE[0] })] })}>
                <Plus size={15} /> {t("Añadir etiqueta")}
              </button>
            </section>
          </form>
        </Modal>
      )}

      {deleting && (
        <Modal open onClose={() => setDeleting(null)} title={t("Borrar «{name}»", { name: deleting.name })} size="sm">
          <div className="space-y-3">
            <p className="text-sm">{t("Los proyectos ya creados con esta plantilla no cambian.")}</p>
            <div className="flex justify-end gap-2">
              <button className="btn-secondary" onClick={() => setDeleting(null)}>{t("Cancelar")}</button>
              <button className="btn-danger" disabled={pending} onClick={remove}>{t("Borrar plantilla")}</button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
