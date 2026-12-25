// Notas de Documentación (v1.76, «Nueva nota»): (crear) «Nueva nota» abre una «Nota sin título» en modo edición, lo
// escrito se guarda solo al dejar de escribir («Guardado»), la nota toma como título su primera línea (v1.77) en el visor
// y en la lista sin recargar, y el título se cambia con el lápiz (y entonces ya no cambia solo); (mencion) mencionar con
// @ a la segunda persona le deja el aviso en la campana («… te ha mencionado en la nota «…»»), que abre la nota; (recargar) tras recargar
// la página la nota sigue con su texto (Markdown pintado) y lo escrito justo antes de cerrar el visor también llega;
// (listo) «Listo» pulsado con el guardado automático en marcha cierra el
// editor sin tener que repetirlo; (archivos) soltar en el texto una imagen y un PDF a la vez: la imagen queda en la nota, el PDF
// sube a Documentación y un aviso lo dice;
// (fijar) «Fijar en «Notas generales»» del menú ⋯ la sube a la sección «Notas generales» y el botón del visor la quita;
// (buscar) el buscador encuentra la nota por una palabra de su texto sin tildes ni mayúsculas, y no por otra, y deja de salir si se le quita
// esa palabra; (titulo) la nota abierta coge el nombre que le ponga otra persona al volver a la pestaña; (conflicto)
// dos pestañas editando a la vez: la segunda recibe «Esta nota ha cambiado en otra pestaña o por otra persona…», con el foco, y «Quedarme con la mía» guarda
// la suya sin perder nada; (visual) con el editor con barra (modo visual) también se guarda; (papelera) enviarla a la
// papelera desde el menú ⋯ la quita de la lista, en la papelera se ve su texto y se restaura; (enlace) la nota abierta con
// `?doc=` se cierra (con Escape o con Atrás) y la dirección pierde el `?doc=`: al recargar no se reabre, y tampoco tras abrir
// otra vez la nota desde la lista; abierta desde un aviso y cerrada con Atrás, ir y venir con Atrás y Adelante deja la
// dirección y el visor de acuerdo (rv8); un `?doc=` que no existe avisa y también se quita. Misma base y servidor que
// tablero-e2e.mjs:
//   cd e2e && BASE=http://localhost:3231 DATABASE_URL=$DBURL node documentacion-notas-e2e.mjs      # PART=mencion,recargar,listo,archivos,enlace,fijar,buscar,titulo,conflicto,visual,papelera (crear va siempre)
import * as L from "./qa/lib.mjs";
import * as U from "./qa/ui.mjs";
const { sleep } = L;
const only = (process.env.PART || "mencion,recargar,listo,archivos,enlace,fijar,buscar,titulo,conflicto,visual,papelera").split(",");

await L.prepareUsers();
await L.cleanBoard();
const p = await L.project();
const [admin] = await L.q(`SELECT id FROM "User" WHERE email=$1`, [L.ADMIN]);
// La segunda persona, con un id como los de la app (letras y números: las menciones no reconocen «qa_user_2»), miembro del
// proyecto. Misma contraseña que el administrador (copia de su fila, como prepareUsers).
const MENTIONED = "notas-mencion@example.com";
if (!(await L.q(`SELECT 1 FROM "User" WHERE email=$1`, [MENTIONED])).length) {
  const [a] = await L.q(`SELECT * FROM "User" WHERE email=$1`, [L.ADMIN]);
  const cols = Object.keys(a).filter((c) => !["id", "email", "name", "role", "googleSub"].includes(c));
  await L.q(`INSERT INTO "User" (id,email,name,role,${cols.map((c) => `"${c}"`).join(",")}) VALUES ('cnotasmencion0000000001',$1,'Mencionada Notas','MEMBER',${cols.map((_, i) => `$${i + 2}`).join(",")})`, [MENTIONED, ...cols.map((c) => a[c])]);
}
const [second] = await L.q(`SELECT id, name FROM "User" WHERE email=$1`, [MENTIONED]);
await L.q(`INSERT INTO "ProjectMember"("projectId","userId") VALUES ($1,$2) ON CONFLICT DO NOTHING`, [p.id, second.id]);
await L.q(`DELETE FROM "ProjectDocument" WHERE "projectId"=$1`, [p.id]);
await L.q(`UPDATE "User" SET locale='ES', "editorMode"='MARKDOWN' WHERE id=$1`, [admin.id]);

const s = await L.session();
const { page } = s;
const DOCS = `${L.BASE}/p/${p.id}/docs`;

const noteRow = async (name) => (await L.q(`SELECT id, name, "noteContent", "noteVersion", "pinnedAt", "deletedAt" FROM "ProjectDocument" WHERE "projectId"=$1 AND name=$2 AND "noteContent" IS NOT NULL`, [p.id, name]))[0];
const noteById = async (id) => (await L.q(`SELECT id, name, "noteContent", "noteVersion", "pinnedAt", "deletedAt" FROM "ProjectDocument" WHERE id=$1`, [id]))[0];
const editorBox = (pg) => U.dialog(pg).locator("[data-testid=note-editor] textarea, [data-testid=note-editor] [contenteditable=true]").first();
const status = (pg) => U.dialog(pg).locator("[data-testid=note-status]");
async function gotoDocs(pg) {
  await L.goto(pg, DOCS);
  await pg.getByRole("heading", { name: /Documentación/ }).first().waitFor({ timeout: 15000 });
  await sleep(800); // hidratación
}
async function openById(pg, id) {
  await gotoDocs(pg);
  await pg.locator(`[data-doc-open="${id}"]`).first().click();
  await U.dialog(pg).locator("[data-testid=note-editor]").waitFor({ timeout: 10000 });
}
const rowMenu = (pg, id) => pg.locator("li", { has: pg.locator(`[data-doc-open="${id}"]`) }).locator("[data-testid=doc-menu-btn]");
async function closeViewer(pg) {
  await U.dialog(pg).getByRole("button", { name: "Cerrar" }).first().click();
  await U.dialog(pg).waitFor({ state: "detached", timeout: 5000 }).catch(() => {});
}

let noteId = null;

// --- Crear: guardado automático y título (siempre: las demás partes usan esta nota) ---------------------------------
{
  L.scenario("crear: «Nueva nota», escribir, guardado automático y título");
  await gotoDocs(page);
  await page.getByTestId("docs-new-note").click();
  const viewer = U.dialog(page);
  await viewer.getByText("Nota sin título").first().waitFor({ timeout: 10000 });
  const box = editorBox(page);
  await box.waitFor({ timeout: 10000 });
  L.check("CREAR: se abre en modo edición, con el foco en el texto", await box.evaluate((el) => el === document.activeElement || el.contains(document.activeElement)));
  await box.pressSequentially("# Acta semanal\n\nRepasamos la **Canción** del equipo.", { delay: 5 });
  await L.waitFor(async () => /^Guardado$/.test((await status(page).textContent()) ?? ""), { timeout: 10000 });
  L.eq("CREAR: el indicador dice «Guardado»", (await status(page).textContent())?.trim(), "Guardado");
  // Título automático (v1.77): la «Nota sin título» se llama como su primera línea, sin las marcas de Markdown.
  const row = await noteRow("Acta semanal");
  noteId = row?.id ?? null;
  L.eq("CREAR: el texto está en la base (sin fichero) y la versión subió", [row?.noteContent, row?.noteVersion > 0], ["# Acta semanal\n\nRepasamos la **Canción** del equipo.", true]);
  await L.checkEventually("CREAR: el título del visor pasa a ser la primera línea, sin recargar", async () => (await viewer.getByText("Acta semanal", { exact: true }).count()) > 0 && (await viewer.getByText("Nota sin título").count()) === 0);
  await L.checkEventually("CREAR: y la lista de detrás también", async () => (await page.locator(`[data-doc-open="${noteId}"]`).textContent())?.includes("Acta semanal"));
  // Título a mano: el lápiz del visor, como cualquier documento. Desde entonces no cambia solo.
  await viewer.getByRole("button", { name: "Renombrar" }).click();
  await viewer.getByLabel("Nombre del documento").fill("Acta semanal (revisada)");
  await viewer.getByRole("button", { name: "Guardar", exact: true }).click();
  await L.eqEventually("CREAR: el título se guarda como nombre del documento", async () => (await noteById(noteId))?.name, "Acta semanal (revisada)");
  await box.press("Control+Home");
  await box.press("End");
  await box.pressSequentially(" del lunes", { delay: 5 });
  await L.waitFor(async () => (await noteById(noteId))?.noteContent?.startsWith("# Acta semanal del lunes"), { timeout: 10000 });
  L.eq("CREAR: renombrada a mano, cambiar la primera línea ya no le cambia el nombre", (await noteById(noteId))?.name, "Acta semanal (revisada)");
  await closeViewer(page);
  await L.checkEventually("CREAR: la nota sale en la lista, con el icono de nota", async () => (await page.locator(`[data-doc-open="${noteId}"]`).textContent())?.includes("Acta semanal (revisada)") && (await page.locator(`[data-doc-open="${noteId}"] [title="Nota"]`).count()) === 1);
  L.assertNoErrors("CREAR", [s]);
}

// --- Mención: la segunda persona recibe el aviso en la campana y abre la nota ---------------------------------------------
if (only.includes("mencion") && noteId) {
  L.scenario("mencion: mencionar con @ en la nota avisa a la segunda persona en la campana");
  await L.q(`DELETE FROM "Notification" WHERE "userId"=$1`, [second.id]);
  await openById(page, noteId);
  await U.dialog(page).getByTestId("note-edit").click();
  const box = editorBox(page);
  await box.waitFor();
  await box.press("Control+End");
  await box.pressSequentially("\n\nPara @Menciona", { delay: 5 });
  await page.keyboard.press("Enter");
  await box.pressSequentially("revisa los acuerdos.", { delay: 5 });
  await L.waitFor(async () => (await status(page).textContent())?.trim() === "Guardado", { timeout: 10000 });
  L.check("MENCION: la mención queda en el texto", (await noteById(noteId))?.noteContent?.includes(`@[${second.name}](user:${second.id})`));
  await L.eqEventually("MENCION: un aviso para la segunda persona, de la nota", async () => (await L.q(`SELECT count(*)::int n FROM "Notification" WHERE "userId"=$1 AND type='MENTION' AND "documentId"=$2`, [second.id, noteId]))[0].n, 1);
  // Más texto después (otro guardado automático): no repite el aviso.
  await box.pressSequentially(" Gracias.", { delay: 5 });
  await L.waitFor(async () => (await noteById(noteId))?.noteContent?.endsWith("Gracias."), { timeout: 10000 });
  L.eq("MENCION: seguir escribiendo no repite el aviso", (await L.q(`SELECT count(*)::int n FROM "Notification" WHERE "userId"=$1 AND "documentId"=$2`, [second.id, noteId]))[0].n, 1);
  await closeViewer(page);
  const s2 = await L.session({ email: MENTIONED });
  await L.goto(s2.page, `${L.BASE}/notifications`);
  const notice = s2.page.locator("[data-notice-open]").filter({ hasText: "te ha mencionado en la nota «Acta semanal (revisada)»" });
  await notice.first().waitFor({ timeout: 10000 });
  L.check("MENCION: la campana lo dice con el nombre de la nota y el texto de la mención", (await notice.first().textContent())?.includes("revisa los acuerdos."));
  await notice.first().click();
  await s2.page.waitForURL((u) => u.pathname.endsWith("/docs") && u.searchParams.get("doc") === noteId, { timeout: 10000 });
  await U.dialog(s2.page).locator("[data-testid=note-editor]").waitFor({ timeout: 10000 });
  L.check("MENCION: al pulsarlo se abre la nota en Documentación", true);
  L.assertNoErrors("MENCION", [s, s2]);
  await s2.ctx.close();
}

// --- Recargar: el texto sigue, y lo escrito justo antes de cerrar llega ----------------------------------------------------
if (only.includes("recargar") && noteId) {
  L.scenario("recargar: la nota se ve tras recargar y lo último escrito antes de cerrar se guarda");
  await openById(page, noteId);
  const md = U.dialog(page).locator("[data-testid=doc-markdown]");
  await md.getByRole("heading", { name: "Acta semanal" }).waitFor({ timeout: 10000 });
  L.check("RECARGAR: se ve pintada (título y negrita)", (await md.locator("strong").textContent()) === "Canción");
  await U.dialog(page).getByTestId("note-edit").click();
  const box = editorBox(page);
  await box.waitFor();
  await box.press("Control+End");
  await box.pressSequentially("\n\nÚltima línea antes de cerrar.", { delay: 5 });
  // Se cierra enseguida, sin esperar al guardado automático.
  await closeViewer(page);
  await L.checkEventually("RECARGAR: lo escrito justo antes de cerrar llega a la base", async () => (await noteById(noteId))?.noteContent?.endsWith("Última línea antes de cerrar."), { timeout: 10000 });
  await gotoDocs(page);
  await openById(page, noteId);
  await L.checkEventually("RECARGAR: tras recargar, la nota tiene todo", async () => (await U.dialog(page).locator("[data-testid=doc-markdown]").textContent())?.includes("Última línea antes de cerrar."));
  await closeViewer(page);
  L.assertNoErrors("RECARGAR", [s]);
}

// --- «Listo» con el guardado automático en marcha ---------------------------------------------------------------------------
if (only.includes("listo") && noteId) {
  L.scenario("listo: pulsado con un guardado en curso, cierra el editor a la primera");
  await openById(page, noteId);
  await U.dialog(page).getByTestId("note-edit").click();
  const box = editorBox(page);
  await box.waitFor();
  // El guardado automático tarda: se retienen sus peticiones (las acciones de servidor van con la cabecera next-action).
  let release;
  const gate = new Promise((r) => { release = r; });
  const hold = async (route) => {
    if (route.request().method() === "POST" && route.request().headers()["next-action"]) await gate;
    await route.continue().catch(() => {});
  };
  await page.route("**/docs**", hold);
  await box.press("Control+End");
  await box.pressSequentially(" Uno", { delay: 5 });
  await L.waitFor(async () => (await status(page).textContent())?.trim() === "Guardando…", { timeout: 10000 });
  // Se sigue escribiendo mientras guarda: «Listo» tiene que mandar también esto.
  await box.pressSequentially(" y dos.", { delay: 5 });
  await U.dialog(page).getByRole("button", { name: "Listo" }).click();
  await sleep(300);
  release();
  await L.checkEventually("LISTO: el editor se cierra sin volver a pulsar", async () => (await U.dialog(page).getByTestId("note-edit").count()) === 1);
  await L.checkEventually("LISTO: y está guardado todo lo escrito", async () => (await noteById(noteId))?.noteContent?.endsWith(" Uno y dos."));
  await page.unroute("**/docs**", hold);
  await closeViewer(page);
  L.assertNoErrors("LISTO", [s]);
}

// --- Imagen y PDF soltados a la vez en el texto -----------------------------------------------------------------------------
if (only.includes("archivos")) {
  L.scenario("archivos: una imagen y un PDF soltados en el texto de la nota");
  const id = "e2enotaarchivos";
  await L.q(`INSERT INTO "ProjectDocument"(id,"projectId",name,"mimeType",size,kind,"createdById","updatedAt","noteContent") VALUES ($3,$1,'Nota con archivos','text/markdown',4,'MARKDOWN',$2,NOW(),'hola')`, [p.id, admin.id, id]);
  await openById(page, id);
  await U.dialog(page).getByTestId("note-edit").click();
  const box = editorBox(page);
  await box.waitFor();
  await box.evaluate((el) => {
    const png = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0));
    const dt = new DataTransfer();
    dt.items.add(new File([png], "foto-nota.png", { type: "image/png" }));
    dt.items.add(new File(["%PDF-1.4\n%%EOF\n"], "acta-nota.pdf", { type: "application/pdf" }));
    el.dispatchEvent(new DragEvent("drop", { dataTransfer: dt, bubbles: true, cancelable: true }));
  });
  await L.checkEventually("ARCHIVOS: un aviso dice que el PDF está en Documentación y no en la nota", async () => (await page.getByText("«acta-nota.pdf» se ha subido a Documentación, pero no está en el texto de la nota").count()) > 0, { timeout: 15000 });
  L.eq("ARCHIVOS: el PDF está en Documentación", (await L.q(`SELECT count(*)::int n FROM "ProjectDocument" WHERE "projectId"=$1 AND name='acta-nota.pdf'`, [p.id]))[0].n, 1);
  await L.checkEventually("ARCHIVOS: la imagen queda enlazada en la nota, y el PDF no", async () => /foto-nota/.test((await noteById(id)).noteContent) && !/acta-nota/.test((await noteById(id)).noteContent), { timeout: 10000 });
  await closeViewer(page);
  await L.q(`DELETE FROM "ProjectDocument" WHERE "projectId"=$1 AND (id=$2 OR name LIKE 'foto-nota%' OR name LIKE 'acta-nota%')`, [p.id, id]);
  L.assertNoErrors("ARCHIVOS", [s]);
}

// --- Enlace: el `?doc=` con el que se entró se quita al cerrar el visor -----------------------------------------------------
if (only.includes("enlace") && noteId) {
  L.scenario("enlace: al cerrar la nota abierta con ?doc=, la dirección lo pierde y recargar no la reabre");
  const docParam = () => new URL(page.url()).searchParams.get("doc");
  const viewerOpen = async () => (await U.dialog(page).locator("[data-testid=note-editor]").count()) > 0;
  await L.goto(page, `${DOCS}?doc=${noteId}`);
  await U.dialog(page).locator("[data-testid=note-editor]").waitFor({ timeout: 10000 });
  await sleep(800); // hidratación
  L.eq("ENLACE: con ?doc= se abre la nota", docParam(), noteId);
  await page.keyboard.press("Escape");
  await U.dialog(page).waitFor({ state: "detached", timeout: 5000 }).catch(() => {});
  await L.eqEventually("ENLACE: al cerrarla con Escape, la dirección pierde ?doc=", async () => docParam(), null);
  L.check("ENLACE: y sigue en la Documentación, con la lista", new URL(page.url()).pathname.endsWith("/docs") && (await page.locator(`[data-doc-open="${noteId}"]`).count()) === 1, page.url());
  await page.reload();
  await page.getByRole("heading", { name: /Documentación/ }).first().waitFor({ timeout: 15000 });
  await sleep(1000);
  L.check("ENLACE: al recargar no se reabre", !(await viewerOpen()));
  // Abierta desde la lista y recargada: la dirección no lleva ?doc= (no se reabre la del enlace).
  await page.locator(`[data-doc-open="${noteId}"]`).first().click();
  await U.dialog(page).locator("[data-testid=note-editor]").waitFor({ timeout: 10000 });
  L.eq("ENLACE: abierta desde la lista, la dirección no lleva ?doc=", docParam(), null);
  await closeViewer(page);
  // Con Atrás: cierra el visor (sin salir de la página) y también quita ?doc=.
  await L.goto(page, `${DOCS}?doc=${noteId}`);
  await U.dialog(page).locator("[data-testid=note-editor]").waitFor({ timeout: 10000 });
  await sleep(800);
  await page.goBack();
  await U.dialog(page).waitFor({ state: "detached", timeout: 5000 }).catch(() => {});
  await L.eqEventually("ENLACE: Atrás cierra el visor y la dirección pierde ?doc=", async () => docParam(), null);
  L.check("ENLACE: tras Atrás sigue en la Documentación", new URL(page.url()).pathname.endsWith("/docs") && !(await viewerOpen()), page.url());
  // rv8 n.º 4: abierta desde un aviso (navegación de la app, sin recargar), cerrada con Atrás y luego Atrás y Adelante dos
  // veces: la dirección y el visor coinciden siempre (Adelante a la entrada del visor lo vuelve a abrir) y recargar
  // enseña lo mismo que había.
  await L.q(`DELETE FROM "Notification" WHERE "userId"=$1`, [admin.id]);
  await L.q(`INSERT INTO "Notification"(id,"userId","actorId",type,"documentId",excerpt) VALUES ('e2enotaaviso',$1,$2,'MENTION',$3,'Para @Admin revisa')`, [admin.id, second.id, noteId]);
  await L.goto(page, `${L.BASE}/notifications`);
  const notice = page.locator("[data-notice-open]").filter({ hasText: "Acta semanal (revisada)" }).first();
  await notice.waitFor({ timeout: 10000 });
  await sleep(600);
  await notice.click();
  await page.waitForURL((u) => u.pathname.endsWith("/docs") && u.searchParams.get("doc") === noteId, { timeout: 10000 });
  await U.dialog(page).locator("[data-testid=note-editor]").waitFor({ timeout: 10000 });
  await sleep(800);
  /** [?doc= de la dirección, visor abierto] cuando se asienta la página tras ir y venir por el historial. */
  const state = async () => {
    await sleep(1200);
    return [docParam(), await viewerOpen()];
  };
  await page.goBack();
  L.eq("ENLACE (aviso): Atrás cierra el visor y quita ?doc=", await state(), [null, false]);
  await page.goBack();
  await page.waitForURL((u) => u.pathname.endsWith("/notifications"), { timeout: 10000 });
  L.check("ENLACE (aviso): otro Atrás vuelve a Avisos", true);
  await page.goForward();
  await page.waitForURL((u) => u.pathname.endsWith("/docs"), { timeout: 10000 });
  L.eq("ENLACE (aviso): Adelante vuelve a la lista, sin ?doc=", await state(), [null, false]);
  await page.goForward();
  const fwd = await state();
  L.check("ENLACE (aviso): otro Adelante deja la dirección y el visor de acuerdo (?doc= con el visor abierto, o ninguno)", (fwd[0] === noteId) === fwd[1] && (fwd[0] === null || fwd[0] === noteId), JSON.stringify(fwd));
  await page.reload();
  await page.getByRole("heading", { name: /Documentación/ }).first().waitFor({ timeout: 15000 });
  if (fwd[1]) await U.dialog(page).locator("[data-testid=note-editor]").waitFor({ timeout: 10000 }).catch(() => {});
  L.eq("ENLACE (aviso): y al recargar se ve lo mismo", await state(), fwd);
  if (await viewerOpen()) {
    await page.keyboard.press("Escape");
    await U.dialog(page).waitFor({ state: "detached", timeout: 5000 }).catch(() => {});
    await L.eqEventually("ENLACE (aviso): al cerrarlo, otra vez sin ?doc=", async () => docParam(), null);
  }
  // (Ronda 92) Con el teclado, el foco vuelve al lápiz al terminar de renombrar, con Intro o con Escape.
  await page.locator(`[data-doc-open="${noteId}"]`).first().click();
  const pencil = U.dialog(page).getByRole("button", { name: "Renombrar" });
  for (const key of ["Escape", "Enter"]) {
    await pencil.focus();
    await page.keyboard.press("Enter");
    await U.dialog(page).getByLabel("Nombre del documento").waitFor();
    await page.keyboard.press(key);
    await L.checkEventually(`FOCO: tras renombrar con ${key}, en el lápiz`, () => pencil.evaluate((el) => el === document.activeElement));
  }
  await closeViewer(page);
  // Un enlace a un documento que no existe: el aviso, y la dirección también lo pierde.
  await L.goto(page, `${DOCS}?doc=noexiste0000000000000000`);
  L.check("ENLACE: ?doc= de uno que no existe avisa", await page.getByText("Ese documento ya no está en la Documentación").first().waitFor({ timeout: 8000 }).then(() => true, () => false));
  await L.eqEventually("ENLACE: y la dirección lo pierde", async () => docParam(), null);
  L.assertNoErrors("ENLACE", [s]);
}

// --- Fijar: «Notas generales» ------------------------------------------------------------------------------------------
if (only.includes("fijar") && noteId) {
  L.scenario("fijar: menú ⋯ → «Notas generales»; el visor la quita");
  await L.q(`INSERT INTO "ProjectDocument"(id,"projectId",name,"mimeType",size,kind,"createdById","updatedAt","noteContent") VALUES ('e2enotaotra',$1,'Otra nota','text/markdown',4,'MARKDOWN',$2,NOW(),'otra')`, [p.id, admin.id]);
  await gotoDocs(page);
  await rowMenu(page, noteId).press("Enter");
  await page.getByTestId("doc-pin-btn").press("Enter");
  const pinned = page.getByTestId("docs-pinned-list");
  await L.checkEventually("FIJAR: sale en «Notas generales»", async () => (await pinned.locator(`[data-doc-open="${noteId}"]`).count()) === 1);
  await L.eqEventually("FIJAR: el foco sigue en su «⋯», en la lista de arriba", () => page.evaluate(() => [document.activeElement?.getAttribute("data-doc-menu"), !!document.activeElement?.closest("[data-testid=docs-pinned-list]")]), [noteId, true]);
  L.check("FIJAR: la sección tiene su título", await page.getByRole("heading", { name: "Notas generales" }).isVisible());
  L.eq("FIJAR: la otra nota sigue en la lista de abajo", await page.getByTestId("docs-list").locator(`[data-doc-open="e2enotaotra"]`).count(), 1);
  L.check("FIJAR: queda en la base", !!(await noteById(noteId))?.pinnedAt);
  await openById(page, noteId);
  const pinBtn = U.dialog(page).getByTestId("doc-viewer-pin");
  L.eq("FIJAR: el botón del visor dice que la quita (sin aria-pressed)", [await pinBtn.getAttribute("aria-label"), await pinBtn.getAttribute("aria-pressed")], ["Quitar de «Notas generales»", null]);
  await pinBtn.press("Enter");
  await L.checkEventually("FIJAR: desde el visor se quita", async () => !(await noteById(noteId))?.pinnedAt);
  await L.eqEventually("FIJAR: el botón, que ahora la fija, conserva el foco", () => page.evaluate(() => [document.activeElement?.getAttribute("data-testid"), document.activeElement?.getAttribute("aria-label")]), ["doc-viewer-pin", "Fijar en «Notas generales»"]);
  await closeViewer(page);
  await L.eqEventually("FIJAR: al cerrar el visor, el foco vuelve a su fila", () => page.evaluate(() => document.activeElement?.getAttribute("data-doc-open")), noteId);
  await L.checkEventually("FIJAR: sin fijadas no hay sección", async () => (await page.getByTestId("docs-pinned-list").count()) === 0);
  // Creada un día y editada otro: la fila y el visor dicen las dos fechas.
  const [{ createdAt, updatedAt }] = await L.q(`SELECT "createdAt"::text AS "createdAt", "updatedAt"::text AS "updatedAt" FROM "ProjectDocument" WHERE id=$1`, [noteId]);
  await L.q(`UPDATE "ProjectDocument" SET "createdAt"='2026-01-05 12:00', "updatedAt"='2026-02-10 12:00' WHERE id=$1`, [noteId]);
  await gotoDocs(page);
  const noteRow = page.locator(`[data-doc-open="${noteId}"]`);
  L.check("FECHAS: la fila de una nota editada dice cuándo se cambió", /cambiada el 10\b/.test(await noteRow.innerText()), await noteRow.innerText());
  await noteRow.click();
  await L.checkEventually("FECHAS: el visor, también", async () => /cambiada el 10\b/.test(await U.dialog(page).innerText()));
  await closeViewer(page);
  await L.q(`UPDATE "ProjectDocument" SET "createdAt"=$2::timestamp, "updatedAt"=$3::timestamp WHERE id=$1`, [noteId, createdAt, updatedAt]);
  L.assertNoErrors("FIJAR", [s]);
}

// --- Buscar en el texto -------------------------------------------------------------------------------------------------
if (only.includes("buscar") && noteId) {
  L.scenario("buscar: por una palabra del texto, sin tildes ni mayúsculas");
  await gotoDocs(page);
  const search = page.getByLabel("Buscar documentos");
  L.eq("BUSCAR: el buscador avisa de que mira también las notas", await search.getAttribute("placeholder"), "Buscar por nombre o en las notas…");
  await search.fill("CANCION");
  await L.checkEventually("BUSCAR: «CANCION» encuentra la nota que dice «Canción»", async () => (await page.locator(`[data-doc-open="${noteId}"]`).count()) === 1 && (await page.locator(`[data-doc-open="e2enotaotra"]`).count()) === 0);
  await search.fill("palabra que no está");
  await L.checkEventually("BUSCAR: otra palabra no la encuentra", async () => (await page.locator(`[data-doc-open="${noteId}"]`).count()) === 0);
  // Mientras llega la búsqueda en las notas, y si falla, no se dice que no hay nada.
  let release;
  const gate = new Promise((r) => { release = r; });
  const cut = async (route) => {
    if (route.request().method() !== "POST" || !route.request().headers()["next-action"]) return route.fallback();
    await gate;
    await route.abort("connectionreset").catch(() => {});
  };
  await page.route("**/docs**", cut);
  await search.fill("cancion");
  await L.checkEventually("BUSCAR: mientras busca en las notas, lo dice", async () => (await page.getByText("Buscando en las notas…").count()) === 1 && (await page.getByText("Ningún documento coincide").count()) === 0);
  release();
  await L.checkEventually("BUSCAR: si falla, dice que no se ha buscado en las notas", async () => (await page.getByTestId("docs-notes-not-searched").count()) === 1 && (await page.getByText("Ningún documento coincide").count()) === 0);
  await page.unroute("**/docs**", cut);
  await search.fill("otra");
  await L.checkEventually("BUSCAR: por el nombre, como siempre", async () => (await page.locator(`[data-doc-open="e2enotaotra"]`).count()) === 1);
  // Ronda 94: la nota abierta desde los resultados deja de tener la palabra: al cerrarla, tampoco sale.
  const original = (await noteById(noteId)).noteContent;
  const rewrite = async (text) => {
    await page.locator(`[data-doc-open="${noteId}"]`).first().click();
    await U.dialog(page).getByTestId("note-edit").click();
    await editorBox(page).fill(text);
    await L.checkEventually("BUSCAR: la nota se guarda", async () => (await noteById(noteId)).noteContent === text, { timeout: 10000 });
    await closeViewer(page);
  };
  await search.fill("cancion");
  await L.checkEventually("BUSCAR: la palabra está en la nota", async () => (await page.locator(`[data-doc-open="${noteId}"]`).count()) === 1);
  await rewrite(original.replace(/canción/gi, "Tonadilla"));
  await L.checkEventually("BUSCAR: quitada la palabra de la nota, deja de salir", async () => (await page.locator(`[data-doc-open="${noteId}"]`).count()) === 0 && (await page.getByText("Ningún documento coincide").count()) === 1);
  L.eq("BUSCAR: lo buscado sigue escrito", await search.inputValue(), "cancion");
  await search.fill("tonadilla");
  await L.checkEventually("BUSCAR: y sale por la palabra nueva", async () => (await page.locator(`[data-doc-open="${noteId}"]`).count()) === 1);
  await rewrite(original);
  // Los de la búsqueda cortada a propósito.
  s.errors.splice(0, s.errors.length, ...s.errors.filter((e) => !/Failed to fetch|ERR_CONNECTION_RESET|net::/i.test(e)));
  L.assertNoErrors("BUSCAR", [s]);
}

// --- El nombre cambiado por otra persona (ronda 94) --------------------------------------------------------------------
if (only.includes("titulo") && noteId) {
  L.scenario("titulo: la nota abierta se pone al día si otra persona le cambia el nombre");
  const before = (await noteById(noteId)).name;
  const rename = (name) => L.q(`UPDATE "ProjectDocument" SET name=$2 WHERE id=$1`, [noteId, name]);
  const heading = () => U.dialog(page).locator("h2, h3").first().textContent().then((text) => text.trim());
  const comeBack = async () => {
    await page.evaluate(() => { const now = Date.now; Date.now = () => now() + 61_000; });
    await page.evaluate(() => { window.dispatchEvent(new Event("focus")); document.dispatchEvent(new Event("visibilitychange")); });
  };
  await openById(page, noteId);
  L.check("TITULO: de entrada, el suyo", (await heading()).includes(before), await heading());
  await rename("Nombre de otra persona");
  await comeBack();
  await L.checkEventually("TITULO: al volver a la pestaña, el nuevo", async () => { const text = await heading(); return [text.includes("Nombre de otra persona"), text]; });
  // Con el lápiz ya pulsado: no se pisa lo que se está escribiendo, y guardar sin tocarlo no deshace el cambio de la otra persona.
  await U.dialog(page).getByRole("button", { name: "Renombrar", exact: true }).click();
  const input = U.dialog(page).locator("form input").first();
  await rename("Otro nombre más");
  await comeBack();
  await sleep(1500);
  L.eq("TITULO: con el lápiz pulsado, lo del campo se queda", await input.inputValue(), "Nombre de otra persona");
  await input.press("Enter");
  await L.checkEventually("TITULO: guardar sin tocarlo deja el nombre de la otra persona", async () => { const text = await heading(); return [text.includes("Otro nombre más"), text]; });
  L.eq("TITULO: … también en la base", (await noteById(noteId)).name, "Otro nombre más");
  await rename(before);
  await closeViewer(page);
  L.assertNoErrors("TITULO", [s]);
}

// --- Conflicto: dos pestañas a la vez ---------------------------------------------------------------------------------
if (only.includes("conflicto") && noteId) {
  L.scenario("conflicto: dos pestañas editan la misma nota");
  const s2 = await L.session();
  const p2 = s2.page;
  for (const pg of [page, p2]) {
    await openById(pg, noteId);
    await U.dialog(pg).getByTestId("note-edit").click();
    await editorBox(pg).waitFor();
  }
  // La primera escribe y guarda.
  const a = editorBox(page);
  await a.press("Control+End");
  await a.pressSequentially(" Cambio de A.", { delay: 5 });
  await L.waitFor(async () => (await status(page).textContent())?.trim() === "Guardado", { timeout: 10000 });
  const afterA = (await noteById(noteId)).noteContent;
  // La segunda, que abrió antes de ese guardado, escribe: aviso en vez de pisar.
  const b = editorBox(p2);
  await b.press("Control+End");
  await b.pressSequentially(" Cambio de B.", { delay: 5 });
  const notice = U.dialog(p2).getByTestId("note-conflict");
  await notice.waitFor({ timeout: 10000 });
  L.check("CONFLICTO: aviso «Esta nota ha cambiado en otra pestaña o por otra persona…»", (await notice.textContent())?.includes("Esta nota ha cambiado en otra pestaña o por otra persona"));
  L.check("CONFLICTO: el aviso se lleva el foco", await notice.evaluate((el) => el === document.activeElement));
  L.eq("CONFLICTO: no se ha pisado el texto de A", (await noteById(noteId)).noteContent, afterA);
  await notice.getByText("Ver la otra versión").click();
  L.check("CONFLICTO: se ve la versión de A", (await notice.locator("pre").textContent())?.includes("Cambio de A."));
  await notice.getByRole("button", { name: "Quedarme con la mía" }).click();
  await L.checkEventually("CONFLICTO: «Quedarme con la mía» guarda lo de B", async () => (await noteById(noteId)).noteContent?.endsWith("Cambio de B."), { timeout: 10000 });
  L.eq("CONFLICTO: el aviso desaparece", await U.dialog(p2).getByTestId("note-conflict").count(), 0);
  await closeViewer(p2);
  await closeViewer(page);
  L.assertNoErrors("CONFLICTO", [s, s2]);
  await s2.ctx.close();
}

// --- Editor con barra (modo visual) -------------------------------------------------------------------------------------
if (only.includes("visual")) {
  L.scenario("visual: con el editor con barra también se guarda");
  await L.q(`UPDATE "User" SET "editorMode"='WYSIWYG' WHERE id=$1`, [admin.id]);
  const s3 = await L.session();
  const p3 = s3.page;
  await gotoDocs(p3);
  await p3.getByTestId("docs-new-note").click();
  const box = U.dialog(p3).locator("[data-testid=note-editor] [contenteditable=true]").first();
  await box.waitFor({ timeout: 15000 });
  await box.click();
  await p3.keyboard.type("Nota escrita con la barra", { delay: 5 });
  await L.waitFor(async () => (await status(p3).textContent())?.trim() === "Guardado", { timeout: 10000 });
  const rows = await L.q(`SELECT "noteContent" FROM "ProjectDocument" WHERE "projectId"=$1 AND "noteContent" LIKE '%escrita con la barra%'`, [p.id]);
  L.eq("VISUAL: el texto llega a la base", rows.length, 1);
  await closeViewer(p3);
  L.assertNoErrors("VISUAL", [s3]);
  await s3.ctx.close();
  await L.q(`UPDATE "User" SET "editorMode"='MARKDOWN' WHERE id=$1`, [admin.id]);
}

// --- Papelera ----------------------------------------------------------------------------------------------------------
if (only.includes("papelera") && noteId) {
  L.scenario("papelera: enviar, ver y restaurar una nota");
  await gotoDocs(page);
  await rowMenu(page, noteId).click();
  await page.getByTestId("doc-trash-btn").click();
  await L.checkEventually("PAPELERA: en la base, en la papelera", async () => !!(await noteById(noteId))?.deletedAt);
  await L.checkEventually("PAPELERA: ya no sale en la lista", async () => (await page.locator(`[data-doc-open="${noteId}"]`).count()) === 0);
  await page.getByTestId("docs-trash-toggle").click();
  const item = page.getByTestId("docs-trash-item").filter({ hasText: "Acta semanal" });
  await item.waitFor({ timeout: 10000 });
  await item.getByRole("button", { name: /^Ver / }).click();
  await L.checkEventually("PAPELERA: se ve su texto", async () => (await U.dialog(page).locator("[data-testid=doc-markdown]").textContent())?.includes("Cambio de B."));
  await U.dialog(page).getByRole("button", { name: "Restaurar" }).click();
  await L.checkEventually("PAPELERA: restaurada", async () => !(await noteById(noteId))?.deletedAt);
  L.assertNoErrors("PAPELERA", [s]);
}

await s.ctx.close();
await L.q(`DELETE FROM "ProjectDocument" WHERE "projectId"=$1`, [p.id]);
await L.closeBrowser(); await L.closeDb();
const failed = L.results.filter((r) => !r.pass);
console.log(`\n${L.results.length - failed.length}/${L.results.length} OK`);
for (const f of failed) console.log("FAIL", f.name, f.detail);
process.exitCode = failed.length ? 1 : 0;
