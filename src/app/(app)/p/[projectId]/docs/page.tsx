import { visibleProjectsWhere } from "@/lib/access";
import { db } from "@/lib/db";
import { DOCUMENTS_MAX_PER_PROJECT } from "@/lib/document-kind";
import { listProjectDocumentsOf, listTrashedDocumentsOf } from "@/lib/documents";
import { projectUsers } from "@/lib/board";
import { requireUserPage } from "@/lib/session";
import { effectiveFileMaxMb } from "@/lib/upload-size";
import { FocusRefresh } from "@/components/FocusRefresh";
import { AccessWatch } from "@/components/project/AccessWatch";
import { NoProjectAccess } from "@/components/project/NoProjectAccess";
import { getT } from "@/i18n/server";
import { projectSectionMetadata } from "../project-title";
import { DocsManager } from "./DocsManager";

export async function generateMetadata({ params }: { params: Promise<{ projectId: string }> }) {
  const t = await getT();
  return projectSectionMetadata(params, t("Documentación"));
}

export default async function ProjectDocsPage({ params, searchParams }: { params: Promise<{ projectId: string }>; searchParams: Promise<{ doc?: string | string[] }> }) {
  const user = await requireUserPage();
  const { projectId } = await params;
  const project = await db.project.findFirst({
    where: { id: projectId, ...visibleProjectsWhere(user) },
    select: { id: true, name: true, fileMaxMb: true, isPrivate: true },
  });
  if (!project) return <NoProjectAccess projectId={projectId} />;
  const [documents, trashed, me, users, { doc }] = await Promise.all([
    listProjectDocumentsOf(project.id),
    listTrashedDocumentsOf(project.id),
    db.user.findUniqueOrThrow({ where: { id: user.id }, select: { editorMode: true } }),
    // Para las menciones del editor de notas (las mismas personas que en las tareas del proyecto).
    projectUsers(project.id, project),
    searchParams,
  ]);

  return (
    <>
      <AccessWatch projects={[{ id: project.id }]} />
      <FocusRefresh withDialog />
      <DocsManager
        projectId={project.id}
        projectName={project.name}
        documents={documents}
        trashed={trashed}
        fileMaxMb={effectiveFileMaxMb(project.fileMaxMb)}
        maxCount={DOCUMENTS_MAX_PER_PROJECT}
        currentUserId={user.id}
        editorMode={me.editorMode}
        users={users}
        initialOpenId={typeof doc === "string" && documents.some((d) => d.id === doc) ? doc : null}
        // Solo se mira en los documentos de ESTE proyecto: un id de otro proyecto es «ya no está», sin más pistas.
        linkNotice={typeof doc === "string" && doc && !documents.some((d) => d.id === doc) ? (trashed.some((d) => d.id === doc) ? "trashed" : "gone") : null}
      />
    </>
  );
}
