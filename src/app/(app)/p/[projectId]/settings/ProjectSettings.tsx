"use client";

import { retryKeys } from "@/lib/retry-key";
import { CalendarClock, Check, EyeOff, Link2, Loader2, MailPlus, Pencil, Plus, Trash2, Users as UsersIcon, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useRef } from "react";
import { focusWhenGone, keepFocusNear } from "@/components/ui/keep-focus";
import { useUnsavedChangesGuard } from "@/components/useUnsavedChangesGuard";
import { changedFields } from "@/lib/changed-fields";
import { isEditConflict, seenFields } from "@/lib/edit-conflict-core";
import { cleanName, sameName } from "@/lib/name-spaces";
import { useDraft, useServerState, useTextDraft, useToggleDraft } from "@/components/useDraft";
import { privateKeepNames } from "@/lib/project-private";
import {
  createDeliverable, createLabel, deleteDeliverable, deleteLabel, addProjectMember, deleteProject, removeProjectMember, setProjectVisibility, setAttachmentLimits, setGoogleShareMode, setTaskFields, updateDeliverable, updateLabel, updateProject,
} from "@/actions/projects";
import { formatDay } from "@/lib/dates";
import { formatDate } from "@/lib/format";
import { useIntlLocale, useLocale, useT } from "@/i18n/client";
import { localizeGeneralKind, localizeGeneralKinds } from "@/lib/kinds-localize";
import { TaskFieldToggles } from "@/components/TaskFieldToggles";
import { ColorPicker } from "@/components/ui/ColorPicker";
import { cn } from "@/components/ui/cn";
import { InfoTip } from "@/components/ui/InfoTip";
import { EditConflictNotice } from "@/components/ui/EditConflictNotice";
import { Modal } from "@/components/ui/Modal";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { useToast } from "@/components/ui/Toast";
import { TypeBadge } from "@/components/ui/TypeBadge";
import { isWhite, onColor, PALETTE, RELEASE_ZIP_MAX_MB, RELEASE_ZIP_MIN_MB, type TemplateKindValue } from "@/lib/constants";
import { GOOGLE_SHARE_MODES, isDomainMode, type GoogleShareMode } from "@/lib/google-share";
import type { TaskFieldKey } from "@/lib/task-fields";
import { FILE_MAX_DEFAULT_MB, FILE_MAX_MAX_MB, FILE_MAX_MIN_MB } from "@/lib/upload-size";
import type { EditorModeValue, KindOption, LabelOption, TemplateOption } from "@/lib/types";
import { ReleaseTemplateList } from "@/components/ReleaseTemplateList";
import { PlanTemplateLists } from "@/components/PlanTemplateLists";
import {
  createProjectReleaseTemplate, deleteProjectReleaseTemplate, moveProjectReleaseTemplate, updateProjectReleaseTemplate,
} from "@/actions/project-release-templates";
import { ExportProject } from "./ExportProject";
import { ProjectSettingsTabs } from "./ProjectSettingsTabs";
import type { ProjectSettingsTab } from "./project-settings-tabs";
import { KindsManager, type KindRow } from "@/components/kinds/KindsManager";
import { setGeneralKindEnabled } from "@/actions/project-kinds";
import { useActionTransition } from "@/components/useActionTransition";
import { useTypedText } from "@/components/board/typedText";
import { whileLeaving } from "@/components/project/AccessWatch";
import { confirmRemoveMember, personDutiesWarning } from "@/components/personDutiesWarning";
import { generateInviteLink, inviteToProject, resendInvite } from "@/actions/users";
import { DateInput } from "@/components/ui/typedDate";
import { copyText } from "@/components/ui/clipboard";
import { actionThrowResult } from "@/lib/stale-action";
import { textHash } from "@/lib/text-version";
import { VersionChoiceNotice } from "@/components/ui/EditConflictNotice";

interface Props {
  isAdmin: boolean;
  currentUserId: string;
  project: { id: string; name: string; description: string; visibility: "TEAM" | "PRIVATE"; releaseZipMaxMb: number; taskAttachMaxMb: number; googleShareMode: GoogleShareMode; fileMaxMb: number; taskFields: TaskFieldKey[]; budgetColumns: number; members: MemberRow[] };
  labels: LabelOption[];
  kinds: KindRow[];
  /** Todos los tipos generales, con si el proyecto los usa y cuántas tareas tienen aquí. */
  generalKinds: (KindOption & { enabled: boolean; taskCount: number })[];
  deliverables: DeliverableRow[];
  users: { id: string; name: string; role: "ADMIN" | "MEMBER" }[];
  /** Hay envío de emails: los administradores tienen «Reenviar invitación» en los miembros con la invitación pendiente. */
  emailAvailable: boolean;
  editorMode: EditorModeValue;
  /** Integración con Google: si está activa y el dominio de Workspace configurado (para ofrecer compartir con él). */
  google: { enabled: boolean; domain: string | null };
  /** Sección «Almacenamiento» de la pestaña Adjuntos y límites (la monta la página). */
  storageSection?: React.ReactNode;
  /** Sección «Informe semanal por email» (la monta la página). */
  reportSchedule?: React.ReactNode;
  /** «Aplicar plantilla» (pestaña Tablero, quien gestiona el proyecto; la monta la página). */
  applyTemplate?: React.ReactNode;
  /** «Compartir fuera» (pestaña Tablero, solo administradores; la monta la página). */
  shareOutSection?: React.ReactNode;
  /** Cabeceras y pies de release del proyecto. */
  releaseTemplates: { headers: TemplateOption[]; footers: TemplateOption[] };
  /** Cabeceras y pies del plan de trabajo para IA del proyecto. */
  planTemplates: { headers: TemplateOption[]; footers: TemplateOption[] };
  tab: ProjectSettingsTab;
  /** `?tab=` pedido que no es ninguna de las pestañas de esta persona (se abre la primera y se avisa). */
  unknownTab?: string;
  /** …y es una pestaña de gestión que esta persona no tiene. */
  restrictedTab?: ProjectSettingsTab;
}

const PROJECT_TEMPLATE_ACTIONS = (projectId: string) => ({
  create: (kind: TemplateKindValue, input: { name: string; content: string }, requestKey?: string) => createProjectReleaseTemplate(projectId, kind, input, requestKey),
  update: updateProjectReleaseTemplate,
  move: moveProjectReleaseTemplate,
  remove: deleteProjectReleaseTemplate,
});

const SHARE_MODE_LABEL: Record<GoogleShareMode, string> = {
  DOMAIN_WRITE: "Todo el dominio puede editar",
  DOMAIN_READ: "Todo el dominio puede leer",
  MEMBERS: "Solo las personas del proyecto (editores)",
  NONE: "No compartir (solo quien lo crea)",
};

/** Tarjeta de una sección: título, una línea breve opcional y, si hace falta explicar más, una nota «i» (`tip`). */
function Section({ title, description, tip, children, id }: { title: string; description?: string; tip?: React.ReactNode; children?: React.ReactNode; id?: string }) {
  const t = useT();
  return (
    <section id={id} className="card scroll-mt-4 p-5">
      <h2 className="flex items-center gap-1.5 font-semibold">{t(title)}{tip && <InfoTip topic={t(title)}>{tip}</InfoTip>}</h2>
      {description && <p className="mt-0.5 text-sm text-slate-500">{t(description)}</p>}
      {children && <div className="mt-4">{children}</div>}
    </section>
  );
}

export function ProjectSettings({ isAdmin, currentUserId, project, deliverables, kinds, generalKinds, labels: initialLabels, users, emailAvailable, editorMode, google, reportSchedule, storageSection, releaseTemplates, planTemplates, tab, unknownTab, restrictedTab, applyTemplate, shareOutSection }: Props) {
  const t = useT();
  const uiLocale = useLocale();
  const router = useRouter();
  const toast = useToast();
  const confirm = useConfirm();
  const [pending, start] = useActionTransition();
  const name = useTextDraft(project.name);
  const description = useTextDraft(project.description);
  // Lo que ha guardado otra persona en un campo que también se ha cambiado aquí: no se guarda nada hasta elegir.
  const [clash, setClash] = useState<{ field: "name" | "description"; label: string; text: string }[] | null>(null);
  const clashBox = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (clash) clashBox.current?.focus();
  }, [clash]);
  const zipMb = useDraft(String(project.releaseZipMaxMb));
  const taskMb = useDraft(String(project.taskAttachMaxMb));
  const shareMode = useDraft(project.googleShareMode);
  const fileMb = useDraft(String(project.fileMaxMb));
  const visibility = useDraft(project.visibility);
  const [labels, setLabels] = useServerState(initialLabels);
  const [taskFields, setTaskFieldsDraft] = useToggleDraft(project.taskFields);
  const [confirmName, setConfirmName] = useState("");
  // Nombre, descripción o topes escritos sin guardar: se avisa antes de salir de la página o de esta pestaña.
  useUnsavedChangesGuard(
    true,
    () => name.changed || description.changed || fileMb.changed || taskMb.changed || zipMb.changed,
    () => confirm({ title: t("Cambios sin guardar"), message: t("Has cambiado los ajustes del proyecto y no los has guardado. ¿Salir y descartar los cambios?"), confirmLabel: t("Descartar cambios"), cancelLabel: t("Seguir editando"), danger: true }),
  );
  // Si pierde el acceso con esto a medias, el aviso lo da para copiarlo (AccessWatch).
  useTypedText(() => [name.changed && name.value, description.changed && description.value]);
  // Los miembros de un proyecto privado lo gestionan aunque no sean administradores.
  const isPrivateProject = project.visibility === "PRIVATE";
  // Al pasar a privado siguen con acceso los asignados (quien lo creó, entre ellos) y quien lo cambia: lo dice la confirmación.
  const intlLocale = useIntlLocale();
  const canManage = isAdmin || isPrivateProject;

  const run = (fn: () => Promise<{ ok: true } | { ok: false; error: string }>, success: string, after?: () => void) =>
    start(async () => {
      const res = await fn();
      if (!res.ok) return toast(res.error, "error");
      toast(success);
      after?.();
    });

  /** Guarda el nombre y la descripción que se han cambiado. `choice`: qué se queda de lo que chocaba (el aviso). */
  const saveTexts = (choice?: "mine" | "theirs") => {
    const theirs = choice ? Object.fromEntries((clash ?? []).map((c) => [c.field, c.text])) : {};
    // El nombre, como lo guarda el servidor (sin espacios de más): si no, seguía contando como cambiado después de guardar.
    const mine = { name: cleanName(name.value) || name.value, description: description.value, ...(choice === "theirs" ? theirs : {}) };
    const base = { name: name.base, description: description.base, ...theirs };
    name.set(mine.name);
    name.rebase(base.name);
    description.set(mine.description);
    description.rebase(base.description);
    const input = changedFields(mine, base);
    // «Usar la otra» y nada más que guardar.
    if (choice === "theirs" && !Object.keys(input).length) {
      setClash(null);
      return router.refresh();
    }
    start(async () => {
      const res = await updateProject(project.id, input, { name: textHash(base.name), description: textHash(base.description) });
      if (!res.ok) return toast(res.error, "error");
      const { conflict } = res.data;
      if (conflict) {
        return setClash([
          ...(conflict.name !== undefined ? [{ field: "name" as const, label: t("El nombre que ha guardado la otra persona:"), text: conflict.name }] : []),
          ...(conflict.description !== undefined ? [{ field: "description" as const, label: t("La descripción que ha guardado la otra persona:"), text: conflict.description }] : []),
        ]);
      }
      setClash(null);
      name.rebase(mine.name);
      description.rebase(mine.description);
      toast(t("Proyecto actualizado"));
    });
  };
  const chooseTexts = (choice: "mine" | "theirs") => (e: React.MouseEvent<HTMLButtonElement>) => {
    const id = clash?.[0]?.field === "name" ? "p-name" : "p-desc";
    focusWhenGone(e.currentTarget, () => document.getElementById(id));
    saveTexts(choice);
  };

  return (
    <div className="mx-auto max-w-3xl space-y-5 p-4 md:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-semibold">{t("Ajustes del proyecto")}</h1>
        <Link href={`/p/${project.id}`} className="btn-primary">{t("Ir al tablero")}</Link>
      </div>

      <ProjectSettingsTabs projectId={project.id} active={tab} canManage={canManage} unknown={unknownTab} restricted={restrictedTab} />

      {tab === "general" && (
        <>
      {canManage && (
        <Section title="General">
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              saveTexts();
            }}
          >
            <div>
              <label className="label" htmlFor="p-name">{t("Nombre")}</label>
              <input id="p-name" className="input" value={name.value} onChange={(e) => name.set(e.target.value)} maxLength={80} required />
            </div>
            <div>
              <label className="label" htmlFor="p-desc">{t("Descripción")}</label>
              <textarea id="p-desc" className="input" rows={2} value={description.value} onChange={(e) => description.set(e.target.value)} maxLength={2000} />
            </div>
            {clash && (
              <VersionChoiceNotice
                ref={clashBox}
                message={t("Otra persona ha cambiado lo mismo mientras lo editabas. Lo tuyo aún no se ha guardado.")}
                theirs={clash}
                mine={clash.map((c) => (c.field === "name" ? name : description).value).join("\n\n")}
                busy={pending}
                onKeepMine={chooseTexts("mine")}
                onUseTheirs={chooseTexts("theirs")}
              />
            )}
            <button className="btn-primary" disabled={pending}>{t("Guardar")}</button>
          </form>
        </Section>
      )}

      {!isAdmin && isPrivateProject && (
        <Section id="members" title="Visibilidad" description="Privado: solo lo ven sus miembros (tampoco los administradores). Cualquiera de ellos añade o quita miembros.">
          <MemberManager projectId={project.id} projectName={project.name} currentUserId={currentUserId} members={project.members} users={users} isPrivate />
        </Section>
      )}

      {isAdmin && (
        <Section id="members" title="Visibilidad">
          <div className="space-y-2">
            <label className="flex items-start gap-2 text-sm">
              <input type="radio" name="visibility" className="mt-1" checked={visibility.value === "TEAM"} onChange={() => visibility.set("TEAM")} />
              <UsersIcon size={15} className="mt-0.5 shrink-0" />
              <span>
                {t("Equipo")}
                <span className="block text-xs text-slate-500">{t("Sus miembros y todos los administradores.")}</span>
              </span>
            </label>
            <label className="flex items-start gap-2 text-sm">
              <input type="radio" name="visibility" className="mt-1" checked={visibility.value === "PRIVATE"} onChange={() => visibility.set("PRIVATE")} />
              <EyeOff size={15} className="mt-0.5 shrink-0" />
              <span>
                {t("Privado: solo sus miembros")}
                <span className="block text-xs text-slate-500">{t("Tampoco los administradores. Sus miembros lo siguen siendo y tú también pasas a serlo.")}</span>
              </span>
            </label>
          </div>
          {!visibility.changed && (
            <div className="mt-3">
              <div className="mb-1 flex items-center gap-1 text-xs font-medium text-slate-500">
                {t("Miembros")}
                {!isPrivateProject && <InfoTip topic={t("Miembros")}>{t("Los administradores ven todos los proyectos de equipo. Si añades a uno como miembro, el proyecto le sale en sus selectores y cuenta como miembro, igual que el resto.")}</InfoTip>}
              </div>
              <MemberManager projectId={project.id} projectName={project.name} currentUserId={currentUserId} members={project.members} users={users} isPrivate={isPrivateProject} canInvite canResend={emailAvailable} />
            </div>
          )}
          {visibility.changed && (
            <button
              className="btn-primary mt-4"
              disabled={pending}
              onClick={async () => {
                if (visibility.value === "PRIVATE" && !(await confirm({ title: t("Hacer el proyecto privado"), message: project.members.some((m) => m.id !== currentUserId)
                  ? t("¿Hacer el proyecto privado? Mantienen el acceso, con sus tarjetas: {names} (sus miembros, entre ellos quien lo creó, y tú). Los administradores que no sean miembros (los que lo veían solo por tenerlo en «Proyectos en los que trabajo») dejarán de verlo y se desasignarán sus tarjetas. Después podrás quitar miembros.", { names: privateKeepNames(project.members, currentUserId, t, intlLocale) })
                  // Sin más miembros que tú, la lista sería solo «tú» y el paréntesis lo repetía («tú (…, y tú)»).
                  : t("¿Hacer el proyecto privado? Solo tú mantienes el acceso, con tus tarjetas. Los administradores que no sean miembros (los que lo veían solo por tenerlo en «Proyectos en los que trabajo») dejarán de verlo y se desasignarán sus tarjetas."), confirmLabel: t("Hacer privado"), danger: true }))) return;
                run(() => setProjectVisibility(project.id, visibility.value), t("Visibilidad actualizada"));
              }}
            >
              {t("Guardar visibilidad")}
            </button>
          )}
        </Section>
      )}

      {canManage && google.enabled && (
        <Section title="Documentos de Google" description="Con quién se comparten los Docs, Sheets y Slides creados desde las tareas." tip={t("Si el documento no se puede compartir, se crea igualmente y se avisa en la tarea de que solo lo ve quien lo crea.")}>
          <form
            className="space-y-2"
            onSubmit={(e) => {
              e.preventDefault();
              run(async () => setGoogleShareMode(project.id, shareMode.value), t("Proyecto actualizado"));
            }}
          >
            {GOOGLE_SHARE_MODES.map((m) => {
              // Los modos de dominio solo existen en proyectos de equipo y con un dominio de Workspace configurado.
              const unavailable = isDomainMode(m) && (isPrivateProject || !google.domain);
              return (
                <label key={m} className={cn("flex items-start gap-2 text-sm", unavailable && "opacity-50")}>
                  <input type="radio" name="google-share" className="mt-1" checked={shareMode.value === m} disabled={unavailable} onChange={() => shareMode.set(m)} />
                  <span>{t(SHARE_MODE_LABEL[m])}</span>
                </label>
              );
            })}
            {!google.domain && <p className="text-xs text-slate-500">{t("Sin opciones de dominio: falta el dominio de Workspace (Administración → Integraciones → Acceso con Google).")}</p>}
            {isPrivateProject && <p className="text-xs text-slate-500">{t("Un proyecto privado nunca se comparte con todo el dominio.")}</p>}
            <button className="btn-primary" disabled={pending}>{t("Guardar")}</button>
          </form>
        </Section>
      )}

      {canManage && (
        <Section id="export" title="Exportar proyecto" description="Todo el proyecto en un .pizarro.zip, como copia o para otra instalación.">
          <ExportProject projectId={project.id} isAdmin={isAdmin} />
        </Section>
      )}

      {canManage && (
        <Section title="Borrar proyecto" description="Con sus columnas, tarjetas, adjuntos y releases. No se puede deshacer.">
          <p className="mb-2 text-sm">
            {t("Escribe")} <strong className="break-all font-mono">{project.name}</strong> {t("para confirmar")}
          </p>
          <div className="flex flex-wrap gap-2">
            <input
              className="input max-w-xs"
              placeholder={t("Nombre del proyecto")}
              aria-label={t("Escribe «{name}» para confirmar", { name: project.name })}
              value={confirmName}
              onChange={(e) => setConfirmName(e.target.value)}
            />
            <button
              className="btn-danger"
              disabled={pending || !sameName(confirmName, project.name)}
              onClick={() => run(() => whileLeaving(project.id, () => deleteProject(project.id, confirmName)), t("Proyecto borrado"), () => { router.push("/"); router.refresh(); })}
            >
              <Trash2 size={15} /> {t("Borrar proyecto")}
            </button>
          </div>
        </Section>
      )}
        </>
      )}

      {tab === "tablero" && (
        <>
      {canManage && (
        <Section title="Campos opcionales de las tareas" description="Desactivar un campo lo oculta; los datos se conservan.">
          <TaskFieldToggles
            value={taskFields}
            onChange={setTaskFieldsDraft}
            disabled={pending}
            lockedCost={project.budgetColumns > 0 ? t("No se puede desactivar mientras el proyecto tenga una columna de presupuesto.") : null}
          />
          <button
            type="button"
            className="btn-primary mt-3"
            disabled={pending || (taskFields.length === project.taskFields.length && taskFields.every((f) => project.taskFields.includes(f)))}
            onClick={() => run(async () => setTaskFields(project.id, taskFields, project.taskFields), t("Proyecto actualizado"))}
          >
            {t("Guardar")}
          </button>
        </Section>
      )}

      <Section
        id="deliverables"
        title="Entregables"
        description="Hitos con fecha que agrupan tarjetas y salen en el informe PDF."
      >
        <Deliverables projectId={project.id} initial={deliverables} />
      </Section>

      <Section
        id="kinds"
        title="Tipos de tarea"
        description="Los generales que usa el proyecto y los propios."
        tip={t("En los selectores y en las releases van primero los generales y después los propios.")}
      >
        <GeneralKinds projectId={project.id} generalKinds={generalKinds} projectKinds={kinds} />
        <div className="mt-4 mb-2 text-xs font-medium text-slate-500">{t("Tipos propios del proyecto")}</div>
        <KindsManager kinds={kinds} projectId={project.id} otherKinds={localizeGeneralKinds(generalKinds.filter((k) => k.enabled), uiLocale)} embedded editorMode={editorMode} />
      </Section>

      <Section id="labels" title="Etiquetas" description="Para clasificar las tarjetas de este proyecto.">
        <ul className="space-y-1.5">
          {labels.map((l) => (
            <LabelRow
              key={l.id}
              label={l}
              onSaved={(next) => setLabels((ls) => ls.map((x) => (x.id === next.id ? next : x)))}
              onDeleted={() => setLabels((ls) => ls.filter((x) => x.id !== l.id))}
            />
          ))}
          {labels.length === 0 && <li className="text-sm text-slate-500">{t("No hay etiquetas.")}</li>}
        </ul>
        <NewLabel projectId={project.id} onCreated={(l) => setLabels((ls) => [...ls, l].sort((a, b) => a.name.localeCompare(b.name)))} />
      </Section>

      <Section
        title="Columnas"
        description="Se gestionan desde el menú «⋯» de cada columna en el tablero."
        tip={<>
          {t("Ahí se crean, renombran, reordenan, cambian de rol y borran (si están vacías).")}{" "}
          {t("El rol «Siguiente salto» muestra el botón «Generar release»; el rol «En producción» es el destino de las tarjetas al marcar una release como desplegada.")}
        </>}
      />

      {shareOutSection && (
        <Section id="share-out" title="Compartir fuera" description="Columnas cuyas tareas se publican en una web sin cuenta. Solo lo activan los administradores.">
          {shareOutSection}
        </Section>
      )}

      {canManage && applyTemplate && (
        <Section
          id="apply-template"
          title="Aplicar plantilla"
          description="Añade lo que le falte al proyecto de una plantilla o cámbialo a otra."
          tip={t("Al cambiar de plantilla, cada columna y cada tipo actual se empareja con uno de la plantilla y sus tareas pasan a él. Nunca se quita nada que tenga tareas, y el cambio se puede deshacer durante un tiempo.")}
        >
          {applyTemplate}
        </Section>
      )}

        </>
      )}

      {tab === "adjuntos" && (
        <>
      {canManage && storageSection}
      {canManage && (
        <Section title="Tamaños máximos">
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              const [file, task, zip] = [Number(fileMb.value), Number(taskMb.value), Number(zipMb.value)];
              if (!Number.isInteger(file) || file < FILE_MAX_MIN_MB || file > FILE_MAX_MAX_MB) {
                toast(t("El tamaño máximo de un archivo debe estar entre {min} y {max} MB.", { min: FILE_MAX_MIN_MB, max: FILE_MAX_MAX_MB }), "error");
                return;
              }
              if (task < file) {
                toast(t("El máximo de adjuntos de una tarea no puede ser menor que el de un archivo."), "error");
                return;
              }
              if (zip < file) {
                toast(t("El paquete ZIP de una release no puede ser menor que el tamaño máximo de un adjunto."), "error");
                return;
              }
              // «025» se guarda como 25: así el campo no sigue contando como cambiado.
              for (const [field, n] of [[fileMb, file], [taskMb, task], [zipMb, zip]] as const) field.set(String(n));
              run(async () => setAttachmentLimits(project.id, fileMb.changed ? file : null, taskMb.changed ? task : null, zipMb.changed ? zip : null), t("Proyecto actualizado"));
            }}
          >
            <div>
              <LimitLabel htmlFor="p-file-mb" label={t("Tamaño máximo de un adjunto (MB)")}>
                {t("Nunca más que el máximo por tarea ni que el ZIP de una release. Cada archivo se carga entero en la memoria del servidor al subirlo: no lo subas más de lo necesario.")}
              </LimitLabel>
              <input
                id="p-file-mb" className="input w-32" type="number" inputMode="numeric" step={1}
                min={FILE_MAX_MIN_MB} max={FILE_MAX_MAX_MB} value={fileMb.value} onChange={(e) => fileMb.set(e.target.value)} required
              />
              <p className="mt-1 text-xs text-slate-500">{t("Entre {min} y {max} MB (por defecto {default}).", { min: FILE_MAX_MIN_MB, max: FILE_MAX_MAX_MB, default: FILE_MAX_DEFAULT_MB })}</p>
            </div>
            <div>
              <LimitLabel htmlFor="p-task-mb" label={t("Tamaño máximo de los adjuntos de una tarea (MB)")}>
                {t("Lo que pueden sumar todos los adjuntos de una tarea. Nunca menos que el máximo de un adjunto; puede superar el ZIP de una release, porque los adjuntos de una tarea se reparten en varios paquetes.")}
              </LimitLabel>
              <input
                id="p-task-mb" className="input w-32" type="number" inputMode="numeric" step={1}
                min={RELEASE_ZIP_MIN_MB} max={RELEASE_ZIP_MAX_MB} value={taskMb.value} onChange={(e) => taskMb.set(e.target.value)} required
              />
              <p className="mt-1 text-xs text-slate-500">{t("Entre {min} y {max} MB (por defecto {default}).", { min: RELEASE_ZIP_MIN_MB, max: RELEASE_ZIP_MAX_MB, default: 80 })}</p>
            </div>
            <div>
              <LimitLabel htmlFor="p-zip-mb" label={t("Tamaño máximo de cada paquete ZIP de una release (MB)")}>
                {t("Si los adjuntos de una release lo superan, se descargan en varios ZIP (los de una misma tarea pueden quedar en paquetes distintos). Nunca menos que el máximo de un adjunto. Cada ZIP se arma en la memoria del servidor: súbelo solo si hace falta.")}
              </LimitLabel>
              <input
                id="p-zip-mb" className="input w-32" type="number" inputMode="numeric" step={1}
                min={RELEASE_ZIP_MIN_MB} max={RELEASE_ZIP_MAX_MB} value={zipMb.value} onChange={(e) => zipMb.set(e.target.value)} required
              />
              <p className="mt-1 text-xs text-slate-500">{t("Entre {min} y {max} MB (por defecto {default}).", { min: RELEASE_ZIP_MIN_MB, max: RELEASE_ZIP_MAX_MB, default: 80 })}</p>
            </div>
            <button className="btn-primary" disabled={pending}>{t("Guardar")}</button>
          </form>
        </Section>
      )}

        </>
      )}

      {tab === "releases" && (
        <>
        <Section id="plantillas" title="Plantillas de release notes del proyecto" description="Cabeceras y pies para todo el equipo. Admiten Markdown." tip={t("En «Generar release» salen bajo «Del proyecto», después de las plantillas de cada persona y en este orden.")}>
          <ReleaseTemplateList editorMode={editorMode} showDefault={false} actions={PROJECT_TEMPLATE_ACTIONS(project.id)} kind="HEADER" title={t("Cabeceras")} initial={releaseTemplates.headers} placeholder={t("Ej.: instrucciones de contexto para una IA.\n\n> Resume estos cambios para el equipo de negocio.")} />
          <ReleaseTemplateList editorMode={editorMode} showDefault={false} actions={PROJECT_TEMPLATE_ACTIONS(project.id)} kind="FOOTER" title={t("Pies")} initial={releaseTemplates.footers} placeholder={t("Ej.: checklist de validación.\n\n- [ ] Migraciones aplicadas\n- [ ] Prueba en producción")} />
        </Section>
        <Section id="plan" title="Plantillas del plan de trabajo para IA del proyecto" description="Contexto e instrucciones para la IA comunes a todo el equipo (repositorio, cómo probar, convenciones). Admiten Markdown." tip={t("En «Generar plan de trabajo» salen bajo «Del proyecto», después de las de cada persona. Si nadie tiene ninguna, el plan usa las de serie, pensadas para Claude Code.")}>
          <PlanTemplateLists editorMode={editorMode} showDefault={false} actions={PROJECT_TEMPLATE_ACTIONS(project.id)} initial={planTemplates} />
        </Section>

        </>
      )}

      {tab === "informes" && (
        <>
      {reportSchedule}

        </>
      )}
    </div>
  );
}

/** Etiqueta de un campo con su nota «i» al lado (la nota no puede ir dentro del <label>). */
function LimitLabel({ htmlFor, label, children }: { htmlFor: string; label: string; children: React.ReactNode }) {
  return (
    <div className="mb-1 flex items-center gap-1">
      <label className="label mb-0" htmlFor={htmlFor}>{label}</label>
      <InfoTip topic={label}>{children}</InfoTip>
    </div>
  );
}

type MemberRow = {
  id: string;
  name: string;
  active: boolean;
  /** Administrador asignado a un proyecto de equipo. */
  admin?: boolean;
  /** Invitada que aún no ha elegido contraseña ni ha entrado. */
  invitePending?: boolean;
};

/**
 * Usuarios del proyecto. Privado: cualquier miembro añade, quita o sale (el último no puede salir). Equipo: lo gestionan
 * los administradores, que también pueden asignarse entre ellos. Con `canInvite` (administradores), «Invitar por email»
 * da de alta a alguien sin cuenta y, a quien aún no ha entrado, «Reenviar invitación» con `canResend` (hay email) o, sin
 * email, «Generar enlace de invitación nuevo» (un enlace nuevo que no se envía; el anterior deja de valer, así que pide
 * confirmación). Tras añadir, invitar, reenviar o generar el
 * enlace queda a la vista para pasárselo («Copiar enlace»).
 */
function MemberManager({ projectId, projectName, currentUserId, members, users, isPrivate, canInvite = false, canResend = false }: {
  projectId: string;
  projectName: string;
  currentUserId: string;
  members: MemberRow[];
  users: { id: string; name: string }[];
  isPrivate: boolean;
  canInvite?: boolean;
  canResend?: boolean;
}) {
  const t = useT();
  const router = useRouter();
  const toast = useToast();
  const confirm = useConfirm();
  const [pending, start] = useActionTransition();
  const [candidate, setCandidate] = useState("");
  const candidateRef = useRef<HTMLSelectElement>(null);
  const [inviteEmail, setInviteEmail] = useState("");
  const [shared, setShared] = useState<SharedLink | null>(null);
  // Mientras se mira qué depende de la persona, otro clic no abre una segunda confirmación.
  const asking = useRef(false);
  const memberIds = new Set(members.map((m) => m.id));
  const candidates = users.filter((u) => !memberIds.has(u.id));
  const run = (fn: () => Promise<{ ok: true } | { ok: false; error: string }>, success: string, after?: () => void) =>
    start(async () => {
      const res = await fn();
      if (!res.ok) return toast(res.error, "error");
      toast(success);
      after?.();
    });
  const add = () => {
    const name = users.find((u) => u.id === candidate)?.name ?? "";
    start(async () => {
      const res = await addProjectMember(projectId, candidate);
      if (!res.ok) return toast(res.error, "error");
      // Quien se añade a sí mismo (un administrador en un proyecto de equipo): «Miembro añadido» parecía hablar de otra persona.
      toast(candidate === currentUserId ? t("Te has añadido al proyecto") : res.data.emailed ? t("Miembro añadido y avisado por email") : t("Miembro añadido"));
      setCandidate("");
      candidateRef.current?.focus(); // el botón se apaga: el foco, donde se elige al siguiente
      // Con la invitación sin aceptar, el enlace al tablero no le sirve: lo que necesita es el de invitación. Quien se añade
      // a sí mismo no necesita que le pasen nada (antes salía «Enlace al tablero para pasárselo a <yo>»).
      if (candidate === currentUserId) return setShared(null);
      const invite = res.data.invite;
      setShared(invite
        ? { kind: "pending", name, link: "", emailed: false, userId: invite.userId, expiresAt: invite.expiresAt, issuedAt: invite.issuedAt }
        : { kind: "board", name, link: shareableLink(res.data.link), emailed: res.data.emailed, userId: candidate });
    });
  };
  // Si la respuesta se pierde, repetir el envío enseña el enlace de la invitación ya creada en vez de «Ya hay una cuenta…».
  const [inviteRetry] = useState(retryKeys);
  const invite = () =>
    start(async () => {
      const res = await inviteToProject(projectId, inviteEmail, inviteRetry.keyFor(inviteEmail)).catch((e) => actionThrowResult(e, t));
      if (!res.ok) return toast(res.error, "error");
      inviteRetry.done();
      if (res.data.mailFailed) toast(t("Invitación creada, pero no se pudo enviar el email: pásale el enlace."), "error");
      else toast(res.data.emailed ? t("Invitación enviada") : t("Invitación creada"));
      setInviteEmail("");
      setShared({ kind: "invite", name: res.data.name, link: shareableLink(res.data.link), emailed: res.data.emailed, userId: res.data.userId });
    });
  const resend = (m: { id: string; name: string }) =>
    start(async () => {
      const res = await resendInvite(m.id, projectId);
      if (!res.ok) return toast(res.error, "error");
      // Si el email no sale, el enlace nuevo (el anterior ya no vale) queda a la vista para pasárselo a mano.
      if (res.data.mailFailed) toast(t("No se pudo enviar el email: pásale el enlace."), "error");
      else toast(t("Invitación enviada"));
      setShared({ kind: "invite", name: m.name, link: shareableLink(res.data.link), emailed: !res.data.mailFailed, userId: m.id });
    });
  const freshLink = async (m: { id: string; name: string }) => {
    // El enlace que ya se le pasó deja de valer: no se hace sin confirmarlo (antes, «Copiar…» parecía inofensivo).
    if (!(await confirm({
      title: t("Generar enlace de invitación nuevo"),
      message: t("Se generará un enlace de invitación nuevo para {name}. El que ya le hayas pasado dejará de valer.", { name: m.name }),
      confirmLabel: t("Generar enlace nuevo"),
    }))) return;
    start(async () => {
      const res = await generateInviteLink(m.id, projectId);
      if (!res.ok) return toast(res.error, "error");
      toast(t("Enlace de invitación nuevo: el anterior ya no vale"));
      setShared({ kind: "invite", name: m.name, link: shareableLink(res.data.link), emailed: false, userId: m.id });
    });
  };
  const activeCount = members.filter((m) => m.active).length;
  return (
    <div className="space-y-3">
      <ul className="divide-y divide-slate-200 rounded-lg border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
        {members.map((m) => {
          const isMe = isPrivate && m.id === currentUserId;
          // El último miembro activo no puede salir: debe borrar el proyecto.
          const lastOne = isMe && activeCount <= 1;
          return (
            <li key={m.id} className="flex items-center gap-3 px-3 py-2 text-sm">
              {/* Solo el nombre se recorta: las marcas van aparte (antes, dentro del recorte, «Invitación pendiente»
                  desaparecía en el móvil con un nombre medio largo). Como en Administración → Proyectos. */}
              <span className="flex min-w-0 flex-1 items-center gap-1">
                <span className="truncate">{m.name}</span>
                {m.admin && <span className="shrink-0 text-xs text-slate-500">{t("admin")}</span>}
                {isMe && <span className="shrink-0 text-xs text-slate-500">{t("(tú)")}</span>}
                {!m.active && <span className="shrink-0 text-xs text-slate-500">{t("(desactivado)")}</span>}
                {m.invitePending && <span className="shrink-0 text-xs text-amber-700 dark:text-amber-400" title={t("Aún no ha entrado ni ha elegido su contraseña")}>{t("Invitación pendiente")}</span>}
              </span>
              {canInvite && canResend && m.invitePending && m.active && (
                <button
                  type="button"
                  className="btn-icon shrink-0"
                  disabled={pending}
                  aria-label={t("Reenviar invitación a {name}", { name: m.name })}
                  title={t("Reenviar invitación por email (el enlace anterior deja de valer)")}
                  onClick={() => resend(m)}
                >
                  <MailPlus size={16} />
                </button>
              )}
              {canInvite && !canResend && m.invitePending && m.active && (
                <button
                  type="button"
                  className="btn-icon shrink-0"
                  disabled={pending}
                  aria-label={t("Generar enlace de invitación nuevo para {name}", { name: m.name })}
                  title={t("Enlace de invitación nuevo para que se lo mandes tú; el anterior deja de funcionar")}
                  onClick={() => void freshLink(m)}
                >
                  <Link2 size={16} />
                </button>
              )}
              <button
                type="button"
                className="btn-secondary"
                disabled={pending || lastOne}
                title={lastOne ? t("Eres el último miembro: si ya no lo necesitas, borra el proyecto.") : undefined}
                // Varios «Quitar» seguidos: el lector de pantalla dice a quién quita cada uno.
                aria-label={isMe ? undefined : t("Quitar a {name}", { name: m.name })}
                onClick={async (e) => {
                  const button = e.currentTarget;
                  if (asking.current) return;
                  asking.current = true;
                  let ok: boolean;
                  if (isMe) {
                    const warning = await personDutiesWarning(t, m.id, projectId, true);
                    const question = t("¿Salir del proyecto? Dejarás de verlo salvo que otro miembro te vuelva a añadir.");
                    ok = await confirm({ title: t("Salir del proyecto"), message: warning ? `${question}\n\n${warning}` : question, confirmLabel: t("Salir"), danger: true });
                  } else ok = await confirmRemoveMember(t, confirm, m, { id: projectId, name: projectName });
                  asking.current = false;
                  if (!ok) return;
                  if (!isMe) keepFocusNear(button);
                  run(
                    () => (isMe ? whileLeaving(projectId, () => removeProjectMember(projectId, m.id)) : removeProjectMember(projectId, m.id)),
                    isMe ? t("Has salido del proyecto") : t("Miembro quitado"),
                    isMe
                      ? () => router.push("/")
                      // Su recuadro de invitación (caducada o pendiente) ya no tiene sentido: la persona ya no está.
                      : () => setShared((s) => (s && s.userId === m.id ? null : s)),
                  );
                }}
              >
                {isMe ? t("Salir del proyecto") : t("Quitar")}
              </button>
            </li>
          );
        })}
      </ul>
      {/* De equipo sin miembros (de antes de la v1.74, o si quien lo creó salió): los administradores lo ven igual; un «Sin miembros.» seco no lo explicaba. */}
      {members.length === 0 && <p className="text-sm text-slate-500">{isPrivate ? t("Sin miembros.") : t("Sin miembros. Los administradores lo ven sin ser miembros.")}</p>}
      {canInvite && members.some((m) => m.invitePending && m.active) && (
        <p className="text-xs text-slate-500" data-testid="invite-pending-hint">
          {/* Para quien no sabe de servidores: qué botón pulsar y qué pasa, sin «email configurado». */}
          {canResend
            ? t("Con email configurado: «Reenviar invitación» le manda un enlace nuevo por email (el anterior deja de valer).")
            : t("Pizarro no puede enviar emails desde aquí. Para que entre, pulsa el botón con el icono de enlace, a la derecha de su nombre en la lista, y mándale tú el enlace nuevo (por WhatsApp, por ejemplo). Al generarlo, el anterior deja de funcionar.")}
        </p>
      )}
      <div className="flex gap-2">
        <select ref={candidateRef} className="input min-w-0 max-w-xs flex-1" aria-label={t("Añadir miembro")} value={candidate} onChange={(e) => setCandidate(e.target.value)}>
          <option value="">{t("Añadir miembro…")}</option>
          {candidates.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
        </select>
        <button type="button" className="btn-primary shrink-0" disabled={pending || !candidate} onClick={add}>
          {t("Añadir")}
        </button>
      </div>
      {canInvite && (
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            invite();
          }}
        >
          <input
            type="email"
            className="input min-w-0 max-w-xs flex-1"
            placeholder={t("Invitar por email")}
            aria-label={t("Invitar por email")}
            autoComplete="off"
            value={inviteEmail}
            onChange={(e) => setInviteEmail(e.target.value)}
            maxLength={200}
            required
          />
          <button className="btn-secondary shrink-0" disabled={pending || !inviteEmail.trim()}>{t("Invitar")}</button>
          <InfoTip topic={t("Invitar por email")}>{t("Para alguien que aún no tiene cuenta: se crea como invitación, entra en este proyecto y elige su contraseña con un enlace de un solo uso (72 horas). Después llega directamente al tablero.")}</InfoTip>
        </form>
      )}
      {shared && (
        <SharedLinkNote
          shared={shared}
          onClose={() => setShared(null)}
          onFreshLink={(userId, name) => void freshLink({ id: userId, name })}
          onResend={canInvite && canResend ? (userId, name) => resend({ id: userId, name }) : undefined}
          busy={pending}
        />
      )}
    </div>
  );
}

/** «pending»: se ha añadido a alguien con la invitación sin aceptar (solo administradores; sin enlace a la vista). */
type SharedLink = { kind: "board" | "invite" | "pending"; name: string; link: string; emailed: boolean; userId?: string; expiresAt?: string | null; issuedAt?: string | null };

/**
 * Sin APP_URL el servidor compone los enlaces con http://localhost:3000, que no sirve a nadie más: en ese caso se usa la
 * dirección por la que se ha entrado. Con APP_URL (aunque se entre por otra, p. ej. una IP interna) se respeta la pública.
 */
function shareableLink(link: string): string {
  try {
    const u = new URL(link);
    if (!["localhost", "127.0.0.1", "[::1]"].includes(u.hostname) || u.origin === window.location.origin) return link;
    return `${window.location.origin}${u.pathname}${u.search}${u.hash}`;
  } catch {
    return link;
  }
}

/**
 * El enlace del último alta, para pasarlo por otro canal (WhatsApp…): el del tablero o el de la invitación. A quien aún no
 * ha aceptado su invitación no le sirve el del tablero: si su invitación sigue valiendo, se dice hasta cuándo (el enlace
 * no se guarda, solo su huella: no se puede volver a mostrar) y se ofrece uno nuevo; si caducó, el nuevo directamente.
 * Con `onResend` (administradores, con email), también «Reenviar invitación» por email (como en la fila del miembro).
 */
function SharedLinkNote({ shared, onClose, onFreshLink, onResend, busy = false }: {
  shared: SharedLink;
  onClose: () => void;
  onFreshLink: (userId: string, name: string) => void;
  onResend?: (userId: string, name: string) => void;
  busy?: boolean;
}) {
  const t = useT();
  const toast = useToast();
  const locale = useIntlLocale();
  if (shared.kind === "pending") {
    // En la zona horaria de la app, como el resto de fechas (antes, en la del navegador).
    const until = shared.expiresAt ? formatDate(shared.expiresAt, "dateTime", locale) : null;
    const sent = shared.issuedAt ? formatDate(shared.issuedAt, "dateTime", locale) : null;
    return (
      <div className="space-y-2 rounded-lg border border-slate-200 p-3 text-sm dark:border-slate-800" data-testid="member-link-note">
        <div className="flex items-start gap-2">
          <p className="min-w-0 flex-1">
            {until && sent
              ? onResend
                ? t("{name} aún no ha aceptado su invitación: el enlace al tablero no le sirve todavía. Su invitación es del {sent} y vale 72 horas, hasta el {date}; si no la tiene, reenvíasela por email o genera un enlace nuevo (en los dos casos, el anterior dejará de valer).", { name: shared.name, sent, date: until })
                : t("{name} aún no ha aceptado su invitación: el enlace al tablero no le sirve todavía. Su invitación es del {sent} y vale 72 horas, hasta el {date}; si no la tiene, genera un enlace nuevo (el anterior dejará de valer).", { name: shared.name, sent, date: until })
              : onResend
                ? t("La invitación de {name} ha caducado: reenvíasela por email o genera un enlace de invitación nuevo para pasárselo.", { name: shared.name })
                : t("La invitación de {name} ha caducado: genera un enlace de invitación nuevo para pasárselo.", { name: shared.name })}
          </p>
          <button type="button" className="btn-icon h-7 w-7 shrink-0" onClick={onClose} aria-label={t("Cerrar")}><X size={14} /></button>
        </div>
        <div className="flex flex-wrap gap-2">
          {onResend && (
            <button type="button" className="btn-secondary" disabled={busy} onClick={() => onResend(shared.userId!, shared.name)}>
              <MailPlus size={16} aria-hidden />{t("Reenviar invitación")}
            </button>
          )}
          <button type="button" className="btn-secondary" disabled={busy} onClick={() => onFreshLink(shared.userId!, shared.name)}>{t("Generar enlace de invitación nuevo")}</button>
        </div>
      </div>
    );
  }
  const text = shared.kind === "board"
    ? t("Enlace al tablero para pasárselo a {name}:", { name: shared.name })
    : shared.emailed
      ? t("Le hemos enviado la invitación por email. También puedes pasarle este enlace a {name}; caduca en 72 horas y sirve una sola vez:", { name: shared.name })
      : t("Pásale este enlace a {name} para que elija su contraseña; caduca en 72 horas y sirve una sola vez:", { name: shared.name });
  return (
    <div className="space-y-2 rounded-lg border border-slate-200 p-3 text-sm dark:border-slate-800" data-testid="member-link-note">
      <div className="flex items-start gap-2">
        <p className="min-w-0 flex-1">{text}</p>
        <button type="button" className="btn-icon h-7 w-7 shrink-0" onClick={onClose} aria-label={t("Cerrar")}><X size={14} /></button>
      </div>
      <div className="flex gap-2">
        <input className="input min-w-0 flex-1 font-mono text-xs" value={shared.link} readOnly onFocus={(e) => e.currentTarget.select()} aria-label={shared.kind === "board" ? t("Enlace al tablero") : t("Enlace de invitación")} data-testid="member-link" data-pz-no-capture="" />
        <button type="button" className="btn-secondary shrink-0" onClick={async () => ((await copyText(shared.link)) ? toast(t("Enlace copiado")) : toast(t("No se pudo copiar"), "error"))}>{t("Copiar enlace")}</button>
      </div>
    </div>
  );
}

function LabelRow({ label, onSaved, onDeleted }: { label: LabelOption; onSaved: (l: LabelOption) => void; onDeleted: () => void }) {
  const t = useT();
  const toast = useToast();
  const confirm = useConfirm();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(label.name);
  const [color, setColor] = useState<string | null>(label.color);

  const opened = useRef({ name: label.name, color: label.color });
  const [saving, setSaving] = useState(false);
  // Al terminar de editar, el foco vuelve al lápiz (el botón que tenía el foco ya no existe).
  const pencil = useRef<HTMLButtonElement>(null);
  const back = useRef(false);
  useEffect(() => {
    if (editing || !back.current) return;
    back.current = false;
    pencil.current?.focus();
  }, [editing]);
  const close = () => {
    back.current = true;
    setEditing(false);
  };

  if (!editing) {
    return (
      <li className="flex items-center gap-2">
        <span className="min-w-0 rounded px-2 py-0.5 text-xs font-medium break-words" style={{ backgroundColor: label.color, color: onColor(label.color), boxShadow: isWhite(label.color) ? "inset 0 0 0 1px rgb(0 0 0 / 0.2)" : undefined }}>{label.name}</span>
        <button ref={pencil} className="btn-icon ml-auto h-7 w-7 shrink-0" onClick={() => { opened.current = { name: label.name, color: label.color }; setName(label.name); setColor(label.color); setEditing(true); }} aria-label={t("Editar {name}", { name: label.name })}><Pencil size={14} /></button>
        <button
          className="btn-icon h-7 w-7 shrink-0 hover:text-red-600"
          aria-label={t("Borrar {name}", { name: label.name })}
          onClick={async (e) => {
            const button = e.currentTarget;
            if (!(await confirm({ title: t("Borrar etiqueta"), message: t("¿Borrar la etiqueta «{name}»? Se quitará de todas las tarjetas.", { name: label.name }), confirmLabel: t("Borrar"), danger: true }))) return;
            const res = await deleteLabel(label.id).catch((e) => actionThrowResult(e, t));
            if (!res.ok) return toast(res.error, "error");
            keepFocusNear(button);
            onDeleted();
            // La fila desaparece sin más: sin el aviso, con lector de pantalla no se sabía si se había borrado.
            toast(t("Etiqueta borrada"));
          }}
        >
          <Trash2 size={14} />
        </button>
      </li>
    );
  }
  return (
    <li>
      <form
        className="space-y-2 rounded-lg border border-slate-200 p-2 dark:border-slate-800"
        onSubmit={async (e) => {
          e.preventDefault();
          if (saving) return;
          setSaving(true);
          // Solo lo que ha cambiado: cambiar el color no devuelve el nombre de antes si otra persona la ha renombrado.
          const res = await updateLabel(label.id, changedFields({ name, color: color ?? PALETTE[0] }, opened.current), opened.current.name).catch((e) => actionThrowResult(e, t));
          setSaving(false);
          if (!res.ok) return toast(res.error, "error");
          onSaved(res.data);
          close();
        }}
      >
        <input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={40} aria-label={t("Nombre")} autoFocus required />
        <ColorPicker value={color} onChange={setColor} allowNone={false} />
        <div className="flex gap-2">
          <button className="btn-primary py-1.5" disabled={saving}>
            {saving ? <Loader2 size={15} className="animate-spin" /> : <Check size={15} />} {t("Guardar")}
          </button>
          <button type="button" className="btn-ghost py-1.5" onClick={close}><X size={15} /> {t("Cancelar")}</button>
        </div>
      </form>
    </li>
  );
}

function NewLabel({ projectId, onCreated }: { projectId: string; onCreated: (l: LabelOption) => void }) {
  const t = useT();
  const toast = useToast();
  const [name, setName] = useState("");
  const [color, setColor] = useState<string | null>(PALETTE[9]);
  const [retry] = useState(retryKeys);
  const [saving, setSaving] = useState(false);
  return (
    <form
      className="mt-4 space-y-2 border-t border-slate-200 pt-4 dark:border-slate-800"
      onSubmit={async (e) => {
        e.preventDefault();
        // Doble Intro o doble clic: una sola alta (la segunda decía «Ya existe» con la primera recién creada).
        if (saving) return;
        setSaving(true);
        const res = await createLabel(projectId, { name, color: color ?? PALETTE[0] }, retry.keyFor([name, color])).catch((e) => actionThrowResult(e, t));
        setSaving(false);
        if (!res.ok) return toast(res.error, "error");
        // Sin esto, borrarla y volver a crearla igual devolvía la primera, que ya no existe.
        retry.done();
        onCreated(res.data);
        setName("");
      }}
    >
      <div className="flex gap-2">
        <input className="input" placeholder={t("Nueva etiqueta")} value={name} onChange={(e) => setName(e.target.value)} maxLength={40} />
        <button className="btn-secondary shrink-0" disabled={!name.trim() || saving}>{saving ? <Loader2 size={15} className="animate-spin" /> : <Plus size={15} />} {t("Añadir")}</button>
      </div>
      <ColorPicker value={color} onChange={setColor} allowNone={false} />
    </form>
  );
}

interface DeliverableRow {
  id: string;
  name: string;
  description: string;
  dueDate: string | null;
  taskCount: number;
}

function Deliverables({ projectId, initial }: { projectId: string; initial: DeliverableRow[] }) {
  const t = useT();
  const locale = useIntlLocale();
  const router = useRouter();
  const toast = useToast();
  const confirm = useConfirm();
  // La página se refresca al guardar (y al volver a la pestaña): entran los que ha añadido o cambiado otra persona.
  const [rows, setRows] = useServerState(initial);
  // null: modal cerrado; "": nuevo entregable; id: edición.
  const [editing, setEditing] = useState<string | null>(null);
  const [form, setForm] = useState({ name: "", description: "", dueDate: "" });
  const [pending, start] = useActionTransition();

  const opened = useRef(form);
  // Otra persona ha cambiado lo mismo entretanto: no se ha guardado.
  const [conflict, setConflict] = useState(false);
  const open = (d?: DeliverableRow) => {
    setConflict(false);
    session.current++;
    setEditing(d?.id ?? "");
    opened.current = d ? { name: d.name, description: d.description, dueDate: d.dueDate ?? "" } : { name: "", description: "", dueDate: "" };
    setForm(opened.current);
  };

  const dirty = () => editing !== null && Object.keys(changedFields(form, opened.current)).length > 0;
  // Lo escrito no se pierde con un Escape, un clic fuera o un enlace sin preguntar (como los tipos y las plantillas).
  const asking = useRef(false);
  const close = async (): Promise<boolean> => {
    if (asking.current) return false;
    if (dirty()) {
      asking.current = true;
      const ok = await confirm({
        title: t("Cambios sin guardar"),
        message: t("Has cambiado este entregable. ¿Cerrar y descartar los cambios?"),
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
  useUnsavedChangesGuard(editing !== null, dirty, close);
  const [retry] = useState(retryKeys);
  // Cada apertura del formulario es la suya: la respuesta de un guardado no cierra el que se ha abierto después.
  const session = useRef(0);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const mine = session.current;
    const input = { name: form.name, description: form.description, dueDate: form.dueDate || null };
    start(async () => {
      if (editing) {
        const sent = changedFields(form, opened.current);
        const { dueDate, ...rest } = sent;
        const res = await updateDeliverable(editing, { ...rest, ...(dueDate !== undefined ? { dueDate: dueDate || null } : {}) }, seenFields(sent, opened.current));
        if (isEditConflict(res)) return setConflict(true);
        if (!res.ok) return toast(res.error, "error");
        setRows((r) => r.map((d) => (d.id === editing ? { ...d, ...res.data } : d)));
        toast(t("Entregable actualizado"));
      } else {
        const res = await createDeliverable(projectId, input, retry.keyFor(input));
        if (!res.ok) return toast(res.error, "error");
        retry.done();
        setRows((r) => (r.some((d) => d.id === res.data.id) ? r : [...r, { ...res.data, taskCount: 0 }]));
        toast(t("Entregable creado"));
      }
      if (session.current === mine) setEditing(null);
      router.refresh();
    });
  };

  return (
    <div>
      <ul className="divide-y divide-slate-200 dark:divide-slate-800">
        {rows.map((d) => (
          <li key={d.id} className="flex items-start gap-3 py-2">
            <div className="min-w-0 flex-1">
              <div className="text-sm font-medium break-words">{d.name}</div>
              <div className="flex flex-wrap gap-x-3 text-xs text-slate-500">
                <span className="inline-flex items-center gap-1"><CalendarClock size={12} /> {d.dueDate ? formatDay(d.dueDate, undefined, locale) : t("Sin fecha")}</span>
                <span>{d.taskCount === 1 ? t("1 tarjeta") : t("{n} tarjetas", { n: d.taskCount })}</span>
              </div>
              {d.description && <p className="mt-0.5 text-xs break-words text-slate-500">{d.description}</p>}
            </div>
            <button className="btn-icon h-7 w-7" aria-label={t("Editar {name}", { name: d.name })} onClick={() => open(d)}>
              <Pencil size={14} />
            </button>
            <button
              className="btn-icon h-7 w-7 hover:text-red-600"
              aria-label={t("Borrar {name}", { name: d.name })}
              onClick={async (e) => {
                const button = e.currentTarget;
                if (!(await confirm({ title: t("Borrar entregable"), message: t("¿Borrar el entregable «{name}»? Sus tarjetas se conservan, sin entregable.", { name: d.name }), confirmLabel: t("Borrar"), danger: true }))) return;
                const res = await deleteDeliverable(d.id).catch((e) => actionThrowResult(e, t));
                if (!res.ok) return toast(res.error, "error");
                keepFocusNear(button);
                setRows((r) => r.filter((x) => x.id !== d.id));
                toast(t("Entregable borrado"));
                router.refresh();
              }}
            >
              <Trash2 size={14} />
            </button>
          </li>
        ))}
        {rows.length === 0 && <li className="py-2 text-sm text-slate-500">{t("No hay entregables.")}</li>}
      </ul>
      <button className="btn-primary mt-3" onClick={() => open()}>
        <Plus size={15} /> {t("Añadir entregable")}
      </button>
      <Modal
        open={editing !== null}
        onClose={close}
        title={editing ? t("Editar entregable") : t("Nuevo entregable")}
        size="sm"
        footer={
          <>
            <button type="button" className="btn-secondary" onClick={() => void close()}>{t("Cancelar")}</button>
            <button type="submit" form="deliverable-form" className="btn-primary" disabled={pending || !form.name.trim()}>
              {pending ? <Loader2 size={15} className="animate-spin" /> : <Check size={15} />} {editing ? t("Guardar") : t("Añadir")}
            </button>
          </>
        }
      >
        <form id="deliverable-form" onSubmit={submit} className="space-y-3">
          {conflict && <EditConflictNotice draft={[form.name, form.dueDate, form.description].filter((x) => x.trim()).join("\n\n")} onReload={() => { setEditing(null); router.refresh(); }} />}
          <div>
            <label className="label" htmlFor="dl-name">{t("Nombre")}</label>
            <input id="dl-name" className="input" placeholder={t("p. ej. «Beta cerrada»")} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} maxLength={120} required data-autofocus />
          </div>
          <div>
            <label className="label" htmlFor="dl-date">{t("Fecha objetivo (opcional)")}</label>
            <DateInput id="dl-date" className="input" value={form.dueDate} onDay={(dueDate) => setForm({ ...form, dueDate })} />
          </div>
          <div>
            <label className="label" htmlFor="dl-desc">{t("Descripción (opcional)")}</label>
            <textarea id="dl-desc" className="input field-sizing-content min-h-16" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} maxLength={2000} />
          </div>
        </form>
      </Modal>
    </div>
  );
}

/** Tipos generales que usa el proyecto: los desmarcados no aparecen en él. */
function GeneralKinds({ projectId, generalKinds, projectKinds }: {
  projectId: string;
  generalKinds: (KindOption & { enabled: boolean; taskCount: number })[];
  projectKinds: KindRow[];
}) {
  const t = useT();
  const locale = useLocale();
  // Los tipos de serie se guardan en español: se muestran en el idioma de la interfaz (se envía igual su id).
  const shown = <K extends { id: string; name: string }>(k: K) => localizeGeneralKind(k, locale);
  const toast = useToast();
  const router = useRouter();
  const [pending, start] = useActionTransition();
  const [disablingId, setDisablingId] = useState<string | null>(null);
  const [replacement, setReplacement] = useState("");

  const apply = (kindId: string, enabled: boolean, to?: { id: string; name: string }) =>
    start(async () => {
      const seen = Object.fromEntries([...generalKinds.filter((k) => k.id === kindId), ...(to ? [to] : [])].map((k) => [k.id, k.name]));
      const res = await setGeneralKindEnabled(projectId, kindId, enabled, to?.id ?? null, seen);
      if (!res.ok) {
        // La lista puede haberse quedado vieja (un tipo renombrado, tareas nuevas): se pone al día sin cerrar el diálogo.
        router.refresh();
        return toast(res.error, "error");
      }
      toast(enabled ? t("Tipo activado en el proyecto") : t("Tipo desactivado en el proyecto"));
      setDisablingId(null);
    });

  const targets = (kindId: string) => [
    ...generalKinds.filter((k) => k.enabled && k.id !== kindId),
    ...projectKinds,
  ];
  // El tipo que se quita y el de destino salen siempre de la lista de ahora: se manda lo que se ve, con su nombre.
  const disabling = generalKinds.find((k) => k.id === disablingId && k.enabled);
  const target = disabling && (targets(disabling.id).find((k) => k.id === replacement) ?? targets(disabling.id)[0]);

  return (
    <div>
      <div className="mb-1.5 text-xs font-medium text-slate-500">{t("Tipos generales que usa este proyecto")}</div>
      <div className="flex flex-wrap gap-x-4 gap-y-2">
        {generalKinds.map((k) => (
          <label key={k.id} className={cn("flex items-center gap-1.5 text-sm", pending && "opacity-60")}>
            <input
              type="checkbox"
              className="h-4 w-4 accent-brand-600"
              checked={k.enabled}
              disabled={pending}
              onChange={() => {
                if (k.enabled && k.taskCount > 0) {
                  setDisablingId(k.id);
                  setReplacement(targets(k.id)[0]?.id ?? "");
                } else apply(k.id, !k.enabled);
              }}
            />
            <TypeBadge kind={shown(k)} />
            {k.taskCount > 0 && <span className="text-xs text-slate-500">{k.taskCount}</span>}
          </label>
        ))}
      </div>
      <p className="mt-1 text-xs text-slate-500">{t("Los desmarcados no aparecen en los selectores ni en las releases de este proyecto.")}</p>
      {disabling && (
        <Modal open onClose={() => setDisablingId(null)} title={t("Dejar de usar «{name}»", { name: shown(disabling).name })} size="sm">
          <div className="space-y-3">
            <p className="text-sm">
              {disabling.taskCount === 1 ? t("Su tarea en este proyecto pasará al tipo:") : t("Sus {n} tareas en este proyecto pasarán al tipo:", { n: disabling.taskCount })}
            </p>
            <select className="input" value={target?.id ?? ""} onChange={(e) => setReplacement(e.target.value)} aria-label={t("Tipo de destino")}>
              {targets(disabling.id).map((k) => <option key={k.id} value={k.id}>{shown(k).name}</option>)}
            </select>
            <div className="flex justify-end gap-2">
              <button className="btn-secondary" onClick={() => setDisablingId(null)}>{t("Cancelar")}</button>
              <button className="btn-primary" disabled={pending || !target} onClick={() => apply(disabling.id, false, target)}>
                {t("Dejar de usarlo")}
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
