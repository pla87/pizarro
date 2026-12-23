import "server-only";
import { createHash } from "node:crypto";
import { visibleProjectsWhere, workingProjectsWhere } from "./access";
import { FEED_CACHE_NAME, FEED_FUTURE_DAYS, FEED_MAX_DELIVERABLES, FEED_MAX_REPEATS, FEED_MAX_TASKS, FEED_PAST_DAYS, FEED_REFRESH_MINUTES, feedTokenHashes, isFeedTokenShape, sequenceOf, snippet } from "./calendar-feed-core";
import { equalConstantTime } from "./constant-time";
import { appTimeZone } from "./board";
import { addDaysIso, dateToIso, isoToDate, todayIso } from "./dates";
import { db } from "./db";
import { startOfDayInZone } from "./log-range";
import { DESCRIPTION_READ, descriptionHeads } from "./description-heads";
import { buildIcs, descriptionToPlain, type IcsEvent } from "./ics";
import { appUrl } from "./mail";
import { boundedMemo } from "./memo";
import { mentionsToPlain } from "./mentions";
import { repeatIcsEvents } from "./recurrence-series";
import { recurrenceLabel } from "../components/board/recurrence-ui";
import { makeT, toLocale } from "../i18n/core";
import type { CurrentUser } from "./session";
import type { CalendarFeedScope, Prisma } from "@/generated/prisma/client";

// Calendario vivo de una persona: sus tareas con fecha límite y los entregables con fecha de los proyectos que puede ver.

interface FeedOwner {
  id: string;
  name: string;
  role: "ADMIN" | "MEMBER";
  locale: string;
}

/**
 * Persona y ajustes de un token, o null si no vale (forma incorrecta, desconocido, regenerado, desactivado, usuario inactivo
 * o borrado). Una sola consulta por token con forma válida y el mismo resultado para todos los fallos.
 */
export async function resolveFeedToken(token: string): Promise<{ feedId: string; tokenHash: string; scope: CalendarFeedScope; user: FeedOwner } | null> {
  if (!isFeedTokenShape(token)) return null;
  const candidates = feedTokenHashes(token);
  const feed = await db.calendarFeed.findFirst({
    where: { tokenHash: { in: candidates } },
    select: { id: true, scope: true, tokenHash: true, user: { select: { id: true, name: true, role: true, locale: true, active: true } } },
  });
  if (!feed || !candidates.some((c) => equalConstantTime(c, feed.tokenHash)) || !feed.user.active) return null;
  // Coincidió con la clave anterior (TOKEN_SECRET_PREVIOUS, durante una rotación): se guarda ya con la actual, así el enlace
  // sigue funcionando cuando se retire la anterior. Es una escritura rara (una vez por enlace y rotación).
  const current = candidates[0]!;
  if (!equalConstantTime(current, feed.tokenHash)) {
    await db.calendarFeed.updateMany({ where: { id: feed.id, tokenHash: feed.tokenHash }, data: { tokenHash: current } }).catch(() => {});
  }
  return { feedId: feed.id, tokenHash: current, scope: feed.scope, user: feed.user };
}

/**
 * Calendario sin eventos para un enlace con forma válida que no vale (desconocido, regenerado, desactivado, de un usuario
 * inactivo o borrado). Con un 404, Google, Apple y Outlook conservan los eventos que ya habían descargado (con el nombre
 * de los proyectos y las tareas); con un calendario vacío los borran. Siempre el mismo, con un nombre genérico y sin datos
 * de nadie: no dice si el enlace existió. Sin DTSTAMP (no hay eventos), así que no cambia entre peticiones.
 */
export const EMPTY_FEED_ICS = buildIcs({ name: "Pizarro", events: [], prodId: "-//Pizarro//Suscripcion//ES", refreshMinutes: FEED_REFRESH_MINUTES });
export const EMPTY_FEED_ETAG = `"${createHash("sha256").update(EMPTY_FEED_ICS).digest("base64url").slice(0, 27)}"`;

/**
 * Cuánto se guarda el .ics ya hecho de cada enlace, cuántos enlaces como mucho y cuántos bytes en total (se olvidan los
 * usados hace más tiempo). Un calendario con los topes de tareas, entregables y repeticiones ronda los 2-3 MB: sin el
 * tope de bytes, 200 enlaces grandes retenían cientos de MB.
 */
export const FEED_CACHE_MS = 60_000;
export const FEED_CACHE_MAX = 200;
export const FEED_CACHE_MAX_BYTES = 64 * 1024 * 1024;

/**
 * Segundos que el cliente puede reutilizar un .ics hecho en `builtAt` (Cache-Control: max-age): lo que le queda en la
 * memoria del servidor. Así, entre las dos, un cambio de tareas o permisos se ve como mucho FEED_CACHE_MS después.
 */
export function feedMaxAgeSec(builtAt: number, now: number = Date.now()): number {
  const left = FEED_CACHE_MS - Math.max(0, now - builtAt);
  return Math.max(0, Math.min(FEED_CACHE_MS / 1000, Math.floor(left / 1000)));
}

const utf8 = new TextEncoder();
const feedCache = boundedMemo(FEED_CACHE_NAME, FEED_CACHE_MS, FEED_CACHE_MAX, {
  maxBytes: FEED_CACHE_MAX_BYTES,
  sizeOf: (v) => (v as FeedResult).ics.byteLength,
});

/** Solo para las pruebas: vaciar la memoria del calendario y ver cuántos enlaces y bytes guarda. */
export const feedCacheForTests = { clear: () => feedCache.clear(), size: () => feedCache.size, bytes: () => feedCache.bytes };

/**
 * El .ics se guarda en bytes UTF-8 (TextEncoder: su propio ArrayBuffer, del tamaño justo): como texto de JS, uno con algún
 * carácter fuera de Latin-1 (–, €, emojis) ocupa el doble.
 */
type FeedResult = Omit<Awaited<ReturnType<typeof buildFeedIcs>>, "ics"> & { ics: Uint8Array<ArrayBuffer>; etag: string; builtAt: number };

/**
 * El .ics de un enlace ya validado (resolveFeedToken, que se comprueba en cada petición: un enlace regenerado,
 * desactivado o de un usuario inactivo da el calendario vacío aunque el suyo siga aquí guardado), con su ETag. Se guarda
 * FEED_CACHE_MS por enlace, alcance, idioma y rol, y las consultas simultáneas del mismo enlace comparten la misma
 * generación. Un cambio de permisos o de tareas se ve, como mucho, al cabo de FEED_CACHE_MS.
 */
export function cachedFeedIcs(feed: { tokenHash: string; scope: CalendarFeedScope; user: FeedOwner }, now: number = Date.now()): Promise<FeedResult> {
  const key = `${feed.tokenHash}|${feed.scope}|${toLocale(feed.user.locale)}|${feed.user.role}`;
  return feedCache.get(key, async () => {
    const built = await buildFeedIcs(feed.user, feed.scope);
    const ics = utf8.encode(built.ics);
    // Cada evento lleva como DTSTAMP su último cambio, así que un calendario igual da el mismo ETag (y 304).
    return { ...built, ics, builtAt: now, etag: `"${createHash("sha256").update(ics).digest("base64url").slice(0, 27)}"` };
  }, now);
}

/**
 * Qué incluye por defecto la suscripción de quien aún no tiene una: «Solo las mías» solo si al menos la mitad de las
 * tareas pendientes de sus proyectos (los del calendario) tienen responsable; si no (uso familiar o personal, donde las
 * tareas no suelen asignarse, o sin tareas), «Todas»: con «Solo las mías» el calendario saldría vacío.
 */
export async function defaultFeedScope(user: CurrentUser): Promise<CalendarFeedScope> {
  const pending: Prisma.TaskWhereInput = { project: workingProjectsWhere(user), archivedAt: null, column: { isDone: false } };
  const [total, assigned] = await Promise.all([db.task.count({ where: pending }), db.task.count({ where: { ...pending, assigneeId: { not: null } } })]);
  return total > 0 && assigned * 2 >= total ? "MINE" : "ALL";
}

/**
 * .ics con las tareas no archivadas ni terminadas con fecha límite y los entregables con fecha. Las tareas que se repiten
 * llevan además sus apariciones futuras previstas como una serie (RRULE). Los permisos se evalúan aquí, cada vez que se hace (la ruta lo guarda un minuto: cachedFeedIcs).
 */
async function buildFeedIcs(user: FeedOwner, scope: CalendarFeedScope, now: Date = new Date()): Promise<{ ics: string; tasks: number; deliverables: number; repeats: number }> {
  const locale = toLocale(user.locale);
  const t = makeT(locale);
  const base = appUrl();
  const today = todayIso(appTimeZone(), now);
  const window = { gte: isoToDate(addDaysIso(today, -FEED_PAST_DAYS)), lte: isoToDate(addDaysIso(today, FEED_FUTURE_DAYS)) };
  const mine = scope === "MINE";
  // «Todas las de mis proyectos»: los mismos proyectos que la página del calendario (un administrador, solo los de equipo que ha
  // elegido en su perfil y sus privados). «Solo las mías»: cualquier proyecto que pueda ver, pues la tarea ya es suya.
  const project: Prisma.ProjectWhereInput = mine ? visibleProjectsWhere(user as CurrentUser) : workingProjectsWhere(user as CurrentUser);

  const [tasks, deliverables, repeating] = await Promise.all([
    db.task.findMany({
      // Sin las terminadas (en columnas que cuentan como hechas), como «Ocultar terminadas» en el Calendario.
      where: { project, archivedAt: null, column: { isDone: false }, dueDate: window, ...(mine ? { assigneeId: user.id } : {}) },
      orderBy: [{ dueDate: "asc" }, { id: "asc" }],
      take: FEED_MAX_TASKS,
      select: { id: true, title: true, dueDate: true, startDate: true, updatedAt: true, project: { select: { id: true, name: true, taskFields: true, updatedAt: true } }, column: { select: { name: true } } },
    }),
    db.deliverable.findMany({
      // Con «solo las mías», los entregables en los que tengo alguna tarea.
      where: { project, dueDate: window, ...(mine ? { tasks: { some: { assigneeId: user.id, archivedAt: null } } } : {}) },
      orderBy: [{ dueDate: "asc" }, { id: "asc" }],
      take: FEED_MAX_DELIVERABLES,
      select: { id: true, name: true, dueDate: true, updatedAt: true, project: { select: { id: true, name: true, updatedAt: true } } },
    }),
    db.task.findMany({
      // Tareas que se repiten y aún no han dado su siguiente aparición: la serie sale de ellas (la tarea en sí va arriba si
      // su fecha cae en la ventana; una vencida hace tiempo también da serie). Sin fecha límite no hay previsión.
      where: { project, archivedAt: null, column: { isDone: false }, recurrence: { not: "NONE" }, recurrenceNext: { is: null }, dueDate: { not: null, lte: window.lte }, ...(mine ? { assigneeId: user.id } : {}) },
      orderBy: [{ dueDate: "asc" }, { id: "asc" }],
      take: FEED_MAX_REPEATS,
      select: { id: true, title: true, dueDate: true, recurrence: true, recurrenceDay: true, updatedAt: true, project: { select: { id: true, name: true, updatedAt: true } }, column: { select: { name: true } } },
    }),
  ]);
  // Las descripciones van aparte y solo su comienzo (lo único que se usa).
  const heads = await descriptionHeads([...new Set([...tasks, ...repeating].map((x) => x.id))], deliverables.map((d) => d.id));
  const toPlain = (md: string | undefined) => (md ? snippet(descriptionToPlain(md, DESCRIPTION_READ), 300) : "");
  // La descripción en texto plano se calcula una vez por tarea (la tarea y su serie la comparten).
  const plainOf = new Map<string, string>();
  const plainFor = (id: string) => {
    let s = plainOf.get(id);
    if (s === undefined) plainOf.set(id, (s = toPlain(heads.tasks.get(id))));
    return s;
  };

  const events: IcsEvent[] = [];
  for (const x of tasks) {
    const due = dateToIso(x.dueDate);
    if (!due) continue;
    // Con el campo «Fecha de inicio» activo y una fecha de inicio anterior, el evento abarca de inicio a límite.
    const start = x.project.taskFields.includes("startDate") ? dateToIso(x.startDate) : null;
    const isRange = !!start && start < due;
    const modifiedAt = x.updatedAt > x.project.updatedAt ? x.updatedAt : x.project.updatedAt;
    const plain = plainFor(x.id);
    events.push({
      // Mismo UID que el .ics de la columna Agenda: un solo evento por tarea aunque se importen los dos.
      uid: `${x.id}@pizarro`,
      date: isRange ? start : due,
      endDate: isRange ? due : undefined,
      summary: `[${x.project.name}] ${mentionsToPlain(x.title)}`,
      description: [t("Proyecto: {name}", { name: x.project.name }), t("Columna: {name}", { name: x.column.name }), plain].filter(Boolean).join("\n"),
      url: `${base}/p/${x.project.id}?task=${x.id}`,
      modifiedAt,
      sequence: sequenceOf(modifiedAt),
      category: t("Tarea"),
    });
  }
  const until = addDaysIso(today, FEED_FUTURE_DAYS);
  // Inicio de hoy: una serie de una tarea vencida empieza en la primera aparición desde hoy y se mueve cada día; sin subir
  // DTSTAMP y SEQUENCE, algunos calendarios (Outlook, Apple) no reemplazan el evento y lo siguen enseñando en la fecha vieja.
  const todayStart = startOfDayInZone(today, appTimeZone());
  for (const x of repeating) {
    const changedAt = x.updatedAt > x.project.updatedAt ? x.updatedAt : x.project.updatedAt;
    const due = dateToIso(x.dueDate);
    const modifiedAt = due && due < today && todayStart > changedAt ? todayStart : changedAt;
    const rule = recurrenceLabel(x, t, locale) ?? "";
    events.push(
      ...repeatIcsEvents({ id: x.id, recurrence: x.recurrence, recurrenceDay: x.recurrenceDay, due }, {
        summary: `[${x.project.name}] ${mentionsToPlain(x.title)}`,
        description: [t("Repetición prevista ({rule}): se crea al terminar la anterior.", { rule }), t("Proyecto: {name}", { name: x.project.name }), t("Columna: {name}", { name: x.column.name }), plainFor(x.id)].filter(Boolean).join("\n"),
        url: `${base}/p/${x.project.id}?task=${x.id}`,
        modifiedAt,
        sequence: sequenceOf(modifiedAt),
        category: t("Tarea"),
      }, today, until),
    );
  }
  for (const d of deliverables) {
    const due = dateToIso(d.dueDate);
    if (!due) continue;
    const modifiedAt = d.updatedAt > d.project.updatedAt ? d.updatedAt : d.project.updatedAt;
    events.push({
      uid: `deliverable-${d.id}@pizarro`,
      date: due,
      summary: `[${d.project.name}] ${t("Entregable: {name}", { name: d.name })}`,
      description: [t("Proyecto: {name}", { name: d.project.name }), toPlain(heads.deliverables.get(d.id))].filter(Boolean).join("\n"),
      url: `${base}/p/${d.project.id}`,
      modifiedAt,
      sequence: sequenceOf(modifiedAt),
      category: t("Entregable"),
    });
  }
  events.sort((a, b) => a.date.localeCompare(b.date) || a.uid.localeCompare(b.uid));
  const name = mine ? t("Pizarro: mis tareas") : t("Pizarro: tareas de mis proyectos");
  return { ics: buildIcs({ name, events, now, prodId: "-//Pizarro//Suscripcion//ES", refreshMinutes: FEED_REFRESH_MINUTES }), tasks: tasks.length, deliverables: deliverables.length, repeats: repeating.length };
}
