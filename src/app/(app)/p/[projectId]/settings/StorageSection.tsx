"use client";

import { Archive, FileText, HardDrive, Image as ImageIcon, Loader2, Trash2 } from "lucide-react";
import Link from "next/link";
import { useEffect, useState, useTransition } from "react";
import { deleteStorageItem, previewStorageCleanup, refreshProjectStorage, runStorageCleanup, setProjectStorageQuota } from "@/actions/storage";
import { cn } from "@/components/ui/cn";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { EditConflictNotice } from "@/components/ui/EditConflictNotice";
import { InfoTip } from "@/components/ui/InfoTip";
import { useToast } from "@/components/ui/Toast";
import { useIntlLocale, useT } from "@/i18n/client";
import { isEditConflict, seenFields } from "@/lib/edit-conflict-core";
import { formatPercent, formatQuotaMb, formatSize } from "@/lib/format-size";
import { QUOTA_MAX_MB, QUOTA_MIN_MB, quotaMbValid, type QuotaSource } from "@/lib/quota";
import { actionThrowResult } from "@/lib/stale-action";
import type { LargeAttachment, ProjectStorage } from "@/lib/storage-stats";

type Kind = "archivedTasks" | "documentsTrash" | "oldReleases";

/** Pestaña «Adjuntos y límites»: cuánto ocupa el proyecto frente a su cuota y cómo liberar espacio (solo quien gestiona el proyecto). */
export function StorageSection({ projectId, isAdmin, initial, initialLargest }: { projectId: string; isAdmin: boolean; initial: ProjectStorage; initialLargest: LargeAttachment[] }) {
  const t = useT();
  const locale = useIntlLocale();
  const toast = useToast();
  const confirm = useConfirm();
  const [pending, start] = useTransition();
  const [storage, setStorage] = useState(initial);
  const [largest, setLargest] = useState(initialLargest);
  const [archivedDays, setArchivedDays] = useState(0);
  const [releaseDays, setReleaseDays] = useState(90);
  const [quotaText, setQuotaText] = useState(storage.override === null ? "" : String(storage.override));
  // La cuota de la que se partió al escribir y si otro administrador ha puesto otra entretanto (no se ha guardado).
  const [quotaBase, setQuotaBase] = useState(storage.override);
  const [quotaConflict, setQuotaConflict] = useState(false);
  const showQuota = (override: number | null) => {
    setQuotaText(override === null ? "" : String(override));
    setQuotaBase(override);
    setQuotaConflict(false);
  };
  const [busy, setBusy] = useState<string | null>(null);
  // Ficheros que borraría cada limpieza con el filtro elegido (null = aún no se sabe): sin nada, el botón no haría nada.
  const [matching, setMatching] = useState<{ oldReleases: number | null; archivedTasks: number | null }>({ oldReleases: null, archivedTasks: null });

  const fmt = (n: number) => formatSize(n, locale);
  const files = (n: number) => (n === 1 ? t("1 fichero") : t("{n} ficheros", { n }));
  const quotaBytes = storage.quotaMb === null ? null : storage.quotaMb * 1024 * 1024;
  const pct = quotaBytes ? Math.min(100, Math.round((storage.usedBytes / quotaBytes) * 100)) : null;
  const over = quotaBytes !== null && storage.usedBytes >= quotaBytes;

  const reload = async () => {
    const res = await refreshProjectStorage(projectId).catch((e) => actionThrowResult(e, t));
    if (!res.ok) return toast(res.error, "error");
    setStorage(res.data.storage);
    setLargest(res.data.largest);
    return res.data.storage;
  };

  // Con la antigüedad elegida: ¿hay algo que borrar? (la misma consulta que el diálogo de confirmación).
  const releasesTotal = storage.releases.count;
  const archivedTotal = storage.taskArchived.count;
  useEffect(() => {
    let alive = true;
    const count = async (kind: Kind, days: number, total: number) => {
      if (total === 0) return 0;
      const res = await previewStorageCleanup(projectId, kind, days).catch(() => null);
      return res?.ok ? res.data.count : null;
    };
    void Promise.all([count("oldReleases", releaseDays, releasesTotal), count("archivedTasks", archivedDays, archivedTotal)]).then(([oldReleases, archivedTasks]) => {
      if (alive) setMatching({ oldReleases, archivedTasks });
    });
    return () => {
      alive = false;
    };
  }, [projectId, releaseDays, archivedDays, releasesTotal, archivedTotal]);

  const sourceText: Record<QuotaSource, string> = {
    project: t("Cuota propia del proyecto"),
    env: t("Cuota general del servidor"),
    app: t("Cuota general"),
    default: t("Cuota general por defecto"),
    none: "",
  };

  const saveQuota = (value: number | null) =>
    start(async () => {
      const res = await setProjectStorageQuota(projectId, value, seenFields({ storageQuotaMb: value }, { storageQuotaMb: quotaBase })).catch((e) => actionThrowResult(e, t));
      if (isEditConflict(res)) return setQuotaConflict(true);
      if (!res.ok) return toast(res.error, "error");
      toast(t("Proyecto actualizado"));
      showQuota(value);
      await reload();
    });
  const reloadQuota = () =>
    start(async () => {
      const now = await reload();
      if (now) showQuota(now.override);
    });

  const cleanup = async (kind: Kind, days: number, text: { title: string; what: string; confirmLabel: string }) => {
    setBusy(kind);
    try {
      const prev = await previewStorageCleanup(projectId, kind, days).catch((e) => actionThrowResult(e, t));
      if (!prev.ok) return toast(prev.error, "error");
      if (prev.data.count === 0) return toast(t("No hay nada que borrar."));
      const ok = await confirm({
        title: text.title,
        danger: true,
        confirmLabel: text.confirmLabel,
        message: (
          <div className="space-y-2">
            <p>{t("Se borrarán {what}: {files}, que ocupan {size}.", { what: text.what, files: files(prev.data.count), size: fmt(prev.data.bytes) })}</p>
            <p className="font-medium">{t("Es definitivo: los ficheros se borran del servidor y no se pueden recuperar ni con «Deshacer». Quedará anotado en el registro de actividad.")}</p>
          </div>
        ),
      });
      if (!ok) return;
      const res = await runStorageCleanup(projectId, kind, days, prev.data.count, prev.data.key).catch((e) => actionThrowResult(e, t));
      if (!res.ok) {
        toast(res.error, "error");
        await reload();
        return;
      }
      toast(t("Borrados {files}: se han liberado {size}.", { files: files(res.data.count), size: fmt(res.data.bytes) }));
      await reload();
    } finally {
      setBusy(null);
    }
  };

  const deleteOne = async (item: LargeAttachment) => {
    const ok = await confirm({
      title: t("Borrar fichero"),
      danger: true,
      confirmLabel: t("Borrar para siempre"),
      message: (
        <div className="space-y-2">
          <p>{t("Se borrará «{name}» ({size}).", { name: item.name, size: fmt(item.size) })}</p>
          <p className="font-medium">{t("Es definitivo: el fichero se borra del servidor y no se puede recuperar ni con «Deshacer».")}</p>
        </div>
      ),
    });
    if (!ok) return;
    setBusy(item.id);
    try {
      const res = await deleteStorageItem(projectId, item.kind, item.id).catch((e) => actionThrowResult(e, t));
      if (!res.ok) return toast(res.error, "error");
      toast(t("Borrado: se han liberado {size}.", { size: fmt(res.data.bytes) }));
      await reload();
    } finally {
      setBusy(null);
    }
  };

  const rows: { label: string; part: { count: number; bytes: number } }[] = [
    { label: t("Adjuntos de tareas activas"), part: storage.taskActive },
    { label: t("Adjuntos de tareas archivadas"), part: storage.taskArchived },
    { label: t("Copias en releases"), part: storage.releases },
    { label: t("Documentación"), part: storage.documents },
    { label: t("Papelera de documentación"), part: storage.documentsTrash },
  ];
  const kindLabel = { task: t("Tarea"), release: t("Release"), document: t("Documento") } as const;
  const quotaNumber = Number(quotaText);
  // Los mismos topes que el servidor: un número imposible (99999999999999) se marca aquí, no al guardar.
  const quotaValid = quotaMbValid(quotaText);
  const days = (n: number) => (n === 0 ? t("todas") : t("de más de {n} días", { n }));
  // Tarjeta atenuada y botón desactivado cuando no hay nada que borrar (con el filtro elegido).
  const emptyRel = releasesTotal === 0 || matching.oldReleases === 0;
  const emptyArch = archivedTotal === 0 || matching.archivedTasks === 0;
  const emptyTrash = storage.documentsTrash.count === 0;

  return (
    <section id="almacenamiento" className="card scroll-mt-4 space-y-5 p-5">
      <h2 className="flex items-center gap-2 font-semibold">
        <HardDrive size={16} aria-hidden /> {t("Almacenamiento")}
        <InfoTip topic={t("Almacenamiento")}>{t("Cuentan los adjuntos de las tareas, las copias de las releases y la documentación, papelera incluida. Las miniaturas no.")}</InfoTip>
      </h2>

      <div>
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          <p className="text-sm font-medium">
            {quotaBytes === null ? t("{used} usados · sin límite", { used: fmt(storage.usedBytes) }) : t("{used} de {quota} usados", { used: fmt(storage.usedBytes), quota: formatQuotaMb(storage.quotaMb!, locale) })}
            {pct !== null && <span className={cn("ml-2 text-xs", over ? "text-red-600" : "text-slate-500")}>{formatPercent(pct, locale)}</span>}
          </p>
          {storage.quotaMb !== null && (
            <p className="flex items-center gap-1 text-xs text-slate-500">
              {sourceText[storage.quotaSource]}
              {storage.quotaSource === "env" && <InfoTip topic={t("Cuota general del servidor")}>{t("La fija la variable UPLOAD_QUOTA_MB_PER_PROJECT del servidor.")}</InfoTip>}
            </p>
          )}
        </div>
        {quotaBytes !== null && (
          <div
            className="mt-2 h-2.5 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700"
            role="progressbar" aria-label={t("Almacenamiento usado")} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct ?? 0}
          >
            <div className={cn("h-full rounded-full transition-[width]", over ? "bg-red-500" : pct! >= 80 ? "bg-amber-500" : "bg-brand-600")} style={{ width: `${Math.max(pct!, storage.usedBytes > 0 ? 1 : 0)}%` }} />
          </div>
        )}
        {over && <p className="mt-2 text-sm text-red-600" role="status">{t("Cuota llena: no se admiten más ficheros hasta liberar espacio o ampliarla.")}</p>}
      </div>

      <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 text-sm dark:divide-slate-800 dark:border-slate-700">
        {rows.map((r) => (
          <li key={r.label} className="flex items-center justify-between gap-3 px-3 py-2">
            <span>{r.label}</span>
            <span className="shrink-0 text-slate-600 dark:text-slate-300">{files(r.part.count)} · <span className="font-medium">{fmt(r.part.bytes)}</span></span>
          </li>
        ))}
      </ul>

      {isAdmin && (
        <form
          className="space-y-1.5"
          onSubmit={(e) => {
            e.preventDefault();
            if (quotaValid) saveQuota(quotaNumber);
          }}
        >
          <div className="flex items-center gap-1">
            <label className="label mb-0" htmlFor="p-storage-quota">{t("Cuota de almacenamiento del proyecto (MB)")}</label>
            <InfoTip topic={t("Cuota de almacenamiento del proyecto (MB)")}>{t("Vacía, se usa la general (Administración → Ajustes → Almacenamiento). Si la pones, manda sobre la general. Solo la cambian los administradores.")}</InfoTip>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              id="p-storage-quota" className="input w-36" type="number" inputMode="numeric" step={1} min={QUOTA_MIN_MB} max={QUOTA_MAX_MB}
              placeholder={t("La general")} value={quotaText} onChange={(e) => setQuotaText(e.target.value)}
            />
            <button className="btn-primary py-1.5" disabled={pending || !quotaValid || quotaNumber === storage.override}>{t("Guardar")}</button>
            <button type="button" className="btn-secondary py-1.5" disabled={pending || storage.override === null} onClick={() => saveQuota(null)}>{t("Usar la general")}</button>
          </div>
          {quotaText.trim() !== "" && !quotaValid && <p className="text-xs text-red-600" role="alert">{t("Debe ser un número entero de MB, entre {min} y {max}.", { min: QUOTA_MIN_MB, max: QUOTA_MAX_MB.toLocaleString(locale) })}</p>}
          {quotaConflict && <EditConflictNotice onReload={reloadQuota} />}
        </form>
      )}

      <div className="space-y-3">
        <h3 className="flex items-center gap-1.5 text-sm font-semibold">
          {t("Liberar espacio")}
          <InfoTip topic={t("Liberar espacio")}>{t("Borra los ficheros del servidor para siempre. Antes muestra qué se borrará y cuánto espacio se libera.")}</InfoTip>
        </h3>

        <div className={cn("flex flex-wrap items-end gap-2 rounded-lg p-3", emptyRel ? "border border-slate-200 opacity-60 dark:border-slate-700" : "border-2 border-brand-500/60")} data-cleanup="oldReleases" data-empty={emptyRel || undefined}>
          <div className="min-w-0 flex-1 basis-60">
            <p className="flex items-center gap-1.5 text-sm font-medium">
              <ImageIcon size={14} aria-hidden /> {t("Adjuntos de releases antiguas")}
              <InfoTip topic={t("Adjuntos de releases antiguas")}>{t("Cada release guarda una copia de los adjuntos de sus tareas, además de los originales. Suele ser lo que más ocupa.")}</InfoTip>
            </p>
            <p className="text-xs text-slate-500">{t("Quita esas copias; el texto de la release se conserva.")}</p>
          </div>
          <label className="text-xs text-slate-500">
            {t("Releases")}
            <select className="input ml-1 w-auto py-1" disabled={releasesTotal === 0} value={releaseDays} onChange={(e) => setReleaseDays(Number(e.target.value))} aria-label={t("Antigüedad de las releases")}>
              {[7, 15, 30, 90, 180, 365].map((n) => <option key={n} value={n}>{days(n)}</option>)}
            </select>
          </label>
          <button
            className="btn-secondary py-1.5" disabled={busy !== null || emptyRel}
            onClick={() => cleanup("oldReleases", releaseDays, {
              title: t("Borrar adjuntos de releases antiguas"), confirmLabel: t("Borrar adjuntos"),
              what: t("los adjuntos de las releases de hace más de {n} días", { n: releaseDays }),
            })}
          >
            {busy === "oldReleases" ? <Loader2 size={15} className="animate-spin" /> : <Trash2 size={15} />} {t("Borrar adjuntos de releases antiguas")}
          </button>
        </div>

        <div className={cn("flex flex-wrap items-end gap-2 rounded-lg border border-slate-200 p-3 dark:border-slate-700", emptyArch && "opacity-60")} data-cleanup="archivedTasks" data-empty={emptyArch || undefined}>
          <div className="min-w-0 flex-1 basis-60">
            <p className="flex items-center gap-1.5 text-sm font-medium"><Archive size={14} aria-hidden /> {t("Adjuntos de tareas archivadas")}</p>
            <p className="text-xs text-slate-500">{t("Las tareas conservan su texto y comentarios.")}</p>
          </div>
          <label className="text-xs text-slate-500">
            {t("Archivadas")}
            <select className="input ml-1 w-auto py-1" disabled={archivedTotal === 0} value={archivedDays} onChange={(e) => setArchivedDays(Number(e.target.value))} aria-label={t("Antigüedad de las tareas archivadas")}>
              {[0, 7, 15, 30, 90, 365].map((n) => <option key={n} value={n}>{days(n)}</option>)}
            </select>
          </label>
          <button
            className="btn-secondary py-1.5" disabled={busy !== null || emptyArch}
            onClick={() => cleanup("archivedTasks", archivedDays, {
              title: t("Borrar adjuntos de tareas archivadas"), confirmLabel: t("Borrar adjuntos"),
              what: archivedDays === 0 ? t("los adjuntos de las tareas archivadas") : t("los adjuntos de las tareas archivadas hace más de {n} días", { n: archivedDays }),
            })}
          >
            {busy === "archivedTasks" ? <Loader2 size={15} className="animate-spin" /> : <Trash2 size={15} />} {t("Borrar adjuntos de tareas archivadas")}
          </button>
        </div>

        <div className={cn("flex flex-wrap items-end gap-2 rounded-lg border border-slate-200 p-3 dark:border-slate-700", emptyTrash && "opacity-60")} data-cleanup="documentsTrash" data-empty={emptyTrash || undefined}>
          <div className="min-w-0 flex-1 basis-60">
            <p className="flex items-center gap-1.5 text-sm font-medium"><FileText size={14} aria-hidden /> {t("Papelera de documentación")}</p>
            <p className="text-xs text-slate-500">{t("Ocupa espacio hasta que se vacía sola, a los 7 días.")}</p>
          </div>
          <button
            className="btn-secondary py-1.5" disabled={busy !== null || emptyTrash}
            onClick={() => cleanup("documentsTrash", 0, { title: t("Vaciar la papelera de documentación"), confirmLabel: t("Vaciar papelera"), what: t("los documentos de la papelera") })}
          >
            {busy === "documentsTrash" ? <Loader2 size={15} className="animate-spin" /> : <Trash2 size={15} />} {t("Vaciar la papelera de documentación")}
          </button>
        </div>

      </div>

      <div className="space-y-2">
        <h3 className="text-sm font-semibold">{t("Los 20 ficheros más grandes")}</h3>
        {largest.length === 0 ? (
          <p className="text-sm text-slate-500">{t("Este proyecto no tiene ficheros.")}</p>
        ) : (
          <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 text-sm dark:divide-slate-800 dark:border-slate-700">
            {largest.map((a) => (
              <li key={`${a.kind}-${a.id}`} className="flex items-center gap-3 px-3 py-2">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium" title={a.name}>{a.name}</p>
                  <p className="truncate text-xs text-slate-500">
                    {kindLabel[a.kind]}
                    {a.parent && <> · {a.kind === "task" && a.taskId ? <Link className="hover:underline" href={`/p/${projectId}?task=${a.taskId}`}>{a.parent}</Link> : a.parent}</>}
                    {a.flagged && <> · <span className="rounded bg-slate-100 px-1 py-px dark:bg-slate-800">{a.kind === "task" ? t("archivada") : t("en la papelera")}</span></>}
                  </p>
                </div>
                <span className="shrink-0 tabular-nums text-slate-600 dark:text-slate-300">{fmt(a.size)}</span>
                <button className="btn-icon shrink-0 text-red-600" aria-label={t("Borrar «{name}»", { name: a.name })} disabled={busy !== null} onClick={() => deleteOne(a)}>
                  {busy === a.id ? <Loader2 size={15} className="animate-spin" /> : <Trash2 size={15} />}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
