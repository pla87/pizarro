import "server-only";
import { createHmac, randomBytes } from "node:crypto";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { db } from "./db";
import { lockUserIf } from "./user-lock";
import { AppError, forbidden } from "./errors";
import { sessionSecret } from "./keyring";
import { logEvent } from "./log";
import { pageViewDue } from "./page-view";
import { loginUrl } from "./redirect";
import { revokeSession } from "./revoke";
import { requestContext } from "./request-context";
import { clientIp } from "./request";
import { PASSWORD_CHANGE_COOKIE, SESSION_MAX_AGE_SECONDS, sessionCookieName, sessionCookieOptions } from "./session-config";
import { noteUserActivity } from "./user-activity";

export interface CurrentUser {
  id: string;
  email: string;
  name: string;
  role: "ADMIN" | "MEMBER";
  theme: "SYSTEM" | "LIGHT" | "DARK";
  accent: "BLUE" | "FOREST" | "SIENNA" | "MUSTARD" | "MONO" | "EVA";
  locale: "ES" | "EN";
  /** Preferencia: borrar los borradores locales al cerrar sesión (lo hace el cliente antes de enviar el cierre). */
  clearDraftsOnLogout: boolean;
  /** Orden de sus proyectos en el selector y las listas (Mi perfil → Preferencias). */
  projectOrder: "RECENT" | "ALPHABETICAL";
}

// Solo SESSION_SECRET: rotarla cierra todas las sesiones y nada más (los tokens y el cifrado usan sus propias claves).
function sessionIdFromToken(token: string): string {
  return createHmac("sha256", sessionSecret()).update(token).digest("hex");
}

/** Como mucho cada 5 minutos se anota la última actividad de la sesión (una escritura barata). */
const LAST_SEEN_EVERY_MS = 5 * 60_000;
const UA_MAX = 255;

/** Hash de la sesión de esta petición (para marcarla como «esta sesión»), sin consultar la BD. */
export async function currentSessionId(): Promise<string | null> {
  const token = (await cookies()).get(sessionCookieName())?.value;
  return token && token.length <= 100 ? sessionIdFromToken(token) : null;
}

/**
 * Abre sesión. `mustChangePassword` deja la marca para que proxy.ts limite la navegación hasta que
 * la persona elija una contraseña nueva.
 *
 * `proof`: lo que se ha comprobado para llegar aquí (la contraseña con ese hash, el segundo paso de ese desafío, que se
 * gasta). Se vuelve a mirar con la fila de la persona bloqueada: si entretanto la contraseña es otra o el desafío ya no
 * está, no se abre la sesión y devuelve `false`.
 */
export async function createSession(userId: string, opts: { mustChangePassword?: boolean; proof?: { passwordHash: string } | { challengeId: string } } = {}): Promise<boolean> {
  const store = await cookies();
  // Si el navegador ya traía una sesión (otra cuenta, o la misma), se cierra: un token viejo no sobrevive al inicio de sesión.
  const previous = store.get(sessionCookieName())?.value;
  if (previous && previous.length <= 100) await db.session.deleteMany({ where: { id: sessionIdFromToken(previous) } });
  const token = randomBytes(32).toString("base64url");
  const h = await headers();
  const proof = opts.proof;
  const opened = await db.$transaction(async (tx) => {
    if (!(await lockUserIf(tx, userId, proof && "passwordHash" in proof ? proof.passwordHash : undefined))) return false;
    if (proof && "challengeId" in proof && (await tx.loginChallenge.deleteMany({ where: { id: proof.challengeId } })).count === 0) return false;
    await tx.session.create({
      data: {
        id: sessionIdFromToken(token),
        userId,
        expiresAt: new Date(Date.now() + SESSION_MAX_AGE_SECONDS * 1000),
        userAgent: h.get("user-agent")?.slice(0, UA_MAX) ?? null,
        ip: clientIp(h).slice(0, 64),
      },
    });
    return true;
  });
  if (!opened) return false;
  // Limpieza oportunista de sesiones caducadas (barato con pocos usuarios).
  await db.session.deleteMany({ where: { expiresAt: { lt: new Date() } } });
  store.set(sessionCookieName(), token, sessionCookieOptions());
  if (opts.mustChangePassword) store.set(PASSWORD_CHANGE_COOKIE, "1", sessionCookieOptions());
  else store.delete(PASSWORD_CHANGE_COOKIE);
  return true;
}

/**
 * Cierra la sesión de este navegador en la base, sin tocar la cookie (que ya no vale). Dentro de una acción de una página
 * que sigue a la vista: con un cambio de cookies, Next vuelve a pintar la página en la misma respuesta.
 */
export async function endCurrentSession(): Promise<void> {
  const id = await currentSessionId();
  if (!id) return;
  const gone = await db.session.findUnique({ where: { id }, select: { userId: true } });
  await db.session.deleteMany({ where: { id } });
  // Sus canales se cortan y deja de salir en «Quién está» (no 5 minutos más).
  revokeSession(id, gone ?? undefined);
}

export async function destroySession(): Promise<void> {
  await endCurrentSession();
  const store = await cookies();
  // Borrado con los mismos atributos (Secure incluido): un __Host- sin Secure lo rechazaría el navegador.
  store.set(sessionCookieName(), "", { ...sessionCookieOptions(), maxAge: 0 });
  store.set(PASSWORD_CHANGE_COOKIE, "", { ...sessionCookieOptions(), maxAge: 0 });
}

interface SessionUser extends CurrentUser {
  mustChangePassword: boolean;
}

interface SessionRow extends SessionUser {
  expiresAt: Date;
  lastSeenAt: Date;
  active: boolean;
}

/**
 * La sesión y su usuario en una sola consulta (cada petición pasa por aquí). Con `findUnique` + `select` anidado,
 * Prisma 7 hace dos (Session y luego User); el JOIN por la clave primaria cuesta lo mismo que la primera sola.
 */
async function readSession(id: string): Promise<{ expiresAt: Date; lastSeenAt: Date; user: SessionUser & { active: boolean } } | null> {
  const rows = await db.$queryRaw<SessionRow[]>`
    SELECT s."expiresAt", s."lastSeenAt", u.id, u.email, u.name, u.role::text AS role, u.theme::text AS theme,
           u.accent::text AS accent, u.locale::text AS locale, u."clearDraftsOnLogout",
           u."projectOrder"::text AS "projectOrder", u.active, u."mustChangePassword"
    FROM "Session" s JOIN "User" u ON u.id = s."userId"
    WHERE s.id = ${id}
    LIMIT 1`;
  const row = rows[0];
  if (!row) return null;
  const { expiresAt, lastSeenAt, ...user } = row;
  return { expiresAt, lastSeenAt, user };
}

/** Consulta la sesión del token (y anota su actividad). Sin memoria: la pone loadSessionUser. */
async function querySessionUser(token: string): Promise<SessionUser | null> {
  const id = sessionIdFromToken(token);
  const session = await readSession(id);
  if (!session || !session.user.active) return null;
  const now = Date.now();
  if (session.expiresAt.getTime() < now) return null;
  // Expiración deslizante de SESSION_MAX_AGE (14 días) desde el último uso: al anotar la última actividad (como mucho
  // cada 5 minutos) también se aplaza la caducidad, igual que la cookie, que se renueva al navegar. La segunda condición
  // solo es una red: una sesión a la que le quede menos de media vida se renueva aunque se haya anotado hace poco.
  const touch = now - session.lastSeenAt.getTime() > LAST_SEEN_EVERY_MS;
  const renew = session.expiresAt.getTime() - now < (SESSION_MAX_AGE_SECONDS * 1000) / 2;
  if (touch || renew) {
    await db.session.update({
      where: { id },
      data: { lastSeenAt: new Date(now), expiresAt: new Date(now + SESSION_MAX_AGE_SECONDS * 1000) },
    }).catch(() => {});
  }
  const { active: _active, ...user } = session.user;
  noteUserActivity(user.id); // en memoria: para saber cuántas personas usan la app (reparto de huecos de subida)
  return user;
}

/**
 * Sesión ya consultada en cada petición. La clave es el objeto que devuelve `await cookies()`, que Next crea para cada
 * petición y mantiene durante toda ella (en acciones y rutas API, el de cookies modificables; al renderizar, el de
 * solo lectura): así nada se comparte entre peticiones ni entre personas, y el WeakMap lo suelta al acabar.
 * React.cache no sirve aquí: fuera del render (acciones, rutas API) no memoriza nada.
 */
const sessionByRequest = new WeakMap<object, { token: string; user: Promise<SessionUser | null> }>();

/**
 * Usuario de la sesión de la petición, pendiente o no de cambiar la contraseña: una sola consulta por petición. Si el
 * token cambia a mitad (createSession, destroySession) se vuelve a consultar; si la consulta falla, no se recuerda.
 */
async function loadSessionUser(): Promise<SessionUser | null> {
  const store = await cookies();
  const token = store.get(sessionCookieName())?.value;
  if (!token || token.length > 100) return null;
  const known = sessionByRequest.get(store);
  if (known?.token === token) return known.user;
  const user = querySessionUser(token);
  sessionByRequest.set(store, { token, user });
  user.catch(() => {
    if (sessionByRequest.get(store)?.user === user) sessionByRequest.delete(store);
  });
  return user;
}

/**
 * Usuario de la petición actual. Con la contraseña pendiente de cambiar devuelve null: así páginas,
 * acciones y rutas API quedan bloqueadas por defecto hasta que la elija (ver getPendingUser).
 */
export async function getCurrentUser(): Promise<CurrentUser | null> {
  const user = await loadSessionUser();
  if (!user || user.mustChangePassword) return null;
  const { mustChangePassword: _m, ...rest } = user;
  return rest;
}

/** Usuario con sesión abierta que debe elegir una contraseña nueva antes de seguir; null en cualquier otro caso. */
export async function getPendingUser(): Promise<CurrentUser | null> {
  const user = await loadSessionUser();
  if (!user?.mustChangePassword) return null;
  const { mustChangePassword: _m, ...rest } = user;
  return rest;
}

/**
 * Para Server Components: redirige a /login si no hay sesión. Con la cookie de una sesión ya cerrada el proxy deja pasar, así
 * que la página que se iba a ver se recuerda aquí (de su cabecera, no del Referer, que puede ser otra).
 */
export async function requireUserPage(): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) redirect((await getPendingUser()) ? "/change-password" : loginUrl((await headers()).get("x-pz-path") ?? ""));
  await logPageView(user);
  return user;
}

/** Registra la visita de página una sola vez por petición (layout y página llaman a requireUserPage). */
// Una por persona y página cada 15 minutos (pageViewDue, con tope de memoria).
const recentViews = (globalThis as unknown as { __pzViews?: Map<string, number> }).__pzViews ??= new Map();

const logPageView = cache(async (user: CurrentUser): Promise<void> => {
  try {
    const { ip, path } = await requestContext();
    if (!path) return;
    if (!pageViewDue(recentViews, user.id, path, Date.now())) return;
    const projectId = /^\/p\/([a-z0-9]+)/i.exec(path)?.[1] ?? null;
    logEvent({ category: "page", action: "page.view", label: { k: "Visita a {path}", p: { path } }, userId: user.id, userName: user.name, projectId, path, ip });
  } catch {
    // El registro nunca debe romper la página.
  }
});

export async function requireAdminPage(): Promise<CurrentUser> {
  const user = await requireUserPage();
  if (user.role !== "ADMIN") redirect("/");
  return user;
}

/** Para acciones y rutas API: lanza error si no hay sesión. */
export async function requireUser(): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) {
    if (await getPendingUser()) throw new AppError("Debes elegir una contraseña nueva antes de continuar.", 403);
    throw new AppError("Sesión caducada. Vuelve a iniciar sesión.", 401);
  }
  return user;
}

/** Para la pantalla y la acción de «elige una contraseña nueva»: solo sirve con el cambio pendiente. */
export async function requirePendingUser(): Promise<CurrentUser> {
  const user = await getPendingUser();
  if (!user) throw new AppError("Sesión caducada. Vuelve a iniciar sesión.", 401);
  return user;
}

export async function requireAdmin(): Promise<CurrentUser> {
  const user = await requireUser();
  if (user.role !== "ADMIN") throw forbidden();
  return user;
}

