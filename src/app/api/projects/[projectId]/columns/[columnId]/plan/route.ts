import { columnPdfRoute } from "@/lib/column-route";
import { generateAssignPlanPdf } from "@/lib/report-build";

export const runtime = "nodejs";

/** «Generar plan» de una columna «Asignación a persona»: PDF con las tareas de su persona, agrupadas por vencimiento. */
export async function GET(req: Request, ctx: { params: Promise<{ projectId: string; columnId: string }> }) {
  return columnPdfRoute(req, ctx.params, "plan",
    ({ projectId, columnId }, opts) => generateAssignPlanPdf(projectId, columnId, opts),
    (report, p) => ({ label: { k: "Plan de una columna de asignación generado de «{project}» ({size})", p }, details: { tasks: report.taskCount } }));
}
