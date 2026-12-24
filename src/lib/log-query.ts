import "server-only";
import { Prisma } from "@/generated/prisma/client";
import type { Locale } from "@/i18n/shared";
import { db } from "./db";
import { logRetentionDays } from "./log";
import { cleanText, clipText } from "./log-clean";
import { likeLiteral } from "./same-text";
import { accentPattern } from "./search-accents";

// Filtros compartidos por la página de logs y la descarga CSV (Administración → Logs).

export const LOG_RANGES = [
  { value: "1h", label: "Última hora", hours: 1 },
  { value: "24h", label: "Últimas 24 h", hours: 24 },
  { value: "7d", label: "7 días", hours: 24 * 7 },
] as const;

/**
 * Periodo «Personalizado…»: de un día a otro (`desde`/`hasta`, AAAA-MM-DD, días enteros en la zona de la app). La
 * página y la descarga lo convierten en `period` con parseExportRange (log-range.ts).
 */
export const CUSTOM_RANGE = "custom";

interface LogSearchForms {
  text: string[];
  error: string[];
}

interface LogFilters {
  /** Uno de LOG_RANGES o CUSTOM_RANGE. */
  range: string;
  /** Con CUSTOM_RANGE: los días elegidos (AAAA-MM-DD, o "" si no vienen o no tienen esa forma). */
  from?: string;
  to?: string;
  level: string;
  category: string;
  userId: string;
  q: string;
  /** Incluir las consultas (páginas vistas, aperturas, descargas); por defecto solo se ven los cambios. */
  reads: boolean;
  /** Intervalo explícito que sustituye al periodo fijo (periodo personalizado, o las fechas de la descarga CSV). */
  period?: { gte: Date; lt: Date };
  /** Cómo está escrito `q` en los registros del periodo, con sus tildes (logSearchForms): «zoe» también busca «Zoë». */
  forms?: LogSearchForms;
  /** Idioma de quien mira: en inglés, el texto se busca en el mensaje en inglés (o en el español si la fila no lo tiene). */
  locale?: Locale;
}

/** Acciones que solo consultan datos: se ocultan salvo que se pidan las consultas. */
export const READ_ACTIONS = [
  "tasks.getTaskDetail",
  "tasks.getOlderComments",
  "tasks.getRecentComments",
  "tasks.getSubtasks",
  "tasks.getArchivedTasks",
  "tasks.getTaskHistory",
  "tasks.getTaskJson",
  "tasks.exportTasksJson",
  "tasks.getProjectFormData",
  "columnViews.getColumnChecklist",
  "columnViews.getPendingSubtasks",
  "releases.getReleaseTaskDetails",
  "releases.countReleasesOn",
  "releases.getReleaseContent",
  "changelog.getOlderVersions",
  "aiPlan.getAiPlanSetup",
  "aiPlan.getAiPlanTaskDetails",
  // Acción retirada (el diálogo usa projects.listProjectStarts): sus filas antiguas siguen en los logs hasta caducar.
  "templates.listTemplates",
  "projects.listProjectStarts",
  "report.pdf",
  "release.zipDownload",
  "aiPlan.zipDownload",
  "storage.previewCleanup",
  "storage.largestAttachments",
  "admin.techInfo",
  "templateApply.listApplicableTemplates",
  "templateApply.previewTemplateChange",
  "calendarFeed.suggestedScope",
  "documents.getNote",
  "documents.searchNotes",
  // Solo lee el proyecto para rellenar el formulario de «Nueva plantilla»; el alta deja su propia línea.
  "templates.templateFromProject",
];

type Params = Record<string, string | string[] | undefined>;

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

const dayParam = (v: string) => (/^\d{4}-\d{2}-\d{2}$/.test(v) ? v : "");

export function parseLogFilters(p: Params): LogFilters {
  const range = first(p.range) === CUSTOM_RANGE || LOG_RANGES.some((r) => r.value === first(p.range)) ? first(p.range) : "24h";
  const level = ["info", "warn", "error"].includes(first(p.level)) ? first(p.level) : "";
  const custom = range === CUSTOM_RANGE;
  return {
    range,
    from: custom ? dayParam(first(p.desde)) : "",
    to: custom ? dayParam(first(p.hasta)) : "",
    level,
    // Sin NUL (PostgreSQL no lo admite en un texto: /admin/logs?category=%00 daba el error 22021 y la página de error)
    // ni medio emoji al recortar.
    category: clipText(first(p.category), 40),
    userId: clipText(first(p.user), 40),
    q: clipText(cleanText(first(p.q)).trim(), 100),
    reads: first(p.consultas) === "1",
  };
}

/** Ids de los proyectos privados de los que el visor es miembro (los únicos cuyos registros puede ver completos). */
export async function memberPrivateProjectIds(viewerId: string): Promise<string[]> {
  const rows = await db.projectMember.findMany({ where: { userId: viewerId, project: { isPrivate: true } }, select: { projectId: true } });
  return rows.map((r) => r.projectId);
}

/** Registros de un proyecto privado del que el visor no es miembro: solo puede ver su hora y su usuario. */
export function isMaskedLog(row: { privateProjectId: string | null }, memberProjectIds: readonly string[]): boolean {
  return !!row.privateProjectId && !memberProjectIds.includes(row.privateProjectId);
}

/** Intervalo que pide el filtro. */
function logPeriod(f: LogFilters): { gte: Date; lt?: Date } {
  if (f.period) return { gte: f.period.gte, lt: f.period.lt };
  // Un periodo personalizado sin `period` (fechas que no valen) se queda en las últimas 24 h, como sin filtro.
  const hours = LOG_RANGES.find((r) => r.value === f.range)?.hours ?? 24;
  return { gte: new Date(Date.now() - Math.min(hours * 3_600_000, logRetentionDays() * 86_400_000)) };
}

/** Maneras distintas de escribir lo buscado que se miran como mucho (con más, las menos frecuentes no saldrían). */
const MAX_SEARCH_FORMS = 40;

/**
 * Cómo está escrito lo buscado en los registros del periodo («zoe» → «Zoë», «importacion» → «Importación»), para que
 * logWhere las busque también: Prisma no sabe comparar sin tildes. La expresión regular usa el mismo índice trigram que la
 * búsqueda ("AppLog_search_idx"). Sin nada que buscar, o si solo está escrito tal cual, no añade nada.
 */
export async function logSearchForms(f: LogFilters): Promise<LogSearchForms | undefined> {
  const pattern = f.q && accentPattern(f.q);
  if (!pattern) return undefined;
  const { gte, lt } = logPeriod(f);
  const range = Prisma.sql`"createdAt" >= ${gte} ${lt ? Prisma.sql`AND "createdAt" < ${lt}` : Prisma.empty}`;
  // Se busca en el mismo sitio que logWhere: en inglés, el mensaje en español solo si la fila no tiene el suyo.
  const text = f.locale === "en" ? Prisma.sql`coalesce("messageEn", "message")` : Prisma.sql`"message"`;
  const hit = f.locale === "en" ? Prisma.sql`("messageEn" ~* ${pattern} OR ("messageEn" IS NULL AND "message" ~* ${pattern}))` : Prisma.sql`"message" ~* ${pattern}`;
  const anyCase = `(?i)${pattern}`;
  const [texts, errors] = await Promise.all([
    db.$queryRaw<{ form: string | null }[]>`SELECT DISTINCT lower(substring(${text} FROM ${anyCase})) AS "form" FROM "AppLog" WHERE ${range} AND ${hit} LIMIT ${MAX_SEARCH_FORMS}`,
    db.$queryRaw<{ form: string | null }[]>`SELECT DISTINCT substring("details"->>'error' FROM ${anyCase}) AS "form" FROM "AppLog" WHERE ${range} AND "category" = 'client' AND "details"->>'error' ~* ${pattern} LIMIT ${MAX_SEARCH_FORMS}`,
  ]);
  const forms = (rows: { form: string | null }[]) => rows.map((r) => r.form ?? "").filter(Boolean);
  return { text: forms(texts), error: forms(errors) };
}

/**
 * Condición de Prisma para el filtro (`memberProjectIds`: privados de los que el visor es miembro); `withLevel` false sirve para contar por nivel. Los filtros
 * por nivel, categoría y texto solo miran registros no ocultos (para no revelar su contenido).
 */
export function logWhere(f: LogFilters, memberProjectIds: readonly string[], withLevel = true): Prisma.AppLogWhereInput {
  const and: Prisma.AppLogWhereInput[] = [{ createdAt: logPeriod(f) }];
  const visible: Prisma.AppLogWhereInput = { OR: [{ privateProjectId: null }, { privateProjectId: { in: [...memberProjectIds] } }] };
  if ((withLevel && f.level) || f.category || f.q || !withLevel) and.push(visible);
  if (withLevel && f.level) and.push({ level: f.level });
  if (f.category) and.push({ category: f.category });
  // Solo cambios: fuera las consultas que fueron bien (los avisos y errores se ven siempre).
  if (!f.reads) and.push({ NOT: { AND: [{ level: "info" }, { OR: [{ category: "page" }, { action: { in: READ_ACTIONS } }] }] } });
  if (f.userId) and.push({ userId: f.userId });
  if (f.q) {
    // Prisma pasa el texto tal cual a ILIKE: sin escapar, «%» o «_» casaban con cualquier cosa (y «50%» con «500»).
    const contains = (text: string) => {
      const q = likeLiteral(text);
      return { contains: q, mode: "insensitive" as const };
    };
    const typed = contains(f.q);
    const texts = [typed, ...(f.forms?.text ?? []).filter((x) => x !== f.q.toLowerCase()).map(contains)];
    and.push({
      OR: [
        { action: typed },
        ...texts.flatMap((x): Prisma.AppLogWhereInput[] => (f.locale === "en" ? [{ messageEn: x }, { messageEn: null, message: x }] : [{ message: x }])),
        { path: typed },
        // Errores del navegador: su texto técnico va en los detalles, no en el mensaje (api/client-errors). Aquí Prisma no
        // admite «insensitive»: distingue mayúsculas, salvo por las maneras de escribirlo que trae `forms`.
        ...[f.q, ...(f.forms?.error ?? []).filter((x) => x !== f.q)].map((x) => ({ category: "client", details: { path: ["error"], string_contains: likeLiteral(x) } })),
      ],
    });
  }
  return { AND: and };
}

/**
 * Registros posteriores en el orden de la lista (fecha y id descendentes) a `row`: paginación por clave. El cursor de
 * Prisma (`cursor` + `skip`) generaba un OR que PostgreSQL no puede usar como límite del índice, así que cada página
 * recorría todas las anteriores (el CSV de 200 000 filas, cuadrático). Con `createdAt <= t` el índice empieza en el cursor.
 */
export function logsAfter(row: { createdAt: Date; id: string }): Prisma.AppLogWhereInput {
  return { AND: [{ createdAt: { lte: row.createdAt } }, { OR: [{ createdAt: { lt: row.createdAt } }, { id: { lt: row.id } }] }] };
}

/** Parámetros de búsqueda del filtro actual (sin cursor), para enlaces. */
export function logQuery(f: LogFilters, extra: Record<string, string> = {}): string {
  const sp = new URLSearchParams();
  if (f.range !== "24h") sp.set("range", f.range);
  if (f.range === CUSTOM_RANGE) {
    if (f.from) sp.set("desde", f.from);
    if (f.to) sp.set("hasta", f.to);
  }
  if (f.level) sp.set("level", f.level);
  if (f.category) sp.set("category", f.category);
  if (f.userId) sp.set("user", f.userId);
  if (f.q) sp.set("q", f.q);
  if (f.reads) sp.set("consultas", "1");
  for (const [k, v] of Object.entries(extra)) sp.set(k, v);
  const s = sp.toString();
  return s ? `?${s}` : "";
}
