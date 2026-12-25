// Diagnóstico para soporte desde la línea de órdenes (pensado para Docker): imprime en la salida estándar el mismo
// informe JSON que Administración → Ajustes → «Descargar diagnóstico». Sin datos personales ni secretos.
//
//   docker compose exec app node dist/doctor.mjs > diagnostico.json
//   (en desarrollo: npm run doctor)
import path from "node:path";
import { applyAppUrlFallback } from "@/lib/app-url";

async function main() {
  if (!process.env.DATABASE_URL?.trim()) {
    console.error("[doctor] Falta DATABASE_URL, la dirección de la base de datos: sin ella no se puede hacer el diagnóstico.");
    console.error(`[doctor] Con «npm run doctor» se lee del fichero ${path.resolve(".env")}: añade una línea como DATABASE_URL=postgresql://usuario:contraseña@servidor:5432/pizarro.`);
    console.error("[doctor] Con Docker, lánzalo dentro del contenedor, que ya la tiene: docker compose exec app node dist/doctor.mjs");
    process.exitCode = 1;
    return;
  }
  // Se cargan aquí y no arriba: db.ts, sin DATABASE_URL, falla nada más importarlo, con el error técnico.
  const [{ db }, { collectDiagnostics }] = await Promise.all([import("@/lib/db"), import("@/lib/doctor")]);
  try {
    // Como la app: sin APP_URL, la dirección pública de Railway (así el informe dice lo mismo que el de Administración).
    applyAppUrlFallback(process.env, null);
    const report = await collectDiagnostics({ source: "cli" });
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    // Los avisos también en la terminal (la salida estándar suele ir a un fichero).
    for (const w of (report.warnings as { text: string }[] | undefined) ?? []) console.error(`[doctor] AVISO: ${w.text}`);
  } finally {
    await db.$disconnect();
  }
}

main().catch((err) => {
  console.error("[doctor] ERROR:", err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
