import { z } from "zod";
import { authorizeColumnRoute } from "@/lib/column-route";
import { programDocumentVersion } from "@/lib/course-program";
import { db } from "@/lib/db";
import { saveGeneratedDocument, type GeneratedDocumentProblem } from "@/lib/documents";
import { generateProgramPdf, isPdfQueueError, nextProgramVersion } from "@/lib/report-build";
import { AppError } from "@/lib/errors";
import { logEvent, logText } from "@/lib/log";
import { publishChange } from "@/lib/realtime";
import { quotaError } from "@/lib/quota-message";
import { isRetryKeyConflict } from "@/lib/retry-key-conflict";
import { clientIp, isSameOrigin } from "@/lib/request";
import { intlLocale, type T } from "@/i18n/core";
import { getT } from "@/i18n/server";
import { logSize } from "@/lib/format-size";

export const runtime = "nodejs";

type Params = Promise<{ projectId: string; columnId: string }>;

/** Por qué no se guardó el programa en la Documentación (mismos mensajes que al subir un documento). */
function problemMessage(problem: GeneratedDocumentProblem, t: T, ctx: { projectId: string; isAdmin: boolean; locale: string }): string {
  if (problem.reason === "size") return t("El archivo supera el tamaño máximo del proyecto ({mb} MB por archivo).", { mb: problem.maxMb });
  if (problem.reason === "count") return t("La documentación del proyecto ya tiene el máximo de {n} archivos.", { n: problem.limit });
  return quotaError(t, problem.quota, ctx).message;
}

/**
 * «Publicar programa (PDF)» de una columna con rol «Programa»: GET lo muestra (`?assignee=1` incluye el responsable de
 * cada sesión); POST lo devuelve para descargar y, con `?save=1`, guarda además una copia en la Documentación del
 * proyecto («Programa – fecha_vN.pdf», con la versión siguiente del programa del proyecto) si cabe. El resultado del
 * guardado va en las cabeceras `X-Pizarro-Document-*` (`-Version`: N). Como mucho PROGRAM_MAX_SESSIONS sesiones: si la
 * columna tiene más, `X-Pizarro-Program-Omitted` dice cuántas se han quedado fuera.
 *
 * Clave de reintento (uuid, lib/retry-key.ts) en la cabecera `X-Pizarro-Request-Key`: si la respuesta se perdió y se
 * publica otra vez lo mismo, no se guarda otra versión; se devuelve el PDF con las cabeceras del documento de la primera
 * vez. Con dos a la vez, la que pierde (choca con ProjectDocument.clientRequestId, única) devuelve el de la que ganó.
 */
async function handle(req: Request, params: Params, method: "GET" | "POST") {
  const start = performance.now();
  if (method === "POST" && !isSameOrigin(req)) return new Response((await getT())("Origen no permitido."), { status: 403 });
  const auth = await authorizeColumnRoute(params, "program");
  if (auth instanceof Response) return auth;
  const { user, t, locale, projectId, columnId, project } = auth;
  const url = new URL(req.url);
  const withAssignee = url.searchParams.get("assignee") === "1";
  const save = method === "POST" && url.searchParams.get("save") === "1";
  const path = `/api/projects/${projectId}/columns/${columnId}/program`;
  const rawKey = save ? req.headers.get("X-Pizarro-Request-Key") : null;
  const retryKey = rawKey ? z.uuid().safeParse(rawKey).data : undefined;
  if (rawKey && !retryKey) return new Response(t("Error inesperado. Inténtalo de nuevo."), { status: 400 });
  // El documento que guardó un envío anterior con la misma clave (de esta persona y este proyecto; si no, error genérico).
  const earlier = async () => {
    if (!retryKey) return null;
    const found = await db.projectDocument.findUnique({ where: { clientRequestId: retryKey }, select: { id: true, name: true, projectId: true, createdById: true } });
    if (!found) return null;
    if (found.createdById !== user.id || found.projectId !== projectId) return "foreign" as const;
    return { id: found.id, name: found.name };
  };
  const already = await earlier();
  if (already === "foreign") return new Response(t("Error inesperado. Inténtalo de nuevo."), { status: 400 });
  const report = await generateProgramPdf(projectId, columnId, { locale, withAssignee, signal: req.signal, owner: user.id }).catch((err) => { if (isPdfQueueError(err)) return err; throw err; });
  if (report instanceof AppError) return new Response(t(report.message), { status: report.status });
  if (!report) return new Response(t("No encontrado"), { status: 404 });
  logEvent({
    category: "api", action: "report.pdf", label: { k: "Programa PDF generado de «{project}» ({size})", p: { project: project.name, size: logSize(report.pdf.length) } },
    userId: user.id, userName: user.name, projectId, path, ip: clientIp(req.headers), durationMs: performance.now() - start,
    details: { tasks: report.taskCount, bytes: report.pdf.length, withAssignee, ...(report.omitted ? { omitted: report.omitted } : {}) },
  });
  const headers: Record<string, string> = {
    "Content-Type": "application/pdf",
    "Content-Disposition": `${method === "POST" ? "attachment" : "inline"}; filename="${report.filename}"`,
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
  };
  if (report.omitted) headers["X-Pizarro-Program-Omitted"] = String(report.omitted);
  // Envío repetido: las cabeceras del documento ya guardado, sin guardar otro (su primera línea en Logs ya está).
  const repeated = (doc: { id: string; name: string }) => {
    headers["X-Pizarro-Document-Id"] = doc.id;
    headers["X-Pizarro-Document-Name"] = encodeURIComponent(doc.name);
    const version = programDocumentVersion(doc.name);
    if (version) headers["X-Pizarro-Document-Version"] = String(version);
    logEvent({
      category: "api", action: "documents.uploadRepeated", label: { k: "Envío repetido al guardar el programa «{name}»: ya estaba guardado", p: { name: doc.name } },
      userId: user.id, userName: user.name, projectId, path, ip: clientIp(req.headers), details: { projectId, documentId: doc.id, source: "program" },
    });
  };
  if (save && already) repeated(already);
  else if (save) {
    // El acceso al proyecto ya lo comprobó authorizeColumnRoute (las mismas reglas que para subir documentos).
    // La versión se reserva al dar de alta el documento (en su transacción): si no cabe, no se gasta ningún número.
    let version = 0;
    const name = async (tx: Parameters<typeof nextProgramVersion>[0]) => report.documentName((version = await nextProgramVersion(tx, projectId)));
    const saved = await saveGeneratedDocument({ projectId, name, content: report.pdf, mimeType: "application/pdf", kind: "PDF", createdById: user.id, clientRequestId: retryKey })
      .catch(async (err) => {
        // Dos envíos con la misma clave a la vez: el que pierde devuelve el documento del que ganó.
        const winner = retryKey && isRetryKeyConflict(err) ? await earlier().catch(() => null) : null;
        if (winner && winner !== "foreign") return { ok: "repeated" as const, document: winner };
        return { ok: false as const, error: err instanceof AppError ? t(err.message) : t("No se pudo guardar en la Documentación.") };
      });
    if (saved.ok === "repeated") repeated(saved.document);
    else if (saved.ok) {
      headers["X-Pizarro-Document-Id"] = saved.document.id;
      headers["X-Pizarro-Document-Name"] = encodeURIComponent(saved.document.name);
      headers["X-Pizarro-Document-Version"] = String(version);
      logEvent({
        category: "api", action: "documents.upload", label: { k: "Documento «{name}» guardado desde «Publicar programa» ({size})", p: { name: saved.document.name, size: logSize(report.pdf.length) } },
        userId: user.id, userName: user.name, projectId, path, ip: clientIp(req.headers),
        details: { projectId, documentId: saved.document.id, storedBytes: report.pdf.length, kind: "PDF", source: "program", version },
      });
      publishChange({ projectId, userId: user.id, action: "documents.upload" });
    } else {
      const message = "problem" in saved ? problemMessage(saved.problem, t, { projectId, isAdmin: user.role === "ADMIN", locale: intlLocale(locale) }) : saved.error;
      headers["X-Pizarro-Document-Error"] = encodeURIComponent(message);
      logEvent({
        level: "warn", category: "api", action: "documents.uploadFailed", label: { k: "No se guardó el programa en la Documentación: {error}", p: { error: logText(message) } },
        userId: user.id, userName: user.name, projectId, path, ip: clientIp(req.headers), details: { projectId, bytes: report.pdf.length, source: "program" },
      });
    }
  }
  return new Response(new Uint8Array(report.pdf), { headers });
}

export async function GET(req: Request, ctx: { params: Params }) {
  return handle(req, ctx.params, "GET");
}

export async function POST(req: Request, ctx: { params: Params }) {
  return handle(req, ctx.params, "POST");
}
