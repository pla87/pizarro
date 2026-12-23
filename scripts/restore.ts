// Restaura una copia de seguridad de Pizarro (base de datos y, con --files, los ficheros) sin git ni Prisma CLI:
// la imagen ya lleva todas las migraciones. Compilado en dist/restore.mjs (npm run build:boot).
//
//   node dist/restore.mjs <origen> [--files | --files-only] [--force] [--list] [--migrations <carpeta>]
//
// Origen:
//   latest                       la última copia de UPLOAD_DIR/backups (también local:<copia>)
//   external:latest | <copia>    BACKUP_EXTERNAL_DIR
//   s3:latest | <copia>          BACKUP_S3_* (R2, B2, MinIO…)
//   /ruta/pizarro-backup-….pzman una copia en una carpeta (con su carpeta files/ al lado)
// Variables: DATABASE_URL (base de datos de destino, VACÍA), BACKUP_KEY, UPLOAD_DIR y, según el origen, BACKUP_S3_* o
// BACKUP_EXTERNAL_DIR. Detalle paso a paso en docs/INSTALL.md.
import { stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseBackupKey } from "@/lib/backup-core";
import { isFutureCopy, listStems } from "@/lib/backup-dest";
import { connectPg } from "@/lib/backup-pg";
import { assertSourceFolder, findMigrationsDir, parseSource, restoreBackup } from "@/lib/backup-restore";
import { decryptSecretInfo } from "@/lib/keyring";
import { backupsDir, uploadDir } from "@/lib/upload-dir";

const USAGE = `Uso: node dist/restore.mjs <origen> [opciones]

Origen:
  latest | local:<copia>        copia de UPLOAD_DIR/backups (latest = la más reciente)
  external:latest | <copia>     copia de la carpeta BACKUP_EXTERNAL_DIR
  s3:latest | <copia>           copia del almacenamiento S3 (BACKUP_S3_*)
  /ruta/pizarro-backup-….pzman  copia de una carpeta (con su files/ al lado)

Opciones:
  --files         restaura también los ficheros (adjuntos, miniaturas, documentos…) en UPLOAD_DIR
  --files-only    restaura solo los ficheros (p. ej. para reanudar tras un corte)
  --force         BORRA la base de datos de destino aunque tenga datos
  --list          lista las copias del origen y sale
  --migrations D  carpeta de migraciones (por defecto, la de la imagen)

Variables: DATABASE_URL, BACKUP_KEY, UPLOAD_DIR (y BACKUP_S3_* o BACKUP_EXTERNAL_DIR según el origen).`;

function fail(msg: string, code = 2): never {
  console.error(msg);
  process.exit(code);
}

async function main() {
  const args = process.argv.slice(2);
  const flags = new Set(args.filter((a) => a.startsWith("--")));
  const mIdx = args.indexOf("--migrations");
  const migrationsArg = mIdx >= 0 ? args[mIdx + 1] : undefined;
  const positional = args.filter((a, i) => !a.startsWith("--") && !(mIdx >= 0 && i === mIdx + 1));
  if (flags.has("--help") || flags.has("-h") || positional.length !== 1) fail(USAGE);
  for (const f of flags) if (!["--files", "--files-only", "--force", "--list", "--migrations", "--help"].includes(f)) fail(`Opción desconocida: ${f}\n\n${USAGE}`);

  const log = (m: string) => console.log(`[restore] ${m}`);
  const source = parseSource(positional[0]!, { localDir: backupsDir() });

  if (flags.has("--list")) {
    await assertSourceFolder(source.dest);
    const stems = await listStems(source.dest);
    if (!stems.length) log(`No hay copias en ${source.dest.label}.`);
    for (const s of stems) console.log(`${s.stem}  ${Math.round(s.dumpBytes / 1024)} KB  ${s.hasManifest ? "base de datos + ficheros" : s.partial ? "incompleta (se cortó antes del manifiesto)" : "solo base de datos"}${isFutureCopy(s.stem) ? "  (fecha futura: el reloj del servidor iba adelantado; no cuenta como la última)" : ""}`);
    return;
  }

  const key = parseBackupKey(process.env.BACKUP_KEY);
  if (!key) fail("BACKUP_KEY no está definida o no es válida (32 bytes en base64, o 64 caracteres hexadecimales). Es la misma clave con la que se hicieron las copias.");
  const filesOnly = flags.has("--files-only");
  const databaseUrl = process.env.DATABASE_URL ?? "";
  if (!filesOnly && !databaseUrl) fail("DATABASE_URL no está definida (base de datos de destino).");

  const here = path.dirname(fileURLToPath(import.meta.url));
  const migrationsDir = migrationsArg ? path.resolve(migrationsArg) : findMigrationsDir([path.join(here, "..", "migrator", "prisma", "migrations"), path.join(here, "..", "prisma", "migrations")]);
  if (!filesOnly && !migrationsDir) fail("No se encuentra la carpeta de migraciones (usa --migrations <carpeta>).");

  // Si se ejecuta como root (docker compose run), los ficheros restaurados quedan del dueño de UPLOAD_DIR.
  let owner: { uid: number; gid: number } | null = null;
  if (process.getuid?.() === 0) {
    try {
      const st = await stat(uploadDir());
      if (st.uid !== 0) owner = { uid: st.uid, gid: st.gid };
    } catch {
      // UPLOAD_DIR aún no existe: el arranque de la app ajusta los permisos.
    }
  }

  const started = Date.now();
  const res = await restoreBackup({
    databaseUrl,
    source,
    key,
    migrationsDir: migrationsDir ?? "",
    force: flags.has("--force"),
    database: !filesOnly,
    files: filesOnly || flags.has("--files"),
    uploadRoot: uploadDir(),
    owner,
    log,
  });
  if (res.db) log(`Base de datos restaurada: ${res.db.totalRows} filas en ${res.db.tables.length} tablas (copia del ${res.db.createdAt}).`);
  if (res.manifest && !res.files && !filesOnly) log(`La copia incluye ${res.manifest.fileCount} ficheros: añade --files-only para restaurarlos ahora.`);
  if (res.db && !(await secretsReadable(databaseUrl))) {
    log("AVISO: ENCRYPTION_KEY (o SESSION_SECRET) no es la de la copia: quien tenga la verificación en dos pasos no podrá entrar con su app y las conexiones con Google, el correo y los avisos no funcionarán.");
    log("Antes de arrancar, pon en .env las claves del kit de recuperación (SESSION_SECRET, TOKEN_SECRET, ENCRYPTION_KEY). No hace falta repetir la restauración.");
  }
  const failed = res.files?.failed ?? [];
  if (failed.length) {
    console.error(`[restore] ERROR: ${failed.length} de ${res.manifest?.fileCount ?? failed.length} ficheros no se han podido restaurar${res.db ? " (la base de datos y los demás, sí)" : " (los demás, sí)"}:`);
    for (const f of failed.slice(0, 50)) console.error(`  ${f.path}: ${f.error}`);
    if (failed.length > 50) console.error(`  … y ${failed.length - 50} más.`);
    console.error("Prueba con otra copia (--list) u otro destino, con --files-only: solo se escriben los que faltan. La app funciona sin ellos.");
    process.exitCode = 1;
    return;
  }
  log(`Hecho en ${Math.round((Date.now() - started) / 1000)} s. Arranca la app con normalidad (aplicará lo que falte y no tocará los datos).`);
}

/** ¿Se descifra con las claves de ahora lo que la copia guarda cifrado? (el primer secreto que haya; sin ninguno, sí). */
async function secretsReadable(databaseUrl: string): Promise<boolean> {
  const sql = await connectPg(databaseUrl);
  try {
    const rows = await sql.$queryRawUnsafe<{ s: string }[]>(`SELECT "totpSecretEnc" AS s FROM "User" WHERE "totpSecretEnc" IS NOT NULL LIMIT 1`);
    if (rows[0]) decryptSecretInfo(rows[0].s);
    return true;
  } catch {
    return false;
  } finally {
    await sql.end().catch(() => {});
  }
}

/** Los errores más corrientes, con lo que hay que hacer; los demás, tal cual. */
function explain(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  const code = (err as { code?: string } | null)?.code ?? "";
  if (code === "3D000") return `La base de datos de destino no existe: créala (createdb) y repite. (${msg})`;
  if (code === "28P01" || code === "28000") return `PostgreSQL no acepta el usuario o la contraseña de DATABASE_URL. (${msg})`;
  if (/SignatureDoesNotMatch|InvalidAccessKeyId/.test(msg)) return `El almacenamiento S3 no acepta las claves: revisa BACKUP_S3_ACCESS_KEY_ID y BACKUP_S3_SECRET_ACCESS_KEY. (${msg})`;
  if (code === "ECONNREFUSED" || code === "ENOTFOUND" || code === "EAI_AGAIN") return `No se puede conectar (${msg || code}). Si es PostgreSQL, arráncalo antes: docker compose up -d --wait postgres.`;
  return msg || code;
}

main().catch((err) => {
  console.error("[restore] ERROR:", explain(err));
  process.exit(1);
});
