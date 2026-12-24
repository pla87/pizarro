// Aviso de «copia de seguridad atrasada». Lógica pura (sin base de datos ni disco) para poder probarla.
import type { T } from "@/i18n/shared";

/** Si la última copia correcta es más antigua que esto, se avisa. */
export const BACKUP_STALE_MS = 48 * 60 * 60 * 1000;
/** Margen tras arrancar: la primera copia (y su subida) se hacen solas en los primeros minutos; aún no llegan tarde. */
export const BACKUP_FIRST_COPY_MS = 60 * 60 * 1000;
/** Sin BACKUP_KEY y habiendo copias se avisa durante este tiempo desde la última: después, es que se han quitado a propósito. */
const BACKUP_KEY_LOST_MS = 30 * 24 * 60 * 60 * 1000;
/** Como mucho un email de aviso a los administradores cada 24 h. */
const BACKUP_ALERT_MAIL_EVERY_MS = 24 * 60 * 60 * 1000;

/** La copia local más reciente es mucho menor que la última buena (lastGoodCopy en backup-dest.ts). */
export interface BackupShrinkInfo {
  /** "core": personas, proyectos y tareas; "rows": filas en total (manifiestos antiguos); "files": ficheros. */
  what: "core" | "rows" | "files";
  /** Cuántos tiene la copia nueva y cuántos la última buena. */
  local: number;
  remote: number;
  /** Raíz de la copia nueva y de la última buena (pizarro-backup-AAAAMMDDTHHMMSSZ). */
  stem: string;
  goodStem: string;
  /** Fechas (ISO) de las dos copias, sacadas de sus nombres. */
  at: string | null;
  goodAt: string | null;
}

/** Párrafo que explica la reducción (página de copias y email), con las fechas en el idioma de quien lo lee. */
export function shrinkText(s: BackupShrinkInfo, t: T, date: (iso: string) => string): string {
  const vars = { date: s.at ? date(s.at) : s.stem, goodDate: s.goodAt ? date(s.goodAt) : s.goodStem, n: s.local, m: s.remote };
  return s.what === "core"
    ? t("La copia del {date} tiene {n} personas, proyectos y tareas, y la última copia buena, del {goodDate}, tenía {m}.", vars)
    : s.what === "files"
      ? t("La copia del {date} tiene {n} ficheros, y la última copia buena, del {goodDate}, tenía {m}.", vars)
      : t("La copia del {date} tiene {n} filas en la base de datos, y la última copia buena, del {goodDate}, tenía {m}.", vars);
}

export interface FailedRestoreTest {
  at: string;
  error: string;
}

export interface BackupAlert {
  active: boolean;
  /**
   * "none": hay clave pero no existe ninguna copia correcta. "stale": la última tiene más de 48 h.
   * "shrunk": la última copia es mucho menor que la última buena (¿se han perdido los datos?).
   * "externalNone" / "externalStale": lo mismo con la última copia subida al destino externo (si hay uno configurado).
   * "testFailed": las copias están al día, pero la última prueba de restauración falló: puede que no sirvan.
   */
  reason: "none" | "stale" | "shrunk" | "externalNone" | "externalStale" | "testFailed" | null;
  /** ISO de la última copia correcta (null si no hay); con los motivos «external…», la de la última copia externa. */
  lastAt: string | null;
  /** Solo con «shrunk»: qué se redujo y cuánto. */
  shrink?: BackupShrinkInfo;
  /** Solo con «stale»: no se hacen copias porque BACKUP_KEY ya no está o no vale (y antes sí se hacían). */
  key?: "missing" | "invalid";
  /** Solo con «testFailed»: cuándo y por qué falló (texto en español, o el del sistema). */
  test?: FailedRestoreTest;
}

const iso = (ms: number | null) => (ms !== null && Number.isFinite(ms) ? new Date(ms).toISOString() : null);

/** ¿Es una fecha creíble (no del futuro, con un margen de una hora por relojes que no coinciden)? */
export const isPastTime = (t: number, now: number): boolean => Number.isFinite(t) && t <= now + 60 * 60_000;

/**
 * ¿Hay que avisar? Sin ninguna copia, solo con BACKUP_KEY válida (sin clave están desactivadas a propósito y la página lo dice).
 * Si hay copias y la clave ha desaparecido o ha dejado de valer (`key`), también: nadie se enteraba de que ya no se hacían.
 * `lastOkAt` es la fecha de la última copia correcta (la más reciente entre el estado y los ficheros), o null.
 * `external`: si hay destino externo configurado, la fecha de la última subida correcta (la más antigua entre los destinos).
 * `waiting` y `external.waiting`: Pizarro acaba de arrancar y no ha fallado ningún intento; que no haya copia aún es normal.
 * `shrink`: la última copia local es mucho menor que la última buena (null o ausente si no).
 * Primero cuenta que la copia local exista y esté al día; después, que no sea sospechosamente pequeña; después, la externa; y al
 * final, `failedTest`: la última prueba de restauración (mensual, y a diario mientras falle) no salió bien.
 */
export function backupAlertFor(opts: { key: "ok" | "missing" | "invalid"; lastOkAt: number | null; now: number; waiting?: boolean; external?: { configured: boolean; lastOkAt: number | null; waiting?: boolean }; shrink?: BackupShrinkInfo | null; failedTest?: FailedRestoreTest | null }): BackupAlert {
  const lastAt = iso(opts.lastOkAt);
  if (opts.key !== "ok") {
    const age = lastAt === null ? 0 : opts.now - opts.lastOkAt!;
    return age > BACKUP_STALE_MS && (opts.key === "invalid" || age <= BACKUP_KEY_LOST_MS) ? { active: true, reason: "stale", lastAt, key: opts.key } : { active: false, reason: null, lastAt };
  }
  if (lastAt === null) return { active: !opts.waiting, reason: opts.waiting ? null : "none", lastAt: null };
  if (opts.now - opts.lastOkAt! > BACKUP_STALE_MS) return { active: true, reason: "stale", lastAt };
  if (opts.shrink) return { active: true, reason: "shrunk", lastAt, shrink: opts.shrink };
  if (opts.external?.configured) {
    const extAt = iso(opts.external.lastOkAt);
    if (extAt === null) return opts.external.waiting ? { active: false, reason: null, lastAt } : { active: true, reason: "externalNone", lastAt: null };
    if (opts.now - opts.external.lastOkAt! > BACKUP_STALE_MS) return { active: true, reason: "externalStale", lastAt: extAt };
  }
  if (opts.failedTest) return { active: true, reason: "testFailed", lastAt, test: opts.failedTest };
  return { active: false, reason: null, lastAt };
}

/** ¿Toca enviar otro email? `lastMailAt` es el último envío guardado (ms) o null. Uno del futuro no cuenta. */
export function backupAlertMailDue(lastMailAt: number | null, now: number): boolean {
  return lastMailAt === null || !isPastTime(lastMailAt, now) || now - lastMailAt >= BACKUP_ALERT_MAIL_EVERY_MS;
}
