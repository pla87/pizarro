import "server-only";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { describeAction } from "./action-context";
import { APP_ICON_KEY, APP_SHORT_NAME_KEY, getAppShortName, setAppIcon, setAppShortName } from "./app-icon";
import { APP_ICON_ACCENTS, APP_ICON_LABEL, cleanAppShortName, DEFAULT_APP_ICON, parseAppIcon } from "./app-icon-core";
import { db } from "./db";
import { appStateVersion, assertFieldsSeen, assertVersion } from "./edit-conflict";
import { AppError } from "./errors";
import { inTurn } from "./in-turn";
import { requireAdmin } from "./session";

/**
 * Guarda el color del icono de la app (Administración → Ajustes → «Icono de la app»). Lo usan la acción `saveAppIcon`
 * y la ruta /api/admin/app-icon (el guardado con sendBeacon al cerrar la pestaña), las dos dentro de
 * runAction({ name: "settings.saveAppIcon" }). La ruta no importa la acción: si un módulo "use server" entra en una ruta,
 * Next puede reenviar a esa ruta las llamadas a la acción hechas desde una página que no la incluye, y no se ejecutan.
 * `seen`: el color que había al elegirlo (seenFields); si otro administrador ha puesto otro entretanto, no se pisa y se avisa.
 */
export async function changeAppIcon(accent: string, seen?: unknown) {
  await requireAdmin();
  const next = z.enum(APP_ICON_ACCENTS, { error: "Color no válido." }).parse(accent);
  return inTurn("settings", async () => {
    // Leído ahora, sin la memoria de 30 s: es con lo que se compara.
    const row = await db.appState.findUnique({ where: { key: APP_ICON_KEY }, select: { value: true } });
    const prev = parseAppIcon(row?.value) ?? DEFAULT_APP_ICON;
    assertFieldsSeen(seen, { accent: next }, { accent: prev });
    await setAppIcon(next);
    describeAction("Cambió el color del icono de la app de {from} a {to}", { from: { k: APP_ICON_LABEL[prev] }, to: { k: APP_ICON_LABEL[next] } });
    // El favicon y el apple-touch-icon van en el <head> de todas las páginas.
    revalidatePath("/", "layout");
    return { accent: next };
  });
}

/**
 * Guarda la etiqueta propia bajo el icono de la app (vacía = el nombre de la organización, recortado si no cabe). `since`:
 * la versión que se abrió (si otro administrador la cambió después, no se pisa).
 */
export async function changeAppShortName(label: string, since?: string) {
  await requireAdmin();
  if (typeof label !== "string" || label.length > 200) throw new AppError("Datos no válidos.");
  return inTurn("settings", async () => {
    assertVersion(since, await appStateVersion([APP_SHORT_NAME_KEY]));
    const prev = await getAppShortName();
    const next = cleanAppShortName(label);
    await setAppShortName(next);
    describeAction("Cambió el nombre bajo el icono de la app de «{from}» a «{to}»", { from: prev || { k: "automático" }, to: next || { k: "automático" } });
    // Lo leen el manifiesto y el <head> de todas las páginas (apple-mobile-web-app-title).
    revalidatePath("/", "layout");
    return { shortName: next, version: await appStateVersion([APP_SHORT_NAME_KEY]) };
  });
}
