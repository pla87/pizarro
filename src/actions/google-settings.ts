"use server";

import { revalidatePath } from "next/cache";
import { runAction } from "@/lib/action";
import { describeAction } from "@/lib/action-context";
import { AppError } from "@/lib/errors";
import { inTurn } from "@/lib/in-turn";
import { envGoogleCredentials, validateGoogleSettings, type GoogleSettingsInput } from "@/lib/google-config-core";
import { saveGoogleExtras, saveGoogleSettings as persist } from "@/lib/google-config";
import { requireAdmin } from "@/lib/session";

// Administración → Integraciones → «Acceso con Google». Solo administradores. El secreto nunca se registra ni se devuelve.
// Los args de la acción NO se pasan a runAction (llevarían el secreto al registro).

interface GoogleSettingsForm extends GoogleSettingsInput {
  /** Secreto de cliente nuevo; vacío o ausente = conservar el guardado. */
  secret?: string;
  /** Versión de la configuración que se abrió (googleSettingsVersion). */
  since?: string;
}

export async function saveGoogleSettings(form: GoogleSettingsForm) {
  return runAction({ name: "settings.saveGoogle" }, () => inTurn("google-settings", async () => {
    await requireAdmin();
    if (envGoogleCredentials()) {
      // El ID y el secreto los fija el servidor (se ignoran); sí se guardan el dominio (si el servidor no lo fija) y el contacto público.
      const checked = validateGoogleSettings({ clientId: "", workspaceDomain: form.workspaceDomain, publicContactEmail: form.publicContactEmail });
      if (!checked.ok) throw new AppError(checked.error);
      const envDomain = Boolean(process.env.GOOGLE_WORKSPACE_DOMAIN?.trim());
      const { before, after } = await saveGoogleExtras({ workspaceDomain: envDomain ? undefined : checked.value.workspaceDomain, publicContactEmail: checked.value.publicContactEmail }, form.since);
      describeAction("Cambió la configuración del acceso con Google", {
        enabled: true,
        was: true,
        clientIdChanged: false,
        domain: after.workspaceDomain || null,
        contactChanged: before.publicContactEmail !== after.publicContactEmail,
        authChange: "unchanged",
      });
      revalidatePath("/admin/integrations");
      return { settings: after };
    }
    const checked = validateGoogleSettings(form);
    if (!checked.ok) throw new AppError(checked.error);
    const secret = typeof form.secret === "string" ? form.secret.trim() : "";
    if (secret.length > 500 || /[\r\n]/.test(secret)) throw new AppError("El secreto de cliente no es válido.");
    const { secretChange, before, after } = await persist(checked.value, { secret, since: form.since });
    // Sin ID ni secreto en el registro: solo qué cambió.
    describeAction("Cambió la configuración del acceso con Google", {
      enabled: Boolean(after.clientId),
      was: Boolean(before.clientId),
      clientIdChanged: before.clientId !== after.clientId,
      domain: after.workspaceDomain || null,
      contactChanged: before.publicContactEmail !== after.publicContactEmail,
      authChange: secretChange,
    });
    revalidatePath("/admin/integrations");
    return { settings: after };
  }));
}
