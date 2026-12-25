import { cookies, headers } from "next/headers";
import { getBackupAlert } from "@/lib/backup-alert";
import { getClockJumps } from "@/lib/clock-watch";
import { lowDiskSpace } from "@/lib/health";
import { uploadDir } from "@/lib/upload-dir";
import { listVisibleProjects } from "@/lib/access";
import { unreadCount } from "@/lib/notification-access";
import { pendingAccessRequestCount } from "@/lib/access-requests";
import { outsideListProject } from "@/lib/project-visit";
import { licenseNudgeFor } from "@/lib/license-registry";
import { buyHref } from "@/lib/product";
import { releaseUse } from "@/lib/release-nav";
import { isRowId } from "@/lib/row-id";
import { getUpdateNotice } from "@/lib/update-check";
import { getFeedbackStatus } from "@/lib/feedback";
import { requireUserPage } from "@/lib/session";
import { AppShell } from "@/components/AppShell";
import { EARLY_TYPING_SCRIPT } from "@/components/early-typing";
import pkg from "../../../package.json";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUserPage();
  const isAdmin = user.role === "ADMIN";
  const anyPathProject = /^\/p\/([^/?#]+)/.exec((await headers()).get("x-pz-path") ?? "")?.[1];
  // «Releases» del menú solo en proyectos que las usan: se pide ya, en paralelo con lo demás (y la página del tablero
  // reutiliza la misma respuesta, `cache`); solo se usa si el proyecto está en la lista de la persona.
  // Solo con un id con forma de id (una ruta inventada no lanza consultas).
  // Fuera de un proyecto (Mi perfil, Mis tareas, Avisos…) el menú es el del último proyecto abierto: sin esto no se sabía
  // si usa releases y «Releases» salía siempre, también en un proyecto de casa sin columna «Siguiente salto».
  const last = (await cookies()).get("tablon_last_project")?.value;
  const navProject = anyPathProject ?? last;
  const releaseUsePromise = navProject && isRowId(navProject) ? releaseUse(navProject).catch(() => null) : null;
  // En paralelo: estas consultas van en cada página.
  const [projects, unread, accessRequests, backupAlert, updateAvailable, diskLow, clockJumped, licenseNudge, feedback] = await Promise.all([
    listVisibleProjects(user),
    // Con tope: la interfaz muestra «99+» a partir de 100, así que no hace falta contar más allá (AppShell).
    unreadCount(user.id, user.role),
    // Peticiones de acceso que esta persona puede resolver (el bocadillo junto a «Avisos»; una consulta por índice, con tope).
    pendingAccessRequestCount(user.id, user.role).catch(() => 0),
    // Punto de aviso en «Administración» si la copia de seguridad está atrasada, es mucho menor que la última buena o no pasó la prueba
    // (solo se consulta a los admins).
    isAdmin ? getBackupAlert().then((a) => (a?.active ? (a.reason === "shrunk" || a.reason === "testFailed" ? a.reason : true) : false), () => false) : false,
    // Punto discreto si hay una versión nueva sin descartar (consulta cacheada 12 h; nunca falla).
    isAdmin ? getUpdateNotice().then((n) => n !== null) : false,
    // Punto si el disco de las subidas está casi lleno (un statfs; /api/health ya no da 503 por esto).
    isAdmin ? lowDiskSpace(uploadDir()).then((d) => d !== null) : false,
    // Punto si el reloj del servidor ha dado un salto, hasta que un admin quita el aviso (memorizado un minuto).
    isAdmin ? getClockJumps().then((jumps) => jumps.length > 0, () => false) : false,
    // Recordatorio de licencia (solo admins, como mucho una vez al mes; nunca falla): a dónde lleva «Comprar».
    isAdmin
      ? licenseNudgeFor(user).then((show) => (show ? buyHref(user.locale === "EN" ? "en" : "es") : null))
      : null,
    // «Informar de un error o enviar una sugerencia» (para todos, solo en builds oficiales; nunca falla ni espera a GitHub).
    getFeedbackStatus().catch(() => null),
  ]);
  const lastProjectId = projects.find((p) => p.id === last)?.id ?? null;
  // Un administrador que abre (cargando la página) un proyecto de equipo que no está en su lista: el selector y la
  // navegación lo muestran desde el primer dibujo. Al llegar con la navegación de la app lo pide AppShell.
  const pathProject = isAdmin ? anyPathProject : undefined;
  const outside = pathProject && !projects.some((p) => p.id === pathProject) ? await outsideListProject(user, pathProject).catch(() => null) : null;
  // El tablero lo corrige después con sus columnas en vivo (releaseNav.ts).
  const use = navProject && projects.some((p) => p.id === navProject) ? await releaseUsePromise : null;
  const releaseNav = use && navProject ? { id: navProject, show: use.column || use.release } : null;
  // Lo escrito antes de que cargue el JavaScript no se pierde (early-typing.ts).
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  return (
    <>
    <script nonce={nonce} dangerouslySetInnerHTML={{ __html: EARLY_TYPING_SCRIPT }} />
    <AppShell user={user} projects={projects.map((p) => ({ id: p.id, name: p.name, isPrivate: p.isPrivate }))} version={pkg.version} unread={unread} accessRequests={accessRequests} lastProjectId={lastProjectId} outsideProject={outside} releaseNav={releaseNav} backupAlert={backupAlert} updateAvailable={updateAvailable} diskLow={diskLow} clockJumped={clockJumped} licenseNudge={licenseNudge} feedback={feedback}>
      {children}
    </AppShell>
    </>
  );
}
