import { Lock } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { isRowId } from "@/lib/row-id";
import { requireUserPage } from "@/lib/session";
import { getT } from "@/i18n/server";
import { RequestAccessButton } from "./RequestAccessButton";

/**
 * Pantalla para quien ha iniciado sesión y abre un proyecto que existe pero no ve: dice que un miembro tiene que darle
 * acceso y deja pedirlo. No enseña nada del proyecto (ni su nombre). Si el proyecto no existe (o el id no tiene forma de
 * id), es el 404 de siempre. Quien la usa ya comprobó que la persona no tiene acceso.
 */
export async function NoProjectAccess({ projectId, taskId = null }: { projectId: string; taskId?: string | null }) {
  const user = await requireUserPage();
  if (!isRowId(projectId)) notFound();
  const [exists, requested] = await Promise.all([
    db.project.count({ where: { id: projectId } }),
    db.projectAccessRequest.findUnique({ where: { projectId_userId: { projectId, userId: user.id } }, select: { createdAt: true, rejectedAt: true } }),
  ]);
  if (!exists) notFound();
  const t = await getT();
  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center" data-no-project-access>
      <Lock size={32} className="text-slate-400" aria-hidden />
      <h1 className="text-lg font-semibold">{t("No tienes acceso a este proyecto")}</h1>
      <p className="max-w-md text-sm text-slate-600 dark:text-slate-400">{t("Un miembro del proyecto tiene que darte acceso.")}</p>
      <RequestAccessButton projectId={projectId} taskId={isRowId(taskId ?? "") ? taskId : null} requested={Boolean(requested && !requested.rejectedAt)} />
      <Link href="/" className="text-sm text-slate-500 hover:underline">{t("Volver al inicio")}</Link>
    </div>
  );
}
