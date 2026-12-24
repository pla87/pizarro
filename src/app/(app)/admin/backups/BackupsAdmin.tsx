"use client";

import { CloudUpload, Download, ShieldAlert, ShieldCheck } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { acceptBackupReduction, copyToExternalNow, createBackupNow, requestBackupDownload } from "@/actions/backups";
import { InfoTip } from "@/components/ui/InfoTip";
import { Modal } from "@/components/ui/Modal";
import { PasswordInput } from "@/components/ui/PasswordInput";
import { useToast } from "@/components/ui/Toast";
import { useIntlLocale, useLocale, useT } from "@/i18n/client";
import { installSectionUrl } from "@/lib/product";
import { formatDate } from "@/lib/format";
import { formatSize } from "@/lib/format-size";
import { shrinkText, type BackupAlert } from "@/lib/backup-alert-core";
import type { BackupFileInfo, BackupRun, BackupStatus, ExternalRun, RestoreTestRun } from "@/lib/backup";
import type { BackupKeyDiagnosis } from "@/lib/backup-core";
import type { DestinationId } from "@/lib/backup-dest";
import type { JobRunInfo } from "@/lib/jobs";
import type { SetupCodeSource } from "@/lib/setup-core";
import { useActionTransition } from "@/components/useActionTransition";

/** Tamaño con la coma decimal del idioma («2,3 MB»). */
const sizeText = (bytes: number, locale: string): string => formatSize(Math.max(bytes, 1024), locale);

/** Nombre legible de cada tarea de mantenimiento (las claves están en lib/maintenance.ts). */
function jobLabel(t: (s: string) => string, name: string): string {
  switch (name) {
    case "nonImageCopies": return t("Borrar las copias de adjuntos de releases (salvo imágenes) de más de 7 días");
    case "undo": return t("Limpiar el historial de deshacer de más de 7 días");
    case "documentsTrashPurge": return t("Vaciar la papelera de documentos de más de 7 días (una vez al día)");
    case "notifications": return t("Borrar los avisos leídos de más de 90 días (y los no leídos de más de un año)");
    case "authData": return t("Borrar los enlaces de email caducados y los dispositivos sin usar en un año");
    case "taskHistory": return t("Borrar el historial de las tareas de más de un año");
    case "orphanFiles": return t("Borrar los ficheros que ya no usa nada (una vez al día)");
    case "backup": return t("Copia diaria");
    case "backupExternal": return t("Subir la última copia al destino externo");
    case "backupAlert": return t("Aviso de copia atrasada");
    case "restoreTest": return t("Prueba de restauración mensual");
    case "periodicMail": return t("Resúmenes e informes por email");
    case "transferJobs": return t("Borrar las exportaciones de proyectos de más de 24 horas");
    case "sharedFiles": return t("Borrar lo compartido con Pizarro que nadie ha usado");
    case "waitingReminders": return t("Recordatorios de tareas en espera");
    case "releaseResume": return t("Terminar las copias de adjuntos de releases que cortó un reinicio");
    default: return name;
  }
}

interface DestinationsInfo {
  local: { label: string; files: boolean };
  external: { id: DestinationId; label: string }[];
  errors: string[];
}

/** Explica qué se ha detectado en una BACKUP_KEY no válida, sin mostrar su valor. */
function keyProblemText(p: BackupKeyDiagnosis | null, t: (s: string, v?: Record<string, string | number>) => string): string {
  const found: string[] = [];
  if (p?.kind === "hex") found.push(t("parece hexadecimal de {n} caracteres (se necesitan exactamente 64)", { n: p.chars }));
  else if (p?.kind === "base64") found.push(t("parece base64 que decodifica a {n} bytes (se necesitan 32)", { n: p.bytes }));
  else if (p?.kind === "other") found.push(t("tiene {n} caracteres y no es ni base64 ni hexadecimal", { n: p.chars }));
  else found.push(t("está vacía una vez quitadas las comillas y los espacios"));
  if (p?.quoted) found.push(t("tenía comillas alrededor (se ignoran, pero revisa que no falte nada)"));
  if (p?.spaces) found.push(t("contiene espacios o saltos de línea en medio"));
  return t("BACKUP_KEY no es válida: {found}. Debe ser de 32 bytes en base64 (openssl rand -base64 32) o 64 caracteres hexadecimales (openssl rand -hex 32). Las copias están desactivadas.", { found: found.join("; ") });
}

/** Panel «Copias de seguridad»: estado de la última copia, de la copia externa y de la última prueba de restauración. */
export function BackupsAdmin({ keyState, keyProblem, alert, status, files, canUseCode, jobs, destinations, externalRunning, paused = false, platform = "unknown" }: {
  keyState: "ok" | "missing" | "invalid";
  keyProblem: BackupKeyDiagnosis | null;
  status: BackupStatus;
  alert: BackupAlert;
  files: BackupFileInfo[];
  canUseCode: boolean;
  jobs: JobRunInfo[];
  destinations: DestinationsInfo;
  externalRunning: boolean;
  /** BACKUP_PAUSE=1: las tareas automáticas de copia están detenidas. */
  paused?: boolean;
  /** Dónde corre la app (setupCodeSource): en Railway, Render y Fly.io las variables se ponen en su panel o con su CLI. */
  platform?: SetupCodeSource;
}) {
  const t = useT();
  const locale = useIntlLocale();
  const lang = useLocale();
  const router = useRouter();
  const toast = useToast();
  // Cada una con su marca: los botones se bloquean con cualquiera, pero «Creando…» y «Comprobando…» solo salen en lo suyo.
  const [working, start] = useActionTransition();
  const [creating, startCreate] = useActionTransition();
  const [checking, startCheck] = useActionTransition();
  const pending = working || creating || checking;
  const enabled = keyState === "ok";
  // Tareas de copia que terminan sin hacer nada (y JobRun las da por correctas): se dice por qué, en vez de «Correcta».
  // El motivo lo anota la propia tarea (JobRun, `skipped`); las filas de versiones anteriores lo deducen de la configuración.
  const skipText: Record<string, string> = {
    noKey: t("Omitida: las copias no están activadas"),
    paused: t("Omitida: copias en pausa"),
    noDestination: t("Omitida: sin destino externo"),
    busy: t("Omitida: hay otra copia en marcha"),
    alreadyToday: t("Omitida: ya se hizo una hace menos de un día"),
    noBackup: t("Omitida: aún no hay ninguna copia"),
    notThisMonth: t("Omitida: se hace una vez al mes"),
    retryTomorrow: t("Omitida: se repite mañana"),
  };
  const jobSkipped = (j: JobRunInfo): string | null => {
    if (j.skipped) return skipText[j.skipped] ?? t("Omitida");
    const name = j.name;
    const backupJob = name === "backup" || name === "backupExternal" || name === "restoreTest" || name === "backupAlert";
    if (!backupJob) return null;
    if (keyState !== "ok") return skipText.noKey!;
    if (paused && name !== "backupAlert") return skipText.paused!;
    if (name === "backupExternal" && destinations.external.length === 0 && destinations.errors.length === 0) return t("Omitida: sin destino externo");
    return null;
  };
  // Descarga protegida: se pide la contraseña (o un código de la app) y solo entonces se pide el fichero con un token de un solo uso.
  const [dlOpen, setDlOpen] = useState(false);
  const [useCode, setUseCode] = useState(false);
  const [secret, setSecret] = useState("");
  const [dlError, setDlError] = useState<string | null>(null);
  const closeDl = () => (setDlOpen(false), setUseCode(false), setSecret(""), setDlError(null));
  const download = () =>
    startCheck(async () => {
      setDlError(null);
      const res = await requestBackupDownload(useCode ? { code: secret } : { password: secret });
      if (!res.ok) return setDlError(res.error);
      closeDl();
      // La descarga es una navegación a la ruta con el token de un solo uso (válido 60 s).
      const a = document.createElement("a");
      a.href = `/api/admin/backups/latest?token=${encodeURIComponent(res.data.token)}`;
      a.download = "";
      a.click();
    });

  const copyExternal = () =>
    start(async () => {
      const res = await copyToExternalNow();
      if (res.ok) toast(t("Copia a destino externo iniciada. Recarga la página en unos minutos para ver el resultado."));
      else toast(res.error, "error");
      router.refresh();
    });

  // «La reducción es correcta»: pide una segunda pulsación (la copia buena deja de conservarse siempre).
  const [confirmShrink, setConfirmShrink] = useState(false);
  // Copia del aviso que se estaba viendo cuando el servidor no confirmó: si tras recargar el aviso es de otra («Ha llegado
  // una copia nueva…»), se dice cuál era y cuál es ahora, con la hora en segundos (dos copias pueden ser del mismo minuto).
  const [seenShrink, setSeenShrink] = useState<{ stem: string; at: string | null } | null>(null);
  // Con la copia del aviso que se ve: si ha llegado otra entretanto, el servidor no confirma y pide revisarlo.
  const acceptShrink = (seen: { stem: string; goodStem: string; at: string | null }) =>
    start(async () => {
      const res = await acceptBackupReduction({ stem: seen.stem, goodStem: seen.goodStem });
      if (res.ok) {
        toast(t("Reducción confirmada. La copia anterior se borrará cuando le toque por la retención."));
        setSeenShrink(null);
      } else {
        toast(res.error, "error");
        setSeenShrink({ stem: seen.stem, at: seen.at });
      }
      setConfirmShrink(false);
      router.refresh();
    });
  /** Fecha y hora con segundos de una copia (de su nombre); sin fecha, el nombre. */
  const copyTime = (iso: string | null, stem: string) => (iso ? formatDate(iso, "dateTimeSeconds", locale) : stem);

  const create = () =>
    startCreate(async () => {
      const res = await createBackupNow();
      if (res.ok) toast(t("Copia creada: {file}", { file: res.data.file }));
      else toast(res.error, "error");
      router.refresh();
    });

  // Cifras con el separador de miles del idioma («12.345 filas» / "12,345 rows").
  const num = (n = 0) => n.toLocaleString(locale);
  const run = (r: (BackupRun & Partial<RestoreTestRun>) | undefined, what: "backup" | "test") => {
    if (!r) return <p className="text-sm text-slate-500">{what === "backup" ? (enabled && !paused && !alert.active ? t("Aún no se ha hecho ninguna copia. La primera se hace sola unos minutos después de arrancar.") : t("Aún no se ha hecho ninguna copia.")) : t("Aún no se ha hecho ninguna prueba de restauración.")}</p>;
    return (
      <div className="text-sm">
        <p className="flex items-center gap-2">
          <span className={r.ok ? "badge bg-emerald-50 text-emerald-700 ring-emerald-500/20" : "badge bg-red-50 text-red-700 ring-red-500/20"}>{r.ok ? t("Correcta") : t("Con error")}</span>
          <span>{formatDate(r.at, "dateTime", locale)}</span>
        </p>
        {r.ok ? (
          <p className="mt-1 text-slate-500">
            {r.file} · {r.rows === 1 ? t("1 fila") : t("{n} filas", { n: num(r.rows) })} · {r.tables === 1 ? t("1 tabla") : t("{n} tablas", { n: num(r.tables) })}
            {r.bytes ? ` · ${sizeText(r.bytes, locale)}` : ""}
            {r.files !== undefined && ` · ${r.files === 1 ? t("1 fichero") : t("{n} ficheros", { n: num(r.files) })}${r.filesBytes ? ` (${sizeText(r.filesBytes, locale)})` : ""}`}
            {what === "backup" && r.filesNew ? ` · ${r.filesNew === 1 ? t("1 nuevo") : t("{n} nuevos", { n: num(r.filesNew) })}` : ""}
          </p>
        ) : (
          <p className="mt-1 break-words text-red-600 dark:text-red-400">{r.error}</p>
        )}
      </div>
    );
  };

  const external = (r: ExternalRun | undefined, lastOkAt: string | undefined) => {
    if (!r) return <p className="text-sm text-slate-500">{t("Aún no se ha subido ninguna copia.")}</p>;
    return (
      <div className="text-sm">
        <p className="flex flex-wrap items-center gap-2">
          <span className={r.ok ? "badge bg-emerald-50 text-emerald-700 ring-emerald-500/20" : "badge bg-red-50 text-red-700 ring-red-500/20"}>{r.ok ? t("Correcta") : t("Con error")}</span>
          <span>{formatDate(r.at, "dateTime", locale)}</span>
        </p>
        {r.ok ? (
          <p className="mt-1 text-slate-500">
            {r.file} · {r.uploaded === 1 ? t("1 fichero nuevo") : t("{n} ficheros nuevos", { n: r.uploaded ?? 0 })} · {r.skipped === 1 ? t("1 ya estaba") : t("{n} ya estaban", { n: r.skipped ?? 0 })}
            {r.bytes ? ` · ${sizeText(r.bytes, locale)}` : ""}
          </p>
        ) : (
          <p className="mt-1 break-words text-red-600 dark:text-red-400">{r.error}</p>
        )}
        {r.ok && r.retained ? (
          <p className="mt-1 text-slate-500" data-testid="backup-retained">
            {t("{n} objetos retenidos por el bloqueo del bucket: la retención no puede borrarlos todavía y lo intentará en la próxima copia.", { n: r.retained })}
          </p>
        ) : null}
        {r.warning && <p className="mt-1 break-words text-amber-700 dark:text-amber-300">{r.warning}</p>}
        {!r.ok && lastOkAt && <p className="mt-1 text-slate-500">{t("Última subida correcta: {date}", { date: formatDate(lastOkAt, "dateTime", locale) })}</p>}
      </div>
    );
  };

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-lg font-semibold">{t("Copias de seguridad")}</h2>
        <p className="flex items-center gap-1 text-sm text-slate-500">
          {t("Cada día, la base de datos y los ficheros, cifrados. Se conservan 14 diarias y 6 mensuales.")}
          <InfoTip topic={t("Copias de seguridad")}>{t("Comprimidas y cifradas, en el disco de este servidor y, si está configurado, en un destino externo. Los ficheros se guardan una sola vez: cada copia solo añade los nuevos.")}</InfoTip>
        </p>
      </div>

      {alert.active && alert.reason === "shrunk" && alert.shrink ? (
        <div role="alert" className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200">
          <ShieldAlert size={18} className="mt-0.5 shrink-0" />
          <div className="min-w-0 space-y-1">
            <p className="font-semibold">{t("La última copia es mucho menor que la anterior")}</p>
            {seenShrink && seenShrink.stem !== alert.shrink.stem && (
              <p data-shrink-replaced className="rounded-md bg-amber-100 px-2 py-1 font-medium dark:bg-amber-500/20">
                {t("Ha llegado una copia nueva: el aviso es ahora de la copia del {date}; el que estabas viendo era de la del {previous}.", {
                  date: copyTime(alert.shrink.at, alert.shrink.stem),
                  previous: copyTime(seenShrink.at, seenShrink.stem),
                })}
              </p>
            )}
            <p data-shrink-text>{shrinkText(alert.shrink, t, (iso) => formatDate(iso, "dateTimeSeconds", locale))}</p>
            <p data-shrink-stems className="text-xs break-all opacity-80">
              {t("Copia nueva: {stem} · Última copia buena: {goodStem}", { stem: alert.shrink.stem, goodStem: alert.shrink.goodStem })}
            </p>
            <p>
              {t("¿Se ha perdido la base de datos o el volumen? La retención conserva la última copia buena ({stem}) aunque ya le tocara borrarla. Para recuperarla, sigue los pasos de restauración con ese nombre.", { stem: alert.shrink.goodStem })}{" "}
              <a href={installSectionUrl("restore", lang)} target="_blank" rel="noopener noreferrer" className="font-medium underline">{t("Guía de instalación")}</a>
            </p>
            <p>{t("Si has borrado datos a propósito, confírmalo: el aviso desaparece y la copia anterior se borrará cuando le toque.")}</p>
            <div className="flex flex-wrap gap-2 pt-1">
              {confirmShrink ? (
                <>
                  <button type="button" className="btn-primary" onClick={() => acceptShrink({ stem: alert.shrink!.stem, goodStem: alert.shrink!.goodStem, at: alert.shrink!.at })} disabled={pending}>{t("Sí, la reducción es correcta")}</button>
                  <button type="button" className="btn-secondary" onClick={() => setConfirmShrink(false)} disabled={pending}>{t("Cancelar")}</button>
                </>
              ) : (
                <button type="button" className="btn-secondary" onClick={() => setConfirmShrink(true)}>{t("La reducción es correcta")}</button>
              )}
            </div>
          </div>
        </div>
      ) : alert.active && alert.test ? (
        <div role="alert" className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200">
          <ShieldAlert size={18} className="mt-0.5 shrink-0" />
          <div>
            <p className="font-semibold">{t("La última prueba de restauración ha fallado")}</p>
            <p>{t("Las copias se hacen, pero puede que no sirvan para recuperar los datos. El motivo está abajo, en «Última prueba de restauración».")}</p>
            <p className="mt-1">{t("Se repite sola cada día hasta que salga bien. Mientras tanto, revisa que el destino externo funcione y que haya una copia reciente.")}</p>
          </div>
        </div>
      ) : alert.active && (
        <div role="alert" className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200">
          <ShieldAlert size={18} className="mt-0.5 shrink-0" />
          <div>
            <p className="font-semibold">{alert.reason === "externalNone" || alert.reason === "externalStale" ? t("La copia externa está atrasada") : t("La copia de seguridad está atrasada")}</p>
            <p>
              {alert.reason === "externalNone"
                ? t("Todavía no se ha subido ninguna copia al destino externo configurado.")
                : alert.reason === "externalStale" && alert.lastAt
                  ? t("La última copia subida correctamente al destino externo es del {date}, hace más de 48 horas.", { date: formatDate(alert.lastAt, "dateTime", locale) })
                  : alert.lastAt
                    ? t("La última copia correcta es del {date}, hace más de 48 horas.", { date: formatDate(alert.lastAt, "dateTime", locale) })
                    : t("Todavía no hay ninguna copia correcta, aunque las copias están activadas.")}
            </p>
            <p className="mt-1">{t("Revisa los Logs (categoría sistema) por si hay algún error y prueba «Crear copia ahora».")}</p>
          </div>
        </div>
      )}

      {enabled && paused ? (
        <p role="alert" className="card flex items-start gap-2 p-3 text-sm text-amber-700 dark:text-amber-300">
          <ShieldAlert size={16} className="mt-0.5 shrink-0" />
          <span>
            {t("Copias automáticas en pausa: no se hacen la copia diaria, la subida al destino externo ni la prueba de restauración. Vuelven cuando quien instaló Pizarro quite la pausa.")}{" "}
            <InfoTip topic={t("Para quien instala")}>{t("La pausa es la variable BACKUP_PAUSE=1 (p. ej. mientras se restaura una copia). Quítala y reinicia cuando termines.")}</InfoTip>
          </span>
        </p>
      ) : enabled && destinations.external.length === 0 ? (
        // Sin destino externo, un solo estado en ámbar (no «activadas» en verde con el aviso debajo): las copias se hacen,
        // pero en el mismo disco que protegen. Cómo añadir uno, en «Destino externo».
        <p data-backup-state="local-only" className="flex items-center gap-2 text-sm text-amber-700 dark:text-amber-300">
          <ShieldAlert size={16} className="shrink-0" /> {t("Copias automáticas activas, pero solo en el disco de este servidor.")}
        </p>
      ) : enabled ? (
        <p data-backup-state="ok" className="flex items-center gap-2 text-sm text-emerald-700 dark:text-emerald-400">
          <ShieldCheck size={16} /> {t("Copias automáticas activadas.")}
        </p>
      ) : (
        <p role="alert" className="card flex items-start gap-2 p-3 text-sm text-amber-700 dark:text-amber-300">
          <ShieldAlert size={16} className="mt-0.5 shrink-0" />
          <span>
            {keyState === "invalid"
              ? t("Las copias de seguridad están desactivadas: la clave con la que se cifran no es válida. Avisa a quien instaló Pizarro.")
              : t("Las copias de seguridad están desactivadas: falta la clave con la que se cifran. Quien instaló Pizarro debe configurarla y reiniciar.")}{" "}
            <InfoTip topic={t("Para quien instala")}>
              {keyState === "invalid" ? keyProblemText(keyProblem, t) : t("Define la variable BACKUP_KEY (openssl rand -base64 32) y reinicia. Guárdala también fuera del servidor: sin ella no se pueden abrir las copias.")}
            </InfoTip>
          </span>
        </p>
      )}

      <section className="card space-y-2 p-4">
        <h3 className="text-sm font-semibold">{t("Última copia")}</h3>
        {run(status.lastBackup, "backup")}
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <button className="btn-primary" onClick={create} disabled={!enabled || pending}>
            {creating ? t("Creando…") : t("Crear copia ahora")}
          </button>
          {files.length > 0 && (
            <>
              <button type="button" className="btn-secondary" onClick={() => setDlOpen(true)}>
                <Download size={16} /> {t("Descargar")}
              </button>
              <InfoTip topic={t("Descargar")}>{t("Baja solo la base de datos, cifrada: para abrirla hace falta la clave de las copias. Restaurar una copia completa lo hace quien instaló Pizarro, con los pasos de «Restaurar» de la guía de instalación.")}</InfoTip>
            </>
          )}
        </div>
        <p className="flex items-center gap-1 text-xs text-slate-500">
          {destinations.local.files
            ? t("Se guardan en el disco de este servidor, con la base de datos y los ficheros.")
            : t("Se guardan en el disco de este servidor solo con la base de datos: los ficheros van al destino externo.")}
          <InfoTip topic={t("Para quien instala")}>
            {destinations.local.files
              ? t("Carpeta {dir}.", { dir: destinations.local.label })
              : t("Carpeta {dir}. Los ficheros no se guardan aquí porque hay un destino externo (o por BACKUP_LOCAL_FILES=0); con BACKUP_LOCAL_FILES=1 se guardan también aquí.", { dir: destinations.local.label })}
            {/* El detalle técnico de restaurar va aquí, no en la nota de «Descargar» (que lee cualquier administrador). */}
            {" "}{t("Para restaurar una copia: pasos de «Restaurar» de la guía de instalación (variable BACKUP_KEY y node dist/restore.mjs).")}
          </InfoTip>
        </p>
      </section>

      <section className="card space-y-2 p-4">
        <h3 className="flex items-center gap-1 text-sm font-semibold">
          {t("Destino externo")}
          <InfoTip topic={t("Destino externo")}>{t("Tras cada copia diaria se sube a cada destino lo que aún no tenga (si se corta, sigue a la hora siguiente). Se avisa si la última subida correcta tiene más de 48 horas.")}</InfoTip>
        </h3>
        {destinations.errors.map((e) => (
          <p key={e} role="alert" className="break-words text-sm text-red-600 dark:text-red-400">{e}</p>
        ))}
        {destinations.external.length === 0 ? (
          destinations.errors.length === 0 && (
            // Instrucciones en gris: el aviso (copias solo en el disco de este servidor) ya va destacado arriba, una sola vez.
            <p className="text-sm text-slate-600 dark:text-slate-300">
              {t("Ninguno. Para tener las copias también fuera de este servidor (por si se pierde su disco), quien instaló Pizarro puede añadir un almacenamiento en la nube o un disco externo.")}{" "}
              <InfoTip topic={t("Para quien instala")}>
                {t("Un almacenamiento S3 compatible (variables BACKUP_S3_*: R2, B2, MinIO…) o una carpeta montada (BACKUP_EXTERNAL_DIR).")}
                {platform === "railway" && <>{" "}{t("En Railway: añade las variables BACKUP_S3_* en Variables del servicio de Pizarro y vuelve a desplegar.")}</>}
                {platform === "render" && <>{" "}{t("En Render: añade las variables BACKUP_S3_* en Environment del servicio de Pizarro y guarda con redespliegue.")}</>}
                {platform === "fly" && <>{" "}{t("En Fly.io: guarda las variables BACKUP_S3_* con fly secrets set (la máquina se reinicia con los valores nuevos).")}</>}
              </InfoTip>{" "}
              <a href={installSectionUrl("backups", lang)} target="_blank" rel="noopener noreferrer" className="font-medium underline">{t("Guía de instalación")}</a>
            </p>
          )
        ) : (
          <ul className="space-y-3">
            {destinations.external.map((d) => (
              <li key={d.id}>
                <p className="text-sm font-medium break-all">{d.label}</p>
                {external(status.external?.[d.id]?.last, status.external?.[d.id]?.lastOkAt)}
              </li>
            ))}
          </ul>
        )}
        {destinations.external.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button type="button" className="btn-secondary" onClick={copyExternal} disabled={!enabled || pending || externalRunning}>
              <CloudUpload size={16} /> {externalRunning ? t("Copiando…") : t("Copiar ahora a destino externo")}
            </button>
          </div>
        )}
      </section>

      <section className="card space-y-2 p-4">
        <h3 className="flex items-center gap-1 text-sm font-semibold">
          {t("Última prueba de restauración")}
          <InfoTip topic={t("Última prueba de restauración")}>{t("Cada mes se restaura la última copia en una base de datos temporal (o, si no se puede crear, se descifra y se comprueba entera) y se comprueba que cada destino tiene todos sus ficheros.")}</InfoTip>
        </h3>
        {run(status.lastRestoreTest, "test")}
        {status.lastRestoreTest?.ok && (
          <p className="text-xs text-slate-500">
            {status.lastRestoreTest.mode === "database"
              ? t("Restaurada de verdad en una base de datos temporal, que después se borra.")
              : status.lastRestoreTest.limit === "disk"
                ? t("Sin espacio para restaurar entera: se ha comprobado el archivo.")
                : status.lastRestoreTest.limit === "createdb"
                ? t("Solo se descifró y se comprobó la copia: el usuario de la base de datos no puede crear bases de datos para restaurarla en una temporal.")
                : t("Solo se descifró y se comprobó la copia.")}
            {/* Sin destino externo (o sin ficheros) la cuenta sale a 0: no dice nada. */}
            {!!status.lastRestoreTest.objectsChecked && ` ${t("Ficheros comprobados en los destinos: {n}, y {m} abiertos de muestra para ver que se leen bien.", { n: status.lastRestoreTest.objectsChecked, m: status.lastRestoreTest.objectsSampled ?? 0 })}`}
          </p>
        )}
      </section>

      {files.length > 0 && (
        <section className="card p-4">
          <h3 className="mb-2 text-sm font-semibold">{t("Copias guardadas ({n})", { n: files.length })}</h3>
          <ul className="divide-y divide-slate-200 text-sm dark:divide-slate-800">
            {files.map((f) => (
              <li key={f.name} className="flex justify-between gap-3 py-1.5">
                <span className="flex min-w-0 flex-wrap items-center gap-x-2">
                  <span className="truncate">{f.name}</span>
                  {f.otherKey && <span className="badge bg-amber-50 text-amber-800 ring-amber-500/20">{t("Necesita la BACKUP_KEY anterior")}</span>}
                </span>
                <span className="shrink-0 text-slate-500">{sizeText(f.bytes, locale)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="card p-4">
        <h3 className="mb-2 flex items-center gap-1 text-sm font-semibold">
          {t("Tareas de mantenimiento")}
          <InfoTip topic={t("Tareas de mantenimiento")}>{t("La pasada es cada hora, en un solo proceso a la vez; la limpieza de huérfanos, la papelera y las de datos de días o meses, una vez al día. Aquí sale la última ejecución de cada una.")}</InfoTip>
        </h3>
        {jobs.length === 0 ? (
          <p className="text-sm text-slate-500">{t("Aún no se ha ejecutado ninguna (la primera pasada es un minuto después de arrancar).")}</p>
        ) : (
          <ul className="divide-y divide-slate-200 text-sm dark:divide-slate-800">
            {jobs.map((j) => {
              const skipped = j.lastOk ? jobSkipped(j) : null;
              return (
              <li key={j.name} className="py-1.5" data-job={j.name}>
                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                  <span>{jobLabel(t, j.name)}</span>
                  <span className="flex items-center gap-2 text-slate-500">
                    {(j.lastOk === false ? j.lastFinishedAt ?? j.lastStartedAt : j.lastStartedAt) && formatDate((j.lastOk === false ? j.lastFinishedAt ?? j.lastStartedAt : j.lastStartedAt)!, "dateTime", locale)}
                    <span className={j.lastOk === false ? "badge bg-red-50 text-red-700 ring-red-500/20" : skipped ? "badge bg-amber-50 text-amber-800 ring-amber-500/20" : j.lastOk ? "badge bg-emerald-50 text-emerald-700 ring-emerald-500/20" : "badge bg-slate-50 text-slate-600 ring-slate-500/20"}>
                      {j.lastOk === false ? t("Con error") : skipped ?? (j.lastOk ? t("Correcta") : t("En curso"))}
                    </span>
                  </span>
                </div>
                {j.lastOk === false && j.lastError && <p className="mt-0.5 break-words text-xs text-red-600 dark:text-red-400">{j.lastError}</p>}
              </li>
              );
            })}
          </ul>
        )}
      </section>

      <Modal open={dlOpen} onClose={closeDl} size="sm" title={t("Confirma tu identidad")}>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            download();
          }}
        >
          <p className="text-sm text-slate-600 dark:text-slate-300">
            {useCode ? t("Escribe el código de 6 dígitos de tu app de autenticación para descargar la copia.") : t("Por seguridad, escribe tu contraseña para descargar la copia.")}
          </p>
          <div>
            <label className="label" htmlFor="backup-secret">{useCode ? t("Código de verificación") : t("Contraseña")}</label>
            {useCode ? (
              <input id="backup-secret" className="input" inputMode="numeric" autoComplete="one-time-code" maxLength={8} required autoFocus value={secret} onChange={(e) => setSecret(e.target.value)} />
            ) : (
              <PasswordInput id="backup-secret" className="input" autoComplete="current-password" required autoFocus value={secret} onChange={(e) => setSecret(e.target.value)} />
            )}
          </div>
          {dlError && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{dlError}</p>}
          {canUseCode && (
            <button type="button" className="text-sm text-brand-700 hover:underline dark:text-brand-300" onClick={() => (setUseCode(!useCode), setSecret(""), setDlError(null))}>
              {useCode ? t("Usar mi contraseña") : t("Entro con Google y no tengo contraseña: usar un código de mi app")}
            </button>
          )}
          <div className="flex justify-end gap-2">
            <button type="button" className="btn-ghost" onClick={closeDl}>{t("Cancelar")}</button>
            <button className="btn-primary" disabled={pending || !secret}>{checking ? t("Comprobando…") : t("Descargar")}</button>
          </div>
        </form>
      </Modal>

    </div>
  );
}
