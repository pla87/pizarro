// Una URL por tarea y pedir acceso a un proyecto (ronda 77): la tarea abierta lleva `?task=<id>` en la dirección (Atrás la
// cierra y la quita, recargar la reabre, abrir otra desde «Bloqueada por» deja la nueva, «Copiar enlace» copia la dirección
// absoluta) y Ctrl+clic en una tarjeta la abre en otra pestaña sin abrirla en la actual. Quien no es miembro de un proyecto
// privado y abre el enlace de una tarea ve «No tienes acceso a este proyecto» (sin el nombre del proyecto ni en el HTML ni
// en el título) y puede «Pedir acceso» (queda pedido, también tras recargar); un id que no existe es un 404. El miembro ve el
// bocadillo junto a «Avisos» y la sección «Peticiones de acceso»: «Aprobar» lo añade (el bocadillo se va y la otra persona
// entra con el mismo enlace y la tarea abierta); «Rechazar» deja a la persona con «Pedir acceso». Al final, crear una tarea
// con la respuesta del servidor perdida y reintentar deja una sola tarjeta (y una sola fila). Misma base y servidor que
// tablero-e2e.mjs:
//   cd e2e && BASE=http://localhost:3231 DATABASE_URL=$DBURL node cuentas-acceso-e2e.mjs   # PART=url,ctrl,noaccess,approve,reject,retry
import os from "node:os";
import * as L from "./qa/lib.mjs";
import * as U from "./qa/ui.mjs";
const SHOTS = process.env.SHOTS_DIR || os.tmpdir();
const only = (process.env.PART || "url,ctrl,noaccess,approve,reject,retry").split(",");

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
  // El enlace (?task=) abre el tablero con la tarea; cerrarla quita ?task= (recargar no la reabre).
  await openBoard(page, taskUrl(T_A));
  await U.dialog(page).waitFor({ timeout: 15000 });
  L.check("URL: el enlace abre la tarea", (await dialogTitle(page)) === TITLE_A, page.url());
  await page.keyboard.press("Escape");
  await U.dialog(page).waitFor({ state: "detached", timeout: 10000 });
  await L.eqEventually("URL: al cerrarla se quita ?task=", async () => taskParam(page), null);
  // Al abrir una tarea desde el tablero la dirección no cambia (ronda 77: ?task= hacía que Next volviera a montar el
  // tablero en cada refresco y se cerraba la tarea); «Copiar enlace» da su dirección.
  await L.cardLoc(page, TITLE_A).click();
  await U.dialog(page).waitFor({ timeout: 10000 });
  L.eq("URL: abrir una tarea desde el tablero no cambia la dirección", taskParam(page), null);
  await U.dialog(page).getByRole("button", { name: "Copiar enlace" }).click();
  await L.checkEventually("URL: «Copiar enlace» copia la dirección absoluta", async () => {
    const text = await page.evaluate(() => navigator.clipboard.readText());
    return [text === taskUrl(T_A), text];
  });
  // «Bloqueada por»: abrir la tarea que bloquea y copiar su enlace.
  await openBoard(page, taskUrl(T_C));
  await U.dialog(page).waitFor({ timeout: 15000 });
  await U.dialog(page).locator("[data-blocker-picker]").getByRole("button", { name: TITLE_B }).click();
  await L.checkEventually("URL: abrir otra desde «Bloqueada por» la muestra", async () => [(await dialogTitle(page)) === TITLE_B, await dialogTitle(page)]);
  await U.dialog(page).getByRole("button", { name: "Copiar enlace" }).click();
  await L.checkEventually("URL: «Copiar enlace» copia la de la nueva", async () => {
    const text = await page.evaluate(() => navigator.clipboard.readText());
    return [text === taskUrl(T_B), text];
  });
  L.assertNoErrors("URL", [s]);
  await s.ctx.close();
}

// --- Ctrl+clic ------------------------------------------------------------------------------------------------------------
if (only.includes("ctrl")) {
  L.scenario("ctrl: Ctrl+clic abre la tarea en otra pestaña");
  const s = await L.session();
  const { page } = s;
  await openBoard(page);
  const [popup] = await Promise.all([s.ctx.waitForEvent("page", { timeout: 15000 }), L.cardLoc(page, TITLE_A).click({ modifiers: ["Control"] })]);
  await popup.waitForURL((u) => u.searchParams.get("task") === T_A, { timeout: 20000 });
  await popup.locator("[role=dialog]").first().waitFor({ timeout: 20000 });
  L.check("CTRL: la pestaña nueva tiene la tarea abierta", (await dialogTitle(popup)) === TITLE_A, popup.url());
  L.eq("CTRL: la dirección de la pestaña nueva es la de la tarea", popup.url(), taskUrl(T_A));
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
  L.check("APPROVE: con el mismo enlace entra y ve la tarea abierta", (await dialogTitle(guest.page)) === TITLE_A && taskParam(guest.page) === T_A, guest.page.url());
  L.assertNoErrors("APPROVE", [s, guest]);
  await s.ctx.close();
  await guest.ctx.close();
}

// --- El miembro rechaza ---------------------------------------------------------------------------------------------------
if (only.includes("reject")) {
  L.scenario("reject: el miembro rechaza otra petición");
  await L.q(`DELETE FROM "ProjectMember" WHERE "projectId"=$1 AND "userId"=$2`, [PROJ, second.id]);
  await L.q(`DELETE FROM "ProjectAccessRequest" WHERE "projectId"=$1`, [PROJ]);
  const guest = await L.session({ email: L.USER2 });
  await L.goto(guest.page, taskUrl(T_B));
  await guest.page.getByRole("button", { name: "Pedir acceso" }).click();
  await guest.page.getByText("Ya has pedido acceso", { exact: false }).waitFor({ timeout: 15000 });
  const s = await L.session();
  const { page } = s;
  await L.goto(page, `${L.BASE}/notifications`);
  const panel = page.locator("[data-access-requests]");
  await panel.waitFor({ timeout: 20000 });
  await panel.getByRole("button", { name: "Rechazar" }).click();
  await L.checkEventually("REJECT: la petición se borra", async () => (await requestCount()) === 0);
  L.check("REJECT: la persona no es miembro", !(await isMember()));
  await L.eqEventually("REJECT: el bocadillo desaparece", () => bubble(page).count(), 0);
  await L.goto(guest.page, taskUrl(T_B));
  await guest.page.getByRole("button", { name: "Pedir acceso" }).waitFor({ timeout: 20000 });
  L.check("REJECT: la persona vuelve a ver «Pedir acceso»", await guest.page.getByRole("button", { name: "Pedir acceso" }).isVisible());
  L.eq("REJECT: sin «Ya has pedido acceso…»", await guest.page.getByText("Ya has pedido acceso", { exact: false }).count(), 0);
  L.assertNoErrors("REJECT", [s, guest]);
  await s.ctx.close();
  await guest.ctx.close();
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
