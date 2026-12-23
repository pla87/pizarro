import { columnPdfRoute } from "@/lib/column-route";
import { generateWeekPlanPdf } from "@/lib/report-build";

export const runtime = "nodejs";

/** PDF de la semana de una columna «Planificación semanal»: `?by=day` (por defecto) o `?by=person`. */
export async function GET(req: Request, ctx: { params: Promise<{ projectId: string; columnId: string }> }) {
  const groupBy = new URL(req.url).searchParams.get("by") === "person" ? "person" : "day";
  return columnPdfRoute(req, ctx.params, "week",
    ({ user, projectId, columnId }, opts) => generateWeekPlanPdf(projectId, columnId, { ...opts, generatedBy: user.name, groupBy }),
    (report, p) => ({ label: { k: "PDF de la semana generado de «{project}» ({size})", p }, details: { tasks: report.taskCount, groupBy } }));
}
