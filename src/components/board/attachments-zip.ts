import { fetchErrorMessage } from "@/lib/connection";
import type { T } from "@/i18n/shared";

type Toast = (message: string, kind?: "success" | "error", action?: { label: string; onClick: () => void }) => void;

/**
 * Descarga directa del navegador (con su progreso y su botón de cancelar; nada pasa por la memoria de la página, y si se
 * sale de ella la descarga sigue o se cancela desde el navegador). `name` solo es una sugerencia: manda el
 * Content-Disposition del servidor.
 */
export function startDownload(href: string, name: string): void {
  const a = document.createElement("a");
  a.href = href;
  a.download = name;
  a.rel = "noopener";
  document.body.append(a);
  a.click();
  a.remove();
}

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Un paquete que no ha empezado a enviarse en este tiempo (ni ha fallado) se da por perdido. */
const START_TIMEOUT_MS = 45_000;

type TicketStatus = { started: number[]; done: number[]; errors: Record<string, { status: number; message: string }> };

/** Pausa entre consultas del vale: cada segundo los primeros 5 s (los errores rápidos) y luego cada 3 s. */
export function zipPollDelay(elapsedMs: number): number {
  return elapsedMs < 5000 ? 1000 : 3000;
}

/**
 * Consultas del vale seguidas que pueden fallar por la red (o con un 5xx de un proxy) antes de rendirse: con una red
 * inestable, una sola consulta fallida no dice nada de la descarga, que hace el navegador por su cuenta (unos 20 s).
 */
const STATUS_TRIES = 8;

/** No se ha podido saber cómo acabó el paquete (la red falló en todas las consultas): no se afirma que no se descargó. */
class UnknownOutcome extends Error {}

/**
 * Espera a que el paquete `part` termine de enviarse entero (cada persona descarga un ZIP a la vez, así que el siguiente
 * se pide cuando acaba el anterior; y el último también, para avisar solo si de verdad ha llegado), consultando el vale.
 * Devuelve su error, si falla (también si se corta o se cancela la descarga). Si la consulta falla por la red, se repite;
 * tras STATUS_TRIES fallos seguidos lanza UnknownOutcome.
 */
async function waitForPart(statusUrl: string, part: number): Promise<{ status: number; message: string } | null> {
  const since = Date.now();
  let failures = 0;
  for (;;) {
    await pause(zipPollDelay(Date.now() - since));
    let st: TicketStatus;
    try {
      const res = await fetch(statusUrl, { cache: "no-store" });
      if (res.status >= 500) throw new TypeError("network error");
      if (!res.ok) return { status: res.status, message: "" };
      st = (await res.json()) as TicketStatus;
      failures = 0;
    } catch {
      if (++failures >= STATUS_TRIES) throw new UnknownOutcome();
      continue;
    }
    const error = st.errors[String(part)];
    if (error) return error;
    if (st.done.includes(part)) return null;
    if (!st.started.includes(part) && Date.now() - since > START_TIMEOUT_MS) return { status: 0, message: "" };
  }
}

/**
 * Descarga el ZIP de adjuntos de una release o de un plan de trabajo (la misma ruta, `release-attachments`, con sus
 * mismos topes y permisos). Primero pide el plan (cuántos paquetes caben en el tope del proyecto, con un vale para esta
 * lista de tareas) y luego cada paquete en descarga directa del navegador, uno tras otro, con el token del plan: si los
 * adjuntos cambian a mitad, el servidor responde 409 (queda en el vale) y se ofrece reintentar.
 * `items`: `{ taskId, code }` (release) o `{ taskId, folder }` (plan). `fileName`: nombre de cada paquete.
 */
export async function downloadAttachmentsZip(opts: {
  projectId: string;
  items: ({ taskId: string; code: string } | { taskId: string; folder: string })[];
  fileName: (part: number, total: number) => string;
  t: T;
  toast: Toast;
  /** Estado «descargando» del botón: lo activa y lo apaga esta función, también en el reintento. */
  setBusy?: (busy: boolean) => void;
}): Promise<void> {
  const { projectId, items, fileName, t, toast, setBusy } = opts;
  let changed = false;
  setBusy?.(true);
  try {
    const url = `/api/projects/${projectId}/release-attachments`;
    const planRes = await fetch(`${url}?plan=1`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ items }) });
    if (!planRes.ok) throw new Error(planRes.status === 429 ? await planRes.text() : "");
    const plan = (await planRes.json()) as { parts: { oversize: boolean }[]; maxMb: number; v?: string; ticket?: string; busy?: boolean; missing?: number };
    if (!plan.ticket) throw new Error("");
    if (plan.busy) throw new Error(t("Ya se está preparando otro ZIP. Inténtalo de nuevo en unos segundos."));
    const total = plan.parts.length;
    const ticket = encodeURIComponent(plan.ticket);
    for (let part = 1; part <= total; part++) {
      const name = fileName(part, total);
      startDownload(`${url}?ticket=${ticket}&part=${part}${plan.v ? `&v=${plan.v}` : ""}&name=${encodeURIComponent(name)}`, name);
      const error = await waitForPart(`${url}?ticket=${ticket}&status=1`, part);
      if (error) {
        changed = error.status === 409;
        throw new Error(error.message);
      }
    }
    if (total > 1) toast(t("Adjuntos descargados en {n} paquetes de hasta {mb} MB", { n: total, mb: plan.maxMb }));
    if (plan.missing) {
      toast(plan.missing === 1 ? t("1 archivo adjunto no está en el servidor y no va en el ZIP.") : t("{n} archivos adjuntos no están en el servidor y no van en el ZIP.", { n: plan.missing }), "error");
    }
    if (plan.parts.some((p) => p.oversize)) toast(t("Algún archivo supera por sí solo los {mb} MB y va en su propio paquete.", { mb: plan.maxMb }), "error");
  } catch (e) {
    // El navegador puede haberlo descargado: que lo compruebe en vez de decirle que no ha llegado.
    if (e instanceof UnknownOutcome) return toast(t("No se ha podido comprobar si los adjuntos se han descargado: míralo en tus descargas."));
    // Sin red, o una página de error HTML en vez de JSON (proxy): el texto propio, nunca el técnico del navegador.
    const message = fetchErrorMessage(e, t("Sin conexión: no se han podido descargar los adjuntos."), t("No se pudieron descargar los adjuntos"));
    // Adjuntos cambiados durante la descarga: se ofrece volver a empezar (nuevo plan y todos los paquetes).
    toast(message, "error", changed ? { label: t("Reintentar"), onClick: () => void downloadAttachmentsZip(opts) } : undefined);
  } finally {
    setBusy?.(false);
  }
}
