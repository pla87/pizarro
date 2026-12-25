import "server-only";
import { cache } from "react";
import { sendBackupAlertMail } from "./auth-mail";
import { BACKUP_FIRST_COPY_MS, backupAlertFor, isPastTime, backupAlertMailDue, type BackupAlert } from "./backup-alert-core";
import { BACKUP_ALERT_MEMO, backupDestinationsInfo, backupKeyState, externalCopyRunning, latestBackupTime, readStatus } from "./backup";
import { stemDate } from "./backup-dest";
import { db } from "./db";
import { logEvent } from "./log";
import { memo } from "./memo";
import { emailEnabled, mailUnconfirmed, withMailRetry } from "./mail";
import { logMailError } from "./mask-email";

const MAIL_STATE_KEY = "backupAlertMailAt";

/**
 * Estado actual del aviso de copias (lee status.json y los nombres de la carpeta de copias, sin un stat por copia; barato).
 */
export async function computeBackupAlert(now: number = Date.now()): Promise<BackupAlert> {
  const up = now - (Date.now() - process.uptime() * 1000);
  const justStarted = up >= 0 && up < BACKUP_FIRST_COPY_MS;
  const key = backupKeyState();
  const [status, latest] = await Promise.all([readStatus(), latestBackupTime(now)]);
  const times = [status.lastBackup?.ok ? Date.parse(status.lastBackup.at) : NaN, latest ?? NaN].filter((t) => isPastTime(t, now));
  // Destino externo: cuenta el que lleve más tiempo sin una subida correcta (una configuración incompleta cuenta como «nunca»).
  const ext = backupDestinationsInfo();
  const configured = ext.external.length > 0 || ext.errors.length > 0;
  const extTimes = ext.external.map((d) => Date.parse(status.external?.[d.id]?.lastOkAt ?? ""));
  const extLast = !configured || ext.errors.length > 0 || extTimes.some((t) => !isPastTime(t, now)) ? null : Math.min(...extTimes);
  const sh = status.shrink;
  const day = (stem: string) => stemDate(stem)?.toISOString() ?? null;
  const shrink = sh ? { what: sh.what, local: sh.local, remote: sh.remote, stem: sh.stem, goodStem: sh.goodStem, at: day(sh.stem), goodAt: day(sh.goodStem) } : null;
  return backupAlertFor({
    key, lastOkAt: times.length > 0 ? Math.max(...times) : null, now, shrink,
    failedTest: status.lastRestoreTest?.ok === false && status.lastRestoreTest.file ? { at: status.lastRestoreTest.at, error: status.lastRestoreTest.error ?? "" } : null,
    waiting: justStarted && status.lastBackup?.ok !== false,
    external: { configured, lastOkAt: extLast, waiting: justStarted && ext.errors.length === 0 && ext.external.every((d) => status.external?.[d.id]?.last?.ok !== false) },
  });
}

/**
 * Igual, memorizado por petición (el layout y la página de copias lo piden en la misma pasada) y en el proceso durante un
 * minuto: el layout lo pide en cada página de un admin. Cada copia y cada cambio de status.json lo invalidan
 * (BACKUP_MEMO en backup.ts).
 */
export const getBackupAlert = cache(() => memo(BACKUP_ALERT_MEMO, () => computeBackupAlert()));

/**
 * Lo llama el mantenimiento: si hay aviso activo y el email está configurado, avisa a los administradores activos
 * como mucho una vez cada 24 h (la fecha del último envío se guarda en AppState, así un reinicio no lo repite).
 * Devuelve el número de emails enviados.
 */
export async function notifyBackupAlertIfDue(now: number = Date.now()): Promise<number> {
  if (!emailEnabled()) return 0;
  const alert = await computeBackupAlert(now);
  if (!alert.active) return 0;
  // El mantenimiento no espera a que acabe una subida larga: la primera (o una tras días sin copia fuera) aún va bien. Con un
  // intento ya fallido sí se avisa, aunque haya otro en marcha.
  if ((alert.reason === "externalNone" || alert.reason === "externalStale") && externalCopyRunning()) {
    const { external } = await readStatus();
    if (!Object.values(external ?? {}).some((d) => d?.last?.ok === false)) return 0;
  }
  const row = await db.appState.findUnique({ where: { key: MAIL_STATE_KEY } });
  if (!backupAlertMailDue(row ? Date.parse(row.value) : null, now)) return 0;
  // Se reserva el turno ANTES de enviar y de forma condicional: dos procesos a la vez no duplican el aviso.
  const stamp = new Date(now).toISOString();
  if (row) {
    const { count } = await db.appState.updateMany({ where: { key: MAIL_STATE_KEY, value: row.value }, data: { value: stamp } });
    if (count !== 1) return 0;
  } else {
    try {
      await db.appState.create({ data: { key: MAIL_STATE_KEY, value: stamp } });
    } catch {
      return 0;
    }
  }
  const admins = await db.user.findMany({ where: { role: "ADMIN", active: true }, select: { name: true, email: true, locale: true } });
  // A la vez, y con un reintento al minuto para quien tenga un fallo pasajero (su buzón ocupado): si a otra persona ya le ha
  // salido, el turno no se devuelve y no le llegaría hasta mañana.
  const results = await Promise.all(admins.map((a) =>
    withMailRetry(() => sendBackupAlertMail(a, { lastAt: alert.lastAt, external: alert.reason === "externalNone" || alert.reason === "externalStale", shrink: alert.shrink, test: alert.test, key: alert.key })).then(
      () => true,
      (err) => {
        logMailError("[backup-alert] email", err);
        // Recibido y sin confirmar: lo normal es que llegue, y devolver el turno lo mandaría cada hora.
        return mailUnconfirmed(err);
      },
    ),
  ));
  const sent = results.filter(Boolean).length;
  if (!sent && admins.length) {
    // No ha salido ninguno (el servidor de correo caído): el turno se devuelve y lo intenta la pasada siguiente.
    await db.appState.updateMany({ where: { key: MAIL_STATE_KEY, value: stamp }, data: { value: row?.value ?? new Date(0).toISOString() } });
    logEvent({ level: "error", category: "system", action: "backup.alertMailFailed", label: { k: "El aviso de copia de seguridad no se pudo enviar a ningún administrador: se reintenta en la próxima pasada" }, details: { admins: admins.length, lastAt: alert.lastAt, reason: alert.reason } });
    return 0;
  }
  logEvent({
    level: "warn", category: "system", action: "backup.alertMailed",
    label: { k: alert.reason === "shrunk" ? "Aviso de copia de seguridad mucho menor que la anterior enviado a {n} administrador(es)" : alert.reason === "testFailed" ? "Aviso de prueba de restauración fallida enviado a {n} administrador(es)" : "Aviso de copia de seguridad atrasada enviado a {n} administrador(es)", p: { n: sent } }, details: { sent, admins: admins.length, lastAt: alert.lastAt, reason: alert.reason },
  });
  return sent;
}
