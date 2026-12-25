import { logError, logEvent } from "@/lib/log";
import { hasVisibleChar } from "@/lib/name-spaces";
import { appUrl } from "@/lib/mail";
import { clientIp } from "@/lib/request";
import { isRowId } from "@/lib/row-id";
import { SHARE_PAGE_CSP, shareFormAllowed, type ShareNotice, shareResponseHeaders } from "@/lib/share-out-core";
import { applyShareChange, noteShareUse, resolveShareToken, shareIpAllowed, shareLocaleOrDefault } from "@/lib/share-out";
import { SHARE_NOTICE_HASH, shareDownHtml, shareUnsentHtml } from "@/lib/share-out-page";
import { readBodyLimited } from "@/lib/upload-slots";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Formularios de la página de «Compartir fuera» (marcar como hecha, cambiar la fecha, comentar): POST normal desde la
// propia página, que vuelve a ella (303) con el aviso en `?m=`. Sin sesión: la credencial es el token de la dirección.
// Comprueba que el formulario viene de la página (shareFormAllowed), los topes por IP y por enlace, que la tarea es de
// las publicadas y sigue viva, y el tamaño del cuerpo.

/** Un comentario de 2.000 caracteres (en un formulario, hasta 9 bytes cada uno: «汉» viaja como «%E6%B1%89») y los demás campos, con margen. */
const MAX_BODY = 32 * 1024;

/** De vuelta a la página. Con aviso (`?m=…`), hasta él: está en la tarjeta de su tarea y recibe el foco (SHARE_NOTICE_HASH). */
const back = (token: string, query = "") =>
  new Response(null, { status: 303, headers: { ...shareResponseHeaders(), Location: `/x/${encodeURIComponent(token)}${query}${query && SHARE_NOTICE_HASH}` } });
const plain = (text: string, status: number) => new Response(text, { status, headers: { ...shareResponseHeaders(), "Content-Type": "text/plain; charset=utf-8" } });

async function readForm(req: Request): Promise<FormData | URLSearchParams> {
  const type = req.headers.get("content-type") ?? "";
  return type.startsWith("multipart/form-data") ? readBodyLimited(req, MAX_BODY, "formData") : new URLSearchParams(await readBodyLimited(req, MAX_BODY, "text"));
}

/** Abrir la dirección del formulario: a la página. */
export async function GET(_req: Request, ctx: { params: Promise<{ token: string }> }) {
  return back((await ctx.params).token);
}

/** El comentario escrito en un formulario aún sin mirar (o null: es de otra acción, está vacío o no se ha podido leer). */
const readComment = (req: Request): Promise<string | null> => readForm(req).then((f) => commentOf(f), () => null);
function commentOf(form: FormData | URLSearchParams): string | null {
  const body = form.get("body");
  return form.get("op") === "comment" && typeof body === "string" && hasVisibleChar(body) ? body : null;
}

/** Un comentario que no se ha guardado: página que dice por qué y devuelve el texto, para no perderlo. */
async function unsent(list: string | null, comment: string, notice: ShareNotice | "revoked" | "expired"): Promise<Response> {
  const { locale, t } = await shareLocaleOrDefault();
  return new Response(shareUnsentHtml(locale, t, list, comment, notice), { status: notice === "rate" ? 429 : notice === "revoked" || notice === "expired" ? 410 : 400, headers: { ...shareResponseHeaders(), "Content-Type": "text/html; charset=utf-8", "Content-Security-Policy": SHARE_PAGE_CSP } });
}

/** El servidor no puede ahora (la base caída): página que lo dice, con el comentario escrito para no perderlo. */
async function down(token: string, comment?: string): Promise<Response> {
  const { locale, t } = await shareLocaleOrDefault();
  return new Response(shareDownHtml(locale, t, `/x/${encodeURIComponent(token)}`, comment), { status: 503, headers: { ...shareResponseHeaders(), "Content-Type": "text/html; charset=utf-8", "Content-Security-Policy": SHARE_PAGE_CSP, "Retry-After": "30" } });
}

export async function POST(req: Request, ctx: { params: Promise<{ token: string; taskId: string }> }) {
  const ip = clientIp(req.headers);
  const { token, taskId } = await ctx.params;
  const allowed = shareFormAllowed({ secFetchSite: req.headers.get("sec-fetch-site"), origin: req.headers.get("origin"), host: req.headers.get("host") }, appUrl());
  if (!shareIpAllowed(ip)) {
    // Solo se devuelve el texto a un formulario de la propia página (una web ajena podría hacerle enseñar el suyo).
    const comment = allowed ? await readComment(req) : null;
    return comment === null ? back(token, "?m=rate") : unsent(`/x/${encodeURIComponent(token)}`, comment, "rate");
  }
  if (!allowed) return plain("Forbidden", 403);
  // Aún no se ha leído el formulario: si la base no contesta, se lee solo para devolver el comentario.
  let resolved: Awaited<ReturnType<typeof resolveShareToken>>;
  try {
    resolved = await resolveShareToken(token);
  } catch (err) {
    logEvent({ level: "error", category: "api", action: "shareOut.failed", label: { k: "Fallo de una acción de «Compartir fuera»: {error}", p: { error: logError(err) } }, path: "/x/…", ip });
    return down(token, (await readComment(req)) ?? undefined);
  }
  // Caducado, revocado o desconocido: la página lo dice; con un comentario escrito, además se lo devuelve.
  if (resolved?.kind !== "active") {
    const comment = resolved ? await readComment(req) : null;
    return comment === null ? back(token) : unsent(null, comment, resolved!.revoked ? "revoked" : "expired");
  }
  if (!isRowId(taskId)) return back(token, "?m=gone");
  const start = performance.now();
  // `t`: la tarea a la que se refiere el aviso, para pintarlo en su tarjeta (el servidor no ve el `#`).
  const msg = (m: string) => `?m=${m}&t=${encodeURIComponent(taskId)}`;
  // El cuerpo: demasiado grande, demasiado lento o mal formado (un multipart roto hace que formData() lance un
  // TypeError) es un formulario que no vale, no un fallo del servidor: vuelve con «no se ha podido» y sin registrar nada.
  let form: FormData | URLSearchParams;
  try {
    form = await readForm(req);
  } catch {
    return back(token, msg("invalid"));
  }
  const field = (name: string) => {
    const v = form.get(name);
    return typeof v === "string" ? v : undefined;
  };
  const op = field("op") ?? "";
  let notice: ShareNotice;
  try {
    notice = await applyShareChange(resolved.share, taskId, { op, due: field("due"), was: field("was"), body: field("body") }, ip);
  } catch (err) {
    // Una sola fila por fallo (applyShareChange no registra los suyos); la acción, solo si es una de las conocidas.
    const action = op === "done" || op === "due" || op === "comment" ? `shareOut.${op}Failed` : "shareOut.failed";
    logEvent({ level: "error", category: "api", action, label: { k: "Fallo de una acción de «Compartir fuera»: {error}", p: { error: logError(err) } }, projectId: resolved.share.projectId, path: "/x/…", ip, durationMs: performance.now() - start });
    return down(token, op === "comment" ? field("body") : undefined);
  }
  // Hacer algo en la página también es usarla (si no se puede apuntar, el cambio ya está hecho: no es un 500).
  await noteShareUse(resolved.share).catch((err) => console.error("[share-out] uso", err));
  const comment = notice === "comment" ? null : commentOf(form);
  return comment === null ? back(token, msg(notice)) : unsent(`/x/${encodeURIComponent(token)}#t-${encodeURIComponent(taskId)}`, comment, notice);
}
