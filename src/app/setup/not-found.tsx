import type { Metadata } from "next";
import { getT } from "@/i18n/server";

// El asistente en una instalación ya hecha. Sigue siendo un 404 y no dice nada que no se sepa ya: el acceso es público y es
// a donde lleva «/». Quien vuelve a la dirección que tenía guardada encuentra por dónde se entra.
export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("Pizarro ya está instalado") };
}

export default async function SetupDone() {
  const t = await getT();
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-3 p-6 text-center">
      <h1 className="text-lg font-semibold">{t("Pizarro ya está instalado")}</h1>
      <p className="text-sm text-slate-600 dark:text-slate-400">{t("Aquí ya no hay nada que configurar: entra con tu cuenta.")}</p>
      {/* Recarga completa, como al terminar el asistente. */}
      <a href="/login" className="btn-primary">{t("Ir a iniciar sesión")}</a>
    </main>
  );
}
