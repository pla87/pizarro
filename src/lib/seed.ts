import type { PrismaClient } from "@/generated/prisma/client";
import { defaultColumns } from "./constants";
import { INSTANCE_LOCALE_KEY } from "./instance-core";
import { envText } from "./env-flag";
import { hashPassword, passwordSchema } from "./password";
import * as v from "./validation";
import { POSITION_STEP } from "./positions";

type SeedLocale = "es" | "en";

// Textos del primer administrador y del proyecto de ejemplo en los dos idiomas (sin pasar por el diccionario: este
// módulo lo empaqueta también dist/boot.mjs). Se crean en el idioma de la instalación.
const TEXT = {
  es: {
    headerName: "Contexto para IA",
    header: `> **Contexto para la IA:** a partir de la lista de cambios siguiente, redacta unas notas de versión claras para el equipo, agrupadas por tipo y sin jerga innecesaria.`,
    footerName: "Checklist de cierre",
    footer: `---

**Checklist de cierre**

- [ ] Migraciones de base de datos aplicadas
- [ ] Prueba rápida en producción
- [ ] Comunicado enviado al equipo`,
    project: "Proyecto de ejemplo",
    projectDescription: "Un proyecto para ir probando Pizarro. Puedes cambiarle el nombre o borrarlo cuando quieras.",
    labels: ["Frontend", "Backend", "Urgente"],
    deliverable: "Beta cerrada",
    deliverableDescription: "Primera versión para un grupo reducido de usuarios.",
    featureKind: "Funcionalidad",
    tasks: [
      "Definir los criterios de aceptación del nuevo informe",
      "Actualizar dependencias del proyecto",
      "Pantalla de exportación de datos",
      "Corregir el cálculo de totales en el resumen",
      "Extraer el servicio de notificaciones",
      "Añadir filtro por fecha en el listado",
    ],
    description: "Descripción de ejemplo con **Markdown**.\n\n- Punto uno\n- Punto dos",
    subtasks: ["Diseño", "Implementación", "Pruebas"],
  },
  en: {
    headerName: "AI context",
    header: `> **Context for the AI:** from the list of changes below, write clear release notes for the team, grouped by type and without unnecessary jargon.`,
    footerName: "Release checklist",
    footer: `---

**Release checklist**

- [ ] Database migrations applied
- [ ] Quick check in production
- [ ] Announcement sent to the team`,
    project: "Example project",
    projectDescription: "A project for trying out Pizarro. You can rename it or delete it whenever you like.",
    labels: ["Frontend", "Backend", "Urgent"],
    deliverable: "Closed beta",
    deliverableDescription: "First version for a small group of users.",
    featureKind: "Feature",
    tasks: [
      "Define the acceptance criteria for the new report",
      "Update the project dependencies",
      "Data export screen",
      "Fix the totals calculation in the summary",
      "Extract the notification service",
      "Add a date filter to the list",
    ],
    description: "Example description with **Markdown**.\n\n- Point one\n- Point two",
    subtasks: ["Design", "Implementation", "Testing"],
  },
} as const satisfies Record<SeedLocale, unknown>;

/** Marca en AppState: el proyecto de ejemplo ya se creó (o la instalación ya tenía proyectos). */
const EXAMPLE_SEEDED_KEY = "exampleProjectSeeded";

/** Idioma de la instalación guardado por el asistente /setup (español si no hay ninguno). */
async function installationLocale(db: Pick<PrismaClient, "appState">): Promise<SeedLocale> {
  const row = await db.appState.findUnique({ where: { key: INSTANCE_LOCALE_KEY }, select: { value: true } });
  return row?.value === "en" ? "en" : "es";
}

/** Crea el primer administrador con sus plantillas de release por defecto (seed por variables y asistente /setup). */
export async function createInitialAdmin(
  db: Pick<PrismaClient, "user">,
  data: { email: string; name: string; passwordHash: string; locale?: "ES" | "EN" },
): Promise<{ id: string }> {
  const text = TEXT[data.locale === "EN" ? "en" : "es"];
  return db.user.create({
    data: {
      email: data.email,
      name: data.name,
      role: "ADMIN",
      passwordHash: data.passwordHash,
      ...(data.locale ? { locale: data.locale } : {}),
      releaseTemplates: {
        create: [
          { kind: "HEADER", name: text.headerName, content: text.header, position: POSITION_STEP },
          { kind: "FOOTER", name: text.footerName, content: text.footer, position: POSITION_STEP },
        ],
      },
    },
    select: { id: true },
  });
}

/**
 * Seed idempotente:
 * - Si no hay usuarios, crea el administrador inicial con SEED_ADMIN_EMAIL / SEED_ADMIN_PASSWORD
 *   (sin esas variables lo crea el asistente web /setup).
 * - Una sola vez (marca `exampleProjectSeeded` en AppState): si no hay proyectos, crea un proyecto de ejemplo con las
 *   columnas por defecto; con proyectos, solo pone la marca.
 * Todo en `locale` o, si no se indica, en el idioma de la instalación (español si aún no se ha elegido).
 */
export async function seed(db: PrismaClient, log: (msg: string) => void = console.log, locale?: SeedLocale): Promise<void> {
  const lang = locale ?? (await installationLocale(db));
  const text = TEXT[lang];
  let admin = await db.user.findFirst({ where: { role: "ADMIN" }, orderBy: { createdAt: "asc" }, select: { id: true } });

  if ((await db.user.count()) === 0) {
    const wanted = envText(process.env.SEED_ADMIN_EMAIL);
    const password = process.env.SEED_ADMIN_PASSWORD;
    const name = process.env.SEED_ADMIN_NAME?.trim() || "Administrador";
    if (!wanted || !password) {
      log("[seed] No hay usuarios: el administrador inicial se crea en el asistente web (/setup) o con SEED_ADMIN_EMAIL y SEED_ADMIN_PASSWORD.");
      return;
    }
    // Lo mismo que pide el asistente (/setup): con un email que no vale o una contraseña más larga de lo que guarda bcrypt,
    // la cuenta se creaba igual y no se podía entrar.
    const parsed = v.email.safeParse(wanted);
    if (!parsed.success) throw new Error("SEED_ADMIN_EMAIL no es un email válido (p. ej. ana@example.com).");
    const email = parsed.data;
    const pw = passwordSchema().safeParse(password);
    if (!pw.success) throw new Error(`SEED_ADMIN_PASSWORD no vale: ${pw.error.issues[0]!.message}`);
    try {
      admin = await createInitialAdmin(db, { email, name, passwordHash: await hashPassword(password), locale: lang === "en" ? "EN" : "ES" });
    } catch (err) {
      // Otra copia que arranca a la vez con la misma base lo acaba de crear: ella termina el resto.
      if ((err as { code?: unknown } | null)?.code !== "P2002") throw err;
      log("[seed] El administrador inicial ya lo está creando otra copia de Pizarro que arranca a la vez.");
      return;
    }
    log(`[seed] Administrador inicial creado (${email}).`);
  }

  // El proyecto de ejemplo, una sola vez en la vida de la instalación: si después se borran todos los proyectos, un
  // reinicio no lo vuelve a crear (antes reaparecía en cada arranque). Una instalación que ya tenía proyectos al llegar
  // esta marca la recibe sin ejemplo.
  if (await db.appState.findUnique({ where: { key: EXAMPLE_SEEDED_KEY }, select: { key: true } })) return;
  const markSeeded = (client: Pick<PrismaClient, "appState">) => client.appState.upsert({ where: { key: EXAMPLE_SEEDED_KEY }, create: { key: EXAMPLE_SEEDED_KEY, value: "1" }, update: {} });
  if ((await db.project.count()) > 0) {
    await markSeeded(db);
    return;
  }
  // Sin proyectos y sin marca: instalación nueva. Todo a la vez, con la marca: si algo falla o el proceso muere, no queda un
  // ejemplo a medias (el arranque siguiente vería un proyecto y lo daría por hecho) y se reintenta al arrancar.
  await db.$transaction(async (tx) => {
    const project = await tx.project.create({
      data: {
        name: text.project,
        description: text.projectDescription,
        position: POSITION_STEP,
        // Los administradores trabajan en él desde el principio (si no, no les saldría en los menús).
        adminPicks: { create: (await tx.user.findMany({ where: { role: "ADMIN" }, select: { id: true } })).map((u) => ({ userId: u.id })) },
        columns: { create: defaultColumns(lang).map((c, i) => ({ ...c, position: (i + 1) * POSITION_STEP })) },
        labels: {
          create: [
            { name: text.labels[0], color: "#0ea5e9" },
            { name: text.labels[1], color: "#6366f1" },
            { name: text.labels[2], color: "#ef4444" },
          ],
        },
      },
      select: { id: true, columns: { orderBy: { position: "asc" }, select: { id: true } } },
    });
    const [backlog, progress, next] = project.columns;
    // Fechas relativas a hoy para que el ejemplo muestre plazos vencidos, próximos y futuros.
    const inDays = (n: number) => new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), new Date().getUTCDate() + n));
    const beta = await tx.deliverable.create({
      data: { projectId: project.id, name: text.deliverable, description: text.deliverableDescription, dueDate: inDays(10), position: POSITION_STEP },
      select: { id: true },
    });
    // Los tipos base los crea la migración; si un admin los cambió, se usan los dos primeros.
    const kinds = await tx.taskKind.findMany({ where: { projectId: null }, orderBy: { position: "asc" }, select: { id: true } });
    const featureKind = kinds[0] ?? (await tx.taskKind.create({ data: { name: text.featureKind, color: "#22c55e", position: POSITION_STEP }, select: { id: true } }));
    const fixKind = kinds[1] ?? featureKind;
    const samples = [
      { column: backlog, title: text.tasks[0], fix: false, due: 21 },
      { column: backlog, title: text.tasks[1], fix: false },
      { column: progress, title: text.tasks[2], fix: false, assign: true, due: 3, beta: true },
      { column: next, title: text.tasks[3], fix: true, link: "https://example.com/issues/1", due: -2, beta: true },
      { column: next, title: text.tasks[4], fix: false, beta: true },
      { column: next, title: text.tasks[5], fix: false, due: 7 },
    ];
    let pos = 0;
    for (const s of samples) {
      if (!s.column) continue;
      await tx.task.create({
        data: {
          projectId: project.id,
          columnId: s.column.id,
          title: s.title,
          kindId: (s.fix ? fixKind : featureKind).id,
          linkUrl: s.link ?? null,
          dueDate: s.due !== undefined ? inDays(s.due) : null,
          deliverableId: s.beta ? beta.id : null,
          position: (pos += POSITION_STEP),
          assigneeId: s.assign ? admin?.id : null,
          createdById: admin?.id,
          description: s.assign ? text.description : "",
          subtasks: s.assign
            ? { create: text.subtasks.map((title, i) => ({ title, done: i === 0, position: i + 1 })) }
            : undefined,
        },
      });
    }
    await markSeeded(tx);
  }, { timeout: 60_000 });
  log("[seed] Proyecto de ejemplo creado.");
}
