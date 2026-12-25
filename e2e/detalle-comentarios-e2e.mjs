// Caza de bugs 48c: comentarios de tres personas a la vez en el detalle abierto (todos se ven, en orden y sin «Ver
// anteriores»), editar el propio comentario en el móvil (mención nueva, en vivo, historial, deshacer; un admin no edita
// los ajenos), el editor de la descripción con red lenta (no se pierden las primeras teclas), dos pestañas de la misma
// persona que guardan la descripción (la segunda, que la escribía a la vez, recibe el aviso y no pisa la primera) y una
// release cuyo texto se generó antes de que otra persona renombrara una tarea. Borrador de la subtarea nueva y del
// comentario en edición: recargar, guardar, descartar, comentario cambiado o borrado entretanto y otra persona en el mismo
// navegador (ronda 93). Misma base y servidor que tablero-e2e.mjs:
//   cd e2e && BASE=http://localhost:3231 DATABASE_URL=$DBURL node detalle-comentarios-e2e.mjs
import os from "node:os";
import * as L from "./qa/lib.mjs";
import * as U from "./qa/ui.mjs";
const { sleep } = L;
const SHOTS = process.env.SHOTS_DIR || os.tmpdir();
const only = (process.env.PART || "comments,edit,borrador,desc,tabs,rel").split(",");

const THIRD = "bh48c@example.com";
await L.prepareUsers();
if (!(await L.q(`SELECT 1 FROM "User" WHERE email=$1`, [THIRD])).length) {
  const [a] = await L.q(`SELECT * FROM "User" WHERE email=$1`, [L.ADMIN]);
  const cols = Object.keys(a).filter((c) => !["id", "email", "name"].includes(c));
  await L.q(`INSERT INTO "User" (id,email,name,${cols.map((c) => `"${c}"`).join(",")}) VALUES ('bh48c_user',$1,'Comentarista Bh48c',${cols.map((_, i) => `$${i + 2}`).join(",")})`, [THIRD, ...cols.map((c) => a[c])]);
  await L.q(`INSERT INTO "ProjectMember"("projectId","userId") SELECT id,'bh48c_user' FROM "Project" ON CONFLICT DO NOTHING`);
}
await L.cleanBoard();
await L.q(`UPDATE "User" SET "editorMode"='WYSIWYG'`);

// --- Tres personas comentan a la vez la misma tarea, en varias rondas ------------------------------------------------
if (only.includes("comments")) {
  L.scenario("comments: tres personas comentan a la vez");
  const [taskId] = await L.seedTasks(L.COL.backlog, ["Comentarios a la vez"]);
  const people = [];
  for (const email of [L.ADMIN, L.USER2, THIRD]) {
    const s = await L.session({ email });
    await U.openTask(s.page, "Comentarios a la vez");
    people.push({ email, ...s, box: U.dialog(s.page).getByLabel("Nuevo comentario") });
  }
  const ROUNDS = 4;
  for (let round = 1; round <= ROUNDS; round++) {
    for (const [i, p] of people.entries()) await p.box.fill(`Ronda ${round} de ${i + 1}`);
    // Los tres pulsan «Comentar» a la vez.
    await Promise.all(people.map((p) => U.dialog(p.page).getByRole("button", { name: "Comentar", exact: true }).click()));
    await L.waitFor(async () => Number((await L.q(`SELECT count(*)::int n FROM "TaskComment" WHERE "taskId"=$1`, [taskId]))[0].n) === round * 3, { timeout: 15000 });
    const expected = (await L.q(`SELECT body FROM "TaskComment" WHERE "taskId"=$1 ORDER BY "createdAt", id`, [taskId])).map((r) => r.body);
    for (const [i, p] of people.entries()) {
      const shown = () => p.page.locator("[role=dialog] [data-comment-id]").evaluateAll((els) => els.map((e) => e.getAttribute("data-comment-id")));
      await L.waitFor(async () => (await shown()).length === expected.length, { timeout: 10000 });
      const ids = await shown();
      const bodies = await Promise.all(ids.map(async (id) => (await L.q(`SELECT body FROM "TaskComment" WHERE id=$1`, [id]))[0]?.body));
      L.eq(`COMMENTS: ronda ${round}, persona ${i + 1} ve los ${expected.length} comentarios en orden`, bodies, expected);
      L.eq(`COMMENTS: ronda ${round}, persona ${i + 1} sin «Ver anteriores»`, await U.dialog(p.page).getByRole("button", { name: /Ver anteriores/ }).count(), 0);
    }
  }
  L.assertNoErrors("COMMENTS", people);
  for (const p of people) await p.ctx.close();
}

// --- Editar el propio comentario en el móvil: botón con texto, mención nueva, en vivo, historial y deshacer -----------
if (only.includes("edit")) {
  L.scenario("edit: editar el propio comentario (móvil) con otra persona mirando");
  const [taskId] = await L.seedTasks(L.COL.backlog, ["Editar comentario r57"]);
  // Persona a la que se menciona (id sin «_»: el de una mención son letras y cifras, como los cuid).
  if (!(await L.q(`SELECT 1 FROM "User" WHERE id='r57mencion'`)).length) {
    const [a] = await L.q(`SELECT * FROM "User" WHERE email=$1`, [L.ADMIN]);
    const cols = Object.keys(a).filter((c) => !["id", "email", "name"].includes(c));
    await L.q(`INSERT INTO "User" (id,email,name,${cols.map((c) => `"${c}"`).join(",")}) VALUES ('r57mencion','r57mencion@example.com','Mencionada Rcincuenta',${cols.map((_, i) => `$${i + 1}`).join(",")})`, cols.map((c) => a[c]));
  }
  await L.q(`INSERT INTO "ProjectMember"("projectId","userId") SELECT id,'r57mencion' FROM "Project" ON CONFLICT DO NOTHING`);
  const mentions = async (userId) => Number((await L.q(`SELECT count(*)::int n FROM "Notification" WHERE "userId"=$1 AND type='MENTION'`, [userId]))[0].n);
  const body = async () => (await L.q(`SELECT body FROM "TaskComment" WHERE "taskId"=$1`, [taskId]))[0]?.body;
  const m = await L.session({ email: L.USER2, viewport: { width: 390, height: 844 }, mobile: true });
  const a = await L.session({ email: L.ADMIN });
  await U.openTask(m.page, "Editar comentario r57");
  await U.openTask(a.page, "Editar comentario r57");
  await U.dialog(m.page).getByLabel("Nuevo comentario").fill("Primera versión");
  await U.dialog(m.page).getByRole("button", { name: "Comentar", exact: true }).tap();
  await L.eqEventually("EDIT: comentario guardado", body, "Primera versión");
  const mine = U.dialog(m.page).locator("[data-comment-id]").first();
  const pencil = mine.getByRole("button", { name: "Editar comentario" });
  await mine.scrollIntoViewIfNeeded();
  L.eq("EDIT: el botón dice «Editar» (no solo un lápiz) y se ve sin ratón", [(await pencil.innerText()).trim(), await pencil.evaluate((el) => getComputedStyle(el).opacity)], ["Editar", "1"]);
  const theirs = U.dialog(a.page).locator("[data-comment-id]").first();
  await L.waitFor(async () => (await theirs.count()) > 0, { timeout: 8000 });
  L.eq("EDIT: un admin no puede editar el comentario ajeno", await theirs.getByRole("button", { name: "Editar comentario" }).count(), 0);
  await pencil.tap();
  const edit = U.dialog(m.page).locator('textarea[aria-label="Editar comentario"]');
  await edit.waitFor();
  await edit.press("End");
  await m.page.keyboard.type(" para @Mencionada");
  await m.page.keyboard.press("Enter");
  await mine.getByRole("button", { name: "Guardar", exact: true }).tap();
  await L.eqEventually("EDIT: guarda la mención nueva", body, "Primera versión para @[Mencionada Rcincuenta](user:r57mencion)");
  await L.eqEventually("EDIT: la persona mencionada en la edición recibe un aviso", () => mentions("r57mencion"), 1);
  L.check("EDIT: «(editado)» con la fecha en el título", /^Editado el /.test((await mine.getByText("(editado)").getAttribute("title")) ?? ""));
  await L.eqEventually("EDIT: la otra persona ve la edición en vivo", async () => { const x = await theirs.innerText(); return x.includes("para @Mencionada Rcincuenta") && x.includes("(editado)"); }, true, { timeout: 8000 });
  // Segunda edición: quien ya estaba mencionado no recibe otro aviso.
  await mine.getByRole("button", { name: "Editar comentario" }).tap();
  await edit.waitFor();
  await edit.press("End");
  await m.page.keyboard.type(" de nuevo");
  await mine.getByRole("button", { name: "Guardar", exact: true }).tap();
  await L.eqEventually("EDIT: segunda edición guardada", body, "Primera versión para @[Mencionada Rcincuenta](user:r57mencion) de nuevo");
  await sleep(500);
  L.eq("EDIT: sin aviso repetido para quien ya estaba mencionado", await mentions("r57mencion"), 1);
  L.check("EDIT: queda en el historial de la tarea", /Editó un comentario/.test(await U.historyText(m.page)));
  await U.dialog(m.page).getByRole("button", { name: "Deshacer la última acción" }).first().tap();
  await L.eqEventually("EDIT: deshacer devuelve el texto anterior", body, "Primera versión para @[Mencionada Rcincuenta](user:r57mencion)");
  L.assertNoErrors("EDIT", [m, a]);
  await m.ctx.close();
  await a.ctx.close();
}

// --- Borrador de la subtarea a medio escribir y del comentario que se está editando ----------------------------------
if (only.includes("borrador")) {
  L.scenario("borrador: subtarea nueva y comentario en edición");
  const TITLE = "Borradores r93";
  const [taskId] = await L.seedTasks(L.COL.backlog, [TITLE]);
  const [adm] = await L.q(`SELECT id FROM "User" WHERE email=$1`, [L.ADMIN]);
  const seedComment = (id, body) => L.q(`INSERT INTO "TaskComment"(id,"taskId","authorId",body) VALUES ($1,$2,$3,$4)`, [id, taskId, adm.id, body]);
  await seedComment("r93com", "Comentario original");
  const body = async () => (await L.q(`SELECT body FROM "TaskComment" WHERE id='r93com'`))[0]?.body;
  const subs = async () => (await L.q(`SELECT title FROM "Subtask" WHERE "taskId"=$1 ORDER BY position`, [taskId])).map((r) => r.title);
  const s = await L.session();
  // La misma persona en otro dispositivo: otro contexto, sin los borradores de este navegador.
  const other = await L.session();
  const { page } = s;
  const d = U.dialog(page);
  const subtask = d.getByPlaceholder("Añadir subtarea…");
  const editor = d.locator('textarea[aria-label="Editar comentario"]');
  const comment = (p, id = "r93com") => U.dialog(p).locator(`[data-comment-id="${id}"]`);
  const startEdit = async (p, id) => { await comment(p, id).hover(); await comment(p, id).getByRole("button", { name: "Editar comentario" }).click(); };
  const keys = () => page.evaluate(() => Object.keys(localStorage).filter((k) => /^pz-draft-(subtask|comment-edit):/.test(k)).length);
  const editElsewhere = async (text) => {
    await startEdit(other.page);
    await U.dialog(other.page).locator('textarea[aria-label="Editar comentario"]').fill(text);
    await comment(other.page).getByRole("button", { name: "Guardar", exact: true }).click();
    await L.eqEventually(`BORRADOR: en el otro dispositivo se guarda «${text}»`, body, text);
  };
  const notice = comment(page).getByTestId("version-choice");
  // La dirección lleva la tarea abierta (#task=): al recargar, el detalle vuelve a abrirse solo.
  const reopen = async () => { await L.reload(page); await d.waitFor({ timeout: 10000 }); await comment(page).waitFor({ timeout: 10000 }); };
  const onEditButton = () => page.evaluate(() => document.activeElement?.getAttribute("aria-label"));

  await U.openTask(page, TITLE);
  await subtask.fill("Comprar pint");
  await startEdit(page);
  await editor.fill("Comentario a medias");
  await reopen();
  await L.eqEventually("BORRADOR: al recargar vuelven la subtarea y el comentario en edición", async () => [await subtask.inputValue(), await editor.inputValue({ timeout: 500 }).catch(() => "(cerrado)")], ["Comprar pint", "Comentario a medias"]);
  L.eq("BORRADOR: sin guardar nada ni llevarse el foco", [await body(), await subs(), await editor.evaluate((el) => el === document.activeElement)], ["Comentario original", [], false]);
  L.eq("BORRADOR: sin aviso de cambio, porque nadie lo ha tocado", await notice.count(), 0);
  // Guardar los borra.
  await subtask.press("Enter");
  await editor.press("Control+Enter");
  await L.eqEventually("BORRADOR: se guardan como siempre", async () => [await body(), await subs()], ["Comentario a medias", ["Comprar pint"]]);
  await L.eqEventually("BORRADOR: y ya no queda ninguno en el navegador", keys, 0);

  // Descartar al cerrar también.
  await subtask.fill("No la quiero");
  await startEdit(page);
  await editor.fill("Tampoco esto");
  await d.getByRole("button", { name: "Cerrar", exact: true }).first().click();
  await page.getByRole("dialog").last().getByRole("button", { name: "Descartar cambios" }).click();
  await d.waitFor({ state: "detached", timeout: 5000 });
  L.eq("BORRADOR: «Descartar cambios» los borra", await keys(), 0);
  await U.openTask(page, TITLE);
  L.eq("BORRADOR: y al volver a abrir no hay nada a medias", [await subtask.inputValue(), await editor.count()], ["", 0]);
  // «Guardar y cerrar» no guarda el comentario en edición: ya no se pierde, espera a que se vuelva a abrir.
  await startEdit(page);
  await editor.fill("Se queda a medias");
  await d.getByRole("button", { name: /^Guardar( y cerrar)?$/ }).last().click();
  await d.waitFor({ state: "detached", timeout: 5000 });
  await U.openTask(page, TITLE);
  L.eq("BORRADOR: tras «Guardar y cerrar», el comentario a medias sigue ahí", [await editor.inputValue({ timeout: 5000 }).catch(() => "(cerrado)"), await body()], ["Se queda a medias", "Comentario a medias"]);
  await editor.press("Escape");
  await startEdit(page);
  await editor.fill("Escape lo cancela");
  await editor.press("Escape");
  L.eq("BORRADOR: cancelar la edición también lo borra", await keys(), 0);
  // «Editar» en otro comentario con uno a medias: pregunta antes de tirarlo.
  await seedComment("r93otro", "El segundo");
  await reopen();
  await startEdit(page);
  await editor.fill("El primero, a medias");
  await startEdit(page, "r93otro");
  const ask = page.getByRole("dialog", { name: "Cambios sin guardar" });
  await ask.getByRole("button", { name: "Seguir editando" }).click();
  await ask.waitFor({ state: "detached", timeout: 5000 });
  L.eq("BORRADOR: «Editar» en otro comentario pregunta, y seguir editando conserva lo escrito", [await comment(page).locator("textarea").inputValue(), await editor.count(), await keys()], ["El primero, a medias", 1, 1]);
  await startEdit(page, "r93otro");
  await ask.getByRole("button", { name: "Descartar cambios" }).click();
  await L.eqEventually("BORRADOR: al descartar se abre el otro, con el foco dentro", async () => [await comment(page, "r93otro").locator("textarea").inputValue({ timeout: 500 }).catch(() => "(cerrado)"), await editor.count(), await onEditButton()], ["El segundo", 1, "Editar comentario"]);
  await editor.press("Escape");

  // El comentario cambia en otro dispositivo mientras el borrador espera: se enseñan los dos y se elige.
  await startEdit(page);
  await editor.fill("Escrito aquí");
  await page.goto("about:blank");
  await U.openTask(other.page, TITLE);
  await editElsewhere("Escrito en el móvil");
  await L.goto(page, `${L.BASE}/p/${(await L.project()).id}`);
  await L.board(page);
  await U.openTask(page, TITLE);
  await notice.waitFor({ timeout: 10000 });
  L.eq("BORRADOR: si el comentario ha cambiado, el aviso enseña la otra versión y lo escrito sigue en el editor", [(await notice.innerText()).includes("Escrito en el móvil"), await editor.inputValue(), await body()], [true, "Escrito aquí", "Escrito en el móvil"]);
  await notice.scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${SHOTS}/r93-comentario-cambiado.png` });
  await notice.getByRole("button", { name: "Usar la otra" }).click();
  await L.eqEventually("BORRADOR: «Usar la otra» cierra el editor, borra el borrador y deja el foco en «Editar»", async () => [await editor.count(), await keys(), await onEditButton(), await body()], [0, 0, "Editar comentario", "Escrito en el móvil"]);

  // Con el editor abierto, el cambio llega en vivo sin quitarle el foco a quien escribe.
  await startEdit(page);
  await editor.fill("Escrito aquí otra vez");
  await editElsewhere("Otra vez en el móvil");
  await notice.waitFor({ timeout: 10000 });
  L.eq("BORRADOR: el aviso en vivo no corta lo que se escribe", [await editor.evaluate((el) => el === document.activeElement), await editor.inputValue()], [true, "Escrito aquí otra vez"]);
  await editor.press("Control+Enter");
  L.eq("BORRADOR: con el aviso delante, guardar no pisa: lleva a elegir", [await notice.evaluate((el) => el === document.activeElement), await body()], [true, "Otra vez en el móvil"]);
  await notice.getByRole("button", { name: "Quedarme con la mía" }).click();
  await L.eqEventually("BORRADOR: «Quedarme con la mía» la guarda", async () => [await body(), await editor.count(), await keys()], ["Escrito aquí otra vez", 0, 0]);
  // Cambiado sin que llegue el aviso en vivo: lo dice el servidor al guardar.
  await startEdit(page);
  await editor.fill("Sin saberlo");
  await L.q(`UPDATE "TaskComment" SET body='Cambiado sin aviso' WHERE id='r93com'`);
  await comment(page).getByRole("button", { name: "Guardar", exact: true }).click();
  await notice.waitFor({ timeout: 10000 });
  await L.eqEventually("BORRADOR: al guardar, el servidor no lo pisa y el aviso recibe el foco", async () => [await body(), (await notice.innerText()).includes("Cambiado sin aviso"), await notice.evaluate((el) => el === document.activeElement)], ["Cambiado sin aviso", true, true]);
  await editor.press("Escape");

  // Se borra mientras se edita: lo escrito se puede copiar.
  await seedComment("r93borrado", "Se va a borrar");
  await reopen();
  await startEdit(page, "r93borrado");
  await editor.fill("Texto que se quedaba sin sitio");
  await L.q(`DELETE FROM "TaskComment" WHERE id='r93borrado'`);
  await reopen();
  const lost = d.getByTestId("comment-edit-lost");
  await lost.waitFor({ timeout: 10000 });
  L.check("BORRADOR: si se ha borrado, lo dice y enseña lo escrito", /se ha borrado/.test(await lost.innerText()) && (await lost.innerText()).includes("Texto que se quedaba sin sitio"), await lost.innerText());
  await lost.scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${SHOTS}/r93-comentario-borrado.png` });
  await s.ctx.grantPermissions(["clipboard-read", "clipboard-write"]).catch(() => {});
  await lost.getByRole("button", { name: "Copiar lo que has escrito" }).click();
  await L.eqEventually("BORRADOR: y se puede copiar", () => page.evaluate(() => navigator.clipboard.readText()), "Texto que se quedaba sin sitio");
  await lost.getByRole("button", { name: "Descartar", exact: true }).click();
  await L.eqEventually("BORRADOR: «Descartar» lo quita y el foco pasa a la caja de comentario", async () => [await lost.count(), await keys(), await onEditButton()], [0, 0, "Nuevo comentario"]);

  // Otra persona entra en el mismo navegador: no ve nada a medias. Al salir se borra siempre el del comentario.
  await subtask.fill("Solo mía");
  await startEdit(page);
  await editor.fill("Solo mío");
  // Desde otra página: el tablero volvería a abrir la tarea.
  await L.goto(page, `${L.BASE}/settings`);
  await page.waitForLoadState("networkidle");
  await page.locator("aside").first().getByRole("button", { name: "Cerrar sesión" }).click();
  await page.waitForURL(/\/login/, { timeout: 10000 });
  await L.eqEventually("BORRADOR: al cerrar sesión se borra el del comentario; el de la subtarea, solo si se pidió", () => page.evaluate(() => Object.keys(localStorage).filter((k) => /^pz-draft-/.test(k)).map((k) => k.split(":")[0])), ["pz-draft-subtask"]);
  await L.login(page, L.USER2);
  await U.openTask(page, TITLE);
  await comment(page).waitFor();
  L.eq("BORRADOR: otra persona en el mismo navegador no lo ve", [await subtask.inputValue(), await editor.count()], ["", 0]);
  await U.closeDialog(page);

  // En el móvil el aviso y sus botones caben.
  const m = await L.session({ viewport: { width: 360, height: 740 }, mobile: true });
  await U.openTask(m.page, TITLE);
  await comment(m.page).getByRole("button", { name: "Editar comentario" }).tap();
  await U.dialog(m.page).locator('textarea[aria-label="Editar comentario"]').fill("Desde el móvil pequeño");
  // «Cambiado sin aviso» se puso en la base a mano: el otro dispositivo aún puede tener el texto anterior (y no lo pisaría).
  await L.reload(other.page);
  await comment(other.page).getByText("Cambiado sin aviso").waitFor({ timeout: 10000 });
  await editElsewhere("palabralarguisima".repeat(8));
  await comment(m.page).getByTestId("version-choice").waitFor({ timeout: 10000 });
  await comment(m.page).getByTestId("version-choice").scrollIntoViewIfNeeded();
  L.check("BORRADOR móvil: el aviso cabe a 360 px", await comment(m.page).getByTestId("version-choice").evaluate((el) => el.scrollWidth <= el.clientWidth + 1 && el.getBoundingClientRect().right <= innerWidth));
  await m.page.screenshot({ path: `${SHOTS}/r93-comentario-cambiado-movil.png` });
  L.assertNoErrors("BORRADOR", [s, other, m]);
  for (const x of [s, other, m]) await x.ctx.close();
}

// --- Red lenta: el editor con barra aún no se ha descargado y ya se está escribiendo -------------------------------
if (only.includes("desc")) {
  L.scenario("desc: escribir la descripción antes de que llegue el editor");
  await L.seedTasks(L.COL.backlog, ["Red lenta vacía", "Red lenta con texto"]);
  await L.q(`UPDATE "Task" SET description='Texto previo.' WHERE title='Red lenta con texto'`);
  const s = await L.session();
  for (const [title, open, before] of [
    ["Red lenta vacía", "Añade una descripción…", ""],
    ["Red lenta con texto", "Editar", "Texto previo."],
  ]) {
    // Página nueva (sin el editor en memoria): el trozo del editor (ProseMirror) tarda 6 s; el resto, red lenta por CDP.
    const page = await s.ctx.newPage();
    await page.route(/\/_next\/static\/chunks\/.*\.js/, async (route) => {
      const res = await route.fetch().catch(() => null);
      if (!res) return route.abort().catch(() => {});
      const body = await res.text();
      if (body.includes("ProseMirror")) await sleep(6000);
      await route.fulfill({ response: res, body }).catch(() => {});
    });
    await page.goto(`${L.BASE}/p/${(await L.project()).id}`);
    await L.board(page);
    const cdp = await s.ctx.newCDPSession(page);
    await cdp.send("Network.enable");
    await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 400, downloadThroughput: 200 * 1024, uploadThroughput: 200 * 1024 });
    await U.openTask(page, title);
    const dlg = U.dialog(page);
    await dlg.getByRole("button", { name: open, exact: true }).waitFor({ timeout: 20000 });
    await dlg.getByRole("button", { name: open, exact: true }).click();
    // Se escribe nada más abrir, sin esperar a nada.
    let typed = before ? `${before} Hola equipo,` : "Hola equipo,";
    await page.keyboard.type(typed.slice(before.length), { delay: 60 });
    L.check(`DESC (${title}): mientras llega el editor hay un campo provisional`, (await page.locator("[data-provisional-editor]").count()) === 1);
    // Se sigue escribiendo, tecla a tecla, mientras el editor llega y ocupa su sitio (ninguna se pierde en el cambio).
    const more = " esto va con red lenta";
    for (let i = 0; (await page.locator("[data-provisional-editor]").count()) > 0 && i < 600; i++) {
      const ch = more[i % more.length];
      await page.keyboard.type(ch);
      typed += ch;
      await sleep(25);
    }
    for (const ch of typed.endsWith(" ") ? "y más" : " y más") {
      await page.keyboard.type(ch);
      typed += ch;
    }
    const editor = dlg.locator(".ProseMirror");
    await editor.waitFor({ timeout: 30000 });
    L.eq(`DESC (${title}): el campo provisional desaparece`, await page.locator("[data-provisional-editor]").count(), 0);
    const expected = typed.replace(/ +/g, " ").trim();
    L.eq(`DESC (${title}): el editor tiene todo lo tecleado, con el cursor al final`, (await editor.innerText()).replace(/\s+/g, " ").trim(), expected);
    await page.keyboard.press("Control+Enter");
    await L.eqEventually(`DESC (${title}): se guarda entero`, async () => (await L.dbTask(title)).description, expected, { timeout: 20000 });
    await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    await page.close();
  }
  L.assertNoErrors("DESC", [s]);
  await s.ctx.close();
}

// --- Dos pestañas de la misma persona guardan la descripción -------------------------------------------------------
if (only.includes("tabs")) {
  L.scenario("tabs: dos pestañas, la misma persona");
  await L.seedTasks(L.COL.backlog, ["Dos pestañas"]);
  await L.q(`UPDATE "Task" SET description='Inicial' WHERE title='Dos pestañas'`);
  await L.q(`UPDATE "User" SET "editorMode"='MARKDOWN' WHERE email=$1`, [L.ADMIN]);
  const s = await L.session();
  const a = s.page;
  const b = await s.ctx.newPage();
  await b.goto(`${L.BASE}/p/${(await L.project()).id}`);
  await L.board(b);
  for (const p of [a, b]) await U.openTask(p, "Dos pestañas");
  const box = (p) => U.dialog(p).getByPlaceholder("Markdown · @persona · @docs / @sheets / @slides");
  const type = async (p, text) => {
    await U.dialog(p).getByRole("button", { name: "Editar", exact: true }).click();
    await box(p).waitFor();
    await box(p).fill(text);
  };
  const edit = async (p, text) => {
    await type(p, text);
    await box(p).press("Control+Enter");
  };
  // La pestaña B empieza a escribir su descripción antes de que A guarde: es un conflicto de verdad (el mismo campo,
  // escrito sobre el texto anterior). Si B no la estuviera editando, vería la de A al momento y no habría conflicto.
  await type(b, "Desde B");
  // Una sola pestaña guarda varias veces seguidas (y el título): sin avisos de conflicto.
  await edit(a, "Desde A uno");
  await L.eqEventually("TABS: A guarda", async () => (await L.dbTask("Dos pestañas"))?.description, "Desde A uno");
  // Otra vez y enseguida el título, sin esperar a que termine el guardado anterior (con 400 ms de latencia los dos van a
  // la vez): no es un conflicto.
  const cdp = await s.ctx.newCDPSession(a);
  await cdp.send("Network.enable");
  await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 400, downloadThroughput: -1, uploadThroughput: -1 });
  await edit(a, "Desde A dos");
  const title = U.dialog(a).locator("textarea[aria-label='Título']").first();
  await title.fill("Dos pestañas (A)");
  await title.evaluate((el) => el.blur());
  await L.eqEventually("TABS: A vuelve a guardar la descripción y el título justo después", async () => (await L.q(`SELECT title, description FROM "Task" WHERE title LIKE 'Dos pestañas%'`))[0], { title: "Dos pestañas (A)", description: "Desde A dos" });
  L.eq("TABS: A no ha visto ningún aviso de conflicto", await a.getByText(/ha cambiado el texto|Has cambiado el texto/).count(), 0);
  await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  // La pestaña B (abierta antes, con su descripción a medio escribir) la guarda: no pisa la de A y avisa.
  await box(b).press("Control+Enter");
  await b.getByText(/Has cambiado el texto de esta tarea en otra pestaña u otro dispositivo/).first().waitFor({ timeout: 10000 }).catch(() => {});
  L.check("TABS: B recibe el aviso de la otra pestaña", (await b.getByText(/Has cambiado el texto de esta tarea en otra pestaña u otro dispositivo/).count()) > 0);
  L.eq("TABS: la descripción de A no se pierde", (await L.q(`SELECT description FROM "Task" WHERE title='Dos pestañas (A)'`))[0]?.description, "Desde A dos");
  await L.q(`UPDATE "User" SET "editorMode"='WYSIWYG' WHERE email=$1`, [L.ADMIN]);
  await s.ctx.close();
}

// --- Release generada antes de que otra persona renombre una de sus tareas -----------------------------------------
if (only.includes("rel")) {
  L.scenario("rel: título cambiado entre generar y desplegar");
  await L.q(`DELETE FROM "Release"`);
  const [alpha] = await L.seedTasks(L.COL.next, ["Rel Alpha", "Rel Beta"]);
  const s = await L.session({ viewport: U.WIDE });
  const p = s.page;
  for (const [how, open] of [["Generar release", () => p.getByRole("button", { name: "Generar release" }).click()], ["Release con selección", async () => {
    for (const t of ["Rel Alpha", "Rel Beta"]) await L.cardLoc(p, t).locator("[aria-label='Seleccionar']").click();
    await p.getByRole("button", { name: "Release con selección" }).click();
  }]]) {
    await L.reload(p);
    await open();
    const dlg = U.dialog(p);
    await dlg.getByText("Paso 1 de 2").waitFor();
    await dlg.getByRole("button", { name: /Generar con 2 tarea/ }).click();
    await dlg.getByText("Paso 2 de 2").waitFor();
    // Otra persona renombra «Rel Alpha» mientras se revisa el texto.
    await L.q(`UPDATE "Task" SET title='Rel Alpha renombrada', "updatedAt"=NOW() WHERE id=$1`, [alpha]);
    await dlg.getByRole("button", { name: "Marcar como desplegado" }).click();
    await p.locator("[role=dialog]").last().getByRole("button", { name: "Marcar como desplegado" }).click();
    await p.getByText(/Una de las tareas ha cambiado de título mientras tanto: vuelve a generar la release/).first().waitFor({ timeout: 10000 }).catch(() => {});
    L.check(`REL (${how}): aviso de volver a generar`, (await p.getByText(/ha cambiado de título mientras tanto/).count()) > 0);
    L.eq(`REL (${how}): no se registra la release`, (await L.q(`SELECT count(*)::int n FROM "Release"`))[0].n, 0);
    await p.keyboard.press("Escape");
    await sleep(300);
    await p.locator("[role=dialog]").last().getByRole("button", { name: /Descartar|Cerrar sin guardar|Continuar|Cerrar/ }).first().click({ timeout: 2000 }).catch(() => {});
    await L.q(`UPDATE "Task" SET title='Rel Alpha', "updatedAt"=NOW() WHERE id=$1`, [alpha]);
  }
  // Generada de nuevo con los títulos de ahora, sí se despliega. Una de las dos es fija: la pregunta no la cuenta entre las que pasan.
  await L.q(`UPDATE "Task" SET evergreen=true WHERE title='Rel Beta'`);
  await L.reload(p);
  await p.getByRole("button", { name: "Generar release" }).click();
  const dlg = U.dialog(p);
  await dlg.getByRole("button", { name: /Generar con 2 tarea/ }).click();
  await dlg.getByText("Paso 2 de 2").waitFor();
  await dlg.getByRole("button", { name: "Marcar como desplegado" }).click();
  const sure = p.locator("[role=dialog]").last();
  await sure.getByText("Se guardará la release").waitFor();
  const asked = await sure.innerText();
  L.check("REL: la pregunta dice cuántas pasan y que la fija se queda", /1 tarjeta pasará/.test(asked) && asked.includes("La tarea fija se queda en su columna."), asked);
  await sleep(600);
  await sure.getByRole("button", { name: "Marcar como desplegado" }).click();
  await L.eqEventually("REL: generada de nuevo, se despliega", async () => (await L.q(`SELECT count(*)::int n FROM "Release"`))[0].n, 1, { timeout: 15000 });
  await s.ctx.close();
}

await L.closeBrowser(); await L.closeDb();
const failed = L.results.filter((r) => !r.pass);
console.log(`\n${L.results.length - failed.length}/${L.results.length} OK`);
for (const f of failed) console.log("FAIL", f.name, f.detail);
process.exitCode = failed.length ? 1 : 0;
