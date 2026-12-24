import { visibleProjectsWhere } from "@/lib/access";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/session";
import { getT } from "@/i18n/server";
import * as v from "@/lib/validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * ¿Sigue la persona teniendo acceso al proyecto? Lo pregunta el tablero cuando su canal en vivo se corta o se rechaza
 * (components/board/useLostAccess.ts): un 404 no basta, que también puede darlo un proxy en un despliegue. Un proyecto que
 * no existe contesta lo mismo que uno sin acceso. Sin la caché de acceso, como el canal. No se registra en los logs.
 */
export async function GET(_req: Request, ctx: { params: Promise<{ projectId: string }> }) {
  const user = await getCurrentUser();
  if (!user) return new Response((await getT())("No autorizado"), { status: 401 });
  const parsed = v.id.safeParse((await ctx.params).projectId);
  const access = parsed.success && (await db.project.count({ where: { id: parsed.data, ...visibleProjectsWhere(user) } })) > 0;
  return Response.json({ access }, { headers: { "Cache-Control": "no-store" } });
}
