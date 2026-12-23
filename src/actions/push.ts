"use server";

import { headers } from "next/headers";
import { z } from "zod";
import { runAction } from "@/lib/action";
import { describeAction } from "@/lib/action-context";
import { db } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { rateLimit } from "@/lib/rate-limit";
import { isRowId } from "@/lib/row-id";
import { currentSessionId, requireUser } from "@/lib/session";
import { deviceLabel } from "@/lib/user-agent";
import { endpointHash, pushIcon, PushSubscribeError, pushView, renewPushSubscription, savePushSubscription, sendPushToUser } from "@/lib/web-push";
import { PUSH_DEVICES_MAX } from "@/lib/web-push-core";
import { pushTestMessage } from "@/lib/web-push-text";
import { getT } from "@/i18n/server";

// Mi perfil → Avisos → «Avisos en este dispositivo» (avisos push del navegador). El endpoint y las claves de la
// suscripción nunca se pasan a runAction como args (irían al registro): son el secreto con el que se escribe a ese navegador.

const prefsSchema = z.object({ notifyMention: z.boolean(), notifyAssigned: z.boolean(), notifyDue: z.boolean(), notifyComment: z.boolean() });

/** Lo que necesita la sección (pushView), para rehacerla tras un cambio. Sin registro: es una lectura. */
export async function pushSetup() {
  return runAction(async () => {
    const user = await requireUser();
    return pushView(user.id, await getT());
  });
}

/** Activa los avisos en este navegador (la suscripción que dio pushManager.subscribe). */
export async function subscribePush(input: { endpoint: string; keys: { p256dh: string; auth: string } }) {
  return runAction({ name: "profile.subscribePush" }, async () => {
    const user = await requireUser();
    if (!rateLimit(`messaging:push:subscribe:${user.id}`, 20, 10 * 60_000)) throw new AppError("Demasiados intentos. Espera unos minutos.", 429);
    const t = await getT();
    const ua = (await headers()).get("user-agent") ?? "";
    try {
      // Atada a esta sesión: cerrarla (aquí o desde otro dispositivo) corta los avisos de este navegador.
      const sessionId = await currentSessionId();
      if (!sessionId) throw new AppError("Vuelve a iniciar sesión.", 401);
      const r = await savePushSubscription(user.id, sessionId, { endpoint: input?.endpoint, keys: input?.keys }, ua);
      describeAction(r.created ? "Activó los avisos push en {device}" : "Renovó los avisos push en {device}", { device: deviceLabel(ua, t) });
      return { id: r.id };
    } catch (err) {
      if (!(err instanceof PushSubscribeError)) throw err;
      if (err.reason === "limit") throw new AppError(t("Ya tienes {max} dispositivos con avisos. Quita alguno de la lista para activar este.", { max: PUSH_DEVICES_MAX }));
      if (err.reason === "service") throw new AppError("Este navegador usa un servicio de avisos que Pizarro no admite.");
      throw new AppError("El navegador ha dado una suscripción no válida. Vuelve a intentarlo.");
    }
  });
}

/**
 * El navegador renovó la suscripción de este dispositivo: se cambia la guardada (la de la huella `oldHash`, que tiene que
 * ser de esta persona y de esta sesión) por la nueva. Sin registro de argumentos: llevan el endpoint y las claves.
 */
export async function renewPush(input: { oldHash: string; endpoint: string; keys: { p256dh: string; auth: string } }) {
  return runAction({ name: "profile.renewPush" }, async () => {
    const user = await requireUser();
    if (!rateLimit(`messaging:push:renew:${user.id}`, 20, 10 * 60_000)) throw new AppError("Demasiados intentos. Espera unos minutos.", 429);
    const t = await getT();
    const ua = (await headers()).get("user-agent") ?? "";
    const sessionId = await currentSessionId();
    if (!sessionId) throw new AppError("Vuelve a iniciar sesión.", 401);
    try {
      await renewPushSubscription(user.id, sessionId, input?.oldHash, { endpoint: input?.endpoint, keys: input?.keys }, ua);
    } catch (err) {
      if (!(err instanceof PushSubscribeError)) throw err;
      if (err.reason === "unknown") throw new AppError("Ese dispositivo ya no está en la lista.", 404);
      if (err.reason === "service") throw new AppError("Este navegador usa un servicio de avisos que Pizarro no admite.");
      throw new AppError("El navegador ha dado una suscripción no válida. Vuelve a intentarlo.");
    }
    describeAction("Renovó los avisos push en {device}", { device: deviceLabel(ua, t) });
  });
}

/** Desactiva los avisos en este navegador (por su endpoint, solo si es de esta persona). */
export async function unsubscribePush(input: { endpoint: string }) {
  return runAction({ name: "profile.unsubscribePush" }, async () => {
    const user = await requireUser();
    const endpoint = typeof input?.endpoint === "string" ? input.endpoint.slice(0, 2000) : "";
    const { count } = await db.pushSubscription.deleteMany({ where: { userId: user.id, endpointHash: endpointHash(endpoint) } });
    describeAction("Desactivó los avisos push en este dispositivo", { removed: count });
  });
}

/** Quita un dispositivo de la lista (p. ej. un móvil perdido o un navegador que ya no usa). */
export async function removePushDevice(id: string) {
  return runAction({ name: "profile.removePushDevice", args: [id] }, async () => {
    const user = await requireUser();
    if (typeof id !== "string" || !isRowId(id)) throw new AppError("Ese dispositivo ya no está en la lista.", 404);
    const { count } = await db.pushSubscription.deleteMany({ where: { id, userId: user.id } });
    if (!count) throw new AppError("Ese dispositivo ya no está en la lista.", 404);
    describeAction("Quitó un dispositivo de los avisos push");
  });
}

/** Qué avisos salen por push (para todos sus dispositivos). */
export async function savePushPrefs(prefs: Partial<z.input<typeof prefsSchema>>) {
  return runAction({ name: "profile.savePushPrefs", args: [prefs] }, async () => {
    const user = await requireUser();
    // Solo las casillas que vienen (las tocadas): otra pestaña o el móvil pueden haber cambiado las demás (undefined = no se toca).
    const p = prefsSchema.partial().parse(prefs);
    await db.user.update({ where: { id: user.id }, data: { pushNotifyMention: p.notifyMention, pushNotifyAssigned: p.notifyAssigned, pushNotifyDue: p.notifyDue, pushNotifyComment: p.notifyComment } });
    describeAction("Cambió sus avisos push");
  });
}

/**
 * «Probar»: un aviso de prueba al dispositivo desde el que se pulsa (`hash` = huella de su suscripción, obligatoria: sin
 * una huella válida, o si no es de un dispositivo de quien pulsa, pide activar primero los avisos aquí). Con el tope de
 * las pruebas de Telegram y WhatsApp.
 */
export async function testPush(input?: { hash?: string }) {
  return runAction({ name: "profile.testPush", args: [] }, async () => {
    const user = await requireUser();
    if (!rateLimit(`messaging:mytest:${user.id}`, 5, 10 * 60_000)) throw new AppError("Demasiados intentos. Espera unos minutos.", 429);
    const t = await getT();
    const onlyHash = typeof input?.hash === "string" && /^[0-9a-f]{64}$/.test(input.hash) ? input.hash : null;
    if (!onlyHash) throw new AppError("Activa primero los avisos en este dispositivo.");
    const r = await sendPushToUser(user, pushTestMessage(t, await pushIcon()), { test: true, onlyHash });
    if (!r.sent && !r.failed && !r.expired) throw new AppError("Activa primero los avisos en este dispositivo.");
    describeAction("Probó sus avisos push", { sent: r.sent, failed: r.failed, expired: r.expired });
    return { sent: r.sent, failed: r.failed, expired: r.expired };
  });
}
