import { columnPdfRoute } from "@/lib/column-route";
import { generateChecklistPdf } from "@/lib/report-build";

export const runtime = "nodejs";

/** PDF de la lista consolidada de una columna «Lista consolidada»: `?by=card` (por defecto) o `?by=kind`. */
export async function GET(req: Request, ctx: { params: Promise<{ projectId: string; columnId: string }> }) {
  const by = new URL(req.url).searchParams.get("by") === "kind" ? "kind" : "card";
  return columnPdfRoute(req, ctx.params, "checklist",
    ({ projectId, columnId }, opts) => generateChecklistPdf(projectId, columnId, { ...opts, by }),
    (report, p) => ({ label: { k: "PDF de la lista consolidada generado de «{project}» ({size})", p }, details: { items: report.itemCount, by } }));
}
