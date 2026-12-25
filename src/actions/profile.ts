"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { revokeOtherTrustedDevices } from "@/lib/devices";
import { z } from "zod";
import { db } from "@/lib/db";
import { runAction } from "@/lib/action";
import { MAX_TEMPLATE, PLAN_TEMPLATE_KINDS, RELEASE_TEMPLATE_KINDS, TEMPLATE_KINDS, type TemplateKindValue } from "@/lib/constants";
import { AppError, notFound } from "@/lib/errors";
import { applyNewPassword, PASSWORD_CHANGED_MEANWHILE } from "@/lib/account";
import { sendAccountDeletedMail, sendEmailChangeMail, sendEmailChangeRequestedMail, sendPasswordChangeMail } from "@/lib/auth-mail";
import { issueAuthToken } from "@/lib/auth-token";
import { appUrl, emailEnabled, sendMailInBackground } from "@/lib/mail";
import { logMailError } from "@/lib/mask-email";
import { hashPassword, passwordSchema, verifyPasswordCounted } from "@/lib/password";
import { POSITION_STEP } from "@/lib/positions";
import { PROJECT_ORDER_VALUES, type ProjectOrderValue } from "@/lib/project-order";
import { createSession, currentSessionId, destroySession, requireUser } from "@/lib/session";
import { disconnectGoogleAccount, googleEnabled } from "@/lib/google";
import { rateLimit } from "@/lib/rate-limit";
import * as v from "@/lib/validation";
import { isReservedName } from "@/lib/reserved-names";
import { onlySent } from "@/lib/changed-fields";
import { assertFieldsSeen } from "@/lib/edit-conflict";
import { sameName } from "@/lib/name-spaces";
import { revokeSession as cutSessionStreams } from "@/lib/revoke";
import { describeAction } from "@/lib/action-context";
import { templateKindLog } from "@/lib/template-log";
import { accountDeleteChallenge, accountDeleteGoogleConfirmed, checkCode, sendEmailCode } from "@/lib/two-factor";
import { deletionBlock, deletionBlockError, eraseUser } from "@/lib/user-delete";
import { deleteAlternatives } from "@/lib/user-delete-core";
import { passwordLoginAllowed } from "@/lib/auth-policy";
import { googlePolicyEnv } from "@/lib/google-config";
import { sameText } from "@/lib/same-text";

export async function updateProfileName(name: string) {
  return runAction({ name: "profile.updateProfileName", args: [name] }, async () => {
    const user = await requireUser();
    const next = v.name.parse(name);
    // Solo al cambiarlo: quien ya se llamaba así (de antes de la regla) puede seguir guardando su nombre.
    if (!sameName(next, user.name) && isReservedName(next)) throw new AppError("Ese nombre está reservado porque podría confundirse con un mensaje de Pizarro. Elige otro.");
    await db.user.update({ where: { id: user.id }, data: { name: next } });
    describeAction("Cambió su nombre a «{name}»", { name: next });
  });
}

const templateSchema = z.object({
  name: v.name.max(60, "Máximo 60 caracteres."),
  content: z.string().max(MAX_TEMPLATE, "La plantilla es demasiado larga."),
});

/**
 * Plantillas de cabecera y pie de release (HEADER, FOOTER) o del plan de trabajo para IA (PLAN_HEADER, PLAN_FOOTER): cada
 * usuario puede tener varias de cada tipo, hasta 40 de releases y otras 40 de planes.
 */
export async function createReleaseTemplate(kind: TemplateKindValue, input: { name: string; content: string }, requestKey?: string) {
  return runAction({ name: "profile.createReleaseTemplate", args: [kind, input], once: requestKey }, async () => {
    const user = await requireUser();
    const k = z.enum(TEMPLATE_KINDS).parse(kind);
    const data = templateSchema.parse(input);
    const group: readonly TemplateKindValue[] = (PLAN_TEMPLATE_KINDS as readonly string[]).includes(k) ? PLAN_TEMPLATE_KINDS : RELEASE_TEMPLATE_KINDS;
    // Recuento y alta con un candado por persona: dos altas a la vez no pasan del máximo.
    const created = await db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`pz:release-templates:${user.id}`}))::text`;
      if ((await tx.releaseTemplate.count({ where: { userId: user.id, kind: { in: [...group] } } })) >= 40) throw new AppError("Máximo 40 plantillas.");
      const last = await tx.releaseTemplate.findFirst({ where: { userId: user.id, kind: k }, orderBy: { position: "desc" }, select: { position: true } });
      return tx.releaseTemplate.create({
        data: { userId: user.id, kind: k, ...data, position: (last?.position ?? 0) + POSITION_STEP },
        select: { id: true, name: true, content: true },
      });
    });
    describeAction("Creó su plantilla «{name}» ({kind})", { name: created.name, kind: templateKindLog(k) });
    return created;
  });
}

async function ownTemplate(templateId: string) {
  const user = await requireUser();
  const t = await db.releaseTemplate.findFirst({ where: { id: v.id.parse(templateId), userId: user.id }, select: { id: true, name: true, kind: true } });
  if (!t) throw notFound();
  return t;
}

/** `seen`: cómo estaban los campos que vienen al abrir el formulario (seenFields); si otra ventana los ha cambiado, se avisa. */
export async function updateReleaseTemplate(templateId: string, input: { name?: string; content?: string }, seen?: Record<string, string>) {
  return runAction({ name: "profile.updateReleaseTemplate", args: [templateId, input] }, async () => {
    const t = await ownTemplate(templateId);
    // Solo los campos que vienen: los que no se han tocado se quedan como estén (otra ventana pudo cambiarlos).
    const data = onlySent(templateSchema.partial().parse(input), input);
    await db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 FROM "ReleaseTemplate" WHERE "id" = ${t.id} FOR UPDATE`;
      assertFieldsSeen(seen, data, (await tx.releaseTemplate.findUnique({ where: { id: t.id } })) ?? {});
      await tx.releaseTemplate.update({ where: { id: t.id }, data });
    });
    if (data.name !== undefined && data.name !== t.name) describeAction("Editó su plantilla «{from}» (ahora «{to}»)", { from: t.name, to: data.name });
    else describeAction("Editó su plantilla «{name}» ({kind})", { name: t.name, kind: templateKindLog(t.kind) });
  });
}

/** Sube (-1) o baja (+1) una plantilla dentro de su tipo; la primera es la que «Generar release» elige por defecto. */
export async function moveReleaseTemplate(templateId: string, direction: number) {
  return runAction({ name: "profile.moveReleaseTemplate", args: [templateId, direction] }, async () => {
    const t = await ownTemplate(templateId);
    const dir = z.union([z.literal(-1), z.literal(1)]).parse(direction);
    const current = await db.releaseTemplate.findUniqueOrThrow({ where: { id: t.id }, select: { userId: true, kind: true } });
    const list = await db.releaseTemplate.findMany({
      where: { userId: current.userId, kind: current.kind },
      orderBy: [{ position: "asc" }, { createdAt: "asc" }],
      select: { id: true },
    });
    const idx = list.findIndex((x) => x.id === t.id);
    const target = idx + dir;
    if (idx < 0 || target < 0 || target >= list.length) {
      describeAction(dir < 0 ? "Su plantilla «{name}» ya era la primera de la lista" : "Su plantilla «{name}» ya era la última de la lista", { name: t.name });
      return;
    }
    [list[idx], list[target]] = [list[target]!, list[idx]!];
    // Se renumera la lista entera: el orden queda fijo aunque hubiera posiciones repetidas.
    await db.$transaction(list.map((x, i) => db.releaseTemplate.update({ where: { id: x.id }, data: { position: (i + 1) * POSITION_STEP } })));
    describeAction("Movió su plantilla «{name}» a la posición {n}", { name: t.name, n: target + 1 });
  });
}

export async function deleteReleaseTemplate(templateId: string) {
  return runAction({ name: "profile.deleteReleaseTemplate", args: [templateId] }, async () => {
    const t = await ownTemplate(templateId);
    await db.releaseTemplate.delete({ where: { id: t.id } });
    describeAction("Borró su plantilla «{name}» ({kind})", { name: t.name, kind: templateKindLog(t.kind) });
  });
}

export async function updateCardStyle(style: "STRIPE" | "FILLED") {
  return runAction({ name: "profile.updateCardStyle", args: [style] }, async () => {
    const user = await requireUser();
    const cardStyle = z.enum(["STRIPE", "FILLED"]).parse(style);
    await db.user.update({ where: { id: user.id }, data: { cardStyle } });
    describeAction("Cambió el aspecto de las tarjetas a «{style}»", { style: { k: cardStyle === "STRIPE" ? "Franja a la izquierda" : "Tarjeta entera del color" } });
  });
}

/** Orden de los proyectos en el selector de la barra lateral y en las listas: usados recientemente o alfabético. */
export async function updateProjectOrder(order: ProjectOrderValue) {
  return runAction({ name: "profile.updateProjectOrder", args: [order] }, async () => {
    const user = await requireUser();
    const projectOrder = z.enum(PROJECT_ORDER_VALUES).parse(order);
    await db.user.update({ where: { id: user.id }, data: { projectOrder } });
    describeAction("Cambió el orden de los proyectos a «{order}»", { order: { k: projectOrder === "RECENT" ? "Usados recientemente" : "Alfabético" } });
    revalidatePath("/", "layout");
  });
}

/** Modo de edición de descripciones: Markdown escrito o editor con barra de formato. */
export async function updateEditorMode(mode: "MARKDOWN" | "WYSIWYG") {
  return runAction({ name: "profile.updateEditorMode", args: [mode] }, async () => {
    const user = await requireUser();
    const editorMode = z.enum(["MARKDOWN", "WYSIWYG"]).parse(mode);
    await db.user.update({ where: { id: user.id }, data: { editorMode } });
    describeAction("Cambió el editor de las descripciones a «{mode}»", { mode: { k: editorMode === "MARKDOWN" ? "Markdown" : "Con barra de formato" } });
    revalidatePath("/", "layout");
  });
}

/** «Borrar los borradores al cerrar sesión»: lo ejecuta el navegador al enviar el cierre de sesión. */
export async function updateClearDraftsOnLogout(enabled: boolean) {
  return runAction({ name: "profile.updateClearDraftsOnLogout", args: [enabled] }, async () => {
    const user = await requireUser();
    const on = z.boolean().parse(enabled);
    await db.user.update({ where: { id: user.id }, data: { clearDraftsOnLogout: on } });
    describeAction(on ? "Activó «{option}»" : "Desactivó «{option}»", { option: { k: "Borrar los borradores al cerrar sesión" } });
    // El usuario actual llega al AppShell desde el layout.
    revalidatePath("/", "layout");
  });
}

/** Tema de color del usuario: SYSTEM sigue al sistema operativo. */
export async function updateTheme(theme: "SYSTEM" | "LIGHT" | "DARK") {
  return runAction({ name: "profile.updateTheme", args: [theme] }, async () => {
    const user = await requireUser();
    const value = z.enum(["SYSTEM", "LIGHT", "DARK"]).parse(theme);
    await db.user.update({ where: { id: user.id }, data: { theme: value } });
    describeAction("Cambió el tema a «{theme}»", { theme: { k: THEME_NAMES[value] } });
    // El atributo data-theme se pinta en el layout raíz.
    revalidatePath("/", "layout");
  });
}

// Nombres de Mi perfil → Apariencia, para el mensaje de Logs (se traducen al leerlo).
const THEME_NAMES = { SYSTEM: "Sistema", LIGHT: "Claro", DARK: "Oscuro" } as const;
const ACCENT_NAMES = { BLUE: "Azul", FOREST: "Verde bosque", SIENNA: "Siena", MUSTARD: "Mostaza", MONO: "Blanco y negro", EVA: "Eva" } as const;

/** Idioma de la interfaz. */
export async function updateLocale(locale: "ES" | "EN") {
  return runAction({ name: "profile.updateLocale", args: [locale] }, async () => {
    const user = await requireUser();
    const value = z.enum(["ES", "EN"]).parse(locale);
    await db.user.update({ where: { id: user.id }, data: { locale: value } });
    // Cada idioma con su propio nombre, como en el selector de Mi perfil.
    describeAction("Cambió el idioma a {lang}", { lang: value === "EN" ? "English" : "español" });
    // El idioma se aplica en el layout raíz (lang y traducciones).
    revalidatePath("/", "layout");
  });
}

/** Color de acento de la app (variables --color-brand-*). */
export async function updateAccent(accent: "BLUE" | "FOREST" | "SIENNA" | "MUSTARD" | "MONO" | "EVA") {
  return runAction({ name: "profile.updateAccent", args: [accent] }, async () => {
    const user = await requireUser();
    const value = z.enum(["BLUE", "FOREST", "SIENNA", "MUSTARD", "MONO", "EVA"]).parse(accent);
    await db.user.update({ where: { id: user.id }, data: { accent: value } });
    describeAction("Cambió el tema de color a «{accent}»", { accent: { k: ACCENT_NAMES[value] } });
    // El atributo data-accent se pinta en el layout raíz.
    revalidatePath("/", "layout");
  });
}

/**
 * Cambio de contraseña desde el perfil. Con email configurado hay que confirmarlo desde un enlace (30 min) y
 * la contraseña nueva solo se guarda, ya cifrada, dentro del enlace; sin email se cambia en el acto.
 */
export async function changePassword(current: string, next: string) {
  return runAction({ name: "profile.changePassword", args: [] }, async () => {
    const user = await requireUser();
    const pw = passwordSchema("La nueva contraseña debe tener al menos 10 caracteres.").parse(next);
    const rateKey = `password:${user.id}`;
    if (!rateLimit(rateKey, 5, 15 * 60_000)) throw new AppError("Demasiados intentos. Espera unos minutos.");
    const row = await db.user.findUniqueOrThrow({ where: { id: user.id }, select: { passwordHash: true } });
    // Con el servidor ocupado, el intento no cuenta (verifyPasswordCounted lo devuelve).
    if (!(await verifyPasswordCounted(z.string().max(200).parse(current), row.passwordHash, rateKey))) {
      throw new AppError("La contraseña actual no es correcta.");
    }
    if (await verifyPasswordCounted(pw, row.passwordHash, rateKey)) throw new AppError("La contraseña nueva debe ser distinta de la actual.");
    const passwordHash = await hashPassword(pw);
    if (emailEnabled()) {
      const token = await issueAuthToken(user.id, "PASSWORD_CHANGE", { passwordHash }, row.passwordHash);
      if (!token) throw new AppError(PASSWORD_CHANGED_MEANWHILE, 409);
      try {
        await sendPasswordChangeMail(user, `${appUrl()}/confirm/${token}`);
      } catch (err) {
        logMailError("[profile] email de confirmación", err);
        throw new AppError("No se pudo enviar el email de confirmación. Inténtalo más tarde.");
      }
      describeAction("Pidió cambiar su contraseña (se confirma desde el email)");
      return { pending: true };
    }
    await applyNewPassword(user.id, passwordHash, { currentHash: row.passwordHash }, { notice: false });
    describeAction("Cambió su contraseña");
    // Se cierran todas las sesiones y se abre una nueva en este dispositivo.
    if (!(await createSession(user.id, { proof: { passwordHash } }))) throw new AppError(PASSWORD_CHANGED_MEANWHILE, 409);
    return { pending: false };
  });
}

/**
 * Pide cambiar el email: se confirma desde un enlace enviado a la dirección NUEVA y se avisa a la antigua. La respuesta
 * es siempre la misma, exista o no una cuenta con esa dirección: si ya es de otra persona no se le envía nada (ni el
 * enlace, que no podría usarse, ni un aviso, que dejaría escribir a cualquier dirección de la instalación desde aquí) y
 * solo sale el aviso de siempre a la dirección actual de quien lo pide. Los dos emails salen tras responder
 * (sendMailInBackground), así que tampoco el tiempo de respuesta delata nada; un fallo de envío queda en el registro.
 */
export async function requestEmailChange(newEmail: string, currentPassword: string) {
  return runAction({ name: "profile.requestEmailChange", args: [] }, async () => {
    const user = await requireUser();
    if (!emailEnabled()) throw new AppError("El envío de emails no está configurado.");
    const email = v.email.parse(newEmail);
    const rateKey = `email-change:${user.id}`;
    if (!rateLimit(rateKey, 5, 15 * 60_000)) throw new AppError("Demasiados intentos. Espera unos minutos.");
    const row = await db.user.findUniqueOrThrow({ where: { id: user.id }, select: { passwordHash: true } });
    if (!(await verifyPasswordCounted(z.string().max(200).parse(currentPassword), row.passwordHash, rateKey))) throw new AppError("La contraseña actual no es correcta.");
    if (email === user.email) throw new AppError("Ese ya es tu email.");
    // Cada petición envía correos: con solo el tope de 15 minutos, una cuenta podía gastar en un día el cupo del que dependen
    // «olvidé la contraseña» y los códigos de acceso.
    if (!rateLimit(`${rateKey}:day`, 5, 24 * 60 * 60_000)) throw new AppError("Has pedido demasiados cambios de email hoy. Vuelve a intentarlo mañana.");
    const taken = (await db.user.count({ where: { email: sameText(email) } })) > 0;
    if (!taken) {
      const token = await issueAuthToken(user.id, "EMAIL_CHANGE", { newEmail: email }, row.passwordHash);
      if (!token) throw new AppError(PASSWORD_CHANGED_MEANWHILE, 409);
      sendMailInBackground("confirmar el email nuevo", () => sendEmailChangeMail(user, email, `${appUrl()}/confirm/${token}`));
    }
    // Aviso a la dirección actual; si falla, el cambio sigue pendiente de confirmar.
    sendMailInBackground("aviso al email antiguo", () => sendEmailChangeRequestedMail(user, email));
    // Sin la dirección nueva: el registro lo ven los administradores y no se dice si ya era de otra cuenta.
    describeAction("Pidió cambiar su email (se confirma desde la dirección nueva)");
  });
}

/** Cierra una sesión del propio usuario (nunca la actual: para eso está «Cerrar sesión»). */
export async function revokeSession(sessionId: string) {
  return runAction({ name: "profile.revokeSession", args: [] }, async () => {
    const user = await requireUser();
    const id = z.string().min(1).max(100).parse(sessionId);
    if (id === (await currentSessionId())) throw new AppError("Esta es tu sesión actual: usa «Cerrar sesión».");
    const { count } = await db.session.deleteMany({ where: { id, userId: user.id } });
    // También se corta su canal en vivo del tablero.
    if (count) cutSessionStreams(id);
    describeAction(count ? "Cerró una de sus sesiones abiertas" : "La sesión ya estaba cerrada");
    revalidatePath("/settings");
  });
}

/** Cierra todas las sesiones del usuario salvo la actual. */
export async function revokeOtherSessions() {
  return runAction({ name: "profile.revokeOtherSessions", args: [] }, async () => {
    const user = await requireUser();
    const current = await currentSessionId();
    const where = { userId: user.id, ...(current ? { id: { not: current } } : {}) };
    const others = await db.session.findMany({ where, select: { id: true } });
    await db.session.deleteMany({ where });
    await revokeOtherTrustedDevices(user.id);
    for (const s of others) cutSessionStreams(s.id);
    describeAction("Cerró {n} sesión(es) en otros dispositivos", { n: others.length });
    revalidatePath("/settings");
  });
}

export async function disconnectGoogle() {
  return runAction({ name: "profile.disconnectGoogle", args: [] }, async () => {
    const user = await requireUser();
    await disconnectGoogleAccount(user.id);
    describeAction("Desconectó su cuenta de Google");
  });
}

// --- «Borrar mi cuenta» (pestaña «Cuenta») ---
// Nunca se pasan la contraseña ni el código como args de runAction: los args van al registro de actividad.

/** Con qué otra cosa (además de la contraseña) puede confirmar esta persona que borra su cuenta (deleteAlternatives). */
async function deleteFactors(userId: string) {
  const me = await db.user.findUniqueOrThrow({
    where: { id: userId },
    select: { name: true, email: true, locale: true, role: true, passwordHash: true, twoFactorMethod: true, googleSub: true },
  });
  const passwordLogin = passwordLoginAllowed(me.role, googlePolicyEnv());
  const alternatives = deleteAlternatives({ googleLinked: me.googleSub !== null, passwordLogin, twoFactor: me.twoFactorMethod, emailAvailable: emailEnabled(), googleAvailable: googleEnabled() });
  return { me, passwordLogin, alternatives };
}

/**
 * Envía el código por email para borrar la cuenta: si su verificación en dos pasos usa el email, o si entra con Google
 * y confirma con un código por email en lugar de la contraseña (deleteAlternatives).
 */
export async function sendAccountDeleteCode() {
  return runAction({ name: "profile.sendAccountDeleteCode", args: [] }, async () => {
    const user = await requireUser();
    const { me, alternatives } = await deleteFactors(user.id);
    if (me.twoFactorMethod !== "EMAIL" && !alternatives.includes("email")) throw new AppError("Tu verificación en dos pasos no usa códigos por email.");
    await sendEmailCode(await accountDeleteChallenge(user.id), me);
    describeAction("Pidió el código por email para borrar su cuenta");
  });
}

const deleteAccountSchema = z.object({
  /** password: contraseña (y el código de la verificación en dos pasos, si la tiene); code: solo un código (de su app o
   *  por email) y google: ha vuelto a entrar con Google, para quien entra con Google (deleteAlternatives). */
  method: z.enum(["password", "code", "google"]).default("password"),
  password: z.string().max(200).default(""),
  code: z.string().max(40).optional(),
  /** Proyectos privados de los que es el único miembro que se borran con la cuenta (los demás pasan a ser de equipo). */
  deleteProjects: z.array(v.id).max(1000).default([]),
});

/**
 * Borra la cuenta de quien la pide, igual que un administrador desde «Usuarios» (eraseUser). Pide la contraseña actual
 * y, si tiene la verificación en dos pasos, su código (de la app, por email o de recuperación). Quien entra con Google
 * (y quizá no conoce su contraseña) puede confirmar en su lugar con el código de su app de verificación o, sin ella,
 * con un código por email o volviendo a entrar con Google (deleteAlternatives). Mismos límites de intentos que el
 * acceso. No se puede borrar la única cuenta ni el último administrador activo. Sus proyectos privados sin más miembros
 * pasan a ser de equipo, salvo los que pida borrar (`deleteProjects`). Al terminar cierra la sesión de este navegador
 * (las demás ya no existen) y avisa por email.
 */
export async function deleteMyAccount(input: z.input<typeof deleteAccountSchema>) {
  return runAction({ name: "profile.deleteMyAccount", args: [] }, async () => {
    const user = await requireUser();
    const data = deleteAccountSchema.parse(input);
    const block = await deletionBlock(user.id);
    if (block) throw await deletionBlockError(block);
    const { me, passwordLogin, alternatives } = await deleteFactors(user.id);
    const code = (data.code ?? "").trim();
    if (data.method === "password") {
      if (!passwordLogin) throw new AppError("En este servidor se entra con Google: confirma de otra forma.");
      if (me.twoFactorMethod && !code) throw new AppError("Escribe el código de verificación.");
    } else if (data.method === "code") {
      if (!alternatives.includes("totp") && !alternatives.includes("email")) throw new AppError("Confirma con tu contraseña.");
      if (!code) throw new AppError("Escribe el código de verificación.");
    } else if (!alternatives.includes("google")) {
      throw new AppError(alternatives.includes("totp") ? "Confirma con el código de tu app de verificación." : "Confirma con tu contraseña.");
    }
    const rateKey = `account-delete:${user.id}`;
    if (!rateLimit(rateKey, 5, 15 * 60_000)) throw new AppError("Demasiados intentos. Espera unos minutos.");
    if (data.method === "password") {
      // Con el servidor ocupado, el intento no cuenta (verifyPasswordCounted lo devuelve).
      if (!(await verifyPasswordCounted(data.password, me.passwordHash, rateKey))) throw new AppError("La contraseña actual no es correcta.");
    }
    if (data.method === "google") {
      if (!(await accountDeleteGoogleConfirmed(user.id, await currentSessionId()))) throw new AppError("Vuelve a entrar con Google para confirmar.");
    } else if (data.method === "code" || me.twoFactorMethod) {
      const result = await checkCode(await accountDeleteChallenge(user.id), code);
      if (result === "locked") throw new AppError("Demasiados intentos. Empieza de nuevo.");
      if (result === "wrong") throw new AppError("Código incorrecto o caducado.");
    }
    const { toTeam, deleted } = await eraseUser(user.id, { self: true, deleteProjects: data.deleteProjects, actor: { id: user.id, name: me.name } });
    describeAction("«{name}» borró su cuenta{deleted}{toTeam}", {
      name: me.name,
      deleted: !deleted.length ? "" : // Sin el nombre: el proyecto privado ya no existe y la fila no se enmascara en Logs (como deleteUser).
      deleted.length === 1 ? { k: " y su proyecto privado" } : { k: " y sus {n} proyectos privados", p: { n: deleted.length } },
      toTeam: !toTeam.length ? "" : toTeam.length === 1 ? { k: "; su proyecto privado «{project}» pasa a ser de equipo", p: { project: toTeam[0]!.name } } : { k: "; sus {n} proyectos privados pasan a ser de equipo", p: { n: toTeam.length } },
    });
    // Sus sesiones ya no existen: aquí solo queda quitar la cookie de este navegador.
    await destroySession();
    (await cookies()).delete("tablon_last_project"); // qué proyecto miraba: ya no es de nadie
    if (emailEnabled()) sendMailInBackground("aviso de cuenta borrada", () => sendAccountDeletedMail(me));
  });
}
