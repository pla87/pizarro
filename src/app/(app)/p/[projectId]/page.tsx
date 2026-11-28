import { NoProjectAccess } from "@/components/project/NoProjectAccess";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { after } from "next/server";
import { cache } from "react";
import { visibleProjectsWhere } from "@/lib/access";
import { appTimeZone, listKinds, loadBoardTasks, projectPeople, projectReleaseTemplates, projectUsers, userTemplates } from "@/lib/board";
import { PEOPLE_TEMPLATE } from "@/lib/column-assign-core";
import { dateToIso, todayIso } from "@/lib/dates";
import { googleEnabled } from "@/lib/google";
import { liveRefreshJitterMs } from "@/lib/live-refresh";
import { liveCursor } from "@/lib/realtime";
import { revokerNames } from "@/lib/share-out";
import { boardShareOf, SHARE_BOARD_SELECT } from "@/lib/share-out-board";
import { db } from "@/lib/db";
import { releaseUse } from "@/lib/release-nav";
import { noteProjectVisit } from "@/lib/project-visit";
import { COLUMN_ORDER } from "@/lib/task-positions";
import { getCurrentUser, requireUserPage } from "@/lib/session";
import { normalizeTaskFields } from "@/lib/task-fields";
import { effectiveFileMaxMb } from "@/lib/upload-size";
import type { BoardPageData } from "@/lib/types";
import { packBoardTask } from "@/lib/board-task-wire";
import { getLocale, getT } from "@/i18n/server";
import { localizeGeneralKinds } from "@/lib/kinds-localize";
import { suggestedColumnRoles } from "@/lib/builtin-templates";
import { Board } from "@/components/board/Board";
import { EARLY_SHORTCUT_SCRIPT } from "@/components/board/earlyShortcut";

type Params = { params: Promise<{ projectId: string }>; searchParams: Promise<{ task?: string }> };

// Una sola consulta por petición para el título y la página.
const visibleProject = cache(async (projectId: string) => {
  const user = await getCurrentUser();
  return user ? db.project.findFirst({ where: { id: projectId, ...visibleProjectsWhere(user) }, select: { id: true, name: true, isPrivate: true, taskAttachMaxMb: true, fileMaxMb: true, taskFields: true, templateKey: true, shareOutEnabled: true } }) : null;
});

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const t = await getT();
  const { projectId } = await params;
  // Solo se muestra el nombre si el usuario tiene acceso al proyecto.
  const p = await visibleProject(projectId);
  return { title: p?.name ?? t("Tablero") };
}

export default async function BoardPage({ params, searchParams }: Params) {
  const user = await requireUserPage();
  const { projectId } = await params;
  const project = await visibleProject(projectId);
  // Sin acceso a un proyecto que existe: la pantalla para pedirlo (sin datos del proyecto); si no existe, 404.
  if (!project) return <NoProjectAccess projectId={projectId} taskId={(await searchParams).task ?? null} />;
  // «Usados recientemente» (orden de los proyectos): después de responder y como mucho una escritura cada pocos minutos.
  after(() => noteProjectVisit(user.id, project.id));
  // Antes de leer el tablero: un aviso publicado mientras se lee hará que la pestaña refresque al conectar (no se pierde).
  const live = liveCursor(projectId);
  const { task } = await searchParams;

  // Todas las consultas en paralelo: una sola ida y vuelta efectiva.
  // «Organizar por personas» en un proyecto de equipo: quiénes tienen columna (en uno privado, todos los de `users`).
  const peopleTeam = !project.isPrivate && project.templateKey === PEOPLE_TEMPLATE;
  const [columns, tasks, users, labels, me, deliverables, kinds, templates, projectTemplates, people, firstRelease] = await Promise.all([
    db.column.findMany({
      where: { projectId }, orderBy: COLUMN_ORDER,
      select: {
        id: true, name: true, position: true, role: true, isDone: true, waitingDays: true, routineTargetColumnId: true, wipLimit: true, assigneeId: true, assignDueDays: true, defaultKindId: true,
        // «Compartir fuera»: el estado de su enlace (nunca el token), solo si el proyecto la tiene activada.
        ...(project.shareOutEnabled ? { share: { select: SHARE_BOARD_SELECT } } : {}),
      },
    }).then(async (rows) => {
      // «Revocado por <nombre>»: el nombre se lee de la cuenta (una consulta para todas las columnas).
      const names = await revokerNames(rows.map((r) => (r as { share?: { revokedById?: string | null } | null }).share ?? {}));
      return rows.map(({ share, ...c }: (typeof rows)[number] & { share?: (Parameters<typeof boardShareOf>[0] & { revokedById?: string | null }) | null }) => (share ? { ...c, share: boardShareOf(share, new Date(), share.revokedById ? (names.get(share.revokedById) ?? null) : null) } : c));
    }),
    loadBoardTasks(projectId),
    projectUsers(projectId, project),
    db.label.findMany({ where: { projectId }, orderBy: { name: "asc" }, select: { id: true, name: true, color: true } }),
    db.user.findUniqueOrThrow({
      where: { id: user.id },
      select: { cardStyle: true, editorMode: true, googleAccount: { select: { id: true } } },
    }),
    db.deliverable.findMany({ where: { projectId }, orderBy: [{ position: "asc" }], select: { id: true, name: true, dueDate: true } }),
    listKinds(projectId),
    userTemplates(user.id),
    projectReleaseTemplates(projectId),
    peopleTeam ? projectPeople(projectId, project) : null,
    // Solo si hay alguna (no se cuentan): decide si el menú y la selección enseñan «Releases» (la misma consulta que el
    // layout, `cache`: una sola ida).
    releaseUse(projectId),
  ]);

  const data: BoardPageData = {
    project: {
      id: project.id, name: project.name, attachMaxMb: project.taskAttachMaxMb, fileMaxMb: effectiveFileMaxMb(project.fileMaxMb), taskFields: normalizeTaskFields(project.taskFields),
      templateKey: project.templateKey,
      suggestedRoles: suggestedColumnRoles(project.templateKey, columns),
      peopleIds: people?.map((p) => p.id) ?? null,
      ...(project.shareOutEnabled ? { shareOut: true } : {}),
      ...(firstRelease.release ? { hasReleases: true } : {}),
    },
    columns,
    // Sin los campos que valen lo de por defecto: el navegador lee bastante menos (el tablero los completa al llegar).
    tasks: tasks.map(packBoardTask),
    users,
    labels,
    kinds: localizeGeneralKinds(kinds, await getLocale()),
    templates,
    projectTemplates,
    cardStyle: me.cardStyle,
    editorMode: me.editorMode,
    currentUserId: user.id,
    deliverables: deliverables.map((d) => ({ id: d.id, name: d.name, dueDate: dateToIso(d.dueDate) })),
    google: { enabled: googleEnabled(), connected: Boolean(me.googleAccount) },
    today: todayIso(appTimeZone()),
    // Como en Ajustes del proyecto: los administradores y, si es privado, sus miembros.
    canManageMembers: user.role === "ADMIN" || project.isPrivate,
    liveRefreshJitterMs: liveRefreshJitterMs(),
    live,
  };
  // Alt+N / Alt+Mayús+N pulsados antes de que la página hidrate se anotan y se ejecutan al montar (earlyShortcut.ts).
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  return (
    <>
      <script nonce={nonce} dangerouslySetInnerHTML={{ __html: EARLY_SHORTCUT_SCRIPT }} />
      <Board data={data} initialTaskId={typeof task === "string" ? task : null} />
    </>
  );
}
