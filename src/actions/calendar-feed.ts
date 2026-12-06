"use server";

import { z } from "zod";
import { runAction } from "@/lib/action";
import { describeAction } from "@/lib/action-context";
import { defaultFeedScope } from "@/lib/calendar-feed";
import { feedHttpsUrl, feedWebcalUrl, googleSubscribeUrl, hashFeedToken, newFeedToken } from "@/lib/calendar-feed-core";
import { db } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { appUrl } from "@/lib/mail";
import { rateLimit } from "@/lib/rate-limit";
import { requireUser } from "@/lib/session";

const scopeSchema = z.enum(["MINE", "ALL"]);

/** Direcciones del enlace; el token en claro solo existe en esta respuesta (en la BD queda su HMAC). */
function links(token: string) {
  const https = feedHttpsUrl(appUrl(), token);
  const webcal = feedWebcalUrl(https);
  return { https, webcal, google: googleSubscribeUrl(webcal) };
}

/** Genera el enlace de suscripción (o uno nuevo, que invalida el anterior). */
export async function createCalendarFeed(scope: "MINE" | "ALL") {
  return runAction({ name: "calendarFeed.create", args: [scope] }, async () => {
    const user = await requireUser();
    if (!rateLimit(`calfeed-gen:${user.id}`, 20, 60 * 60_000)) throw new AppError("Demasiados intentos. Espera un poco.");
    const token = newFeedToken();
    const data = { tokenHash: hashFeedToken(token), scope: scopeSchema.parse(scope), rotatedAt: new Date(), lastUsedAt: null };
    const before = await db.calendarFeed.findUnique({ where: { userId: user.id }, select: { userId: true } });
    await db.calendarFeed.upsert({ where: { userId: user.id }, create: { userId: user.id, ...data }, update: data });
    describeAction(before ? "Generó un enlace nuevo del calendario suscrito (el anterior deja de valer)" : "Activó el calendario suscrito");
    return links(token);
  });
}

/**
 * Qué opción marcar en «Suscribirse» para quien aún no tiene suscripción (defaultFeedScope: dos recuentos de tareas). Se
 * pide al abrir el menú: antes se calculaba en cada visita al Calendario aunque casi nadie lo abriera.
 */
export async function suggestedCalendarFeedScope() {
  return runAction({ name: "calendarFeed.suggestedScope" }, async () => {
    const user = await requireUser();
    const feed = await db.calendarFeed.findUnique({ where: { userId: user.id }, select: { scope: true } });
    return feed?.scope ?? (await defaultFeedScope(user));
  });
}

/**
 * «Último uso» del enlace (lastUsedAt: la ruta lo anota como mucho una vez por hora), para que la persona vea si alguien
 * lo está consultando sin que ella lo use. Se pide al abrir «Suscribirse», no en cada visita al Calendario. `active: false`
 * si ya no hay suscripción (desactivada desde otra pestaña o por un administrador).
 */
export async function calendarFeedUsage() {
  // Sin registro: es una consulta, una por cada vez que se abre el menú.
  return runAction(async () => {
    const user = await requireUser();
    const feed = await db.calendarFeed.findUnique({ where: { userId: user.id }, select: { lastUsedAt: true } });
    return { active: !!feed, lastUsedAt: feed?.lastUsedAt?.toISOString() ?? null };
  });
}

/** Cambia qué tareas incluye la suscripción sin cambiar la dirección. */
export async function setCalendarFeedScope(scope: "MINE" | "ALL") {
  return runAction({ name: "calendarFeed.setScope", args: [scope] }, async () => {
    const user = await requireUser();
    const value = scopeSchema.parse(scope);
    await db.calendarFeed.updateMany({ where: { userId: user.id }, data: { scope: value } });
    describeAction(value === "MINE" ? "El calendario suscrito incluye solo sus tareas" : "El calendario suscrito incluye todas las tareas");
  });
}

/** Desactiva la suscripción: la dirección deja de valer (para volver a usarla hay que generar otra). */
export async function disableCalendarFeed() {
  return runAction({ name: "calendarFeed.disable" }, async () => {
    const user = await requireUser();
    await db.calendarFeed.deleteMany({ where: { userId: user.id } });
    describeAction("Desactivó el calendario suscrito");
  });
}
