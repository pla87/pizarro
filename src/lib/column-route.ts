import "server-only";
import { visibleProjectsWhere } from "./access";
import { db } from "./db";
import { logSize } from "./format-size";
import { logEvent } from "./log";
import { rateLimit } from "./rate-limit";
import { isPdfQueueError } from "./report-build";
import { clientIp } from "./request";
import { isRowId } from "./row-id";
import { getCurrentUser } from "./session";
import { getT } from "../i18n/server";
import { toLocale, type Locale, type T } from "../i18n/core";

// Lo común de las rutas de descarga de una columna (PDF de la semana, lista, programa, plan). authorizeColumnRoute: sesión,
// límite de peticiones y acceso al proyecto; devuelve la respuesta de error o el contexto. columnPdfRoute: la ruta entera
// de las que solo descargan su PDF (todas menos la del programa, que además lo guarda).

/** Descargas de una columna. Cada una con su propio contador: descargar varias veces un PDF no agota los demás. */
type ColumnDownloadKind = "week" | "checklist" | "program" | "plan";

/**
 * Peticiones por minuto de cada descarga: los PDF ocupan la cola de generación (5/min). El informe del proyecto lleva su
 * propio contador (`project-report:`).
 */
const COLUMN_DOWNLOAD_LIMITS: Record<ColumnDownloadKind, number> = { week: 5, checklist: 5, program: 5, plan: 5 };

export const columnRateKey = (kind: ColumnDownloadKind, userId: string) => `column-${kind}:${userId}`;

interface ColumnRouteContext {
  user: { id: string; name: string; role: string };
  t: T;
  locale: Locale;
  project: { id: string; name: string };
  projectId: string;
  columnId: string;
}

export async function authorizeColumnRoute(params: Promise<{ projectId: string; columnId: string }>, kind: ColumnDownloadKind): Promise<ColumnRouteContext | Response> {
  const user = await getCurrentUser();
  const t = await getT();
  if (!user) return new Response(t("No autorizado"), { status: 401 });
  if (!rateLimit(columnRateKey(kind, user.id), COLUMN_DOWNLOAD_LIMITS[kind], 60_000)) return new Response(t("Demasiadas peticiones"), { status: 429 });
  // Además, un tope común a todos los PDF de columna: cada tipo tiene el suyo, pero juntos no pasan de 10 por minuto.
  if (!rateLimit(`column-pdf:${user.id}`, 10, 60_000)) return new Response(t("Demasiadas peticiones"), { status: 429 });
  const { projectId, columnId } = await params;
  // Un id mal formado (el carácter nulo, p. ej.) no existe: 404 sin llegar a PostgreSQL, que fallaba con un 500.
  if (!isRowId(projectId) || !isRowId(columnId)) return new Response(t("No encontrado"), { status: 404 });
  const project = await db.project.findFirst({ where: { id: projectId, ...visibleProjectsWhere(user) }, select: { id: true, name: true } });
  if (!project) return new Response(t("No encontrado"), { status: 404 });
  return { user, t, locale: toLocale(user.locale), project, projectId, columnId };
}

/** El PDF generado o la respuesta de error: la de la cola de PDF (llena, tiempo agotado, cancelado) o 404 si la columna no tiene. */
export async function columnReport<R>(t: T, generating: Promise<R | null>): Promise<R | Response> {
  try {
    return (await generating) ?? new Response(t("No encontrado"), { status: 404 });
  } catch (err) {
    if (isPdfQueueError(err)) return new Response(t(err.message), { status: err.status });
    throw err;
  }
}

/**
 * Descarga de un PDF de columna: comprueba el acceso, lo genera, lo anota en Logs y lo devuelve. `describe` da el texto de
 * Logs (escrito entero en cada ruta: la comprobación de traducciones lo lee ahí) y sus detalles.
 */
export async function columnPdfRoute<R extends { pdf: Uint8Array; filename: string }>(
  req: Request, params: Promise<{ projectId: string; columnId: string }>, kind: Exclude<ColumnDownloadKind, "program">,
  generate: (ctx: ColumnRouteContext, opts: { locale: Locale; signal: AbortSignal; owner: string }) => Promise<R | null>,
  describe: (report: R, vars: { project: string; size: string }) => { label: { k: string; p: Record<string, string> }; details: Record<string, string | number> },
): Promise<Response> {
  const start = performance.now();
  const auth = await authorizeColumnRoute(params, kind);
  if (auth instanceof Response) return auth;
  const { user, t, locale, projectId, columnId, project } = auth;
  const report = await columnReport(t, generate(auth, { locale, signal: req.signal, owner: user.id }));
  if (report instanceof Response) return report;
  const { label, details } = describe(report, { project: project.name, size: logSize(report.pdf.length) });
  logEvent({
    category: "api", action: "report.pdf", label,
    userId: user.id, userName: user.name, projectId, path: `/api/projects/${projectId}/columns/${columnId}/${kind}`, ip: clientIp(req.headers), durationMs: performance.now() - start,
    details: { ...details, bytes: report.pdf.length },
  });
  return new Response(new Uint8Array(report.pdf), {
    headers: {
      "Content-Type": "application/pdf",
      // Se descarga (el tablero lo pide con fetch y lo guarda: columnDownload.ts).
      "Content-Disposition": `attachment; filename="${report.filename}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
