import path from "node:path";
import { envText } from "./env-flag";

/**
 * Carpeta de subidas (el volumen en Railway). Siempre absoluta. Vacía cuenta como sin definir: si no, era la carpeta desde
 * la que corre el servidor (.next/standalone, que borra cada compilación).
 */
export function uploadDir(): string {
  return path.resolve(/*turbopackIgnore: true*/ envText(process.env.UPLOAD_DIR) || "./uploads");
}

/** Subcarpeta de las copias de seguridad cifradas (dentro del mismo volumen; la limpieza de huérfanos no la toca). */
export function backupsDir(): string {
  return path.join(/*turbopackIgnore: true*/ uploadDir(), "backups");
}
