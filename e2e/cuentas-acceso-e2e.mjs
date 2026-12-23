// Una URL por tarea y pedir acceso a un proyecto (ronda 77): la tarea abierta lleva `#task=<id>` en la dirección (Atrás la
// cierra y la quita, Adelante y recargar la reabren, un cambio en vivo de otra persona no la cierra ni pierde lo escrito, abrir otra desde «Bloqueada por» deja la nueva, «Copiar enlace» copia la dirección
// absoluta) y Ctrl+clic en una tarjeta la abre en otra pestaña sin abrirla en la actual. Quien no es miembro de un proyecto
// privado y abre el enlace de una tarea ve «No tienes acceso a este proyecto» (sin el nombre del proyecto ni en el HTML ni
// en el título) y puede «Pedir acceso» (queda pedido, también tras recargar); un id que no existe es un 404. El miembro ve el
// bocadillo junto a «Avisos» y la sección «Peticiones de acceso»: «Aprobar» lo añade (el bocadillo se va y la otra persona
// entra con el mismo enlace y la tarea abierta); «Rechazar» deja a la persona con «Pedir acceso». Al final, crear una tarea
// con la respuesta del servidor perdida y reintentar deja una sola tarjeta (y una sola fila). Misma base y servidor que
// tablero-e2e.mjs:
//   cd e2e && BASE=http://localhost:3231 DATABASE_URL=$DBURL node cuentas-acceso-e2e.mjs   # PART=url,hash,typed,ctrl,noaccess,approve,reject,retry
import os from "node:os";
import * as L from "./qa/lib.mjs";
import * as U from "./qa/ui.mjs";
const SHOTS = process.env.SHOTS_DIR || os.tmpdir();
const only = (process.env.PART || "url,hash,typed,ctrl,noaccess,approve,reject,retry").split(",");

const PROJ = "acc77_proj";
const PROJ_NAME = "Reservado Zorro acc77";
const COL = "acc77_col";
const T_A = "acc77_ta";
const T_B = "acc77_tb";
const T_C = "acc77_tc";
const TITLE_A = "Tarea A acc77";
const TITLE_B = "Tarea B acc77";
const TITLE_C = "Tarea C acc77";
const TITLE_NEW = "Tarea creada con red perdida acc77";
const NOT_FOUND = "acc77noexiste";

await L.prepareUsers();
// Restos de una pasada anterior.
await L.q(`DELETE FROM "Project" WHERE id=$1`, [PROJ]);
const [admin] = await L.q(`SELECT id FROM "User" WHERE email=$1`, [L.ADMIN]);
const [second] = await L.q(`SELECT id,name FROM "User" WHERE email=$1`, [L.USER2]);
// Un proyecto privado del administrador (como miembro) al que la segunda persona no tiene acceso.
await L.q(`INSERT INTO "Project"(id,name,description,"isPrivate","privateOwnerId",position,"updatedAt") VALUES ($1,$2,'',true,$3,999980,NOW())`, [PROJ, PROJ_NAME, admin.id]);
await L.q(`INSERT INTO "Column"(id,"projectId",name,position) VALUES ($1,$2,'Pendiente',1000)`, [COL, PROJ]);
await L.q(`INSERT INTO "ProjectMember"("projectId","userId") VALUES ($1,$2)`, [PROJ, admin.id]);
const task = (id, title, pos, blockedById = null) =>
  L.q(`INSERT INTO "Task"(id,"projectId","columnId",title,"kindId",position,"createdById","blockedById","updatedAt") VALUES ($1,$2,$3,$4,'kind_funcionalidad',$5,$6,$7,NOW())`, [id, PROJ, COL, title, pos, admin.id, blockedById]);
await task(T_A, TITLE_A, 1024);
await task(T_B, TITLE_B, 2048);
await task(T_C, TITLE_C, 3072, T_B);

const taskUrl = (id) => `${L.BASE}/p/${PROJ}?task=${id}`;
const isMember = async () => (await L.q(`SELECT 1 FROM "ProjectMember" WHERE "projectId"=$1 AND "userId"=$2`, [PROJ, second.id])).length > 0;
const requestCount = async () => (await L.q(`SELECT count(*)::int n FROM "ProjectAccessRequest" WHERE "projectId"=$1 AND "userId"=$2`, [PROJ, second.id]))[0].n;
const taskParam = (page) => new URL(page.url()).searchParams.get("task");
const taskHash = (page) => new URL(page.url()).hash;
const sleep = L.sleep;
/** Abre el tablero del proyecto y espera a que esté vivo. */
async function openBoard(page, url = `${L.BASE}/p/${PROJ}`) {
  await L.goto(page, url);
  await page.locator(`[aria-label="Pendiente"]`).first().waitFor({ state: "attached", timeout: 20000 });
  await L.liveOpen(page);
}
/** Título de la tarea del detalle abierto (está en un campo, no en el texto). */
const dialogTitle = (page) => page.locator("[role=dialog]").first().getByRole("textbox", { name: "Título", exact: true }).inputValue();
const bubble = (page) => page.locator(`nav a[href="/notifications"] [data-access-requests-bubble]`);

// --- Una URL por tarea ---------------------------------------------------------------------------------------------------
if (only.includes("url")) {
  L.scenario("url: el enlace de la tarea abre el tablero con ella y «Copiar enlace» lo copia");
  const s = await L.session();
  const { page } = s;
  await s.ctx.grantPermissions(["clipboard-read", "clipboard-write"], { origin: L.BASE });
  // El enlace (?task=) abre el tablero con la tarea; la dirección suma `#task=<id>` (el fragmento no cambia la
  // clave del segmento de la página, a diferencia de ?task=) y cerrarla quita los dos (recargar no la reabre).
  await openBoard(page, taskUrl(T_A));
  await U.dialog(page).waitFor({ timeout: 15000 });
  L.check("URL: el enlace abre la tarea", (await dialogTitle(page)) === TITLE_A, page.url());
  await L.eqEventually("URL: la dirección pasa a llevar #task=", async () => taskHash(page), `#task=${T_A}`);
  await page.keyboard.press("Escape");
  await U.dialog(page).waitFor({ state: "detached", timeout: 10000 });
  await L.eqEventually("URL: al cerrarla se quita ?task=", async () => taskParam(page), null);
  await L.eqEventually("URL: y el #task=", async () => taskHash(page), "");
  // Abrir una tarea desde el tablero pone #task=<id> (conservando la búsqueda); «Atrás» la cierra y lo quita.
  await L.cardLoc(page, TITLE_A).click();
  await U.dialog(page).waitFor({ timeout: 10000 });
  await L.eqEventually("URL: abrir desde el tablero pone #task=", async () => taskHash(page), `#task=${T_A}`);
  await page.goBack();
  await U.dialog(page).waitFor({ state: "detached", timeout: 10000 });
  await L.eqEventually("URL: «Atrás» cierra el detalle y quita #task=", async () => taskHash(page), "");
  L.check("URL: «Atrás» se queda en el tablero", new URL(page.url()).pathname === `/p/${PROJ}`, page.url());
  // «Adelante» reabre la tarea.
  await sleep(600);
  await page.goForward();
  await U.dialog(page).waitFor({ timeout: 10000 });
  L.eq("URL: «Adelante» reabre la tarea", await dialogTitle(page), TITLE_A);
  await L.eqEventually("URL: «Adelante» deja #task=", async () => taskHash(page), `#task=${T_A}`);
  // Recargar con el fragmento la reabre.
  await page.reload();
  await page.locator(`[aria-label="Pendiente"]`).first().waitFor({ state: "attached", timeout: 20000 });
  await U.dialog(page).waitFor({ timeout: 15000 });
  L.eq("URL: recargar con #task= reabre la tarea", await dialogTitle(page), TITLE_A);
  await page.keyboard.press("Escape");
  await U.dialog(page).waitFor({ state: "detached", timeout: 10000 });
  await L.eqEventually("URL: cerrada la recargada se quita #task=", async () => taskHash(page), "");
  // Con otra búsqueda (?vista=lista) se conserva.
  await L.goto(page, `${L.BASE}/p/${PROJ}?vista=lista`);
  await page.getByText(TITLE_A, { exact: true }).first().click();
  await U.dialog(page).waitFor({ timeout: 10000 });
  await L.eqEventually("URL: con ?vista= abre #task= sin perder la búsqueda", async () => [new URL(page.url()).search, taskHash(page)], ["?vista=lista", `#task=${T_A}`]);
  await page.keyboard.press("Escape");
  await U.dialog(page).waitFor({ state: "detached", timeout: 10000 });
  await page.evaluate(() => localStorage.clear()); // la vista de lista queda guardada
  // Un fragmento a una tarea que no está: el aviso de siempre y ninguna tarea abierta.
  await openBoard(page, `${L.BASE}/p/${PROJ}#task=${NOT_FOUND}`);
  await page.getByText("La tarea no existe, está archivada o no tienes acceso").first().waitFor({ timeout: 10000 });
  L.eq("URL: #task= de una tarea que no está no abre nada", await U.dialog(page).count(), 0);
  // Con la tarea abierta y algo escrito, un cambio en vivo de otra persona en otra tarjeta no cierra el detalle ni pierde lo
  // escrito (ronda 77: con ?task= Next volvía a montar el tablero en el siguiente refresco).
  await openBoard(page, `${L.BASE}/p/${PROJ}`);
  await L.cardLoc(page, TITLE_A).click();
  await U.dialog(page).waitFor({ timeout: 10000 });
  const titleBox = U.dialog(page).getByRole("textbox", { name: "Título", exact: true });
  await titleBox.fill(`${TITLE_A} escrito`);
  const other = await L.session();
  await openBoard(other.page);
  await L.cardLoc(other.page, TITLE_B).click();
  await U.dialog(other.page).waitFor({ timeout: 10000 });
  const otherTitle = U.dialog(other.page).getByRole("textbox", { name: "Título", exact: true });
  await otherTitle.fill(`${TITLE_B} cambiado`);
  await otherTitle.press("Tab");
  await L.checkEventually("URL: la otra persona cambia la tarjeta B", async () => {
    const [r] = await L.q(`SELECT title FROM "Task" WHERE id=$1`, [T_B]);
    return [r.title === `${TITLE_B} cambiado`, r.title];
  });
  await L.checkEventually("URL: el cambio llega al tablero de la primera", async () => [(await L.cardLoc(page, `${TITLE_B} cambiado`).count()) === 1, ""], { timeout: 15000 });
  await sleep(1500);
  L.eq("URL: el detalle sigue abierto tras el cambio en vivo", await U.dialog(page).count(), 1);
  L.eq("URL: y lo escrito sigue ahí", await titleBox.inputValue(), `${TITLE_A} escrito`);
  L.eq("URL: y la dirección conserva #task=", taskHash(page), `#task=${T_A}`);
  await L.q(`UPDATE "Task" SET title=$2 WHERE id=$1`, [T_B, TITLE_B]);
  L.assertNoErrors("URL otra persona", [other]);
  await other.ctx.close();
  // Se deja lo escrito como estaba y se cierra (si no, el borrador reabriría la tarea al recargar).
  await titleBox.fill(TITLE_A);
  await page.keyboard.press("Escape");
  await U.dialog(page).waitFor({ state: "detached", timeout: 10000 });
  await page.evaluate(() => localStorage.clear());
  // «Copiar enlace» sigue dando ?task= (lo entiende el servidor para la pantalla sin acceso).
  await openBoard(page, `${L.BASE}/p/${PROJ}`);
  await L.cardLoc(page, TITLE_A).click();
  await U.dialog(page).waitFor({ timeout: 10000 });
  await U.dialog(page).getByRole("button", { name: "Copiar enlace" }).click();
  await L.checkEventually("URL: «Copiar enlace» copia la dirección absoluta", async () => {
    const text = await page.evaluate(() => navigator.clipboard.readText());
    return [text === taskUrl(T_A), text];
  });
  // «Bloqueada por»: abrir la tarea que bloquea deja su #task=.
  await openBoard(page, taskUrl(T_C));
  await U.dialog(page).waitFor({ timeout: 15000 });
  await U.dialog(page).locator("[data-blocker-picker]").getByRole("button", { name: TITLE_B }).click();
  await L.checkEventually("URL: abrir otra desde «Bloqueada por» la muestra", async () => [(await dialogTitle(page)) === TITLE_B, await dialogTitle(page)]);
  await L.eqEventually("URL: y la dirección lleva la de la nueva", async () => taskHash(page), `#task=${T_B}`);
  await U.dialog(page).getByRole("button", { name: "Copiar enlace" }).click();
  await L.checkEventually("URL: «Copiar enlace» copia la de la nueva", async () => {
    const text = await page.evaluate(() => navigator.clipboard.readText());
    return [text === taskUrl(T_B), text];
  });
  L.assertNoErrors("URL", [s]);
  await s.ctx.close();
}

// --- Sin sesión y sin acceso con el fragmento ------------------------------------------------------------------------------
if (only.includes("hash")) {
  L.scenario("hash: #task= sin sesión (el login vuelve a la tarea) y sin acceso («Pedir acceso» la toma del fragmento)");
  await L.q(`DELETE FROM "ProjectAccessRequest" WHERE "projectId"=$1`, [PROJ]);
  const b = await L.getBrowser();
  // Sin sesión: el proxy manda a /login?next=… y el navegador conserva el fragmento; al entrar vuelve a la tarea.
  const ctx = await b.newContext({ viewport: { width: 1500, height: 900 }, locale: "es-ES" });
  const page = await ctx.newPage();
  await page.goto(`${L.BASE}/p/${PROJ}#task=${T_A}`);
  await page.waitForURL(/\/login/, { timeout: 20000 });
  L.check("HASH: el login conserva el fragmento", new URL(page.url()).hash === `#task=${T_A}`, page.url());
  await page.fill("#email", L.ADMIN);
  await page.fill("#password", L.PASSWORD);
  await page.click("button[type=submit]");
  await page.waitForURL(/\/p\//, { timeout: 20000 });
  await U.dialog(page).waitFor({ timeout: 20000 });
  L.eq("HASH: tras entrar, la tarea del fragmento está abierta", await dialogTitle(page), TITLE_A);
  L.eq("HASH: y la dirección la lleva", taskHash(page), `#task=${T_A}`);
  // Con la sesión ya abierta (se entró en otra pestaña), recargar el acceso lleva a la página que tenía pendiente.
  const target = `/p/${PROJ}?task=${T_B}`;
  await page.goto(`${L.BASE}/login?next=${encodeURIComponent(target)}`);
  await L.eqEventually("HASH: con sesión, /login?next=… abre esa página", async () => new URL(page.url()).pathname, `/p/${PROJ}`);
  // Sesión cerrada desde otro sitio: la cookie sigue en el navegador y el acceso recuerda igualmente la página.
  await L.q(`DELETE FROM "Session" WHERE "userId"=(SELECT id FROM "User" WHERE email=$1)`, [L.ADMIN]);
  await page.goto(L.BASE + target);
  await page.waitForURL(/\/login/, { timeout: 20000 });
  L.eq("HASH: con la sesión cerrada desde otro sitio, el acceso recuerda la página", new URL(page.url()).searchParams.get("next"), target);
  await ctx.close();
  // Con sesión y sin acceso: «Pedir acceso» apunta la tarea del fragmento.
  const guest = await L.session({ email: L.USER2 });
  await L.goto(guest.page, `${L.BASE}/p/${PROJ}#task=${T_B}`);
  await guest.page.getByRole("button", { name: "Pedir acceso" }).click();
  await guest.page.getByText("Ya has pedido acceso", { exact: false }).waitFor({ timeout: 15000 });
  L.eq("HASH: la petición lleva la tarea del fragmento", (await L.q(`SELECT "taskId" FROM "ProjectAccessRequest" WHERE "projectId"=$1 AND "userId"=$2`, [PROJ, second.id])).map((r) => r.taskId), [T_B]);
  await L.q(`DELETE FROM "ProjectAccessRequest" WHERE "projectId"=$1`, [PROJ]);
  L.assertNoErrors("HASH", [guest]);
  await guest.ctx.close();
}

// --- #task= cambiado a mano en la barra de direcciones (ronda 80) -----------------------------------------------------------
if (only.includes("typed")) {
  L.scenario("typed: cambiar a mano el #task= de la dirección en la misma página abre esa tarea");
  const s = await L.session();
  const { page } = s;
  await openBoard(page);
  // Asignar location.hash es lo mismo que escribirlo en la barra: una entrada nueva del historial, sin estado.
  await page.evaluate((id) => { window.location.hash = `task=${id}`; }, T_A);
  await U.dialog(page).waitFor({ timeout: 20000 });
  L.eq("TYPED: sin tarea abierta, abre la del fragmento", await dialogTitle(page), TITLE_A);
  await page.waitForTimeout(800);
  await page.evaluate((id) => { window.location.hash = `task=${id}`; }, T_B);
  await L.eqEventually("TYPED: con otra abierta, pasa a la del fragmento", () => dialogTitle(page), TITLE_B);
  await L.eqEventually("TYPED: la dirección sigue con su fragmento", async () => taskHash(page), `#task=${T_B}`);
  await page.keyboard.press("Escape");
  await L.eqEventually("TYPED: Esc la cierra", () => U.dialog(page).count(), 0);
  await page.waitForTimeout(800);
  L.eq("TYPED: y no se vuelve a abrir sola", await U.dialog(page).count(), 0);
  await page.evaluate(() => { window.location.hash = "task=noexiste123"; });
  await L.checkEventually("TYPED: una tarea que no está avisa y no abre nada", async () => (await page.getByText("La tarea no existe, está archivada o no tienes acceso").count()) > 0 && (await U.dialog(page).count()) === 0);
  L.assertNoErrors("TYPED", [s]);
  await s.ctx.close();
}

// --- Ctrl+clic ------------------------------------------------------------------------------------------------------------
if (only.includes("ctrl")) {
  L.scenario("ctrl: Ctrl+clic abre la tarea en otra pestaña");
  const s = await L.session();
  const { page } = s;
  await openBoard(page);
  const [popup] = await Promise.all([s.ctx.waitForEvent("page", { timeout: 15000 }), L.cardLoc(page, TITLE_A).click({ modifiers: ["Control"] })]);
  await popup.waitForURL((u) => u.searchParams.get("task") === T_A || u.hash === `#task=${T_A}`, { timeout: 20000 });
  await popup.locator("[role=dialog]").first().waitFor({ timeout: 20000 });
  L.check("CTRL: la pestaña nueva tiene la tarea abierta", (await dialogTitle(popup)) === TITLE_A, popup.url());
  await L.eqEventually("CTRL: la dirección de la pestaña nueva es la de la tarea (#task=)", async () => popup.url(), `${L.BASE}/p/${PROJ}?task=${T_A}#task=${T_A}`);
  L.eq("CTRL: la pestaña actual no abre el diálogo", await U.dialog(page).count(), 0);
  L.eq("CTRL: ni cambia su dirección", taskParam(page), null);
  await popup.close();
  L.assertNoErrors("CTRL", [s]);
  await s.ctx.close();
}

// --- Sin acceso: pedirlo ----------------------------------------------------------------------------------------------------
if (only.includes("noaccess")) {
  L.scenario("noaccess: enlace de un proyecto privado sin ser miembro");
  await L.q(`DELETE FROM "ProjectAccessRequest" WHERE "projectId"=$1`, [PROJ]);
  const s = await L.session({ email: L.USER2 });
  const { page } = s;
  const res = await L.goto(page, taskUrl(T_A));
  const heading = page.getByRole("heading", { name: "No tienes acceso a este proyecto" });
  await heading.waitFor({ timeout: 20000 });
  const html = await res.text();
  L.check("NOACCESS: pantalla «No tienes acceso a este proyecto»", await heading.isVisible());
  L.check("NOACCESS: el HTML no lleva el nombre del proyecto", !html.includes(PROJ_NAME) && !html.includes("Zorro acc77"));
  L.check("NOACCESS: ni el título de la tarea", !html.includes(TITLE_A));
  L.check("NOACCESS: el título de la página no lleva el nombre", !(await page.title()).includes("Zorro"), await page.title());
  L.check("NOACCESS: no se ve el nombre en la pantalla", !(await page.locator("body").innerText()).includes("Zorro"));
  await page.screenshot({ path: `${SHOTS}/r77-sin-acceso.png` });
  await page.getByRole("button", { name: "Pedir acceso" }).click();
  const done = page.getByText("Ya has pedido acceso", { exact: false });
  await done.waitFor({ timeout: 15000 });
  L.check("NOACCESS: «Ya has pedido acceso…»", await done.isVisible(), await done.innerText());
  L.eq("NOACCESS: una petición en la base, con la tarea del enlace", (await L.q(`SELECT "taskId" FROM "ProjectAccessRequest" WHERE "projectId"=$1 AND "userId"=$2`, [PROJ, second.id])).map((r) => r.taskId), [T_A]);
  await L.goto(page, taskUrl(T_A));
  await page.getByText("Ya has pedido acceso", { exact: false }).waitFor({ timeout: 20000 });
  L.eq("NOACCESS: tras recargar, sigue «Ya has pedido acceso…» (sin botón)", await page.getByRole("button", { name: "Pedir acceso" }).count(), 0);
  // Un proyecto que no existe: 404.
  const missing = await L.goto(page, `${L.BASE}/p/${NOT_FOUND}?task=${T_A}`);
  await page.getByText("La página no existe o no tienes acceso.").waitFor({ timeout: 20000 });
  L.check("NOACCESS: un proyecto inexistente da la página 404", await page.getByText("No encontrado", { exact: true }).isVisible(), String(missing.status()));
  L.eq("NOACCESS: y no enseña la pantalla de acceso", await page.getByRole("heading", { name: "No tienes acceso a este proyecto" }).count(), 0);
  L.assertNoErrors("NOACCESS", [s].map((x) => ({ errors: x.errors.filter((e) => !/404/.test(e)) })));
  await s.ctx.close();
}

// --- El miembro aprueba ---------------------------------------------------------------------------------------------------
if (only.includes("approve")) {
  L.scenario("approve: el miembro aprueba la petición");
  await L.q(`DELETE FROM "ProjectMember" WHERE "projectId"=$1 AND "userId"=$2`, [PROJ, second.id]);
  await L.q(`DELETE FROM "ProjectAccessRequest" WHERE "projectId"=$1`, [PROJ]);
  const guest = await L.session({ email: L.USER2 });
  await L.goto(guest.page, taskUrl(T_A));
  await guest.page.getByRole("button", { name: "Pedir acceso" }).click();
  await L.checkEventually("APPROVE: la petición queda pedida", async () => (await requestCount()) === 1);
  const s = await L.session();
  const { page } = s;
  await openBoard(page);
  await bubble(page).waitFor({ timeout: 20000 });
  L.eq("APPROVE: el bocadillo junto a «Avisos» lleva «1»", (await bubble(page).innerText()).trim(), "1");
  await L.goto(page, `${L.BASE}/notifications`);
  const panel = page.locator("[data-access-requests]");
  await panel.waitFor({ timeout: 20000 });
  L.check("APPROVE: «Peticiones de acceso» en Avisos", (await panel.getByRole("heading", { name: /Peticiones de acceso/ }).count()) === 1);
  L.check("APPROVE: dice quién pide acceso y a qué proyecto", (await panel.innerText()).includes(`${second.name} pide acceso a «${PROJ_NAME}»`), await panel.innerText());
  await page.screenshot({ path: `${SHOTS}/r77-peticiones.png` });
  await panel.getByRole("button", { name: "Aprobar" }).click();
  await L.checkEventually("APPROVE: la persona pasa a ser miembro", isMember);
  await L.checkEventually("APPROVE: la petición se borra", async () => (await requestCount()) === 0);
  await L.eqEventually("APPROVE: la sección desaparece", () => page.locator("[data-access-requests]").count(), 0);
  await L.eqEventually("APPROVE: el bocadillo desaparece", () => bubble(page).count(), 0);
  // La otra persona recarga el enlace y entra con la tarea abierta.
  await openBoard(guest.page, taskUrl(T_A));
  await U.dialog(guest.page).waitFor({ timeout: 20000 });
  L.check("APPROVE: con el mismo enlace entra y ve la tarea abierta", (await dialogTitle(guest.page)) === TITLE_A && taskHash(guest.page) === `#task=${T_A}`, guest.page.url());
  // Navegación sin recarga desde Avisos (router.push): el aviso «… te ha dado acceso a …» abre la tarea del enlace.
  await guest.page.goto(`${L.BASE}/notifications`);
  const granted = guest.page.getByText(/te ha dado acceso a/).first();
  await granted.waitFor({ timeout: 15000 });
  await granted.click();
  await U.dialog(guest.page).waitFor({ timeout: 20000 });
  L.check("APPROVE: desde Avisos (sin recargar) se abre la tarea del enlace", (await dialogTitle(guest.page)) === TITLE_A, guest.page.url());
  L.assertNoErrors("APPROVE", [s, guest]);
  await s.ctx.close();
  await guest.ctx.close();
}

// --- El miembro rechaza ---------------------------------------------------------------------------------------------------
if (only.includes("reject")) {
  L.scenario("reject: el miembro rechaza otra petición");
  // (v1.82) Pedir acceso tiene un tope de 3 por hora por persona y los escenarios anteriores ya gastan los de la segunda:
  // aquí pide una tercera persona, creada para el escenario (copia del administrador, como la segunda en prepareUsers)
  // y quitada al terminar para que las demás suites sigan viendo dos personas.
  const THIRD = "qa_user_3";
  const dropThird = () => L.q(`DELETE FROM "User" WHERE id=$1`, [THIRD]);
  await dropThird();
  const [a] = await L.q(`SELECT * FROM "User" WHERE email=$1`, [L.ADMIN]);
  const cols = Object.keys(a).filter((c) => !["id", "email", "name", "googleSub"].includes(c));
  await L.q(`INSERT INTO "User" (id,email,name,${cols.map((c) => `"${c}"`).join(",")}) VALUES ($1,'qa3@example.com','Tercera Persona',${cols.map((_, i) => `$${i + 2}`).join(",")})`, [THIRD, ...cols.map((c) => a[c])]);
  // Miembro de los demás proyectos (al entrar, «/» lleva a uno de ellos), no del de la prueba.
  await L.q(`INSERT INTO "ProjectMember"("projectId","userId") SELECT id,$1 FROM "Project" WHERE id<>$2`, [THIRD, PROJ]);
  const rows = () => L.q(`SELECT "rejectedAt" FROM "ProjectAccessRequest" WHERE "projectId"=$1 AND "userId"=$2`, [PROJ, THIRD]);
  const notices = async () => (await L.q(`SELECT count(*)::int n FROM "Notification" WHERE type='ACCESS_REQUEST' AND "actorId"=$1`, [THIRD]))[0].n;
  const guest = await L.session({ email: "qa3@example.com" });
  await L.goto(guest.page, taskUrl(T_B));
  await guest.page.getByRole("button", { name: "Pedir acceso" }).click();
  await guest.page.getByText("Ya has pedido acceso", { exact: false }).waitFor({ timeout: 15000 });
  await L.checkEventually("REJECT: la petición avisa a los miembros", async () => (await notices()) > 0);
  const s = await L.session();
  const { page } = s;
  await L.goto(page, `${L.BASE}/notifications`);
  const panel = page.locator("[data-access-requests]");
  await panel.waitFor({ timeout: 20000 });
  await panel.getByRole("button", { name: "Rechazar" }).click();
  await L.checkEventually("REJECT: la petición queda rechazada (se conserva con la fecha del rechazo)", async () => { const r = await rows(); return r.length === 1 && r[0].rejectedAt !== null; });
  L.eq("REJECT: sus avisos desaparecen", await notices(), 0);
  L.check("REJECT: la persona no es miembro", (await L.q(`SELECT 1 FROM "ProjectMember" WHERE "projectId"=$1 AND "userId"=$2`, [PROJ, THIRD])).length === 0);
  await L.eqEventually("REJECT: el bocadillo desaparece", () => bubble(page).count(), 0);
  await L.goto(guest.page, taskUrl(T_B));
  await guest.page.getByRole("button", { name: "Pedir acceso" }).waitFor({ timeout: 20000 });
  L.check("REJECT: la persona vuelve a ver «Pedir acceso»", await guest.page.getByRole("button", { name: "Pedir acceso" }).isVisible());
  L.eq("REJECT: sin «Ya has pedido acceso…»", await guest.page.getByText("Ya has pedido acceso", { exact: false }).count(), 0);
  // Pedir otra vez antes de 24 h del rechazo: vuelve a estar pendiente, pero sin avisar otra vez.
  await guest.page.getByRole("button", { name: "Pedir acceso" }).click();
  await guest.page.getByText("Ya has pedido acceso", { exact: false }).waitFor({ timeout: 15000 });
  await L.checkEventually("REJECT: pedir otra vez la deja pendiente", async () => { const r = await rows(); return r.length === 1 && r[0].rejectedAt === null; });
  L.eq("REJECT: pedir otra vez antes de 24 h no vuelve a avisar", await notices(), 0);
  await L.goto(page, `${L.BASE}/notifications`);
  await L.eqEventually("REJECT: la petición vuelve a «Avisos»", () => page.locator("[data-access-requests]").count(), 1);
  L.assertNoErrors("REJECT", [s, guest]);
  await s.ctx.close();
  await guest.ctx.close();
  await dropThird();
}

// --- Crear una tarea con la respuesta perdida -------------------------------------------------------------------------------
if (only.includes("retry")) {
  L.scenario("retry: crear con la respuesta del servidor perdida y reintentar");
  const s = await L.session();
  const { page } = s;
  await openBoard(page);
  let aborted = 0;
  // La petición llega al servidor (route.fetch) pero la respuesta no vuelve al navegador (abort): el envío se repite.
  await page.route((u) => u.pathname === `/p/${PROJ}`, async (route) => {
    const req = route.request();
    if (aborted === 0 && req.method() === "POST" && req.headers()["next-action"] && (req.postData() ?? "").includes(TITLE_NEW)) {
      aborted++;
      await route.fetch();
      await route.abort("connectionreset");
      return;
    }
    await route.continue();
  });
  await page.getByRole("button", { name: "Nueva tarea", exact: true }).first().click();
  const dlg = U.dialog(page);
  await dlg.waitFor({ timeout: 10000 });
  await dlg.getByRole("textbox", { name: "Título", exact: true }).fill(TITLE_NEW);
  await dlg.getByRole("button", { name: "Crear tarea" }).click();
  await L.checkEventually("RETRY: la respuesta se pierde (una vez)", async () => aborted === 1);
  await L.checkEventually("RETRY: el servidor sí la creó", async () => (await L.q(`SELECT 1 FROM "Task" WHERE title=$1`, [TITLE_NEW])).length === 1);
  // El diálogo sigue abierto con el texto: se reintenta.
  const create = page.getByRole("button", { name: "Crear tarea" });
  await create.waitFor({ timeout: 10000 });
  await L.checkEventually("RETRY: «Crear tarea» vuelve a estar disponible", () => create.isEnabled());
  await create.click();
  await dlg.waitFor({ state: "detached", timeout: 20000 });
  await L.eqEventually("RETRY: una sola tarjeta", () => page.locator("[data-task-card]").filter({ hasText: TITLE_NEW }).count(), 1);
  L.eq("RETRY: una sola fila en la base", (await L.q(`SELECT count(*)::int n FROM "Task" WHERE title=$1`, [TITLE_NEW]))[0].n, 1);
  // Y sigue siendo una tras recargar.
  await openBoard(page);
  L.eq("RETRY: tras recargar, una sola tarjeta", await page.locator("[data-task-card]").filter({ hasText: TITLE_NEW }).count(), 1);
  L.assertNoErrors("RETRY", [{ errors: s.errors.filter((e) => !/ERR_CONNECTION_RESET|Failed to load resource|Failed to fetch/i.test(e)) }]);
  await s.ctx.close();
}

await L.q(`DELETE FROM "Project" WHERE id=$1`, [PROJ]);
await L.closeBrowser(); await L.closeDb();
const failed = L.results.filter((r) => !r.pass);
console.log(`\n${L.results.length - failed.length}/${L.results.length} OK`);
for (const f of failed) console.log("FAIL", f.name, f.detail);
process.exitCode = failed.length ? 1 : 0;
