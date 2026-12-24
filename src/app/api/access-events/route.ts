import { visibleProjectsWhere } from "@/lib/access";
import { db } from "@/lib/db";
import { countUnread } from "@/lib/notification-access";
import { registerAccessStream, subscribeUnread } from "@/lib/realtime";
import { currentSessionId, getCurrentUser } from "@/lib/session";
import { getT } from "@/i18n/server";
import { isShuttingDown } from "@/lib/shutdown";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PING_MS = 25_000;
/** Red de seguridad, como en el canal del tablero: las sesiones que caducan solas y lo que no haya avisado. */
const RECHECK_MS = 5 * 60_000;
/** Varios cambios seguidos (borrar a una persona toca todos sus proyectos) se miran una vez. */
const SETTLE_MS = 100;

const SSE_HEADERS = {
  "Content-Type": "text/event-stream; charset=utf-8",
  "Cache-Control": "no-cache, no-transform",
  Connection: "keep-alive",
  "X-Accel-Buffering": "no",
};

/** Los proyectos que la persona puede ver ahora, o null si la sesión ya no vale. Sin la caché de acceso, como el tablero. */
async function visibleIds(sessionId: string): Promise<string[] | null> {
  const session = await db.session.findUnique({ where: { id: sessionId }, select: { expiresAt: true, user: { select: { id: true, role: true, active: true } } } });
  if (!session || !session.user.active || session.expiresAt.getTime() < Date.now()) return null;
  const rows = await db.project.findMany({ where: visibleProjectsWhere(session.user), select: { id: true } });
  return rows.map((p) => p.id);
}

/**
 * Canal (Server-Sent Events) de las páginas de un proyecto que no son el tablero (Releases, Documentación, Ajustes) y del
 * calendario: dice a qué proyectos tiene acceso la persona, al abrirse y cada vez que pierde alguno. La página que enseña uno
 * que ya no está avisa y se recarga (components/project/AccessWatch.tsx). También lleva el número de avisos sin leer, para la
 * cabecera (por eso lo abren «Mis tareas» y «Avisos»). No cuenta como tener el tablero abierto ni ocupa
 * uno de sus canales. No se registra en los logs.
 */
export async function GET(req: Request) {
  if (isShuttingDown()) return new Response(null, { status: 503, headers: { "Retry-After": "3" } });
  const user = await getCurrentUser();
  const sessionId = user && (await currentSessionId());
  if (!user || !sessionId) return new Response((await getT())("No autorizado"), { status: 401 });
  if (req.signal.aborted) return new Response(null, { status: 204 });

  const encoder = new TextEncoder();
  let cleanup = () => {};
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let ended = false;
      const send = (text: string) => {
        if (ended) return;
        try {
          controller.enqueue(encoder.encode(text));
        } catch {
          cleanup();
        }
      };
      let known: Set<string> | null = null;
      let settle: ReturnType<typeof setTimeout> | null = null;
      const check = async () => {
        try {
          const ids = await visibleIds(sessionId);
          if (!ids) return cleanup();
          const now = new Set(ids);
          if (!known || [...known].some((id) => !now.has(id))) send(`event: projects\ndata: ${JSON.stringify({ ids })}\n\n`);
          known = now;
        } catch {
          // Fallo transitorio de BD: se mira otra vez en la siguiente comprobación.
        }
      };
      const unregister = registerAccessStream({
        userId: user.id, sessionId, close: () => cleanup(),
        changed: (projectId) => {
          if (known && !known.has(projectId)) return;
          settle ??= setTimeout(() => { settle = null; void check(); }, SETTLE_MS);
        },
      });
      if (!unregister) {
        // Demasiadas pestañas de la misma persona: el navegador vuelve a probar al cabo de un minuto.
        send("retry: 60000\nevent: busy\ndata: {}\n\n");
        controller.close();
        return;
      }
      send("retry: 3000\n\n");
      // El contador de «Avisos» de la cabecera, como en el canal del tablero.
      const sendUnread = () => {
        countUnread(user.id, user.role).then((count) => send(`event: unread\ndata: ${JSON.stringify({ count })}\n\n`), () => {});
      };
      const unsubscribeUnread = subscribeUnread(user.id, sendUnread);
      sendUnread();
      const ping = setInterval(() => send("event: ping\ndata: {}\n\n"), PING_MS);
      const recheck = setInterval(() => void check(), RECHECK_MS);
      cleanup = () => {
        if (ended) return;
        ended = true;
        clearInterval(ping);
        clearInterval(recheck);
        if (settle) clearTimeout(settle);
        unsubscribeUnread();
        unregister();
        try {
          controller.close();
        } catch {
          // Ya cerrado.
        }
      };
      req.signal.addEventListener("abort", () => cleanup(), { once: true });
      if (req.signal.aborted) return cleanup();
      void check();
    },
    cancel() {
      cleanup();
    },
  });
  return new Response(stream, { headers: SSE_HEADERS });
}
