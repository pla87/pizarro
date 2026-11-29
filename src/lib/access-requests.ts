import "server-only";
import { cache } from "react";
import type { Prisma } from "@/generated/prisma/client";
import { visibleProjectsWhere } from "./access";
import { db } from "./db";
import type { CurrentUser } from "./session";

/**
 * Peticiones de acceso que esta persona puede aprobar o rechazar: las de los proyectos que ve y en los que puede actuar
 * como miembro (sus miembros; en uno de equipo, además, los administradores, que ya lo gestionan). Es el mismo filtro que
 * `visibleProjectsWhere`: un privado ajeno no existe ni para un administrador. Sin las suyas, las rechazadas ni las de cuentas
 * desactivadas (no se pueden aprobar).
 */
export function approvableRequestsWhere(user: Pick<CurrentUser, "id" | "role">): Prisma.ProjectAccessRequestWhereInput {
  return { project: visibleProjectsWhere(user as CurrentUser), userId: { not: user.id }, user: { active: true }, rejectedAt: null };
}

/** Peticiones pendientes que puede resolver (como mucho 100: la insignia pone «99+»). Una consulta por el índice del proyecto. */
export const pendingAccessRequestCount = cache(async (userId: string, role: CurrentUser["role"]): Promise<number> => {
  const rows = await db.projectAccessRequest.findMany({ where: approvableRequestsWhere({ id: userId, role }), select: { id: true }, take: 100 });
  return rows.length;
});
