// Ronda 49 (infraestructura): formularios de administración y de Mi perfil sin red (aviso «Sin conexión: no se ha
// guardado» en vez de la pantalla «Algo ha fallado», sin perder lo escrito), deshacer «Enviar a la papelera» de un
// documento sin red, IP del cliente que no se falsea con X-Real-IP / X-Forwarded-For sin proxy delante (TRUST_PROXY) y
// páginas legales pintadas en el servidor. Misma base y servidor que tablero-e2e.mjs (arrancado con `next start`, sin
// TRUST_PROXY). «Nuevo usuario» con datos escritos pregunta al cerrar y dos administradores que cambian la misma
// descripción del proyecto (ronda 93). Ronda 94: lo que se guardó con la respuesta perdida no se duplica tampoco tras recargar (una
// tarea, «Varias tareas», un comentario y una subtarea), y la lista de «Varias tareas» vuelve si se recarga a medias.
// Ronda 95: con dos administradores a la vez, el espacio de un proyecto, el icono de la app y borrar un tipo de tarea; y lo escrito
// en una página de dentro antes de que cargue su JavaScript no se pierde:
//   cd e2e && BASE=http://localhost:3231 DATABASE_URL=$DBURL node red-formularios-e2e.mjs
import os from "node:os";
import * as L from "./qa/lib.mjs";
const { sleep } = L;
const SHOTS = process.env.SHOTS_DIR || os.tmpdir();
const only = (process.env.PART || "admin,descartar,profile,docs,ip,legal,reintento,recargar,ajustes,choque,administradores,temprano,dentro").split(",");

const OFFLINE = "Sin conexión: no se ha guardado";
const BANNER = "Sin conexión. Lo que cambies no se guardará hasta que vuelva.";
const CRASH = "Algo ha fallado";
const NEW_EMAIL = "r49-offline@example.com";

await L.prepareUsers();
await L.cleanBoard();
await L.q(`DELETE FROM "User" WHERE email=$1`, [NEW_EMAIL]);
const p = await L.project();

/** Texto visible de la página (sin esperar). */
const bodyText = (page) => page.evaluate(() => document.body.innerText);

// --- Administración → Usuarios: crear un usuario sin red ------------------------------------------------------------
if (only.includes("admin")) {
  L.scenario("admin: «Nuevo usuario» sin red");
  // Entra como miembro (sin el segundo paso obligatorio de los administradores) y pasa a administrador ya dentro.
  const s = await L.session();
  const { page, ctx } = s;
  await L.q(`UPDATE "User" SET role='ADMIN' WHERE email=$1`, [L.ADMIN]);
  try {
    await page.goto(`${L.BASE}/admin/users`);
    await page.getByRole("button", { name: "Nuevo usuario" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Nombre").fill("Persona sin red");
    await dialog.getByLabel("Email").fill(NEW_EMAIL);
    await ctx.setOffline(true);
    await dialog.getByRole("button", { name: "Crear usuario" }).click();
    await L.eqEventually("ADMIN: sale el aviso «Sin conexión: no se ha guardado»", async () => (await bodyText(page)).includes(OFFLINE), true, { timeout: 10000 });
    const text = await bodyText(page);
    L.check("ADMIN: no sale la pantalla «Algo ha fallado»", !text.includes(CRASH));
    L.check("ADMIN: aparece el aviso fijo de sin conexión", text.includes(BANNER));
    L.eq("ADMIN: el diálogo sigue abierto con lo escrito", await dialog.getByLabel("Email").inputValue(), NEW_EMAIL);
    L.eq("ADMIN: no se ha creado nada", (await L.q(`SELECT count(*)::int n FROM "User" WHERE email=$1`, [NEW_EMAIL]))[0].n, 0);
    await page.screenshot({ path: `${SHOTS}/r49-admin-sin-red.png` });
    // Vuelve la red: el aviso fijo se va solo y el mismo formulario guarda.
    await ctx.setOffline(false);
    await L.eqEventually("ADMIN: al volver la red se quita el aviso fijo", async () => (await bodyText(page)).includes(BANNER), false, { timeout: 15000 });
    await dialog.getByRole("button", { name: "Crear usuario" }).click();
    await L.eqEventually("ADMIN: con red, el usuario se crea", async () => (await L.q(`SELECT count(*)::int n FROM "User" WHERE email=$1`, [NEW_EMAIL]))[0].n, 1, { timeout: 10000 });
    L.check("ADMIN: nunca «Algo ha fallado»", !(await bodyText(page)).includes(CRASH));
    L.assertNoErrors("ADMIN", [{ errors: s.errors.filter((e) => !/Failed to fetch|ERR_INTERNET_DISCONNECTED|net::/i.test(e)) }]);
  } finally {
    await L.q(`UPDATE "User" SET role='MEMBER' WHERE email=$1`, [L.ADMIN]);
    await L.q(`DELETE FROM "User" WHERE email=$1`, [NEW_EMAIL]);
    await ctx.close();
  }
}

// --- Administración → Usuarios: cerrar «Nuevo usuario» con datos escritos ---------------------------------------------
if (only.includes("descartar")) {
  L.scenario("descartar: «Nuevo usuario» pregunta antes de cerrar con datos escritos");
  const s = await L.session();
  const { page, ctx } = s;
  await L.q(`UPDATE "User" SET role='ADMIN' WHERE email=$1`, [L.ADMIN]);
  try {
    await page.goto(`${L.BASE}/admin/users`);
    const form = page.getByRole("dialog").filter({ has: page.locator("#u-name") });
    const ask = page.getByRole("dialog").filter({ hasText: "Has escrito los datos de una persona nueva" });
    const open = async () => { await page.getByRole("button", { name: "Nuevo usuario" }).click(); await form.waitFor(); };
    await open();
    await page.keyboard.press("Escape");
    await L.eqEventually("DESCARTAR: vacío se cierra sin preguntar", async () => [await form.count(), await ask.count()], [0, 0]);
    await open();
    await form.getByLabel("Nombre").fill("Persona a medias");
    const ways = [
      ["Escape", () => page.keyboard.press("Escape")],
      ["un clic fuera", () => page.mouse.click(5, 300)],
      ["la X", () => form.getByRole("button", { name: "Cerrar", exact: true }).click()],
      ["Cancelar", () => form.getByRole("button", { name: "Cancelar", exact: true }).click()],
    ];
    for (const [name, close] of ways) {
      await close();
      await L.eqEventually(`DESCARTAR: ${name} pregunta y no cierra`, async () => [await ask.count(), await form.count()], [1, 1]);
      if (name === "Escape") await page.screenshot({ path: `${SHOTS}/r93-nuevo-usuario-descartar.png` });
      await ask.getByRole("button", { name: "Seguir editando" }).click();
      await L.eqEventually(`DESCARTAR: ${name} y «Seguir editando»: sigue lo escrito`, async () => [await ask.count(), await form.getByLabel("Nombre").inputValue()], [0, "Persona a medias"]);
    }
    await page.keyboard.press("Escape");
    await ask.getByRole("button", { name: "Descartar cambios" }).click();
    await L.eqEventually("DESCARTAR: «Descartar cambios» cierra", async () => [await form.count(), await ask.count()], [0, 0]);
    await open();
    L.eq("DESCARTAR: y al abrirlo otra vez está vacío", await form.getByLabel("Nombre").inputValue(), "");
    L.assertNoErrors("DESCARTAR", [s]);
  } finally {
    await L.q(`UPDATE "User" SET role='MEMBER' WHERE email=$1`, [L.ADMIN]);
    await ctx.close();
  }
}

// --- Mi perfil: guardar el nombre sin red ---------------------------------------------------------------------------
if (only.includes("profile")) {
  L.scenario("profile: guardar el perfil sin red");
  const s = await L.session();
  const { page, ctx } = s;
  const [before] = await L.q(`SELECT name FROM "User" WHERE email=$1`, [L.ADMIN]);
  await page.goto(`${L.BASE}/settings`);
  const name = page.locator("#pf-name");
  await name.waitFor({ timeout: 20000 });
  await name.fill("Nombre sin red");
  await ctx.setOffline(true);
  await page.locator("form").filter({ has: name }).getByRole("button", { name: "Guardar", exact: true }).click();
  await L.eqEventually("PROFILE: «Sin conexión: no se ha guardado»", async () => (await bodyText(page)).includes(OFFLINE), true, { timeout: 10000 });
  L.check("PROFILE: no sale «Algo ha fallado»", !(await bodyText(page)).includes(CRASH));
  L.eq("PROFILE: lo escrito sigue ahí", await name.inputValue(), "Nombre sin red");
  L.eq("PROFILE: el nombre no ha cambiado", (await L.q(`SELECT name FROM "User" WHERE email=$1`, [L.ADMIN]))[0].name, before.name);
  await ctx.setOffline(false);
  // Reordenar plantillas sin red: la lista vuelve al orden guardado (se quedaba en el nuevo, que no se había guardado).
  await L.q(`DELETE FROM "ReleaseTemplate" WHERE id LIKE 'r91-%'`);
  for (const [i, n] of ["r91-a", "r91-b"].entries())
    await L.q(`INSERT INTO "ReleaseTemplate"(id,"userId",kind,name,content,position) SELECT $1,id,'HEADER',$1,'',$2 FROM "User" WHERE email=$3`, [n, 1e9 + i, L.ADMIN]);
  await page.goto(`${L.BASE}/settings?tab=plantillas`);
  await page.waitForLoadState("networkidle").catch(() => {});
  const order = () => page.locator('[aria-label^="Editar r91-"]').evaluateAll((els) => els.map((e) => e.getAttribute("aria-label")));
  await page.getByRole("button", { name: "Bajar r91-a" }).waitFor({ timeout: 20000 });
  await ctx.setOffline(true);
  await page.getByRole("button", { name: "Bajar r91-a" }).click();
  await L.eqEventually("PROFILE: reordenar plantillas sin red avisa", async () => (await bodyText(page)).includes(OFFLINE), true, { timeout: 10000 });
  await L.eqEventually("PROFILE: …y la lista vuelve al orden guardado", order, ["Editar r91-a", "Editar r91-b"]);
  await ctx.setOffline(false);
  await L.q(`DELETE FROM "ReleaseTemplate" WHERE id LIKE 'r91-%'`);
  await ctx.close();
}

// --- Documentos: deshacer «Enviar a la papelera» sin red -------------------------------------------------------------
if (only.includes("docs")) {
  L.scenario("docs: deshacer la papelera sin red");
  const [admin] = await L.q(`SELECT id FROM "User" WHERE email=$1`, [L.ADMIN]);
  await L.q(`DELETE FROM "ProjectDocument" WHERE "projectId"=$1 AND name LIKE 'r49-%'`, [p.id]);
  const s = await L.session();
  const { page, ctx } = s;
  await page.goto(`${L.BASE}/p/${p.id}/docs`);
  // El campo de subida solo funciona cuando React ha hidratado la página: con la máquina cargada, un fichero elegido
  // antes se pierde (una persona no llega a elegirlo tan rápido). Se espera a que acabe de cargar y, si aun así no
  // llega, se vuelve a elegir (como mucho tres veces).
  await page.waitForLoadState("networkidle").catch(() => {});
  const uploaded = async () => (await L.q(`SELECT count(*)::int n FROM "ProjectDocument" WHERE "projectId"=$1 AND name='r49-nota.txt' AND "deletedAt" IS NULL`, [p.id]))[0].n;
  for (let i = 0; i < 3 && (await uploaded()) === 0; i++) {
    await page.locator('input[type=file]').first().setInputFiles({ name: "r49-nota.txt", mimeType: "text/plain", buffer: Buffer.from("hola") });
    const t0 = Date.now();
    while (Date.now() - t0 < 5000 && (await uploaded()) === 0) await L.sleep(250);
  }
  await L.eqEventually("DOCS: el documento se sube", async () => (await L.q(`SELECT count(*)::int n FROM "ProjectDocument" WHERE "projectId"=$1 AND name='r49-nota.txt' AND "deletedAt" IS NULL`, [p.id]))[0].n, 1, { timeout: 15000 });
  // La papelera va en el menú «⋯» del documento.
  const more = page.getByRole("button", { name: "Más acciones de «r49-nota.txt»" });
  await more.waitFor({ timeout: 10000 });
  await more.click();
  await page.getByRole("menuitem", { name: "Enviar a la papelera" }).click();
  const undo = page.getByRole("button", { name: "Deshacer" }).last();
  await undo.waitFor({ timeout: 10000 });
  await ctx.setOffline(true);
  await undo.click();
  await L.eqEventually("DOCS: deshacer sin red avisa «Sin conexión: no se ha guardado»", async () => (await bodyText(page)).includes(OFFLINE), true, { timeout: 10000 });
  L.check("DOCS: no sale «Algo ha fallado»", !(await bodyText(page)).includes(CRASH));
  L.check("DOCS: sin promesas rechazadas sin atender", !s.errors.some((e) => /Unhandled|uncaught/i.test(e)), s.errors.join(" | "));
  await ctx.setOffline(false);
  await L.q(`DELETE FROM "ProjectDocument" WHERE "projectId"=$1 AND name LIKE 'r49-%'`, [p.id]);
  void admin;
  await ctx.close();
}

// --- IP del cliente: sin proxy delante, X-Real-IP y X-Forwarded-For no cuentan ----------------------------------------
if (only.includes("ip")) {
  L.scenario("ip: X-Real-IP / X-Forwarded-For falsas sin TRUST_PROXY");
  const b = await L.getBrowser();
  const ctx = await b.newContext({ locale: "es-ES", extraHTTPHeaders: { "x-real-ip": "203.0.113.66", "x-forwarded-for": "203.0.113.66", "x-pz-peer-ip": "203.0.113.66" } });
  const page = await ctx.newPage();
  const since = await L.dbNow();
  await L.login(page, L.ADMIN);
  const [sess] = await L.q(`SELECT s.ip FROM "Session" s JOIN "User" u ON u.id=s."userId" WHERE u.email=$1 AND s."createdAt">=$2 ORDER BY s."createdAt" DESC LIMIT 1`, [L.ADMIN, since]);
  L.check("IP: la sesión guarda la IP de la conexión, no la de las cabeceras", !!sess && !String(sess.ip).includes("203.0.113.66") && /^(127\.0\.0\.1|::1)$/.test(String(sess.ip)), String(sess?.ip));
  // El registro se guarda por tandas (cada 3 s): se espera a que aparezca el acceso.
  const loginLogs = () => L.q(`SELECT ip FROM "AppLog" WHERE "createdAt">=($1::timestamptz AT TIME ZONE 'UTC') AND action='auth.login'`, [since]);
  await L.waitFor(async () => (await loginLogs()).length > 0, { timeout: 10000 }).catch(() => {});
  const rows = await loginLogs();
  L.check("IP: el registro del acceso tampoco lleva la IP inventada", rows.length > 0 && rows.every((r) => !String(r.ip).includes("203.0.113.66")), JSON.stringify(rows.map((r) => r.ip)));
  await ctx.close();
}

// --- Páginas legales: el Markdown llega pintado y sin el código de react-markdown --------------------------------------
if (only.includes("legal")) {
  L.scenario("legal: privacidad, condiciones y licencia pintadas en el servidor");
  const b = await L.getBrowser();
  // Sin JavaScript: lo que se ve es el HTML del servidor.
  const ctx = await b.newContext({ locale: "es-ES", javaScriptEnabled: false });
  const page = await ctx.newPage();
  for (const [path, testid] of [["/privacy", "legal-privacy"], ["/terms", "legal-terms"], ["/licencia", "license"]]) {
    await page.goto(L.BASE + path);
    const box = page.locator(`[data-testid=${testid}] .prose-md`).first();
    L.check(`LEGAL ${path}: el texto llega ya pintado (encabezados y párrafos)`, (await box.locator("h1, h2, h3, p").count()) > 2);
    const html = await page.content();
    L.check(`LEGAL ${path}: sin el Markdown del navegador`, !/components_ui_Markdown|react-markdown/.test(html));
  }
  await ctx.close();
  // Con JavaScript: sin errores.
  const s = await L.getBrowser().then((br) => br.newContext({ locale: "es-ES" }));
  const pg = await s.newPage();
  const errors = [];
  pg.on("pageerror", (e) => errors.push(e.message));
  await pg.goto(L.BASE + "/privacy");
  await sleep(500);
  L.eq("LEGAL: /privacy sin errores de página", errors, []);
  await s.close();
}

// --- La respuesta se pierde (el servidor sí guarda) y la persona vuelve a pulsar: una sola alta (ronda 90) ----------
if (only.includes("reintento")) {
  L.scenario("reintento: la respuesta se pierde después de guardar");
  const s = await L.session();
  const { page, ctx } = s;
  await L.q(`DELETE FROM "Deliverable" WHERE "projectId"=$1 AND name LIKE 'r90-%'`, [p.id]);
  await L.q(`DELETE FROM "Column" WHERE "projectId"=$1 AND name LIKE 'r90-%'`, [p.id]);
  // Deja pasar la siguiente acción hasta el servidor y corta la vuelta.
  const loseNext = async () => {
    let lost = false;
    await page.route("**/*", async (route) => {
      if (lost || route.request().method() !== "POST" || !route.request().headers()["next-action"]) return route.fallback();
      lost = true;
      await route.fetch().catch(() => {});
      await route.abort("connectionreset");
    });
  };
  await page.goto(`${L.BASE}/p/${p.id}/settings?tab=tablero`);
  await page.getByRole("button", { name: "Añadir entregable" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Nombre").fill("r90-entrega");
  await loseNext();
  await dialog.getByRole("button", { name: "Añadir", exact: true }).click();
  await L.eqEventually("REINTENTO: avisa de que no hay conexión", async () => (await bodyText(page)).includes(OFFLINE), true, { timeout: 10000 });
  const count = async (table, name) => (await L.q(`SELECT count(*)::int n FROM "${table}" WHERE "projectId"=$1 AND name=$2`, [p.id, name]))[0].n;
  L.eq("REINTENTO: el servidor sí lo había guardado", await count("Deliverable", "r90-entrega"), 1);
  await page.unroute("**/*");
  await dialog.getByRole("button", { name: "Añadir", exact: true }).click();
  await dialog.waitFor({ state: "detached", timeout: 10000 });
  L.eq("REINTENTO: al repetir, sigue habiendo un solo entregable", await count("Deliverable", "r90-entrega"), 1);
  L.eq("REINTENTO: y sale una vez en la lista", await page.getByRole("button", { name: "Editar r90-entrega" }).count(), 1);
  await L.q(`DELETE FROM "Deliverable" WHERE "projectId"=$1 AND name LIKE 'r90-%'`, [p.id]);

  // «Varias tareas»: la lista entera, una sola vez.
  const tasks = (like) => L.q(`SELECT title FROM "Task" WHERE "projectId"=$1 AND title LIKE $2 ORDER BY title`, [p.id, like]).then((x) => x.map((t) => t.title));
  await L.goto(page, `${L.BASE}/p/${p.id}`);
  await page.getByRole("button", { name: "Varias tareas" }).first().click();
  await dialog.locator("#bt-text").fill("r91-uno\nr91-dos");
  for (const line of ["r91-uno", "r91-dos"]) await dialog.getByLabel(`Tipo de «${line}»`).selectOption({ index: 1 });
  await loseNext();
  await dialog.getByRole("button", { name: "Crear 2 tareas" }).click();
  await L.eqEventually("REINTENTO: «Varias tareas» las guarda aunque se pierda la respuesta", () => tasks("r91-%"), ["r91-dos", "r91-uno"], { timeout: 10000 });
  await L.checkEventually("REINTENTO: … y el diálogo sigue abierto para repetir", () => dialog.getByRole("button", { name: "Crear 2 tareas" }).isEnabled(), { timeout: 10000 });
  await page.unroute("**/*");
  await dialog.getByRole("button", { name: "Crear 2 tareas" }).click();
  await dialog.waitFor({ state: "detached", timeout: 10000 });
  L.eq("REINTENTO: al repetir no se duplican", await tasks("r91-%"), ["r91-dos", "r91-uno"]);

  // Varias subtareas pegadas en el detalle.
  await L.cardLoc(page, "r91-uno").click();
  const newSub = dialog.getByPlaceholder("Añadir subtarea…");
  await newSub.waitFor();
  const pasteLines = () => newSub.evaluate((el) => {
    const data = new DataTransfer();
    data.setData("text/plain", "paso 1\npaso 2");
    el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
  });
  const steps = () => L.q(`SELECT s.title FROM "Subtask" s JOIN "Task" t ON t.id=s."taskId" WHERE t.title='r91-uno' ORDER BY s.position`).then((x) => x.map((r) => r.title));
  await L.waitFor(() => newSub.isEnabled(), { timeout: 10000 });
  await loseNext();
  await pasteLines();
  await L.eqEventually("REINTENTO: las subtareas pegadas se guardan aunque se pierda la respuesta", steps, ["paso 1", "paso 2"], { timeout: 10000 });
  await L.checkEventually("REINTENTO: … y avisa", async () => (await bodyText(page)).includes(OFFLINE), { timeout: 10000 });
  await page.unroute("**/*");
  await pasteLines();
  await L.checkEventually("REINTENTO: volver a pegarlas responde como la primera vez", async () => (await bodyText(page)).includes("2 subtareas añadidas"), { timeout: 10000 });
  L.eq("REINTENTO: … sin repetirlas", await steps(), ["paso 1", "paso 2"]);
  await L.q(`DELETE FROM "Task" WHERE "projectId"=$1 AND title LIKE 'r91-%'`, [p.id]);
  await ctx.close();
}

// --- Lo mismo, pero recargando antes de volver a pulsar: el borrador lleva su clave de reintento (ronda 94) -----------
if (only.includes("recargar")) {
  L.scenario("recargar: con la respuesta perdida, recargar y enviar otra vez no duplica");
  await L.cleanBoard();
  const [id] = await L.seedTasks(L.COL.backlog, ["r94 base"]);
  const s = await L.session();
  const { page, ctx } = s;
  page.on("dialog", (d) => d.accept().catch(() => {}));
  const dialog = page.getByRole("dialog");
  const titles = () => L.q(`SELECT title FROM "Task" WHERE "projectId"=$1 AND title LIKE 'r94-%' ORDER BY title`, [p.id]).then((x) => x.map((t) => t.title));
  /** Envía con `send` perdiendo la respuesta, espera a `saved`, recarga y comprueba con `again` que sigue habiendo uno. */
  const loseAndReload = async (send, saved, want) => {
    let lost = false;
    await page.route("**/*", async (route) => {
      if (lost || route.request().method() !== "POST" || !route.request().headers()["next-action"]) return route.fallback();
      lost = true;
      await route.fetch().catch(() => {});
      await route.abort("connectionreset");
    });
    await send();
    await L.eqEventually("RECARGAR: el servidor lo guarda aunque se pierda la respuesta", saved, want, { timeout: 10000 });
    await L.checkEventually("RECARGAR: … y se avisa", async () => (await bodyText(page)).includes(OFFLINE), { timeout: 10000 });
    await page.unroute("**/*");
    await page.reload();
    await L.liveOpen(page);
  };
  await L.liveOpen(page);

  // Una tarea.
  const newTask = page.getByRole("button", { name: "Nueva tarea", exact: true }).first();
  await newTask.click();
  await dialog.getByRole("textbox", { name: "Título" }).fill("r94-una");
  await loseAndReload(() => page.keyboard.press("Control+Enter"), titles, ["r94-una"]);
  await L.eqEventually("RECARGAR: el borrador de la tarea vuelve", () => dialog.getByRole("textbox", { name: "Título" }).inputValue().catch(() => ""), "r94-una");
  await page.keyboard.press("Control+Enter");
  await dialog.waitFor({ state: "detached", timeout: 10000 });
  L.eq("RECARGAR: y crearla otra vez no la duplica", await titles(), ["r94-una"]);

  // «Varias tareas»: la lista vuelve entera al recargar a medias, y tampoco se duplica.
  await page.getByRole("button", { name: "Varias tareas" }).first().click();
  await dialog.locator("#bt-text").fill("r94-dos\nr94-tres");
  for (const line of ["r94-dos", "r94-tres"]) await dialog.getByLabel(`Tipo de «${line}»`).selectOption({ index: 1 });
  await page.reload();
  await L.liveOpen(page);
  await L.eqEventually("RECARGAR: «Varias tareas» vuelve con la lista", () => dialog.locator("#bt-text").inputValue().catch(() => ""), "r94-dos\nr94-tres");
  await L.checkEventually("RECARGAR: … y con el tipo de cada una", () => dialog.getByRole("button", { name: "Crear 2 tareas" }).isEnabled());
  await loseAndReload(() => dialog.getByRole("button", { name: "Crear 2 tareas" }).click(), titles, ["r94-dos", "r94-tres", "r94-una"]);
  await dialog.getByRole("button", { name: "Crear 2 tareas" }).click();
  await dialog.waitFor({ state: "detached", timeout: 10000 });
  L.eq("RECARGAR: crearlas otra vez no las duplica", await titles(), ["r94-dos", "r94-tres", "r94-una"]);
  await page.reload();
  await L.liveOpen(page);
  await sleep(500);
  L.eq("RECARGAR: creadas, la lista ya no vuelve", await dialog.count(), 0);

  // Un comentario y una subtarea.
  const comments = () => L.q(`SELECT body FROM "TaskComment" WHERE "taskId"=$1`, [id]).then((x) => x.map((c) => c.body));
  const steps = () => L.q(`SELECT title FROM "Subtask" WHERE "taskId"=$1`, [id]).then((x) => x.map((c) => c.title));
  const open = async () => {
    // Tras recargar, el tablero reabre la tarea él solo: la tarjeta puede quedar detrás justo al ir a pulsarla.
    await L.waitFor(async () => (await dialog.count()) || (await L.cardLoc(page, "r94 base").click({ timeout: 1000 }).then(() => true, () => false)), { timeout: 15000 });
    await L.waitFor(() => dialog.getByPlaceholder("Añadir subtarea…").isEnabled(), { timeout: 10000 });
  };
  const box = dialog.getByLabel("Nuevo comentario");
  await open();
  await box.fill("dicho una vez");
  await loseAndReload(() => dialog.getByRole("button", { name: "Comentar", exact: true }).click(), comments, ["dicho una vez"]);
  await open();
  L.eq("RECARGAR: la caja propone el comentario", await box.inputValue(), "dicho una vez");
  await dialog.getByRole("button", { name: "Comentar", exact: true }).click();
  await L.eqEventually("RECARGAR: al enviarlo otra vez se vacía", () => box.inputValue(), "", { timeout: 10000 });
  L.eq("RECARGAR: … y sigue habiendo uno", await comments(), ["dicho una vez"]);
  await L.eqEventually("RECARGAR: … también en el contador", () => dialog.getByRole("heading", { name: /^Comentarios/ }).innerText().then((x) => x.match(/\d+/)?.[0]), "1");
  const newSub = dialog.getByPlaceholder("Añadir subtarea…");
  await newSub.fill("paso único");
  await loseAndReload(() => newSub.press("Enter"), steps, ["paso único"]);
  await open();
  L.eq("RECARGAR: la caja propone la subtarea", await newSub.inputValue(), "paso único");
  await newSub.press("Enter");
  await L.eqEventually("RECARGAR: al añadirla otra vez se vacía", () => newSub.inputValue(), "");
  await sleep(600);
  L.eq("RECARGAR: … y sigue habiendo una", await steps(), ["paso único"]);
  // Enviada y con la caja vacía, escribir lo mismo sí es otra.
  await newSub.fill("paso único");
  await newSub.press("Enter");
  await L.eqEventually("RECARGAR: la misma, escrita de nuevo, sí se añade", steps, ["paso único", "paso único"]);

  // Red lenta: cerrar la tarea nada más comentar y volver a abrirla; la caja nueva se vacía al llegar la respuesta.
  await box.fill("con prisa");
  let release;
  const held = new Promise((r) => { release = r; });
  let first = true;
  await page.route("**/*", async (route) => {
    if (!first || route.request().method() !== "POST" || !route.request().headers()["next-action"]) return route.fallback();
    first = false;
    await held;
    await route.continue();
  });
  await dialog.getByRole("button", { name: "Comentar", exact: true }).click();
  await L.waitFor(() => !first, { timeout: 5000 });
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "detached", timeout: 10000 });
  await open();
  L.eq("RECARGAR: reabierta antes de la respuesta, la caja aún lo propone", await box.inputValue(), "con prisa");
  release();
  await L.eqEventually("RECARGAR: … y se vacía al llegar", () => box.inputValue(), "", { timeout: 10000 });
  await L.checkEventually("RECARGAR: … con el comentario ya en la lista", async () => (await dialog.locator("[data-comment-id]").allInnerTexts()).some((x) => x.includes("con prisa")));
  L.eq("RECARGAR: … una vez", (await comments()).sort(), ["con prisa", "dicho una vez"]);
  await page.unroute("**/*");
  await L.q(`DELETE FROM "Task" WHERE "projectId"=$1 AND title LIKE 'r94%'`, [p.id]);
  await ctx.close();
}

// --- Ajustes del proyecto: lo escrito no se pierde sin preguntar y el teclado no se queda sin sitio (ronda 90) ------
if (only.includes("ajustes")) {
  L.scenario("ajustes: cambios sin guardar, etiquetas con teclado y foco al borrar");
  const s = await L.session();
  const { page, ctx } = s;
  await L.q(`DELETE FROM "Label" WHERE "projectId"=$1 AND name LIKE 'r90-%'`, [p.id]);
  for (const n of ["r90-a", "r90-b"]) await L.q(`INSERT INTO "Label"(id,"projectId",name,color) VALUES ($1,$2,$1,'#64748b')`, [n, p.id]);
  await page.goto(`${L.BASE}/p/${p.id}/settings?tab=tablero`);
  await page.getByRole("button", { name: "Editar r90-a", exact: true }).click();
  // Otra persona le cambia el color mientras se escribe el nombre: guardar con Intro solo manda el nombre.
  await L.q(`UPDATE "Label" SET color='#ef4444' WHERE id='r90-a'`);
  await page.keyboard.press("Control+A");
  await page.keyboard.type("r90-c");
  await page.keyboard.press("Enter");
  await L.eqEventually("AJUSTES: Intro guarda la etiqueta sin tocar el color que puso otra persona", async () => (await L.q(`SELECT name, color FROM "Label" WHERE id='r90-a'`)).map((r) => `${r.name} ${r.color}`)[0], "r90-c #ef4444", { timeout: 10000 });
  await L.eqEventually("AJUSTES: el foco vuelve al lápiz", async () => page.evaluate(() => document.activeElement?.getAttribute("aria-label")), "Editar r90-c", { timeout: 5000 });
  await page.getByRole("button", { name: "Borrar r90-c", exact: true }).press("Enter");
  await sleep(600); // dos Intro en menos de medio segundo pasan por uno solo
  await page.getByRole("dialog").getByRole("button", { name: "Borrar", exact: true }).press("Enter");
  await L.checkEventually("AJUSTES: borrar la etiqueta se anuncia (región en vivo de los avisos)", async () => (await page.locator("[data-toasts][aria-live]").innerText()).includes("Etiqueta borrada"), { timeout: 8000 });
  await L.eqEventually("AJUSTES: tras borrar, el foco pasa a la etiqueta de al lado", async () => page.evaluate(() => document.activeElement?.getAttribute("aria-label")), "Borrar r90-b", { timeout: 8000 });

  // Crear, borrar y volver a crear la misma etiqueta: la segunda existe de verdad (salía la primera, ya borrada).
  const newLabel = async () => {
    await page.getByPlaceholder("Nueva etiqueta").fill("r90-otra vez");
    await page.getByPlaceholder("Nueva etiqueta").press("Enter");
    await page.getByRole("button", { name: "Borrar r90-otra vez", exact: true }).waitFor({ timeout: 10000 });
    return (await L.q(`SELECT id FROM "Label" WHERE "projectId"=$1 AND name='r90-otra vez'`, [p.id]))[0]?.id;
  };
  const firstId = await newLabel();
  await page.getByRole("button", { name: "Borrar r90-otra vez", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Borrar", exact: true }).click();
  await page.getByRole("button", { name: "Borrar r90-otra vez", exact: true }).waitFor({ state: "detached", timeout: 10000 });
  const secondId = await newLabel();
  L.check("AJUSTES: la etiqueta borrada y vuelta a crear está en la base", !!secondId && secondId !== firstId, `${firstId} ${secondId}`);

  await page.getByRole("button", { name: "Añadir entregable" }).click();
  await page.getByRole("dialog").getByLabel("Nombre").fill("r90-sin guardar");
  await page.keyboard.press("Escape");
  await page.getByText("Has cambiado este entregable. ¿Cerrar y descartar los cambios?").waitFor({ timeout: 5000 });
  await page.getByRole("button", { name: "Seguir editando" }).click();
  L.eq("AJUSTES: con «Seguir editando», lo escrito sigue", await page.locator("#dl-name").inputValue(), "r90-sin guardar");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Descartar cambios" }).click();
  await L.eqEventually("AJUSTES: al descartar se cierra", async () => page.locator("#dl-name").count(), 0, { timeout: 5000 });

  // «General» solo la ven los administradores en un proyecto de equipo.
  await L.q(`UPDATE "User" SET role='ADMIN' WHERE email=$1`, [L.ADMIN]);
  // Los datos nuevos que llegan al refrescarse la página entran sin llevarse lo marcado aquí y aún sin guardar.
  const [{ taskFields: fieldsBefore }] = await L.q(`SELECT "taskFields" FROM "Project" WHERE id=$1`, [p.id]);
  await L.q(`UPDATE "Project" SET "taskFields"='{hours}' WHERE id=$1`, [p.id]);
  // Cuántas tareas tiene cada tipo propio y cada entregable.
  await L.q(`INSERT INTO "TaskKind"(id,"projectId",name,color,position) VALUES ('r90-tipo',$1,'r90-tipo','#64748b',99)`, [p.id]);
  await L.q(`INSERT INTO "Deliverable"(id,"projectId",name,position,"updatedAt") VALUES ('r90-contado',$1,'r90-contado',99,NOW())`, [p.id]);
  const counted = await L.seedTasks(Object.keys(await L.columnIds())[0], ["r90 uno", "r90 dos"], { kindId: "r90-tipo" });
  await L.q(`UPDATE "Task" SET "deliverableId"='r90-contado' WHERE id=$1`, [counted[0]]);
  await page.goto(`${L.BASE}/p/${p.id}/settings?tab=tablero`);
  await page.waitForLoadState("networkidle");
  L.check("AJUSTES: cada tipo propio dice cuántas tareas tiene", /2 tareas/.test(await page.locator("#kinds li", { hasText: "r90-tipo" }).first().innerText()));
  L.check("AJUSTES: y cada entregable, cuántas tarjetas", /1 tarjeta(?!s)/.test(await page.locator("#deliverables li", { hasText: "r90-contado" }).first().innerText()));
  await L.q(`DELETE FROM "Task" WHERE id = ANY($1)`, [counted]);
  await L.q(`DELETE FROM "TaskKind" WHERE id='r90-tipo'`);
  await page.locator("#taskfield-priority").check();
  // Otra persona apaga «Horas» y crea una etiqueta; añadir un entregable refresca esta página.
  await L.q(`UPDATE "Project" SET "taskFields"='{}' WHERE id=$1`, [p.id]);
  await L.q(`INSERT INTO "Label"(id,"projectId",name,color) VALUES ('r90-ajena',$1,'r90-ajena','#64748b')`, [p.id]);
  await page.getByRole("button", { name: "Añadir entregable" }).click();
  await page.getByRole("dialog").getByLabel("Nombre").fill("r90-refresco");
  await page.getByRole("dialog").getByRole("button", { name: "Añadir", exact: true }).click();
  await L.checkEventually("AJUSTES: al refrescarse, sale la etiqueta que ha creado otra persona", async () => (await page.getByRole("button", { name: "Editar r90-ajena", exact: true }).count()) === 1, { timeout: 10000 });
  L.eq("AJUSTES: el campo que ha apagado otra persona se ve apagado, y lo marcado aquí sigue", [await page.locator("#taskfield-hours").isChecked(), await page.locator("#taskfield-priority").isChecked()], [false, true]);
  await page.locator("section", { has: page.locator("#taskfield-hours") }).getByRole("button", { name: "Guardar", exact: true }).click();
  await L.eqEventually("AJUSTES: guardar no vuelve a encender lo que apagó otra persona", async () => (await L.q(`SELECT "taskFields" FROM "Project" WHERE id=$1`, [p.id]))[0].taskFields, ["priority"], { timeout: 10000 });
  await L.q(`UPDATE "Project" SET "taskFields"=$2 WHERE id=$1`, [p.id, fieldsBefore]);
  await page.getByRole("button", { name: "Borrar r90-refresco", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Borrar", exact: true }).click();
  await L.checkEventually("AJUSTES: borrar el entregable se anuncia", async () => (await page.locator("[data-toasts][aria-live]").innerText()).includes("Entregable borrado"), { timeout: 8000 });
  await L.q(`DELETE FROM "Deliverable" WHERE "projectId"=$1 AND name LIKE 'r90-%'`, [p.id]);

  // (Ronda 92) Con espacios de más o «025», lo guardado es lo que se ve y deja de contar como cambiado: guardar después la
  // descripción no pisa el nombre que ha puesto otra persona, ni se pregunta al salir.
  const saveIn = (id) => page.locator("form", { has: page.locator(id) }).getByRole("button", { name: "Guardar", exact: true }).click();
  const saved = async () => (await L.q(`SELECT name, description, "fileMaxMb" FROM "Project" WHERE id=$1`, [p.id]))[0];
  const before = await saved();
  await page.goto(`${L.BASE}/p/${p.id}/settings`);
  await page.waitForLoadState("networkidle");
  await page.locator("#p-name").fill("r92  con espacios ");
  await saveIn("#p-name");
  await L.eqEventually("AJUSTES: el nombre se guarda sin espacios de más", async () => (await saved()).name, "r92 con espacios");
  await L.eqEventually("AJUSTES: y el campo enseña lo guardado", () => page.locator("#p-name").inputValue(), "r92 con espacios");
  await page.waitForLoadState("networkidle");
  await L.q(`UPDATE "Project" SET name='r92 de otra persona' WHERE id=$1`, [p.id]);
  await page.locator("#p-desc").fill("r92 solo la descripción");
  await saveIn("#p-desc");
  await L.eqEventually("AJUSTES: guardar solo la descripción deja el nombre de la otra persona", async () => { const x = await saved(); return [x.name, x.description]; }, ["r92 de otra persona", "r92 solo la descripción"]);
  await page.goto(`${L.BASE}/p/${p.id}/settings?tab=adjuntos`);
  await page.waitForLoadState("networkidle");
  const mb = page.locator("section", { hasText: "Tamaños máximos" }).locator("input[type=number]").first();
  await mb.fill(`0${before.fileMaxMb}`);
  await mb.press("Enter");
  await L.eqEventually("AJUSTES: el tope «0…» se ve como se guarda", () => mb.inputValue(), String(before.fileMaxMb));
  await page.getByRole("link", { name: "Ir al tablero" }).click();
  L.check("AJUSTES: y al salir no pregunta por cambios sin guardar", await page.waitForURL((u) => u.pathname === `/p/${p.id}`, { timeout: 10000 }).then(() => true, () => false));
  await L.q(`UPDATE "Project" SET name=$2, description=$3 WHERE id=$1`, [p.id, before.name, before.description]);

  await page.goto(`${L.BASE}/p/${p.id}/settings`);
  // Con la página ya activa: escribir justo mientras React toma el campo mezcla lo escrito con lo que había.
  await page.waitForLoadState("networkidle");
  await page.locator("#p-desc").fill("r90 texto sin guardar");
  await page.getByRole("link", { name: "Ir al tablero" }).click();
  await page.getByText("Has cambiado los ajustes del proyecto y no los has guardado.").waitFor({ timeout: 5000 });
  await page.getByRole("button", { name: "Seguir editando" }).click();
  L.eq("AJUSTES: la descripción escrita sigue ahí", await page.locator("#p-desc").inputValue(), "r90 texto sin guardar");
  await page.goto(`${L.BASE}/settings`);
  await page.waitForLoadState("networkidle");
  const mine = await page.locator("#pf-name").inputValue();
  await page.locator("#pf-name").fill("r90 sin guardar");
  await page.getByRole("link", { name: "Mis tareas" }).first().click();
  await page.getByText("Has cambiado tu nombre y no lo has guardado.").waitFor({ timeout: 5000 });
  await page.getByRole("button", { name: "Seguir editando" }).click();
  L.eq("AJUSTES: el nombre del perfil sin guardar sigue ahí", await page.locator("#pf-name").inputValue(), "r90 sin guardar");
  await page.locator("#pf-name").fill(mine);
  L.assertNoErrors("AJUSTES", [s]);
  await L.q(`UPDATE "User" SET role='MEMBER' WHERE email=$1`, [L.ADMIN]);
  await L.q(`DELETE FROM "Label" WHERE "projectId"=$1 AND name LIKE 'r90-%'`, [p.id]);
  await ctx.close();
}

// --- Ajustes → General: dos administradores cambian la misma descripción ---------------------------------------------
if (only.includes("choque")) {
  L.scenario("choque: dos personas cambian a la vez la descripción del proyecto");
  const people = [await L.session(), await L.session({ email: L.USER2 })];
  const [a, b] = people.map((s) => s.page);
  await L.q(`UPDATE "User" SET role='ADMIN' WHERE email = ANY($1)`, [[L.ADMIN, L.USER2]]);
  const saved = async () => { const [x] = await L.q(`SELECT name, description FROM "Project" WHERE id=$1`, [p.id]); return [x.name, x.description]; };
  const [name, description] = await saved();
  const desc = (page) => page.locator("#p-desc");
  const save = (page) => page.locator("form", { has: page.locator("#p-desc") }).getByRole("button", { name: "Guardar", exact: true }).click();
  const notice = a.getByTestId("version-choice");
  const open = async (page) => { await page.goto(`${L.BASE}/p/${p.id}/settings`); await page.waitForLoadState("networkidle"); };
  // La otra persona guarda la suya con el formulario de aquí ya abierto y a medio cambiar.
  const clash = async (theirs, mine) => {
    await open(a);
    await open(b);
    await desc(a).fill(mine);
    await desc(b).fill(theirs);
    await save(b);
    await L.eqEventually(`CHOQUE: la otra persona guarda «${theirs}»`, async () => (await saved())[1], theirs);
    await save(a);
    await notice.waitFor({ timeout: 10000 });
  };
  try {
    await clash("r93 la suya", "r93 la mía");
    L.eq("CHOQUE: no se pisa y lo escrito sigue en el campo", [(await saved())[1], await desc(a).inputValue()], ["r93 la suya", "r93 la mía"]);
    L.check("CHOQUE: el aviso enseña la otra versión", (await notice.innerText()).includes("r93 la suya"), await notice.innerText());
    L.eq("CHOQUE: y recibe el foco", await notice.evaluate((el) => el === document.activeElement), true);
    await a.screenshot({ path: `${SHOTS}/r93-choque-descripcion.png` });
    await notice.getByRole("button", { name: "Quedarme con la mía" }).click();
    await L.eqEventually("CHOQUE: «Quedarme con la mía» la guarda y quita el aviso", async () => [(await saved())[1], await notice.count()], ["r93 la mía", 0]);
    await L.eqEventually("CHOQUE: el foco vuelve al campo", () => a.evaluate(() => document.activeElement?.id), "p-desc");

    // Con el nombre también cambiado aquí: «Usar la otra» trae su descripción y guarda el nombre.
    await clash("r93 otra vez la suya", "r93 otra vez la mía");
    await a.locator("#p-name").fill("r93 nombre");
    await notice.getByRole("button", { name: "Usar la otra" }).click();
    await L.eqEventually("CHOQUE: «Usar la otra» deja la suya y guarda lo demás", saved, ["r93 nombre", "r93 otra vez la suya"]);
    await L.eqEventually("CHOQUE: y el campo la enseña, sin aviso", async () => [await desc(a).inputValue(), await notice.count()], ["r93 otra vez la suya", 0]);

    // Nada se queda contando como cambiado: al salir no se pregunta.
    await a.getByRole("link", { name: "Ir al tablero" }).click();
    L.check("CHOQUE: al salir no pregunta por cambios sin guardar", await a.waitForURL((u) => u.pathname === `/p/${p.id}`, { timeout: 10000 }).then(() => true, () => false));

    // En el móvil el aviso y sus botones caben.
    await a.setViewportSize({ width: 360, height: 740 });
    await clash(`r93 ${"palabralarga".repeat(12)}`, "r93 en el móvil");
    L.check("CHOQUE: a 360 px no hay scroll horizontal", await a.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    await a.screenshot({ path: `${SHOTS}/r93-choque-movil.png` });
    L.assertNoErrors("CHOQUE", people);
  } finally {
    await L.q(`UPDATE "Project" SET name=$2, description=$3 WHERE id=$1`, [p.id, name, description]);
    await L.q(`UPDATE "User" SET role='MEMBER' WHERE email = ANY($1)`, [[L.ADMIN, L.USER2]]);
    for (const s of people) await s.ctx.close();
  }
}

// --- (Ronda 95) Dos administradores: el espacio de un proyecto, el icono de la app y borrar un tipo ---------------------------
if (only.includes("administradores")) {
  L.scenario("administradores: lo que otra persona acaba de cambiar no se pisa sin decirlo");
  const s = await L.session();
  const { page } = s;
  await L.q(`UPDATE "User" SET role='ADMIN' WHERE email=$1`, [L.ADMIN]);
  const quota = async () => (await L.q(`SELECT "storageQuotaMb" q FROM "Project" WHERE id=$1`, [p.id]))[0].q;
  const icon = async () => (await L.q(`SELECT value FROM "AppState" WHERE key='instance.appIcon'`))[0]?.value ?? null;
  const setIcon = (value) => L.q(`INSERT INTO "AppState"(key, value, "updatedAt") VALUES ('instance.appIcon', $1, NOW()) ON CONFLICT (key) DO UPDATE SET value=$1`, [value]);
  const [quotaBefore, iconBefore] = [await quota(), await icon()];
  await L.seedTasks(L.COL.backlog, ["r95 tarea"]);
  const task = await L.dbTask("r95 tarea");
  const kindOf = async () => (await L.q(`SELECT "kindId" k FROM "Task" WHERE id=$1`, [task.id]))[0].k;
  try {
    // Espacio del proyecto: otra persona lo pone con el formulario ya abierto.
    await L.q(`UPDATE "Project" SET "storageQuotaMb"=NULL WHERE id=$1`, [p.id]);
    await page.goto(`${L.BASE}/p/${p.id}/settings?tab=adjuntos`);
    await page.waitForLoadState("networkidle");
    const storage = page.locator("section#almacenamiento");
    const field = storage.locator("#p-storage-quota");
    await L.q(`UPDATE "Project" SET "storageQuotaMb"=5000 WHERE id=$1`, [p.id]);
    await field.fill("7000");
    await storage.getByRole("button", { name: "Guardar", exact: true }).click();
    const notice = storage.getByTestId("edit-conflict");
    await L.eqEventually("ADMINISTRADORES: el espacio que ha puesto otra persona no se pisa, y se dice", async () => [await quota(), await notice.count(), await field.inputValue()], [5000, 1, "7000"]);
    await notice.getByRole("button", { name: "Recargar" }).click();
    await L.eqEventually("ADMINISTRADORES: «Recargar» trae lo suyo y quita el aviso", async () => [await field.inputValue(), await notice.count()], ["5000", 0]);
    await field.fill("7000");
    await storage.getByRole("button", { name: "Guardar", exact: true }).click();
    await L.eqEventually("ADMINISTRADORES: … y entonces sí se guarda", async () => [await quota(), await notice.count()], [7000, 0]);

    // Icono de la app.
    await setIcon("blue");
    await page.goto(`${L.BASE}/admin/settings`);
    const section = page.locator("[data-app-icon-settings]");
    await section.waitFor({ timeout: 15000 });
    await page.waitForLoadState("networkidle");
    const shown = await section.locator("[role=radio][aria-checked=true]").getAttribute("data-app-icon");
    const [theirs, mine, next] = ["eva", "forest", "mono", "sienna"].filter((x) => x !== shown);
    await setIcon(theirs);
    await section.locator(`[data-app-icon=${mine}]`).click();
    await L.eqEventually("ADMINISTRADORES: el icono que ha puesto otra persona no se pisa, y se dice", async () => [await icon(), await section.getByTestId("edit-conflict").count()], [theirs, 1]);
    // Dos colores seguidos son de la misma persona: no chocan entre sí.
    await setIcon(shown);
    await section.locator(`[data-app-icon=${next}]`).click();
    await section.locator(`[data-app-icon=${mine}]`).click();
    await L.eqEventually("ADMINISTRADORES: dos colores seguidos se guardan los dos, sin aviso", async () => [await icon(), await section.getByTestId("edit-conflict").count()], [mine, 0]);

    // Borrar un tipo cuando otra persona acaba de renombrar el de destino.
    for (const [id, name, position] of [["e2e_r95_from", "r95 quitar", 90001], ["e2e_r95_to", "r95 destino", 90002]]) await L.q(`INSERT INTO "TaskKind"(id, name, color, position, "projectId") VALUES ($1, $2, '#3b82f6', $3, $4)`, [id, name, position, p.id]);
    await L.q(`UPDATE "Task" SET "kindId"='e2e_r95_from' WHERE id=$1`, [task.id]);
    await page.goto(`${L.BASE}/p/${p.id}/settings?tab=tablero`);
    await page.waitForLoadState("networkidle");
    await page.getByRole("button", { name: "Borrar r95 quitar", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Borrar «r95 quitar»" });
    const target = dialog.getByLabel("Tipo de destino");
    await target.selectOption({ label: "r95 destino" });
    await L.q(`UPDATE "TaskKind" SET name='r95 otra cosa' WHERE id='e2e_r95_to'`);
    await dialog.getByRole("button", { name: "Borrar tipo" }).click();
    await page.getByText("que ahora se llama «r95 otra cosa»").first().waitFor({ timeout: 10000 });
    L.eq("ADMINISTRADORES: con el tipo de destino renombrado, la tarea no se mueve", await kindOf(), "e2e_r95_from");
    await L.eqEventually("ADMINISTRADORES: … y el diálogo enseña su nombre de ahora", () => target.locator("option:checked").innerText(), "r95 otra cosa");
    await dialog.getByRole("button", { name: "Borrar tipo" }).click();
    await L.eqEventually("ADMINISTRADORES: al aceptarlo, el tipo se borra y la tarea pasa a ese", async () => [await kindOf(), await dialog.count()], ["e2e_r95_to", 0]);
    L.assertNoErrors("ADMINISTRADORES", [s]);
  } finally {
    await L.q(`DELETE FROM "Task" WHERE id=$1`, [task.id]);
    await L.q(`DELETE FROM "TaskKind" WHERE id IN ('e2e_r95_from', 'e2e_r95_to')`);
    await L.q(`UPDATE "Project" SET "storageQuotaMb"=$2 WHERE id=$1`, [p.id, quotaBefore]);
    if (iconBefore === null) await L.q(`DELETE FROM "AppState" WHERE key='instance.appIcon'`);
    else await setIcon(iconBefore);
    await L.q(`UPDATE "User" SET role='MEMBER' WHERE email=$1`, [L.ADMIN]);
    await s.ctx.close();
  }
}

// --- (Ronda 94) Enviar antes de que cargue el JavaScript (móvil con mala red) ------------------------------------------------
if (only.includes("temprano")) {
  L.scenario("temprano: un formulario de cuenta enviado antes de que cargue la página del todo se envía igual");
  const [old] = await L.q(`SELECT id, "passwordHash" FROM "User" WHERE email=$1`, [L.USER2]);
  const s = await L.session({ email: L.USER2, viewport: { width: 375, height: 740 } });
  await L.q(`UPDATE "User" SET "mustChangePassword"=true WHERE id=$1`, [old.id]);
  try {
    let open;
    const gate = new Promise((r) => { open = r; });
    await s.page.route("**/_next/static/**/*.js*", async (route) => { await gate; await route.continue().catch(() => {}); });
    await s.page.goto(`${L.BASE}/change-password`, { waitUntil: "commit" });
    for (const [id, value] of [["cp-new", "Una-clave-larga-1"], ["cp-repeat", "Una-clave-larga-2"]]) await s.page.locator(`#${id}`).fill(value);
    await s.page.getByRole("button", { name: "Guardar contraseña" }).click({ noWaitAfter: true });
    await sleep(500);
    L.eq("TEMPRANO: no se recarga ni pone nada en la dirección", new URL(s.page.url()).pathname + new URL(s.page.url()).search, "/change-password");
    open();
    await L.checkEventually("TEMPRANO: al cargar se envía: las dos no coinciden, y se dice", async () => { const x = await s.page.getByRole("alert").allInnerTexts(); return [x.join().includes("Las contraseñas nuevas no coinciden"), x.join()]; });
    L.eq("TEMPRANO: … y lo escrito sigue ahí", await s.page.locator("#cp-new, #cp-repeat").evaluateAll((all) => all.map((e) => e.value)), ["Una-clave-larga-1", "Una-clave-larga-2"]);
    await s.page.locator("#cp-repeat").fill("Una-clave-larga-1");
    await s.page.getByRole("button", { name: "Guardar contraseña" }).click();
    await L.eqEventually("TEMPRANO: corregida, se guarda", async () => (await L.q(`SELECT "mustChangePassword" m FROM "User" WHERE id=$1`, [old.id]))[0].m, false);
  } finally {
    await L.q(`UPDATE "User" SET "passwordHash"=$2, "mustChangePassword"=false WHERE id=$1`, [old.id, old.passwordHash]);
    await s.ctx.close();
  }
}

// --- (Ronda 95) Lo mismo dentro de la aplicación: escribir y enviar antes de que cargue el JavaScript -----------------------------
if (only.includes("dentro")) {
  L.scenario("dentro: en Mi perfil y en Ajustes del proyecto, lo escrito antes de que cargue la página del todo no se pierde");
  const [me] = await L.q(`SELECT id, name FROM "User" WHERE email=$1`, [L.USER2]);
  const [{ description }] = await L.q(`SELECT description FROM "Project" WHERE id=$1`, [p.id]);
  const s = await L.session({ email: L.USER2, viewport: { width: 375, height: 740 } });
  /** Abre `url` con el JavaScript retenido: ya se ve, y aún no responde. Devuelve cómo soltarlo. */
  const openSlow = async (url) => {
    let open;
    const gate = new Promise((r) => { open = r; });
    await s.page.route("**/_next/static/**/*.js*", async (route) => { await gate; await route.continue().catch(() => {}); });
    await s.page.goto(`${L.BASE}${url}`, { waitUntil: "commit" });
    return open;
  };
  try {
    let open = await openSlow("/settings");
    const name = s.page.locator("#pf-name");
    await name.fill("Nombre r95");
    await sleep(300);
    open();
    const save = s.page.locator("form", { has: name }).getByRole("button", { name: "Guardar" });
    await L.checkEventually("DENTRO: al cargar, «Guardar» se enciende con lo escrito", () => save.isEnabled(), { timeout: 15000 });
    L.eq("DENTRO: … que sigue en el campo", await name.inputValue(), "Nombre r95");
    await save.click();
    await L.eqEventually("DENTRO: … y se guarda", async () => (await L.q(`SELECT name FROM "User" WHERE id=$1`, [me.id]))[0].name, "Nombre r95");
    await s.page.unroute("**/_next/static/**/*.js*");
    // Con «Guardar» encendido desde el principio (Ajustes del proyecto) y pulsado antes de tiempo: no se recarga y se guarda al cargar.
    await L.q(`UPDATE "User" SET role='ADMIN' WHERE id=$1`, [me.id]);
    open = await openSlow(`/p/${p.id}/settings`);
    const desc = s.page.locator("#p-desc");
    await desc.fill("Descripción r95");
    await s.page.locator("form", { has: desc }).getByRole("button", { name: "Guardar", exact: true }).click({ noWaitAfter: true });
    await sleep(500);
    L.eq("DENTRO: enviado antes de tiempo, no se recarga ni pone nada en la dirección", [new URL(s.page.url()).pathname + new URL(s.page.url()).search, await desc.inputValue()], [`/p/${p.id}/settings`, "Descripción r95"]);
    open();
    await L.eqEventually("DENTRO: … y se guarda al cargar", async () => (await L.q(`SELECT description FROM "Project" WHERE id=$1`, [p.id]))[0].description, "Descripción r95", { timeout: 15000 });
    await s.page.unroute("**/_next/static/**/*.js*");
    L.assertNoErrors("DENTRO", [s]);
  } finally {
    await L.q(`UPDATE "User" SET name=$2, role='MEMBER' WHERE id=$1`, [me.id, me.name]);
    await L.q(`UPDATE "Project" SET description=$2 WHERE id=$1`, [p.id, description]);
    await s.ctx.close();
  }
}

await L.closeBrowser(); await L.closeDb();
const failed = L.results.filter((r) => !r.pass);
console.log(`\n${L.results.length - failed.length}/${L.results.length} OK`);
for (const f of failed) console.log("FAIL", f.name, f.detail);
process.exitCode = failed.length ? 1 : 0;
