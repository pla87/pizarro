"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { runAction } from "@/lib/action";
import { describeAction } from "@/lib/action-context";
import { storedText } from "@/lib/log-legacy";
import { acceptBackupShrink, backupDestinationsInfo, backupKey, createBackup, latestUploadableCopy, startExternalCopy } from "@/lib/backup";
import { issueBackupDownloadToken } from "@/lib/backup-download";
import { db } from "@/lib/db";
import { getT } from "@/i18n/server";
import { AppError } from "@/lib/errors";
import { logEvent } from "@/lib/log";
import { verifyPasswordCounted } from "@/lib/password";
import { rateLimit } from "@/lib/rate-limit";
import { requireAdmin } from "@/lib/session";
import { verifyTotpFor } from "@/lib/two-factor";

/** Crea una copia de seguridad cifrada ahora mismo (solo administradores). */
export async function createBackupNow() {
  return runAction({ name: "backups.createBackupNow" }, async () => {
    await requireAdmin();
    if (!backupKey()) throw new AppError("Las copias de seguridad están desactivadas: falta una BACKUP_KEY válida.");
    const run = await createBackup();
    if (!run.ok) {
      const t = await getT();
      throw new AppError(`${t("No se pudo crear la copia:")} ${run.error ? storedText(run.error, t) : t("error desconocido")}`);
    }
    describeAction("Creó una copia de seguridad a mano");
    revalidatePath("/admin/backups");
    return { file: run.file ?? "", bytes: run.bytes ?? 0 };
  });
}

/**
 * Sube ya la última copia a los destinos externos (en segundo plano: con muchos ficheros puede tardar). El resultado
 * se ve en la página al recargar y en los logs.
 */
export async function copyToExternalNow() {
  return runAction({ name: "backups.copyToExternalNow" }, async () => {
    await requireAdmin();
    if (!backupKey()) throw new AppError("Las copias de seguridad están desactivadas: falta una BACKUP_KEY válida.");
    const info = backupDestinationsInfo();
    if (info.external.length === 0) throw new AppError(info.errors[0] ?? "No hay ningún destino externo configurado.");
    if (!(await latestUploadableCopy())) throw new AppError("Todavía no hay ninguna copia que subir. Pulsa antes «Crear copia ahora».");
    if (!startExternalCopy()) throw new AppError("Ya hay una copia en curso.");
    describeAction("Empezó a subir la última copia a los destinos externos");
    revalidatePath("/admin/backups");
    return { started: true };
  });
}

const shrinkSeenSchema = z.object({ stem: z.string().min(1).max(200), goodStem: z.string().min(1).max(200) });

/**
 * «La reducción es correcta»: la última copia es mucho menor que la buena porque se han borrado datos a propósito. Desde
 * ella se vuelve a empezar (la buena deja de conservarse siempre) y el aviso desaparece. `seen`: la copia reducida y la
 * buena del aviso que tiene delante el administrador; si entretanto ha llegado otra copia, no se confirma nada y se le
 * pide que revise el aviso otra vez.
 */
export async function acceptBackupReduction(seen: { stem: string; goodStem: string }) {
  return runAction({ name: "backups.acceptReduction", args: [seen] }, async () => {
    const admin = await requireAdmin();
    const stem = await acceptBackupShrink({ id: admin.id, name: admin.name }, shrinkSeenSchema.parse(seen));
    if (!stem) throw new AppError("No hay ninguna reducción pendiente de confirmar.");
    describeAction("Confirmó que la reducción de la copia «{stem}» es correcta", { stem });
    revalidatePath("/admin/backups");
    return { stem };
  });
}

/**
 * Confirma la identidad antes de descargar la copia y devuelve un token de un solo uso (60 s) para la ruta de descarga.
 * Se acepta la contraseña actual o, para quien entra con Google y no tiene contraseña propia, un código de su app
 * de verificación en dos pasos (TOTP). Sin ninguna de las dos cosas no hay descarga. Nunca se pasan secretos a runAction.
 */
export async function requestBackupDownload(input: { password?: string; code?: string }) {
  return runAction({ name: "backups.requestDownload", args: [] }, async () => {
    const admin = await requireAdmin();
    const fail = (kind: "code" | "password"): never => {
      logEvent({ level: "warn", category: "auth", action: "backups.downloadDenied", label: { k: "{name}: confirmación fallida para descargar la copia ({kind})", p: { name: admin.name, kind } }, userId: admin.id, userName: admin.name });
      throw new AppError(kind === "code" ? "Código incorrecto o caducado." : "La contraseña no es correcta.");
    };
    const rateKey = `backup-dl:${admin.id}`;
    if (!rateLimit(rateKey, 5, 15 * 60_000)) throw new AppError("Demasiados intentos. Espera unos minutos.");
    const row = await db.user.findUniqueOrThrow({ where: { id: admin.id }, select: { passwordHash: true, twoFactorMethod: true, totpSecretEnc: true, totpLastStep: true } });
    if (input.code) {
      if (row.twoFactorMethod !== "TOTP") throw new AppError("Para descargar la copia confirma con tu contraseña.");
      if (!(await verifyTotpFor(row.totpSecretEnc, String(input.code).replace(/\s/g, "").slice(0, 12), admin.id, row.totpLastStep))) fail("code");
    } else if (!(await verifyPasswordCounted(String(input.password ?? "").slice(0, 200), row.passwordHash, rateKey))) {
      fail("password");
    }
    describeAction("{name} ha confirmado su identidad para descargar la copia", { name: admin.name });
    logEvent({ category: "auth", action: "backups.downloadAuthorized", label: { k: "{name} ha confirmado su identidad para descargar la copia", p: { name: admin.name } }, userId: admin.id, userName: admin.name });
    return { token: issueBackupDownloadToken(admin.id) };
  });
}
