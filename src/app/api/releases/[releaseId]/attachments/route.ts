import { visibleProjectsWhere } from "@/lib/access";
import { db } from "@/lib/db";
import { logEvent } from "@/lib/log";
import { filesN } from "@/lib/undo-label";
import { rateLimit } from "@/lib/rate-limit";
import { clientIp } from "@/lib/request";
import { appTimeZone } from "@/lib/format";
import { isoDate, releaseZipName } from "@/lib/release";
import { planZipEntries, sizedZipEntries, zipHeadResponse, zipPartResponse, zipPlanBody, zipRateKey, zipRequestMode, zipSlotBusy, zipVersionConflict, zipPartRequired } from "@/lib/release-zip";
import { getCurrentUser } from "@/lib/session";
import { getLocale, getT } from "@/i18n/server";
import { releaseAttachmentFileSize, releaseAttachmentStream } from "@/lib/uploads";
import { logSize } from "@/lib/format-size";

export const runtime = "nodejs";

/** HEAD no se sirve: derivado de GET, reservaba el hueco del ZIP y leía los ficheros (ver zipHeadResponse). */
export const HEAD = () => zipHeadResponse("GET");

/** ZIP con las copias compactas de los adjuntos guardadas al desplegar una release. */
export async function GET(req: Request, ctx: { params: Promise<{ releaseId: string }> }) {
  const t = await getT();
  const start = performance.now();
  const user = await getCurrentUser();
  if (!user) return new Response(t("No autorizado"), { status: 401 });
  const mode = zipRequestMode(req.url);
  if (!mode) return new Response(t("Datos no válidos"), { status: 400 });
  if (mode.kind === "incomplete") return zipPartRequired(t);
  // El plan cuenta como la descarga; cada paquete tiene su propio tope.
  const rate = zipRateKey(mode, user.id);
  const allowed = rateLimit(rate.key, rate.limit, 60_000);
  if (!allowed) return new Response(t("Demasiadas peticiones"), { status: 429 });

  const { releaseId } = await ctx.params;
  if (!/^[a-z0-9]{1,40}$/i.test(releaseId)) return new Response(t("No encontrado"), { status: 404 });
  const release = await db.release.findFirst({
    where: { id: releaseId, project: visibleProjectsWhere(user) },
    select: { title: true, number: true, deployedAt: true, projectId: true, project: { select: { name: true, releaseZipMaxMb: true } }, attachments: { orderBy: { position: "asc" }, select: { id: true, fileName: true } } },
  });
  if (!release) return new Response(t("No encontrado"), { status: 404 });

  // Tope del proyecto (su valor actual): cada paquete pesa como mucho ese tamaño.
  const maxMb = release.project.releaseZipMaxMb;
  // Fichero ausente en disco: se omite en lugar de romper toda la descarga.
  const entries = await sizedZipEntries(
    release.attachments.map((a) => ({ id: a.id, name: a.fileName, open: () => releaseAttachmentStream(a.id) })),
    (c) => releaseAttachmentFileSize(c.id),
  );
  if (entries.length === 0) return new Response(t("No hay adjuntos disponibles"), { status: 404 });
  const packages = planZipEntries(entries, maxMb);
  // `busy`: la página avisa antes de lanzar la descarga directa si ahora tocaría «Ya se está preparando otro ZIP».
  if (mode.kind === "plan") return Response.json({ ...zipPlanBody(packages, maxMb, entries), busy: zipSlotBusy(user.id) }, { headers: { "Cache-Control": "private, no-store" } });
  const conflict = zipVersionConflict(mode, entries, maxMb, t("Los adjuntos han cambiado mientras se descargaban. Vuelve a descargarlos."));
  if (conflict) return conflict;
  const part = mode.part;
  return zipPartResponse(t, {
    userId: user.id, entries, packages, part, signal: req.signal,
    onReady: async ({ files, bytes }) => {
      logEvent({
        category: "api", action: "release.zipDownload", label: { k: "ZIP de adjuntos de la release «{release}» (paquete {part}/{parts}, {files}, {size})", p: { release: release.title, part, parts: packages.length, files: filesN(files), size: logSize(bytes) } },
        userId: user.id, userName: user.name, projectId: release.projectId, path: `/api/releases/${releaseId}/attachments`, ip: clientIp(req.headers),
        durationMs: performance.now() - start, details: { releaseId, part, parts: packages.length, files, bytes },
      });
      // El mismo nombre que da la página (y el diálogo de generarla): fecha, número y proyecto.
      return releaseZipName({ day: isoDate(release.deployedAt, appTimeZone()), number: release.number, project: release.project.name }, part, packages.length, await getLocale());
    },
  });
}
