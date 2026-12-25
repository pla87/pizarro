// Editar en el detalle de la tarea (rondas 67, 68 y 83): un cambio de tipo que no se guarda vuelve al de antes (con su título
// y su descripción); tras «Guardar descripción» el foco queda en la descripción guardada, la columna no salta e Intro
// vuelve a editar; la descripción no se abre sola al volver a la pestaña; un conflicto al cambiar de tipo con la
// descripción a medio escribir no pierde lo escrito (dos personas, con el canal en vivo de la primera cortado para que
// no vea el cambio de la otra); el aviso del cambio de tipo dice si la plantilla de la descripción se aplica o se quita
// (o nada) y su «Deshacer» nombra la tarea sin el prefijo del tipo; una imagen pegada o soltada con el editor abierto se
// adjunta y se inserta en el texto (editor con barra y Markdown; fuera del editor solo se adjunta); una subida lenta que
// acaba con el editor ya cerrado no guarda ni cierra nada, y el «Guardar» del pie la espera; (ronda 83) arrastrar un archivo
// que solo se adjunta no saca la línea de soltar en la descripción (la saca un texto o una imagen que se insertará) y un
// clic a la derecha del final de una línea, hasta el borde, deja el cursor al final de esa línea; y el botón del pie
// dice «Cerrar sin guardar» (o «Descartar» si no cabe) en una ventana ancha. Esperas a una condición, nunca pausas fijas. Misma base y servidor que
// tablero-e2e.mjs. Además: el borrador se recupera al entrar por el enlace de la tarea y el de otra no se borra; el HTML escrito
// como texto, los títulos de cualquier nivel, una tabla y un bloque de código pegados se guardan tal cual; «Cerrar sin guardar»
// con una subida a medias quita el adjunto; una URL o una tabla largas no desplazan el detalle a 375 px; la lista de «@» acompaña al texto y se cierra al salir del campo, y
// Ctrl+Z deshace una mención en Markdown; «Bloqueada por» enseña antes las no terminadas; una fecha tecleada con el año en dos
// cifras o a medias; y un doble clic que abre un diálogo no lo cierra, ni acepta su pregunta, ni abre dos;
// lo que se escribe con los botones de la barra (negrita, cursiva, subrayado, tachado) se ve con ese formato en la tarea guardada, sin marcas a la vista;
// con el teclado, la flecha abre un desplegable en vez de elegir, y el foco no se pierde al usar la barra de selección o los comentarios:
//   cd e2e && BASE=http://localhost:3231 DATABASE_URL=$DBURL node detalle-edicion-e2e.mjs
import * as L from "./qa/lib.mjs";
import * as U from "./qa/ui.mjs";
const { COL } = L;
const only = (process.env.PART || "tipo,foco,pestana,conflicto,aviso,imagen,soltar,clic,lenta,captura,pie,borrador,literal,pegado,ancho,arroba,bloqueo,ctrlintro,teclado,allado,fecha,doble,focos,formato").split(",");

await L.prepareUsers();
await L.cleanBoard();
await L.q(`UPDATE "User" SET "editorMode"='WYSIWYG'`);

const row = async (id) => (await L.q(`SELECT title, description, "kindId" FROM "Task" WHERE id=$1`, [id]))[0];
const attachments = (id) => L.q(`SELECT id, "originalName" AS name FROM "TaskAttachment" WHERE "taskId"=$1 ORDER BY "createdAt", id`, [id]);
/** Dos fotogramas: lo que el detalle hace tras un evento (efectos, foco) ya se ha pintado. */
const frames = (page) => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
const toastWith = (page, text) => page.locator("[data-toasts] > div").filter({ hasText: text });
const editor = (d) => d.locator("[contenteditable=true]").first();
const checkedKind = (d) => d.locator("[role=radiogroup][aria-label=Tipo] [role=radio][aria-checked=true]").innerText();
const titleOf = (page) => U.dialog(page).getAttribute("aria-label");
const saveDesc = (d) => d.getByRole("button", { name: "Guardar descripción" });
/** Abre la descripción en edición (vacía o con texto) y espera al editor. */
async function openDesc(d) {
  const empty = d.getByRole("button", { name: "Añade una descripción…" });
  await (await empty.count() ? empty : d.getByRole("button", { name: "Editar", exact: true })).click();
  await saveDesc(d).waitFor();
}
/** Pega una imagen PNG (hecha con un canvas) con un ClipboardEvent sintético sobre el elemento con el foco. */
const pasteImage = (page, name) =>
  page.evaluate(async (name) => {
    const c = document.createElement("canvas");
    c.width = 40;
    c.height = 30;
    const g = c.getContext("2d");
    g.fillStyle = "#3b82f6";
    g.fillRect(0, 0, 40, 30);
    const blob = await new Promise((r) => c.toBlob(r, "image/png"));
    const dt = new DataTransfer();
    dt.items.add(new File([blob], name, { type: "image/png" }));
    (document.activeElement ?? document.body).dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
  }, name);
/** Suelta una imagen sobre `selector` (dragenter, dragover y drop, cerca de su esquina inferior derecha). */
const dropImage = (page, selector, name) =>
  page.evaluate(async ([selector, name]) => {
    const c = document.createElement("canvas");
    c.width = 30;
    c.height = 30;
    c.getContext("2d").fillRect(0, 0, 30, 30);
    const blob = await new Promise((r) => c.toBlob(r, "image/png"));
    const dt = new DataTransfer();
    dt.items.add(new File([blob], name, { type: "image/png" }));
    const el = document.querySelector(selector);
    const r = el.getBoundingClientRect();
    for (const type of ["dragenter", "dragover", "drop"]) {
      el.dispatchEvent(new DragEvent(type, { dataTransfer: dt, bubbles: true, cancelable: true, clientX: r.right - 4, clientY: r.bottom - 4 }));
    }
  }, [selector, name]);

// --- (Ronda 67) Un cambio de tipo que no se guarda vuelve al tipo de antes, con su título y su descripción -----------
if (only.includes("tipo")) {
  L.scenario("tipo: sin conexión, el cambio de tipo no se guarda y todo vuelve a como estaba");
  const [id] = await L.seedTasks(COL.backlog, ["Tipo sin red"]);
  const s = await L.session();
  await U.openTask(s.page, "Tipo sin red");
  const d = U.dialog(s.page);
  L.eq("TIPO: empieza en «Funcionalidad»", await checkedKind(d), "Funcionalidad");
  await s.ctx.setOffline(true);
  // «Respuesta» pone su prefijo en el título y su plantilla en la descripción; sin red no se puede guardar.
  await d.getByRole("radio", { name: "Respuesta" }).click();
  await L.eqEventually("TIPO: sin red, el selector vuelve a «Funcionalidad»", () => checkedKind(d), "Funcionalidad", { timeout: 15000 });
  await L.eqEventually("TIPO: el título vuelve al de antes (sin «Respuesta»)", () => titleOf(s.page), "Tipo sin red");
  await L.eqEventually("TIPO: la descripción sigue vacía (sin la plantilla de «Respuesta»)", () => d.getByRole("button", { name: "Añade una descripción…" }).count(), 1);
  await s.ctx.setOffline(false);
  L.eq("TIPO: en la base no ha cambiado nada", await row(id), { title: "Tipo sin red", description: "", kindId: "kind_funcionalidad" });
  // Con la red de vuelta, el mismo cambio sí se guarda.
  await L.waitFor(() => s.page.evaluate(() => navigator.onLine));
  await d.getByRole("radio", { name: "Respuesta" }).click();
  await L.eqEventually("TIPO: con red, el cambio se guarda (tipo y título)", async () => { const r = await row(id); return [r.kindId, r.title]; }, ["kind_respuesta", "Respuesta Tipo sin red"], { timeout: 10000 });
  await U.closeDialog(s.page);
  await s.ctx.close();
}

// --- (Ronda 67) «Guardar descripción»: el foco en la descripción guardada, la columna quieta e Intro vuelve a editar --
if (only.includes("foco")) {
  L.scenario("foco: tras «Guardar descripción» el foco y la columna se quedan donde estaban");
  const long = Array.from({ length: 40 }, (_, i) => `Párrafo ${i + 1} de una descripción larga.`).join("\n\n");
  const [id] = await L.seedTasks(COL.backlog, ["Foco al guardar"]);
  await L.q(`UPDATE "Task" SET description=$1 WHERE id=$2`, [long, id]);
  const s = await L.session({ viewport: { width: 1500, height: 700 } });
  await U.openTask(s.page, "Foco al guardar");
  const d = U.dialog(s.page);
  // El título guardado con Intro: el foco queda detrás de él y el siguiente Tab sigue por ahí (antes, desde el principio).
  await d.locator("textarea[aria-label='Título']").first().click();
  await s.page.keyboard.press("End"); await s.page.keyboard.type(" editado"); await s.page.keyboard.press("Enter");
  await L.eqEventually("FOCO: el título se guarda con Intro", async () => (await row(id)).title.endsWith(" editado"), true);
  const fromTitle = () => s.page.evaluate(() => {
    const [title, el] = [document.querySelector("[role=dialog] textarea[aria-label='Título']"), document.activeElement];
    return el === document.body ? "página" : el === title ? "título" : title.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING ? "detrás del título" : "antes del título";
  });
  L.eq("FOCO: tras Intro en el título, el foco queda detrás de él", await fromTitle(), "detrás del título");
  await s.page.keyboard.press("Tab");
  L.eq("FOCO: y Tab sigue desde ahí", await fromTitle(), "detrás del título");
  // Doble clic en un párrafo de en medio (la columna se desplaza hasta él) y se escribe al final de su línea.
  await d.getByRole("group", { name: "Descripción" }).getByText("Párrafo 20 de una descripción larga.", { exact: true }).dblclick();
  await saveDesc(d).waitFor();
  await L.waitFor(() => s.page.evaluate(() => document.activeElement?.closest("[contenteditable=true]") !== null));
  await s.page.keyboard.press("End");
  await s.page.keyboard.type(" Editado.");
  const headingTop = () => d.locator("h3", { hasText: /^Descripción$/ }).evaluate((el) => el.getBoundingClientRect().top);
  // El botón a la vista antes de medir: así el clic no desplaza la columna por su cuenta.
  await saveDesc(d).scrollIntoViewIfNeeded();
  const before = await headingTop();
  await saveDesc(d).click();
  await L.eqEventually("FOCO: la descripción se guarda", async () => (await row(id)).description.includes("Párrafo 20 de una descripción larga. Editado."), true);
  await L.checkEventually("FOCO: el foco queda en la descripción guardada", () => s.page.evaluate(() => {
    const el = document.activeElement;
    return el?.getAttribute("role") === "group" && el.getAttribute("aria-label") === "Descripción";
  }));
  const after = await headingTop();
  L.check("FOCO: la columna no salta (la sección se queda en su sitio)", Math.abs(after - before) < 2, `antes ${before}, después ${after}`);
  await s.page.keyboard.press("Enter");
  L.check("FOCO: Intro vuelve a abrir la descripción en edición", await saveDesc(d).waitFor({ timeout: 5000 }).then(() => true, () => false));
  // Sin cambios, Escape la cierra sin preguntar.
  await s.page.keyboard.press("Escape");
  await saveDesc(d).waitFor({ state: "detached", timeout: 5000 });
  L.assertNoErrors("FOCO", [s]);
  await U.closeDialog(s.page);
  await s.ctx.close();
}

// --- (Ronda 67) Volver a la pestaña con el foco en la descripción guardada no la abre en edición -----------------------
if (only.includes("pestana")) {
  L.scenario("pestaña: la descripción no se abre sola al volver a la pestaña");
  const [id] = await L.seedTasks(COL.backlog, ["Volver a la pestaña"]);
  await L.q(`UPDATE "Task" SET description='Texto corto.' WHERE id=$1`, [id]);
  const s = await L.session();
  await U.openTask(s.page, "Volver a la pestaña");
  const d = U.dialog(s.page);
  const read = d.getByRole("group", { name: "Descripción" });
  // Con el teclado: el foco en la descripción, Intro la edita y Ctrl+Intro la guarda.
  await read.focus();
  await s.page.keyboard.press("Enter");
  await saveDesc(d).waitFor();
  await L.waitFor(() => s.page.evaluate(() => document.activeElement?.closest("[contenteditable=true]") !== null));
  await s.page.keyboard.press("Control+End");
  await s.page.keyboard.type(" Y algo más.");
  await s.page.keyboard.press("Control+Enter");
  await L.eqEventually("PESTAÑA: guardada con Ctrl+Intro", async () => (await row(id)).description, "Texto corto. Y algo más.");
  // En Markdown el cuadro recibe el foco aún antes: tampoco entra el Intro que lo abre.
  await L.q(`UPDATE "User" SET "editorMode"='MARKDOWN' WHERE email=$1`, [L.ADMIN]);
  const m = await L.session();
  await U.openTask(m.page, "Volver a la pestaña");
  await U.dialog(m.page).getByRole("group", { name: "Descripción" }).focus();
  await m.page.keyboard.press("Enter");
  const plain = U.dialog(m.page).locator("textarea.font-mono");
  await plain.waitFor();
  await L.sleep(300);
  L.eq("PESTAÑA: en Markdown, Intro abre la descripción sin meter una línea", await plain.inputValue(), "Texto corto. Y algo más.");
  await m.ctx.close();
  await L.q(`UPDATE "User" SET "editorMode"='WYSIWYG' WHERE email=$1`, [L.ADMIN]);
  await L.checkEventually("PESTAÑA: el foco queda en la descripción guardada", () => read.evaluate((el) => el === document.activeElement));
  // Otra pestaña delante y vuelta a esta; y lo que hace el navegador al volver: devolver el foco al mismo elemento, sin
  // elemento de origen.
  const other = await s.ctx.newPage();
  await other.goto("about:blank");
  await other.bringToFront();
  await s.page.bringToFront();
  await other.close();
  await s.page.evaluate(() => {
    const el = document.activeElement;
    window.dispatchEvent(new Event("blur"));
    if (el instanceof HTMLElement) {
      el.blur();
      window.dispatchEvent(new Event("focus"));
      el.focus();
    }
  });
  await frames(s.page);
  L.eq("PESTAÑA: la descripción sigue en lectura (no se ha abierto el editor)", await saveDesc(d).count(), 0);
  L.check("PESTAÑA: y con el foco en ella", await read.evaluate((el) => el === document.activeElement));
  L.assertNoErrors("PESTAÑA", [s]);
  await U.closeDialog(s.page);
  await s.ctx.close();
}

// --- (Ronda 68) Conflicto al cambiar de tipo con la descripción a medio escribir: lo escrito no se pierde ----------------
if (only.includes("conflicto")) {
  L.scenario("conflicto: otra persona cambia el título mientras se escribe la descripción y se cambia de tipo");
  const [id] = await L.seedTasks(COL.backlog, ["Conflicto de tipo"]);
  const a = await L.session();
  await a.ctx.grantPermissions(["clipboard-read", "clipboard-write"], { origin: L.BASE });
  const b = await L.session({ email: L.USER2 });
  // La primera persona, sin canal en vivo: no ve el cambio de la segunda y su cambio de tipo choca con él.
  await a.page.route(/\/api\/projects\/[^/]+\/events/, (r) => r.abort());
  await L.reload(a.page);
  await U.openTask(a.page, "Conflicto de tipo");
  const da = U.dialog(a.page);
  await openDesc(da);
  await editor(da).click();
  await a.page.keyboard.type("Texto sin guardar de A");
  // La segunda persona cambia el título.
  await U.openTask(b.page, "Conflicto de tipo");
  const db = U.dialog(b.page);
  // El título del detalle es un área de texto (un botón solo con menciones o en una ventana estrecha).
  await db.locator("textarea[aria-label='Título']").first().click();
  await b.page.keyboard.press("Control+a");
  await b.page.keyboard.type("Conflicto de tipo (cambiado por B)");
  await b.page.keyboard.press("Enter");
  await L.eqEventually("CONFLICTO: la segunda persona guarda su título", async () => (await row(id)).title, "Conflicto de tipo (cambiado por B)");
  // La primera cambia de tipo: «Respuesta» pone su prefijo en el título que ella ve (el viejo) → conflicto.
  await da.getByRole("radio", { name: "Respuesta" }).click();
  await L.checkEventually("CONFLICTO: se avisa del conflicto", async () => (await toastWith(a.page, "ha cambiado el texto de esta tarea").count()) > 0, { timeout: 10000 });
  await L.eqEventually("CONFLICTO: el detalle recarga el título de la otra persona", () => titleOf(a.page), "Conflicto de tipo (cambiado por B)");
  await frames(a.page);
  L.eq("CONFLICTO: la descripción sigue abierta en edición", await saveDesc(da).count(), 1);
  L.eq("CONFLICTO: con lo escrito (no se ha recargado el editor)", (await editor(da).innerText()).trim(), "Texto sin guardar de A");
  L.eq("CONFLICTO: el tipo vuelve al de antes", await checkedKind(da), "Funcionalidad");
  await saveDesc(da).click();
  await L.eqEventually("CONFLICTO: al guardarla, se guarda lo escrito (sin pisar el título de la otra persona)", async () => { const r = await row(id); return [r.title, r.description, r.kindId]; }, ["Conflicto de tipo (cambiado por B)", "Texto sin guardar de A", "kind_funcionalidad"]);

  // Y si además la otra persona cambió la descripción: lo escrito sigue ahí y se avisa junto a los botones.
  L.scenario("conflicto: otra persona cambia título y descripción");
  await openDesc(da);
  await editor(da).click();
  await a.page.keyboard.press("Control+End");
  await a.page.keyboard.type(" y más");
  await L.q(`UPDATE "Task" SET title='Conflicto de tipo (otra vez B)', description='Descripción de B', "contentUpdatedAt"=NOW(), "updatedAt"=NOW() WHERE id=$1`, [id]);
  await da.getByRole("radio", { name: "Respuesta" }).click();
  await L.eqEventually("CONFLICTO 2: el detalle recarga el título de la otra persona", () => titleOf(a.page), "Conflicto de tipo (otra vez B)", { timeout: 10000 });
  await L.checkEventually("CONFLICTO 2: aviso de que la descripción guardada ha cambiado", async () => (await da.locator("[data-desc-remote]").count()) === 1);
  L.eq("CONFLICTO 2: lo escrito sigue en el editor", (await editor(da).innerText()).trim(), "Texto sin guardar de A y más");
  // Guardar ahora choca con la descripción de la otra persona: se avisa y se puede copiar lo escrito (no se pisa la suya).
  // La descripción de B se cambió por SQL sin cambiar quién la tocó por última vez (A, en el primer conflicto), así que
  // este aviso dice «Has cambiado…». Solo ese: los del cambio de tipo («Segunda Persona ha cambiado…») también llevan
  // «Copiar tu texto», pero copian el título, y antes la prueba pulsaba uno de ellos sin esperar al de la descripción.
  const copy = toastWith(a.page, /Has cambiado el texto de esta tarea/).getByRole("button", { name: "Copiar tu texto" });
  const copiesBefore = await copy.count();
  await saveDesc(da).click();
  await L.waitFor(async () => (await copy.count()) > copiesBefore, { timeout: 10000 });
  L.eq("CONFLICTO 2: al guardar choca y no pisa la descripción de la otra persona", (await row(id)).description, "Descripción de B");
  await L.eqEventually("CONFLICTO 2: el detalle enseña la descripción de la otra persona (recargada, sin el editor)", async () => [await saveDesc(da).count(), (await da.getByRole("group", { name: "Descripción" }).innerText()).trim()], [0, "Descripción de B"]);
  await copy.last().click();
  await L.eqEventually("CONFLICTO 2: «Copiar tu texto» copia lo escrito", () => a.page.evaluate(() => navigator.clipboard.readText()), "Texto sin guardar de A y más");
  L.assertNoErrors("CONFLICTO", [b]);
  await a.ctx.close();
  await b.ctx.close();
}

// --- (Ronda 68) El aviso del cambio de tipo dice lo que de verdad ha cambiado, y su «Deshacer» nombra bien la tarea ------
if (only.includes("aviso")) {
  L.scenario("aviso: plantilla de la descripción aplicada, quitada o nada");
  const [id] = await L.seedTasks(COL.backlog, ["Varias dos"]);
  const s = await L.session();
  await U.openTask(s.page, "Varias dos");
  const d = U.dialog(s.page);
  const kindTo = async (name, kindId) => {
    await d.getByRole("radio", { name }).click();
    await L.eqEventually(`AVISO: tipo «${name}» guardado`, async () => (await row(id)).kindId, kindId, { timeout: 10000 });
  };
  // Vacía, a un tipo con plantilla: aplicada.
  await kindTo("Respuesta", "kind_respuesta");
  await L.checkEventually("AVISO: a «Respuesta», «plantilla de la descripción aplicada»", async () => (await toastWith(s.page, "Tipo cambiado: plantilla de la descripción aplicada").count()) === 1);
  // «Deshacer» del aviso: nombra la tarea sin el prefijo que puso el tipo («Respuesta Varias dos»).
  await toastWith(s.page, "Tipo cambiado: plantilla de la descripción aplicada").getByRole("button", { name: "Deshacer", exact: true }).click();
  await L.checkEventually("AVISO: «Deshecho el cambio de tipo de «Varias dos»» (sin el prefijo del tipo)", async () => (await toastWith(s.page, "Deshecho el cambio de tipo de «Varias dos»").count()) === 1);
  await L.eqEventually("AVISO: deshecho (tipo, título y descripción de antes)", () => row(id), { title: "Varias dos", description: "", kindId: "kind_funcionalidad" });
  // Otra vez a «Respuesta» y de ahí a «Corrección» (sin plantilla): quitada, no «aplicada».
  await kindTo("Respuesta", "kind_respuesta");
  // Con el primer cambio ya recibido en la página, como al hacerlo a mano.
  await L.eqEventually("AVISO: aplicada otra vez", () => toastWith(s.page, "Tipo cambiado: plantilla de la descripción aplicada").count(), 1);
  await kindTo("Corrección", "kind_correccion");
  await L.checkEventually("AVISO: de «Respuesta» a «Corrección» con la plantilla sin tocar, «plantilla de la descripción quitada»", async () => (await toastWith(s.page, "Tipo cambiado: plantilla de la descripción quitada").count()) === 1);
  L.eq("AVISO: la descripción vuelve a estar vacía y el título sin prefijo", await row(id), { title: "Varias dos", description: "", kindId: "kind_correccion" });
  // Descripción escrita por la persona (sin la plantilla) en «Respuesta» → «Corrección»: no cambia nada más que el tipo.
  await L.q(`UPDATE "Task" SET "kindId"='kind_respuesta', description='Lo escribí yo.', "contentUpdatedAt"=NOW(), "updatedAt"=NOW() WHERE id=$1`, [id]);
  await U.closeDialog(s.page);
  await L.reload(s.page);
  await U.openTask(s.page, "Varias dos");
  await L.eqEventually("AVISO: abierta en «Respuesta» con lo escrito", () => checkedKind(d), "Respuesta");
  const toastsBefore = await toastWith(s.page, "Tipo cambiado").count();
  await kindTo("Corrección", "kind_correccion");
  await d.locator("[data-save-status]").filter({ hasText: "Guardado" }).waitFor({ timeout: 10000 });
  await frames(s.page);
  L.eq("AVISO: con la descripción escrita por la persona, ningún «Tipo cambiado…»", (await toastWith(s.page, "Tipo cambiado").count()) - toastsBefore, 0);
  L.eq("AVISO: la descripción escrita se queda tal cual", (await row(id)).description, "Lo escribí yo.");
  L.assertNoErrors("AVISO", [s]);
  await U.closeDialog(s.page);
  await s.ctx.close();
}

// --- (Ronda 68) Pegar o soltar una imagen con la descripción en edición: adjunto e imagen en el texto ------------------
if (only.includes("imagen")) {
  L.scenario("imagen: pegar y soltar una imagen en la descripción en edición (editor con barra)");
  const [id] = await L.seedTasks(COL.backlog, ["Imagen en la descripción"]);
  const s = await L.session();
  await U.openTask(s.page, "Imagen en la descripción");
  const d = U.dialog(s.page);
  await openDesc(d);
  await editor(d).click();
  await s.page.keyboard.type("Antes después");
  // El cursor tras «Antes »: ahí va la imagen.
  await s.page.keyboard.press("Home");
  for (let i = 0; i < "Antes ".length; i++) await s.page.keyboard.press("ArrowRight");
  await pasteImage(s.page, "captura.png");
  await L.eqEventually("IMAGEN: se sube como adjunto de la tarea", async () => (await attachments(id)).length, 1, { timeout: 15000 });
  const [first] = await attachments(id);
  await L.eqEventually("IMAGEN: y se inserta en el editor", () => d.locator(`[contenteditable=true] img[src="/api/attachments/${first.id}"]`).count(), 1);
  await L.eqEventually("IMAGEN: sale también en «Capturas y adjuntos»", () => d.locator(`img[src="/api/attachments/${first.id}?thumb=1"]`).count(), 1);
  await saveDesc(d).click();
  await L.eqEventually("IMAGEN: guardada donde estaba el cursor", async () => (await row(id)).description, `Antes\n\n![${first.name}](/api/attachments/${first.id})\n\ndespués`); // ronda 69: la imagen va en su propio párrafo
  L.eq("IMAGEN: la descripción guardada la muestra", await d.getByRole("group", { name: "Descripción" }).locator(`img[src^="/api/attachments/${first.id}"]`).count(), 1);
  // Soltar un fichero de imagen sobre el editor abierto: adjunto e imagen en el texto; el aviso «Suelta para adjuntar» se va.
  await openDesc(d);
  await editor(d).click();
  await dropImage(s.page, "[role=dialog] [contenteditable=true]", "soltada.png");
  await L.eqEventually("IMAGEN: soltada, un adjunto más", async () => (await attachments(id)).length, 2, { timeout: 15000 });
  const second = (await attachments(id))[1];
  await L.eqEventually("IMAGEN: soltada, también en el editor", () => d.locator(`[contenteditable=true] img[src="/api/attachments/${second.id}"]`).count(), 1);
  L.eq("IMAGEN: sin el aviso de soltar a la vista", await s.page.getByText(/^Suelta para (adjuntar|insertar en la descripción)$/).count(), 0);
  await saveDesc(d).click();
  await L.eqEventually("IMAGEN: guardada con las dos", async () => { const t = (await row(id)).description; return [t.includes(`(/api/attachments/${first.id})`), t.includes(`![${second.name}](/api/attachments/${second.id})`)]; }, [true, true]);
  // Fuera del editor: solo se adjunta (como siempre).
  await s.page.evaluate(() => (document.activeElement instanceof HTMLElement ? document.activeElement.blur() : undefined));
  const saved = (await row(id)).description;
  await pasteImage(s.page, "fuera.png");
  await L.eqEventually("IMAGEN: fuera del editor, se adjunta", async () => (await attachments(id)).length, 3, { timeout: 15000 });
  L.eq("IMAGEN: … y la descripción no cambia", (await row(id)).description, saved);
  L.eq("IMAGEN: … ni se abre el editor", await saveDesc(d).count(), 0);
  // (Ronda 68, revisión) «Guardar descripción» justo después de pegar: espera a la subida y guarda la imagen en el texto
  // (antes se guardaba sin ella y la imagen solo quedaba como adjunto).
  await openDesc(d);
  await editor(d).click();
  await s.page.keyboard.press("Control+End");
  await pasteImage(s.page, "deprisa.png");
  await saveDesc(d).click();
  await L.eqEventually("IMAGEN: guardar mientras sube, un adjunto más", async () => (await attachments(id)).length, 4, { timeout: 15000 });
  const quick = (await attachments(id))[3];
  await L.eqEventually("IMAGEN: guardar mientras sube espera y la guarda en el texto", async () => (await row(id)).description.includes(`(/api/attachments/${quick.id})`), true, { timeout: 15000 });
  await L.eqEventually("IMAGEN: … y el editor se cierra al guardarla", () => saveDesc(d).count(), 0);
  L.assertNoErrors("IMAGEN", [s]);
  await U.closeDialog(s.page);
  await s.ctx.close();

  L.scenario("imagen: pegar una imagen en la descripción en Markdown");
  await L.q(`UPDATE "User" SET "editorMode"='MARKDOWN' WHERE email=$1`, [L.ADMIN]);
  const [mid] = await L.seedTasks(COL.backlog, ["Imagen en Markdown"]);
  const m = await L.session();
  await U.openTask(m.page, "Imagen en Markdown");
  const dm = U.dialog(m.page);
  await openDesc(dm);
  const area = dm.getByPlaceholder("Markdown · @persona · @docs / @sheets / @slides");
  await area.fill("Uno dos");
  await area.evaluate((el) => {
    el.focus();
    el.setSelectionRange(3, 3);
  });
  await pasteImage(m.page, "captura.png");
  await L.eqEventually("MARKDOWN: se sube como adjunto", async () => (await attachments(mid)).length, 1, { timeout: 15000 });
  const [att] = await attachments(mid);
  const md = `Uno ![${att.name}](/api/attachments/${att.id}) dos`;
  await L.eqEventually("MARKDOWN: y se inserta en el cursor", () => area.inputValue(), md);
  await saveDesc(dm).click();
  await L.eqEventually("MARKDOWN: guardada", async () => (await row(mid)).description, md);
  L.assertNoErrors("MARKDOWN", [m]);
  await U.closeDialog(m.page);
  await m.ctx.close();
  await L.q(`UPDATE "User" SET "editorMode"='WYSIWYG'`);
}

// --- (Ronda 83) Arrastrar archivos que solo se adjuntan no enseña la línea de soltar dentro de la descripción ------------
if (only.includes("soltar")) {
  L.scenario("soltar: archivos sobre la descripción en «Nueva tarea» y en el detalle");
  const dropLine = (page) => page.locator(".prosemirror-dropcursor-block, .prosemirror-dropcursor-inline").count();
  /** Arrastra (dragenter y dragover, sin soltar) un archivo o un texto sobre el centro de `selector`. */
  const dragOver = (page, selector, item) =>
    page.evaluate(([selector, item]) => {
      const dt = new DataTransfer();
      if (item.file) dt.items.add(new File(["x"], item.file, { type: item.type }));
      else dt.setData("text/plain", item.text);
      const el = document.querySelector(selector);
      const r = el.getBoundingClientRect();
      const o = { dataTransfer: dt, bubbles: true, cancelable: true, clientX: r.left + r.width / 2, clientY: r.top + 12 };
      el.dispatchEvent(new DragEvent("dragenter", o));
      el.dispatchEvent(new DragEvent("dragover", o));
    }, [selector, item]);
  /** Fin del arrastre (sin soltar): se van el aviso y la línea. */
  const dragEnd = async (page, selector) => {
    await page.evaluate((selector) => {
      const el = document.querySelector(selector);
      el.dispatchEvent(new DragEvent("dragleave", { bubbles: true, relatedTarget: null }));
      document.dispatchEvent(new DragEvent("dragend", { bubbles: true }));
    }, selector);
    await L.eqEventually("SOLTAR: al acabar el arrastre, sin aviso ni línea", async () => [await page.getByText(/^Suelta para/).count(), await dropLine(page)], [0, 0]);
  };
  const box = "[role=dialog] [contenteditable=true]";
  const s = await L.session();
  await s.page.getByRole("button", { name: "Nueva tarea", exact: true }).first().click();
  const nd = U.dialog(s.page);
  await nd.locator("[contenteditable=true]").click();
  await s.page.keyboard.type("Texto de la nueva tarea");
  await dragOver(s.page, box, { file: "pedido.zip", type: "application/zip" });
  await L.eqEventually("SOLTAR: «Nueva tarea», un ZIP encima de la descripción: «Suelta para adjuntar»", () => s.page.getByText("Suelta para adjuntar", { exact: true }).count(), 1);
  L.eq("SOLTAR: … sin la línea de soltar en el texto", await dropLine(s.page), 0);
  await dragEnd(s.page, box);
  await dragOver(s.page, box, { file: "captura.png", type: "image/png" });
  await L.eqEventually("SOLTAR: una imagen (aquí solo se adjunta): «Suelta para adjuntar»", () => s.page.getByText("Suelta para adjuntar", { exact: true }).count(), 1);
  L.eq("SOLTAR: … y tampoco sale la línea", await dropLine(s.page), 0);
  await dragEnd(s.page, box);
  // Un texto arrastrado sí va al editor: la línea sigue saliendo (y sin aviso de adjuntar).
  await dragOver(s.page, box, { text: "arrastrado" });
  await L.eqEventually("SOLTAR: arrastrar texto sigue enseñando la línea de soltar", () => dropLine(s.page), 1);
  L.eq("SOLTAR: … sin el aviso de adjuntar", await s.page.getByText(/^Suelta para/).count(), 0);
  await dragEnd(s.page, box);
  L.eq("SOLTAR: el texto de la descripción no ha cambiado", (await nd.locator("[contenteditable=true]").innerText()).trim(), "Texto de la nueva tarea");
  await s.ctx.close();

  // Detalle con la descripción en edición: un ZIP solo se adjunta (sin línea); una imagen se inserta donde se suelta (con
  // línea y el aviso que lo dice).
  await L.seedTasks(COL.backlog, ["Soltar en el detalle"]);
  const s2 = await L.session();
  await U.openTask(s2.page, "Soltar en el detalle");
  const d = U.dialog(s2.page);
  await openDesc(d);
  await editor(d).click();
  await s2.page.keyboard.type("Texto del detalle");
  await dragOver(s2.page, box, { file: "pedido.zip", type: "application/zip" });
  await L.eqEventually("SOLTAR: detalle, un ZIP encima de la descripción: «Suelta para adjuntar»", () => s2.page.getByText("Suelta para adjuntar", { exact: true }).count(), 1);
  L.eq("SOLTAR: … sin la línea de soltar", await dropLine(s2.page), 0);
  await dragEnd(s2.page, box);
  await dragOver(s2.page, box, { file: "captura.png", type: "image/png" });
  await L.eqEventually("SOLTAR: detalle, una imagen: «Suelta para insertar en la descripción»", () => s2.page.getByText("Suelta para insertar en la descripción", { exact: true }).count(), 1);
  L.eq("SOLTAR: … con la línea donde entrará", await dropLine(s2.page), 1);
  await dragEnd(s2.page, box);
  L.eq("SOLTAR: el texto no ha cambiado", (await editor(d).innerText()).trim(), "Texto del detalle");
  L.assertNoErrors("SOLTAR", [s2]);
  await s2.ctx.close();
}

// --- (Ronda 83) Clic a la derecha del final de una línea, hasta el borde: el cursor va al final de esa línea -------------
if (only.includes("clic")) {
  L.scenario("clic: en el hueco a la derecha de una línea de la descripción");
  const LONG = "otro elemento de la lista bastante más largo que los demás, que ocupa más de una línea entera en el editor del detalle de la tarea";
  const [id] = await L.seedTasks(COL.backlog, ["Clic al final"]);
  await L.q(`UPDATE "Task" SET description=$2 WHERE id=$1`, [id, `- primer elemento.\n- ${LONG}\n\nPárrafo corto.\n\n> Una cita.`]);
  const s = await L.session();
  await U.openTask(s.page, "Clic al final");
  const d = U.dialog(s.page);
  /**
   * Puntos a la derecha del final de una línea de `root`: la línea `line` (0, la primera) del bloque cuyo texto empieza por
   * `start`, a `fracs` del hueco entre el final del texto y el borde derecho de la caja.
   */
  const gapPoints = (root, start, line, fracs) =>
    root.evaluate((el, [start, line, fracs]) => {
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      let n = walker.nextNode();
      while (n && !n.textContent.startsWith(start)) n = walker.nextNode();
      const range = document.createRange();
      range.selectNodeContents(n);
      const r = [...range.getClientRects()][line];
      // El borde: el del editor (su margen interior incluido) o el de la vista de lectura.
      const edge = el.getBoundingClientRect().right;
      return fracs.map((f) => ({ x: r.right + (edge - r.right) * f, y: (r.top + r.bottom) / 2, lineRight: r.right, lineTop: r.top }));
    }, [start, line, fracs]);
  /** Dónde está el cursor del editor: si está al final de su bloque, y su posición en la ventana. */
  const caret = () =>
    editor(d).evaluate((el) => {
      const { view, state } = el.editor;
      const { $from, empty } = state.selection;
      const c = view.coordsAtPos($from.pos, -1);
      return { empty, atEnd: $from.parentOffset === $from.parent.content.size, text: $from.parent.textContent.slice(0, 12), left: c.left, top: c.top };
    });
  // Vista de lectura: doble clic casi en el borde, a la derecha de «primer elemento.».
  const read = d.getByRole("group", { name: "Descripción" });
  const [farRead] = await gapPoints(read, "primer", 0, [0.95]);
  await s.page.mouse.dblclick(farRead.x, farRead.y);
  await saveDesc(d).waitFor();
  await L.eqEventually("CLIC: doble clic en el borde de la vista de lectura: cursor al final de «primer elemento.»", async () => { const c = await caret(); return [c.empty, c.atEnd, c.text]; }, [true, true, "primer eleme"]);
  // Editor abierto: clics en el margen derecho (antes, en un elemento de lista o una cita, el cursor iba al principio de la
  // línea) y en el hueco de una línea partida (el final de esa línea, no el del bloque). Cada clic en una línea distinta, para
  // que ProseMirror no lo tome por un doble clic.
  const targets = [
    ["primer", 0, 0.95, "primer eleme", true],
    ["Párrafo", 0, 0.9, "Párrafo cort", true],
    ["Una cita", 0, 0.95, "Una cita.", true],
    ["primer", 0, 0.6, "primer eleme", true],
    ["otro", 0, 0.6, "otro element", false],
    ["Una cita", 0, 0.6, "Una cita.", true],
    ["otro", 0, 0.95, "otro element", false],
  ];
  for (const [start, line, frac, text, blockEnd] of targets) {
    const [p] = await gapPoints(editor(d), start, line, [frac]);
    await s.page.mouse.click(p.x, p.y);
    // El editor lee el cursor que pone el navegador un instante después (selectionchange): se espera a que llegue.
    let c;
    const ok = () => {
      // En la línea partida, el final de esa línea (misma altura, junto al último carácter), no el del bloque.
      const onLineEnd = Math.abs(c.left - p.lineRight) < 3 && Math.abs(c.top - p.lineTop) < 4;
      return c.empty && c.text === text && (blockEnd ? c.atEnd : onLineEnd && !c.atEnd);
    };
    await L.waitFor(async () => {
      c = await caret();
      return ok();
    });
    L.check(`CLIC: editor, ${Math.round(frac * 100)} % del hueco tras «${start}…» (línea ${line + 1}): cursor al final de la línea`, ok(), JSON.stringify({ c, p }));
  }
  // Seleccionar arrastrando desde el margen sigue seleccionando (el clic sin moverse es lo único que cambia).
  const [from] = await gapPoints(editor(d), "Párrafo", 0, [0.9]);
  const [to] = await gapPoints(editor(d), "primer", 0, [0]);
  await s.page.mouse.move(from.x, from.y);
  await s.page.mouse.down();
  await s.page.mouse.move(to.x - 30, to.y, { steps: 5 });
  await s.page.mouse.up();
  L.check("CLIC: arrastrar desde el margen sigue seleccionando texto", !(await caret()).empty);
  L.assertNoErrors("CLIC", [s]);
  await U.closeDialog(s.page);
  await s.ctx.close();
}

// --- (Ronda 68, segunda vuelta) Una subida lenta que acaba con el editor ya cerrado no guarda ni cierra nada -------------
if (only.includes("lenta")) {
  L.scenario("lenta: imagen subiéndose, «Guardar descripción» y cerrar con «Descartar cambios»");
  const [id] = await L.seedTasks(COL.backlog, ["Subida lenta"]);
  await L.q(`UPDATE "Task" SET description='Guardada antes' WHERE id=$1`, [id]);
  const s = await L.session();
  // La subida se queda esperando hasta que la prueba la suelta (sin pausas fijas).
  let release = () => {};
  const gate = () => new Promise((r) => (release = r));
  let held = gate();
  await s.page.route(/\/api\/tasks\/[^/]+\/attachments/, async (r) => {
    if (r.request().method() === "POST") await held;
    await r.continue();
  });
  const uploading = (d) => d.locator("[data-desc-uploading]");
  await U.openTask(s.page, "Subida lenta");
  let d = U.dialog(s.page);
  await openDesc(d);
  await editor(d).click();
  await s.page.keyboard.press("Control+End");
  await s.page.keyboard.type(" y escrito sin guardar");
  await pasteImage(s.page, "lenta.png");
  await L.eqEventually("LENTA: dice «Subiendo imagen…»", async () => (await uploading(d).innerText()).trim(), "Subiendo imagen…");
  await saveDesc(d).click();
  await L.eqEventually("LENTA: «Guardar descripción» espera a la imagen", async () => (await uploading(d).innerText()).trim(), "Subiendo imagen…; se guardará al terminar");
  await d.getByRole("button", { name: "Cerrar", exact: true }).first().click();
  await s.page.getByRole("button", { name: "Descartar cambios" }).click();
  await U.dialog(s.page).waitFor({ state: "detached", timeout: 5000 });
  release();
  await L.eqEventually("LENTA: la imagen llega igual (adjunto de la tarea)", async () => (await attachments(id)).length, 1, { timeout: 15000 });
  await L.checkEventually("LENTA: y avisa de que el editor ya estaba cerrado", async () => (await toastWith(s.page, "el editor ya estaba cerrado").count()) > 0, { timeout: 10000 });
  await U.settle(s.page);
  L.eq("LENTA: la descripción guardada no cambia (se había descartado)", (await row(id)).description, "Guardada antes");

  L.scenario("lenta: pegar, «Cancelar» y volver a abrir el editor");
  held = gate();
  await U.openTask(s.page, "Subida lenta");
  d = U.dialog(s.page);
  await openDesc(d);
  await editor(d).click();
  await pasteImage(s.page, "cancelada.png");
  await L.eqEventually("LENTA 2: dice «Subiendo imagen…»", () => uploading(d).count(), 1);
  await d.getByRole("button", { name: "Cancelar", exact: true }).click();
  await openDesc(d);
  L.eq("LENTA 2: el editor nuevo no hereda la subida del anterior", await uploading(d).count(), 0);
  await editor(d).click();
  await s.page.keyboard.press("Control+End");
  await s.page.keyboard.type(" otra vez");
  release();
  await L.eqEventually("LENTA 2: la imagen cancelada llega (adjunto)", async () => (await attachments(id)).length, 2, { timeout: 15000 });
  await frames(s.page);
  L.eq("LENTA 2: el editor nuevo sigue abierto (la subida vieja no lo cierra)", await saveDesc(d).count(), 1);
  L.eq("LENTA 2: … con lo escrito", (await editor(d).innerText()).trim(), "Guardada antes otra vez");
  L.eq("LENTA 2: … y sin guardar nada", (await row(id)).description, "Guardada antes");
  await d.getByRole("button", { name: "Cancelar", exact: true }).click();

  L.scenario("lenta: el «Guardar» del pie espera a la imagen");
  held = gate();
  await openDesc(d);
  await editor(d).click();
  await s.page.keyboard.press("Control+End");
  await pasteImage(s.page, "pie.png");
  await L.eqEventually("LENTA 3: dice «Subiendo imagen…»", () => uploading(d).count(), 1);
  await d.getByRole("button", { name: "Guardar y cerrar", exact: true }).click();
  await L.eqEventually("LENTA 3: el pie también espera a la imagen", async () => (await uploading(d).innerText()).trim(), "Subiendo imagen…; se guardará al terminar");
  L.eq("LENTA 3: … con el detalle abierto", await U.dialog(s.page).count(), 1);
  release();
  await L.eqEventually("LENTA 3: la imagen llega", async () => (await attachments(id)).length, 3, { timeout: 15000 });
  const pie = (await attachments(id))[2];
  await L.eqEventually("LENTA 3: se guarda con la imagen en el texto", async () => (await row(id)).description.includes(`(/api/attachments/${pie.id})`), true, { timeout: 15000 });
  await L.eqEventually("LENTA 3: … y el detalle se cierra", () => U.dialog(s.page).count(), 0);
  L.assertNoErrors("LENTA", [s]);
  await s.ctx.close();
}

// --- Captura pegada sin conexión: se conserva, se reintenta y no se duplica ----------------------------------------------
if (only.includes("captura")) {
  L.scenario("captura: pegar sin red en la descripción");
  const [id] = await L.seedTasks(COL.backlog, ["Captura sin red"]);
  const s = await L.session();
  const offlineToast = () => toastWith(s.page, "Sin conexión: no se ha subido «").filter({ has: s.page.getByRole("button", { name: "Reintentar" }) });
  const retry = () => offlineToast().getByRole("button", { name: "Reintentar" }).click();
  await U.openTask(s.page, "Captura sin red");
  let d = U.dialog(s.page);
  await openDesc(d);
  await editor(d).click();
  await s.page.keyboard.type("Con captura ");
  await s.ctx.setOffline(true);
  await pasteImage(s.page, "sin-red.png");
  await L.checkEventually("CAPTURA: aviso con «Reintentar»", async () => (await offlineToast().count()) === 1, { timeout: 10000 });
  await retry();
  await L.checkEventually("CAPTURA: reintentar sin red vuelve a dejar el aviso", async () => (await offlineToast().count()) === 1, { timeout: 10000 });
  await L.sleep(7000);
  L.eq("CAPTURA: el aviso no caduca", await offlineToast().count(), 1);
  await s.ctx.setOffline(false);
  await L.eqEventually("CAPTURA: al volver la red se sube sola", async () => (await attachments(id)).length, 1, { timeout: 20000 });
  await L.checkEventually("CAPTURA: y entra en el texto que se está editando", async () => (await editor(d).locator(`img[src="/api/attachments/${(await attachments(id))[0].id}"]`).count()) === 1, { timeout: 10000 });
  await saveDesc(d).click();
  await L.eqEventually("CAPTURA: … y se guarda", async () => (await row(id)).description?.includes(`(/api/attachments/${(await attachments(id))[0].id})`), true, { timeout: 10000 });

  L.scenario("captura: la primera subida llegó y se perdió la respuesta");
  let lost = 0;
  await s.page.route(/\/api\/tasks\/[^/]+\/attachments/, async (r) => {
    if (r.request().method() !== "POST" || lost++) return r.continue();
    await r.fetch();
    await r.abort("failed");
  });
  await pasteImage(s.page, "suelta.png");
  await L.eqEventually("PERDIDA: se reintenta sola (dos envíos)", () => lost, 2, { timeout: 20000 });
  await L.sleep(1500);
  L.eq("PERDIDA: sin duplicar el adjunto", (await attachments(id)).length, 2);
  await L.checkEventually("PERDIDA: una sola vez en la lista del detalle", async () => (await d.getByRole("button", { name: /suelta\.png/ }).count()) > 0, { timeout: 5000 });
  await s.page.unroute(/\/api\/tasks\/[^/]+\/attachments/);

  L.scenario("captura: pegar sin red y cerrar el detalle");
  await s.ctx.setOffline(true);
  await openDesc(d);
  await editor(d).click();
  await pasteImage(s.page, "cerrada.png");
  await L.checkEventually("CERRADO: aviso", async () => (await offlineToast().count()) === 1, { timeout: 10000 });
  await d.getByRole("button", { name: "Cerrar", exact: true }).first().click();
  await U.dialog(s.page).waitFor({ state: "detached", timeout: 5000 });
  const saved = (await row(id)).description;
  await s.ctx.setOffline(false);
  await L.eqEventually("CERRADO: se sube igualmente a su tarea", async () => (await attachments(id)).length, 3, { timeout: 20000 });
  await U.settle(s.page);
  L.eq("CERRADO: sin tocar el texto", (await row(id)).description, saved);

  L.scenario("captura: «Cerrar sin guardar» la descarta");
  await U.openTask(s.page, "Captura sin red");
  d = U.dialog(s.page);
  await d.getByRole("button", { name: "Editar", exact: true }).waitFor();
  await s.ctx.setOffline(true);
  await s.page.evaluate(() => document.activeElement?.blur());
  await pasteImage(s.page, "descartada.png");
  await L.checkEventually("DESCARTE: aviso", async () => (await offlineToast().count()) === 1, { timeout: 10000 });
  await d.locator("[data-discard-all]:visible").click();
  await s.page.getByRole("dialog").filter({ hasText: "¿Cerrar sin guardar?" }).getByRole("button", { name: "Cerrar sin guardar", exact: true }).click();
  await U.dialog(s.page).waitFor({ state: "detached", timeout: 5000 });
  await s.ctx.setOffline(false);
  await L.checkEventually("DESCARTE: el aviso fijo se va", async () => (await offlineToast().count()) === 0, { timeout: 10000 });
  await L.sleep(4000);
  L.eq("DESCARTE: no se sube", (await attachments(id)).length, 3);
  s.errors = s.errors.filter((e) => !/Failed to fetch|ERR_INTERNET_DISCONNECTED|ERR_FAILED|net::/i.test(e));
  L.assertNoErrors("CAPTURA", [s]);
  await s.ctx.close();

  L.scenario("captura: pegar sin red en la descripción en Markdown");
  await L.q(`UPDATE "User" SET "editorMode"='MARKDOWN' WHERE email=$1`, [L.ADMIN]);
  const [mid] = await L.seedTasks(COL.backlog, ["Captura sin red en Markdown"]);
  const m = await L.session();
  await U.openTask(m.page, "Captura sin red en Markdown");
  const dm = U.dialog(m.page);
  await openDesc(dm);
  const area = dm.getByPlaceholder("Markdown · @persona · @docs / @sheets / @slides");
  await area.click();
  await m.ctx.setOffline(true);
  await pasteImage(m.page, "markdown.png");
  await L.checkEventually("CAPTURA MD: aviso con «Reintentar»", async () => (await toastWith(m.page, "Sin conexión: no se ha subido «markdown.png»").getByRole("button", { name: "Reintentar" }).count()) === 1, { timeout: 10000 });
  await m.ctx.setOffline(false);
  await L.eqEventually("CAPTURA MD: se sube sola y entra en el texto", async () => (await area.inputValue()).includes(`(/api/attachments/${(await attachments(mid))[0]?.id})`), true, { timeout: 20000 });
  await m.ctx.close();

  L.scenario("editor de símbolos en inglés: el texto de relleno de la barra sale en inglés");
  await L.q(`UPDATE "User" SET locale='EN' WHERE email=$1`, [L.ADMIN]);
  await L.seedTasks(COL.backlog, ["Relleno en inglés"]);
  const e = await L.session();
  await U.openTask(e.page, "Relleno en inglés");
  const de = U.dialog(e.page);
  await de.getByRole("button", { name: "Add a description…" }).click();
  const field = de.getByPlaceholder("Markdown · @person · @docs / @sheets / @slides");
  await field.click();
  await de.getByRole("toolbar").first().getByRole("button", { name: "Bold", exact: true }).click();
  await L.eqEventually("RELLENO: «Bold» sin selección escribe «**bold**»", () => field.inputValue(), "**bold**");
  await field.fill("");
  await field.press("ControlOrMeta+k");
  await L.eqEventually("RELLENO: Ctrl+K escribe «[text](https://)»", () => field.inputValue(), "[text](https://)");
  await field.fill("");
  L.assertNoErrors("RELLENO", [e]);
  await e.ctx.close();
  await L.q(`UPDATE "User" SET "editorMode"='WYSIWYG', locale='ES'`);
}

// --- (Ronda 68) El botón del pie dice «Cerrar sin guardar» si cabe --------------------------------------------------------
if (only.includes("pie")) {
  L.scenario("pie: «Cerrar sin guardar» en una ventana ancha");
  await L.seedTasks(COL.backlog, ["Pie del detalle"]);
  const s = await L.session();
  for (const width of [1500, U.WIDE.width]) {
    await s.page.setViewportSize({ width, height: 900 });
    await U.openTask(s.page, "Pie del detalle");
    const foot = await U.dialog(s.page).locator("[data-discard-all]").evaluateAll((els) => {
      const b = els.find((el) => el.offsetParent);
      const row = b?.parentElement;
      const btns = [...(row?.children ?? [])].filter((el) => el.offsetParent);
      return {
        text: b?.innerText.trim(),
        label: b?.getAttribute("aria-label"),
        fits: !!b && b.scrollWidth <= b.clientWidth + 0.5,
        rows: new Set(btns.map((el) => Math.round(el.getBoundingClientRect().top))).size,
      };
    });
    // Se lee «Descartar» solo si de verdad no cabe el texto entero (se mide; depende de la fuente instalada).
    L.check(`PIE ${width} px: dice «Cerrar sin guardar» (o «No guardar» si no cabe), cabe y va en una fila`, ["Cerrar sin guardar", "No guardar"].includes(foot.text) && foot.label === "Cerrar sin guardar" && foot.fits && foot.rows === 1, JSON.stringify(foot));
    await U.closeDialog(s.page);
  }
  L.assertNoErrors("PIE", [s]);
  await s.ctx.close();
}

// --- El borrador no se pierde al entrar por el enlace de una tarea --------------------------------------------------------
if (only.includes("borrador")) {
  L.scenario("borrador: recargar en ?task= lo recupera; el enlace de otra tarea no lo borra");
  const [a, b] = await L.seedTasks(COL.backlog, ["Borrador A", "Borrador B"]);
  const s = await L.session();
  const proj = await L.project();
  const link = (id) => `${L.BASE}/p/${proj.id}?task=${id}`;
  const stored = () => s.page.evaluate(() => Object.entries(localStorage).filter(([k]) => k.startsWith("pz-draft-edit")).map(([, v]) => v).join(""));
  s.page.on("dialog", (x) => x.accept().catch(() => {}));
  await s.page.goto(link(a));
  let d = U.dialog(s.page);
  await d.waitFor();
  await openDesc(d);
  await editor(d).click();
  await s.page.keyboard.type("texto que no quiero perder");
  await L.eqEventually("BORRADOR: se guarda en el navegador", async () => (await stored()).includes("no quiero perder"), true, { timeout: 12000 });
  await s.page.goto("about:blank");
  await s.page.goto(link(a));
  d = U.dialog(s.page);
  await editor(d).waitFor({ timeout: 10000 }).catch(() => {});
  L.eq("BORRADOR: al volver por el mismo enlace, el editor se abre con lo escrito", (await editor(d).innerText().catch(() => "(cerrado)")).trim(), "texto que no quiero perder");
  await s.page.goto("about:blank");
  await s.page.goto(link(b));
  await U.dialog(s.page).waitFor();
  // Más de lo que tarda el autoguardado (5 s) y cerrar: los dos borraban el borrador de A.
  await s.page.waitForTimeout(5600);
  await U.closeDialog(s.page);
  L.check("BORRADOR: abrir y cerrar otra tarea no lo borra", (await stored()).includes("no quiero perder"), await stored());
  // Uno por tarea: escribir también en la otra no pisa el de A (antes había uno por proyecto).
  await s.page.goto("about:blank");
  await s.page.goto(link(b));
  d = U.dialog(s.page);
  await d.waitFor();
  await openDesc(d);
  await editor(d).click();
  await s.page.keyboard.type("lo de la otra tarea");
  await L.eqEventually("BORRADOR: cada tarea guarda el suyo", async () => ["no quiero perder", "lo de la otra tarea"].map((x) => stored().then((v) => v.includes(x))).reduce(async (a, b) => (await a) && (await b), true), true, { timeout: 12000 });
  await s.page.goto("about:blank");
  await s.page.goto(link(b));
  d = U.dialog(s.page);
  await editor(d).waitFor({ timeout: 10000 }).catch(() => {});
  L.eq("BORRADOR: el de B, por su enlace", (await editor(d).innerText().catch(() => "(cerrado)")).trim(), "lo de la otra tarea");
  await saveDesc(d).click();
  await L.eqEventually("BORRADOR: B guardada", async () => (await row(b)).description, "lo de la otra tarea");
  await U.closeDialog(s.page);
  await s.page.goto(`${L.BASE}/p/${proj.id}`);
  d = U.dialog(s.page);
  await editor(d).waitFor({ timeout: 10000 }).catch(() => {});
  L.eq("BORRADOR: al volver al tablero se reabre A con lo escrito", (await editor(d).innerText().catch(() => "(cerrado)")).trim(), "texto que no quiero perder");
  await saveDesc(d).click();
  await L.eqEventually("BORRADOR: y se puede guardar", async () => (await row(a)).description, "texto que no quiero perder");

  // La misma tarea en dos pestañas del navegador: la que no se toca borraba el borrador de la otra cada 5 s.
  const [two] = await L.seedTasks(COL.backlog, ["Borrador en dos pestañas"]);
  const other = await s.ctx.newPage();
  await other.goto(link(two));
  await U.dialog(other).waitFor();
  await s.page.goto(link(two));
  await openDesc(U.dialog(s.page));
  await editor(U.dialog(s.page)).click();
  await s.page.keyboard.type("escrito en la primera");
  await L.eqEventually("BORRADOR: dos pestañas: se guarda", async () => (await stored()).includes("escrito en la primera"), true, { timeout: 12000 });
  // Otra se abre con el borrador (el tablero reabre la tarea) y se sigue escribiendo en la primera.
  const third = await s.ctx.newPage();
  await third.goto(link(two));
  await editor(U.dialog(third)).waitFor({ timeout: 10000 }).catch(() => {});
  await s.page.bringToFront();
  await s.page.keyboard.type(" y algo más");
  await L.eqEventually("BORRADOR: dos pestañas: se guarda lo último", async () => (await stored()).includes("y algo más"), true, { timeout: 12000 });
  await s.page.goto("about:blank");
  await other.bringToFront();
  await other.waitForTimeout(6000);
  const kept = await other.evaluate(() => Object.entries(localStorage).filter(([k]) => k.startsWith("pz-draft-edit")).map(([, v]) => v).join(""));
  L.check("BORRADOR: dos pestañas: las otras ni lo borran ni lo pisan", kept.includes("escrito en la primera y algo más"), kept.slice(0, 200));
  await third.close();
  await other.close();
  await s.page.goto(link(two));
  await editor(U.dialog(s.page)).waitFor({ timeout: 10000 }).catch(() => {});
  await saveDesc(U.dialog(s.page)).click();
  await L.eqEventually("BORRADOR: dos pestañas: se recupera entero", async () => (await row(two)).description, "escrito en la primera y algo más");

  // Otra persona escribe mientras hay un borrador, y una de las visitas es sin que cargue el detalle: el borrador no puede
  // olvidar de qué versión partía (al guardarlo se pisaba lo ajeno sin avisar).
  const [c] = await L.seedTasks(COL.backlog, ["Borrador C"]);
  await s.page.goto(link(c));
  await openDesc(U.dialog(s.page));
  await editor(U.dialog(s.page)).click();
  await s.page.keyboard.type("mi borrador");
  await L.eqEventually("BORRADOR C: se guarda en el navegador", async () => (await stored()).includes("mi borrador"), true, { timeout: 12000 });
  await s.page.goto("about:blank");
  await L.q(`UPDATE "Task" SET description='texto ajeno', "contentUpdatedAt"=now() at time zone 'utc' WHERE id=$1`, [c]);
  await s.page.route("**/*", (r) => (r.request().method() === "POST" ? r.abort() : r.continue()));
  await s.page.goto(link(c));
  await U.dialog(s.page).waitFor();
  await s.page.waitForTimeout(6000);
  L.check("BORRADOR C: sin el detalle, conserva la versión de la que partía", /"base":/.test(await stored()), await stored());
  await s.page.goto("about:blank");
  await s.page.unroute("**/*");
  await s.page.goto(link(c));
  d = U.dialog(s.page);
  await editor(d).waitFor({ timeout: 10000 }).catch(() => {});
  await saveDesc(d).click();
  await s.page.waitForTimeout(1000);
  L.eq("BORRADOR C: guardar no pisa sin avisar lo que escribió otra persona", (await row(c)).description, "texto ajeno");
  await s.ctx.close();
}

// --- El editor con barra guarda tal cual lo que no entiende ---------------------------------------------------------------
if (only.includes("literal")) {
  L.scenario("literal: HTML escrito como texto y títulos, tras cambiar otra línea");
  const s = await L.session();
  const cases = {
    "etiqueta dentro de una frase": "el campo <input type=text> falla",
    "comentario": "antes <!-- TODO --> después",
    "script": "<script>alert(1)</script>",
    "details": "<details><summary>Ver</summary>\nERROR 500\n</details>",
    "títulos 1 y 4": "# Plan\n\n#### Detalle",
    "título en una lista": "- ## Alcance\n- normal",
    "imagen con enlace": "[![captura](https://example.com/c.png)](https://example.com/x)",
  };
  for (const [name, md] of Object.entries(cases)) {
    const [id] = await L.seedTasks(COL.backlog, [`Literal ${name}`]);
    await L.q(`UPDATE "Task" SET description=$2 WHERE id=$1`, [id, `base\n\n${md}`]);
    await L.reload(s.page);
    await U.openTask(s.page, `Literal ${name}`);
    const d = U.dialog(s.page);
    await openDesc(d);
    await editor(d).locator("p", { hasText: "base" }).first().click();
    await s.page.keyboard.press("End");
    await s.page.keyboard.type("X");
    await saveDesc(d).click();
    await L.eqEventually(`LITERAL ${name}: se conserva`, async () => (await row(id)).description.replaceAll("&lt;", "<"), `baseX\n\n${md}`);
    await U.closeDialog(s.page);
  }
  const [id] = await L.seedTasks(COL.backlog, ["Entidades"]);
  await L.q(`UPDATE "Task" SET description=$2 WHERE id=$1`, [id, "base\n\n&copy; caf&eacute; y `&copy;`"]);
  await L.reload(s.page);
  await U.openTask(s.page, "Entidades");
  const d = U.dialog(s.page);
  await openDesc(d);
  L.check("ENTIDADES: el editor enseña su carácter", (await editor(d).innerText()).includes("© café y &copy;"), await editor(d).innerText());
  await editor(d).locator("p", { hasText: "base" }).first().click();
  await s.page.keyboard.press("End");
  await s.page.keyboard.type("X");
  await saveDesc(d).click();
  await L.eqEventually("ENTIDADES: y se guarda así (en código, tal cual)", async () => (await row(id)).description, "baseX\n\n© café y `&copy;`");
  await U.closeDialog(s.page);
  L.assertNoErrors("LITERAL", [s]);
  await s.ctx.close();
}

/** Pega en lo que tiene el foco: un valor por tipo y, si se pide, la foto que Office añade a lo copiado. */
const pasteInto = (page, data, picture = false) => page.evaluate(([data, picture]) => {
  const dt = new DataTransfer();
  for (const [type, value] of Object.entries(data)) dt.setData(type, value);
  if (picture) dt.items.add(new File([new Uint8Array([137, 80, 78, 71])], "image.png", { type: "image/png" }));
  document.activeElement.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
}, [data, picture]);

// --- Tabla y bloque de código pegados como texto --------------------------------------------------------------------------
if (only.includes("pegado")) {
  L.scenario("pegado: una tabla y un bloque de código en Markdown");
  const s = await L.session();
  for (const [name, md, tag] of [["tabla", "| a | b |\n|---|---|\n| 1 | 2 |", "table"], ["código", "```\nif (a < b) {\n    return;\n}\n```", "pre"], ["registro", "Error: sin conexión\n    at connect (db.js:10:5)\n    at main (app.js:3:1)", "pre"]]) {
    const [id] = await L.seedTasks(COL.backlog, [`Pegado ${name}`]);
    await L.reload(s.page);
    await U.openTask(s.page, `Pegado ${name}`);
    const d = U.dialog(s.page);
    await openDesc(d);
    await editor(d).click();
    await s.page.evaluate((text) => {
      const dt = new DataTransfer();
      dt.setData("text/plain", text);
      document.activeElement.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
    }, md);
    await saveDesc(d).click();
    // Un registro (líneas sangradas, sin nada de Markdown) entra en un bloque de código, sin líneas en blanco de más.
    await L.eqEventually(`PEGADO ${name}: se guarda igual`, async () => (await row(id)).description.trim(), name === "registro" ? `\`\`\`\n${md}\n\`\`\`` : md);
    L.eq(`PEGADO ${name}: y se ve como ${tag}`, await d.locator(`.prose-md ${tag}`).count(), 1);
    await U.closeDialog(s.page);
  }

  L.scenario("pegado: unos mensajes con «*negrita*» conservan sus líneas; al escribir, unas medidas y un archivo se quedan como están");
  {
    const [id] = await L.seedTasks(COL.backlog, ["Pegado mensajes"]);
    await L.reload(s.page);
    await U.openTask(s.page, "Pegado mensajes");
    const d = U.dialog(s.page);
    await openDesc(d);
    await editor(d).click();
    await pasteInto(s.page, { "text/plain": "Hola *Ana*\nComprar:\n- pan\n- leche\nGracias" });
    await saveDesc(d).click();
    await L.eqEventually("PEGADO mensajes: cada línea sigue siendo una línea y la lista acaba donde acababa", async () => (await row(id)).description.trim(), "Hola *Ana*  \nComprar:\n\n- pan\n- leche\n\nGracias");
    await openDesc(d);
    await editor(d).click();
    await s.page.keyboard.press("Control+a");
    await s.page.keyboard.type("Mesa de 120 * 60 * 75 cm, presupuesto.zip, 3.es y *esto sí* de example.com ya");
    await saveDesc(d).click();
    await L.eqEventually("ESCRITO: ni cursiva en unas medidas ni enlace en un archivo; lo demás, como siempre", async () => (await row(id)).description.replace(/\\/g, "").trim(), "Mesa de 120 * 60 * 75 cm, presupuesto.zip, 3.es y *esto sí* de [example.com](http://example.com) ya");

    // Una columna de Excel: el texto, su HTML y la foto que añade Office. Cada celda, una subtarea.
    const cells = ["Cajas", "Cinta", "Mantas"];
    await d.getByPlaceholder("Añadir subtarea…").focus();
    await pasteInto(s.page, { "text/plain": `${cells.join("\r\n")}\r\n`, "text/html": `<html><body><table>${cells.map((c) => `<tr><td>${c}</td></tr>`).join("")}</table></body></html>` }, true);
    await L.eqEventually("PEGADO Excel: una subtarea por celda, aunque venga con su foto", async () => (await L.q(`SELECT title FROM "Subtask" WHERE "taskId"=$1 ORDER BY position`, [id])).map((r) => r.title), cells);
    // Un comentario de varias líneas se ve con sus líneas.
    const box = d.locator('textarea[aria-label="Nuevo comentario"]');
    await box.fill("Horario:\n9:00 Ana\n11:30 Pepe");
    await box.press("Control+Enter");
    await L.eqEventually("COMENTARIO: se ve con sus saltos de línea", async () => (await d.locator("[data-comment-id] .prose-md").filter({ hasText: "Horario:" }).last().innerText()).trim().split(/\n+/), ["Horario:", "9:00 Ana", "11:30 Pepe"]);
    await U.closeDialog(s.page);
  }

  L.scenario("pegado: «Cerrar sin guardar» con el archivo aún subiendo");
  const [id] = await L.seedTasks(COL.backlog, ["Subida a medias"]);
  await L.reload(s.page);
  let release;
  const gate = new Promise((r) => { release = r; });
  await s.page.route(/\/api\/tasks\/[^/]+\/attachments/, async (r) => { await gate; await r.continue(); });
  await U.openTask(s.page, "Subida a medias");
  const d = U.dialog(s.page);
  await d.locator("input[type=file][multiple]").setInputFiles([{ name: "doc.bin", mimeType: "application/octet-stream", buffer: Buffer.alloc(100, 1) }]);
  await d.locator("[data-discard-all]:visible").first().click();
  release();
  await s.page.getByRole("button", { name: "Seguir editando" }).waitFor({ timeout: 10000 }).catch(() => {});
  L.eq("SUBIDA: pregunta antes de cerrar", await s.page.getByRole("button", { name: "Seguir editando" }).count(), 1);
  await s.page.locator("[role=dialog],[role=alertdialog]").last().getByRole("button", { name: "Cerrar sin guardar" }).click().catch(() => {});
  await L.eqEventually("SUBIDA: el detalle se cierra", () => U.dialog(s.page).count(), 0);
  await L.eqEventually("SUBIDA: … y el adjunto se quita", async () => (await attachments(id)).length, 0);
  L.assertNoErrors("PEGADO", [s]);
  await s.ctx.close();
}

// --- Contenido ancho a 375 px ---------------------------------------------------------------------------------------------
if (only.includes("ancho")) {
  L.scenario("ancho: una URL larga en una subtarea y una tabla de 12 columnas a 375 px");
  const [id] = await L.seedTasks(COL.backlog, ["Contenido ancho"]);
  await L.q(`UPDATE "Task" SET description=$2 WHERE id=$1`, [id, `| ${Array(12).fill("columna").join(" | ")} |\n|${"---|".repeat(12)}\n| ${Array(12).fill("v").join(" | ")} |`]);
  await L.q(`INSERT INTO "Subtask"(id,"taskId",title,position) VALUES ('qa_ancho',$1,$2,1024)`, [id, `Revisar https://example.com/${"informes-de-diciembre/".repeat(6)}`]);
  const s = await L.session({ viewport: { width: 375, height: 740 } });
  await s.page.goto(`${L.BASE}/p/${(await L.project()).id}?task=${id}`);
  const d = U.dialog(s.page);
  await d.getByText("Revisar https").waitFor();
  const wide = await d.evaluate((el) => [el, ...el.querySelectorAll("*")].filter((x) => ["auto", "scroll"].includes(getComputedStyle(x).overflowX) && x.tagName !== "TABLE" && x.scrollWidth > x.clientWidth + 1).map((x) => `${x.tagName} ${x.scrollWidth}/${x.clientWidth}`));
  L.eq("ANCHO: el detalle no se desplaza a los lados", wide, []);
  L.check("ANCHO: la tabla se desplaza ella", await d.locator(".prose-md table").evaluate((x) => x.scrollWidth > x.clientWidth));
  L.assertNoErrors("ANCHO", [s]);
  await s.ctx.close();
}

// --- Menciones con «@» -----------------------------------------------------------------------------------------------------
if (only.includes("arroba")) {
  L.scenario("arroba: la lista de personas en el editor con barra, en Markdown y en los comentarios");
  const [me] = await L.q(`SELECT id, name FROM "User" WHERE email=$1`, [L.ADMIN]);
  const at = `@${me.name.split(" ")[0].slice(0, 3)}`;
  const token = `@[${me.name}](user:${me.id})`;
  const option = (page) => page.locator("[role=listbox] [role=option]").filter({ hasText: me.name }).first();
  const lists = (page) => page.locator("[role=listbox]").count();
  const [id] = await L.seedTasks(COL.backlog, ["Con menciones"]);
  await L.q(`UPDATE "Task" SET description=$2 WHERE id=$1`, [id, Array.from({ length: 40 }, (_, i) => `Línea ${i + 1}`).join("\n\n")]);
  const s = await L.session({ viewport: { width: 1200, height: 700 } });
  const { page } = s;
  await U.openTask(page, "Con menciones");
  let d = U.dialog(page);
  await openDesc(d);
  await editor(d).click();
  await page.keyboard.press("Control+Home");
  await page.keyboard.type(at);
  await option(page).waitFor();
  // La lista, pegada al «@» (debajo o encima), antes y después de desplazar el diálogo.
  const place = () => page.evaluate(() => {
    const l = document.querySelector("[role=listbox]").getBoundingClientRect();
    const a = document.querySelector("[contenteditable=true] [data-decoration-id]").getBoundingClientRect();
    return { at: Math.round(a.top), near: Math.min(Math.abs(l.top - a.bottom), Math.abs(a.top - l.bottom)) < 12 };
  });
  const before = await place();
  await editor(d).evaluate((e) => {
    let n = e;
    while (n && !(/auto|scroll/.test(getComputedStyle(n).overflowY) && n.scrollHeight > n.clientHeight + 40)) n = n.parentElement;
    n?.scrollBy(0, 40);
  });
  await frames(page);
  const after = await place();
  L.eq("ARROBA: al desplazar, la lista acompaña al texto", [before.near, after.near, before.at !== after.at], [true, true, true]);
  await U.dialog(page).locator("textarea[aria-label='Título']").first().focus();
  await L.eqEventually("ARROBA: al irse a otro campo, la lista se cierra", () => lists(page), 0);
  // Con un clic detrás de lo tecleado, como una persona: con focus() el navegador puede poner el cursor al principio del texto.
  const typed = editor(d).locator("[data-decoration-id]");
  const typedBox = await typed.boundingBox();
  await typed.click({ position: { x: typedBox.width - 1, y: typedBox.height / 2 } });
  await option(page).click();
  L.eq("ARROBA: al volver se puede elegir con el ratón", [await editor(d).locator("[data-type=mention]").count(), await lists(page)], [1, 0]);
  await saveDesc(d).click();
  await L.eqEventually("ARROBA: y se guarda la mención", async () => (await row(id)).description.startsWith(token), true);

  // Comentario: un pegado con una mención que no cabe entero entra hasta donde cabe.
  const box = d.locator('textarea[aria-label="Nuevo comentario"]');
  const max = await box.evaluate((el) => el.maxLength);
  await box.fill("x".repeat(max - me.name.length - 6));
  await box.evaluate((el, text) => {
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
    const dt = new DataTransfer();
    dt.setData("text/plain", text);
    el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
  }, ` ${token} y algo más que no cabe`);
  L.eq("ARROBA: un comentario pegado con mención entra hasta donde cabe", (await box.inputValue()).replace(/^x+/, ""), ` @${me.name} y a`);
  await box.fill("");
  await U.closeDialog(page);
  L.assertNoErrors("ARROBA", [s]);
  await s.ctx.close();

  await L.q(`UPDATE "User" SET "editorMode"='MARKDOWN' WHERE email=$1`, [L.ADMIN]);
  await L.seedTasks(COL.backlog, ["Mención en Markdown"]);
  const m = await L.session();
  await U.openTask(m.page, "Mención en Markdown");
  d = U.dialog(m.page);
  await openDesc(d);
  const area = d.getByPlaceholder("Markdown · @persona · @docs / @sheets / @slides");
  await area.click();
  await m.page.keyboard.type(`Para ${at}`);
  await option(m.page).click();
  L.eq("ARROBA MD: la mención entra", await area.inputValue(), `Para ${token} `);
  await m.page.keyboard.press("Control+z");
  L.eq("ARROBA MD: Ctrl+Z la deshace y deja lo escrito", await area.inputValue(), `Para ${at}`);
  await m.page.keyboard.press("Control+Shift+z");
  L.eq("ARROBA MD: y rehacer la devuelve", await area.inputValue(), `Para ${token} `);
  await L.q(`UPDATE "User" SET "editorMode"='WYSIWYG'`);
  L.assertNoErrors("ARROBA MD", [m]);
  await m.ctx.close();
}

// --- «Bloqueada por»: las terminadas, detrás, y cuántas quedan fuera de la lista ----------------------------------------
if (only.includes("bloqueo")) {
  L.scenario("bloqueo: el buscador enseña antes las no terminadas y dice cuántas más hay");
  await L.cleanBoard();
  const [doneCol] = await L.q(`SELECT name FROM "Column" WHERE "projectId"=$1 AND "isDone" ORDER BY position LIMIT 1`, [(await L.project()).id]);
  await L.seedTasks(doneCol.name, ["Terminada bloqueo"]);
  await L.seedTasks(COL.backlog, ["La bloqueada", ...Array.from({ length: 9 }, (_, i) => `Pendiente bloqueo ${i + 1}`)]);
  const s = await L.session();
  await U.openTask(s.page, "La bloqueada");
  const picker = U.dialog(s.page).locator("[data-blocker-picker]");
  await picker.getByRole("button", { name: "Elegir tarea…" }).click();
  await picker.getByRole("textbox").fill("bloqueo");
  const options = () => picker.locator("ul li button").allInnerTexts();
  await L.eqEventually("BLOQUEO: ocho no terminadas (la terminada, detrás)", async () => (await options()).filter((x) => x.startsWith("Pendiente")).length, 8);
  L.eq("BLOQUEO: dice cuántas más hay", await picker.locator("[data-blocker-more]").innerText().catch(() => null), "y 2 más: sigue escribiendo");
  await picker.getByRole("textbox").fill("terminada bloqueo");
  await L.eqEventually("BLOQUEO: buscándola, la terminada sale", options, ["Terminada bloqueo"]);
  L.assertNoErrors("BLOQUEO", [s]);
  await s.ctx.close();
}

// --- (Ronda 92) Ctrl+Intro guarda lo que hay: no borra lo seleccionado, no mete un salto y no quita la tabla elegida ----
if (only.includes("ctrlintro")) {
  L.scenario("ctrlintro: en el editor visual, Ctrl+Intro no toca el texto");
  const TABLE = "antes\n\n| a | b |\n| --- | --- |\n| 1 | 2 |\n\nfinal";
  const [id] = await L.seedTasks(COL.backlog, ["Ctrl Intro"]);
  const s = await L.session();
  const p = s.page;
  const d = U.dialog(p);
  const cases = [
    ["todo seleccionado", "uno dos tres", () => p.keyboard.press("Control+a")],
    ["una palabra seleccionada", "uno dos tres", () => editor(d).locator("p").first().dblclick({ position: { x: 8, y: 8 } })],
    ["el cursor en medio de un título", "# Título\n\ntexto", async () => { await p.keyboard.press("Control+Home"); await p.keyboard.press("ArrowRight"); }],
    ["el cursor en medio de una lista", "- [ ] uno dos\n- [ ] tres", async () => { await p.keyboard.press("Control+Home"); await p.keyboard.press("ArrowRight"); }],
    ["una tabla elegida con un clic", TABLE, () => editor(d).locator("table").click()],
  ];
  for (const [name, text, act] of cases) {
    await L.q(`UPDATE "Task" SET description=$1 WHERE id=$2`, [text, id]);
    await L.reload(p);
    await U.openTask(p, "Ctrl Intro");
    await openDesc(d);
    await L.waitFor(() => p.evaluate(() => document.activeElement?.closest("[contenteditable=true]") !== null));
    await act();
    await frames(p);
    await p.keyboard.press("Control+Enter");
    await saveDesc(d).waitFor({ state: "detached", timeout: 5000 }).catch(() => {});
    await L.sleep(400);
    L.eq(`CTRLINTRO: con ${name}, la descripción sigue entera`, (await row(id)).description, text);
    await U.closeDialog(p);
  }
  L.assertNoErrors("CTRLINTRO", [s]);
  await s.ctx.close();
}

// --- (Ronda 92) El teclado en el detalle: guardar dos veces, tecla mantenida y dónde queda el foco ----------------------
if (only.includes("teclado")) {
  L.scenario("teclado: Ctrl+Intro dos veces, Intro mantenido, el foco de las subtareas y Escape al reordenarlas");
  await L.q(`UPDATE "User" SET "editorMode"='MARKDOWN' WHERE email=$1`, [L.ADMIN]);
  const [id] = await L.seedTasks(COL.backlog, ["Con el teclado"]);
  await L.q(`UPDATE "Task" SET description='Texto corto.' WHERE id=$1`, [id]);
  for (let i = 1; i <= 4; i++) await L.q(`INSERT INTO "Subtask"(id,"taskId",title,position) VALUES($1,$2,$3,$4)`, [`e2eteclado${i}`, id, `Paso ${i}`, i]);
  const s = await L.session();
  const p = s.page;
  const d = U.dialog(p);
  await U.openTask(p, "Con el teclado");
  const read = d.getByRole("group", { name: "Descripción" });
  const plain = d.locator("textarea.font-mono");
  await read.focus();
  // Mantenido: la primera pulsación abre la descripción y las repeticiones llegan al campo.
  for (let i = 0; i < 4; i++) { await p.keyboard.down("Enter"); await frames(p); }
  await p.keyboard.up("Enter");
  await plain.waitFor();
  L.eq("TECLADO: Intro mantenido abre la descripción sin meter líneas", await plain.inputValue(), "Texto corto.");
  L.eq("TECLADO: en Markdown el cursor queda al final", await plain.evaluate((el) => el.selectionStart), "Texto corto.".length);
  await p.keyboard.type(" Más.");
  await p.keyboard.press("Control+Enter");
  await L.eqEventually("TECLADO: guardada", async () => (await row(id)).description, "Texto corto. Más.");
  await L.checkEventually("TECLADO: el foco queda en la descripción", () => read.evaluate((el) => el === document.activeElement));
  await p.keyboard.press("Control+Enter");
  await L.sleep(300);
  L.eq("TECLADO: un segundo Ctrl+Intro no la vuelve a abrir", await plain.count(), 0);
  // Descartar lo escrito: el foco vuelve a la descripción.
  await p.keyboard.press("Enter");
  await plain.waitFor();
  await p.keyboard.type(" Sobra.");
  await p.keyboard.press("Escape");
  const ask = p.getByRole("alertdialog");
  await ask.waitFor({ timeout: 5000 }).catch(() => {});
  await p.getByRole("button", { name: "Descartar cambios" }).click();
  await L.checkEventually("TECLADO: al descartar los cambios, el foco vuelve a la descripción", () => read.evaluate((el) => el === document.activeElement));

  const step = (n) => d.locator("li span[tabindex='0']").filter({ hasText: n });
  const focused = () => p.evaluate(() => document.activeElement?.textContent ?? "");
  await step("Paso 2").focus();
  await p.keyboard.press("Enter");
  await p.keyboard.press("End");
  await p.keyboard.type(" bis");
  await p.keyboard.press("Enter");
  await L.eqEventually("TECLADO: subtarea renombrada con Intro, el foco queda en ella", focused, "Paso 2 bis");
  await p.keyboard.press("Enter");
  await p.keyboard.press("Escape");
  await L.eqEventually("TECLADO: con Escape, también", focused, "Paso 2 bis");
  L.eq("TECLADO: y el detalle sigue abierto", await d.count(), 1);
  const remove = d.getByRole("button", { name: "Borrar subtarea" });
  await remove.nth(2).focus();
  await p.keyboard.press("Enter");
  await L.eqEventually("TECLADO: borrada la tercera", () => remove.count(), 3);
  await L.eqEventually("TECLADO: el foco pasa al «Borrar» de la siguiente", () => p.evaluate(() => [document.activeElement?.getAttribute("aria-label"), document.activeElement?.closest("li")?.textContent.includes("Paso 4")]), ["Borrar subtarea", true]);
  // Reordenar con el teclado y arrepentirse: Escape suelta la subtarea y no cierra el detalle.
  await d.getByRole("button", { name: "Arrastrar para reordenar" }).first().focus();
  await p.keyboard.press("Space");
  await L.sleep(300);
  await p.keyboard.press("ArrowDown");
  await L.sleep(300);
  await p.keyboard.press("Escape");
  await L.sleep(600);
  L.eq("TECLADO: Escape al reordenar no cierra el detalle", await d.count(), 1);
  L.eq("TECLADO: y el orden es el de antes", (await L.q(`SELECT title FROM "Subtask" WHERE "taskId"=$1 ORDER BY position, id`, [id])).map((x) => x.title), ["Paso 1", "Paso 2 bis", "Paso 4"]);
  // Una lista pegada con un renglón de más de 210 letras: se corta y se dice.
  await d.getByPlaceholder("Añadir subtarea…").focus();
  await p.evaluate(() => {
    const dt = new DataTransfer();
    dt.setData("text/plain", `${"x".repeat(260)}\ncorta`);
    document.activeElement.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
  });
  L.check("TECLADO: el renglón cortado se dice", await toastWith(p, "Título recortado a 210 caracteres").first().waitFor({ timeout: 5000 }).then(() => true, () => false));
  await L.sleep(300);
  await p.keyboard.press("Escape");
  await d.waitFor({ state: "detached", timeout: 5000 });
  await L.q(`UPDATE "User" SET "editorMode"='WYSIWYG' WHERE email=$1`, [L.ADMIN]);
  L.assertNoErrors("TECLADO", [s]);
  await s.ctx.close();
}

// --- (Ronda 92) «Nueva tarea» al lado: recargar avisa, y al cerrarla el foco se queda en el diálogo que sigue abierto ---
if (only.includes("allado")) {
  L.scenario("allado: la tarea nueva de al lado no se pierde al recargar y el foco no se cae al cerrarla");
  await L.seedTasks(COL.backlog, ["La de al lado"]);
  const s = await L.session({ viewport: U.WIDE });
  const p = s.page;
  const asked = [];
  p.on("dialog", (dlg) => { asked.push(dlg.type()); void dlg.accept().catch(() => {}); });
  const plus = () => p.getByRole("button", { name: /Abrir otra tarea nueva/ }).last().click();
  const title = p.locator("input[id$=-title]");
  await U.openTask(p, "La de al lado");
  await plus();
  await title.fill("Escrita al lado");
  await p.keyboard.press("Alt+s");
  await L.eqEventually("ALLADO: creada, queda un diálogo", () => p.locator("[role=dialog]").count(), 1);
  await L.checkEventually("ALLADO: el foco queda en el detalle", () => p.evaluate(() => !!document.activeElement?.closest("[role=dialog]")));
  await plus();
  await title.fill("Sin guardar");
  await p.reload();
  L.eq("ALLADO: recargar con algo escrito pregunta", asked, ["beforeunload"]);
  await L.board(p).catch(() => {});
  L.assertNoErrors("ALLADO", [s]);
  await s.ctx.close();
}

// --- (Ronda 94) La fecha límite tecleada: «31/12/27» es 2027 y una a medias no borra la que había --------------------------
if (only.includes("fecha")) {
  L.scenario("fecha: el año en dos cifras y una fecha a medias");
  const [id] = await L.seedTasks(COL.backlog, ["Con fecha tecleada"]);
  const due = async () => (await L.q(`SELECT "dueDate"::text AS d FROM "Task" WHERE id=$1`, [id]))[0].d;
  const s = await L.session();
  const p = s.page;
  await U.openTask(p, "Con fecha tecleada");
  const field = U.dialog(p).getByLabel("Fecha límite", { exact: true }).first();
  const type = async (keys) => {
    await field.click({ position: { x: 14, y: 10 } });
    await p.keyboard.type(keys, { delay: 30 });
    await p.keyboard.press("Enter");
  };
  await type("050527"); // igual con el día o con el mes delante
  await L.eqEventually("FECHA: el año en dos cifras es de este siglo", due, "2027-05-05");
  L.eq("FECHA: el campo la enseña", await field.inputValue(), "2027-05-05");
  // Se borra el año y se sale: antes la tarea se quedaba sin fecha, sin decir nada.
  await field.click({ position: { x: 14, y: 10 } });
  await p.keyboard.press("ArrowRight");
  await p.keyboard.press("ArrowRight");
  await p.keyboard.press("Backspace");
  await p.keyboard.press("Tab");
  await p.keyboard.press("Tab");
  L.check("FECHA: a medias, lo dice", await toastWith(p, "Esa fecha no está completa").first().waitFor({ timeout: 5000 }).then(() => true, () => false));
  L.eq("FECHA: y se queda la que había", [await due(), await field.inputValue()], ["2027-05-05", "2027-05-05"]);
  // Una fecha no válida dentro de «Campos extra», plegado: se despliega y se ve (antes, el botón no hacía nada).
  await U.dialog(p).getByRole("button", { name: "Cerrar", exact: true }).first().click();
  await L.checkEventually("FECHA: la tarea se cierra", async () => (await p.getByRole("dialog").count()) === 0);
  await L.liveOpen(p);
  await p.getByRole("button", { name: "Varias tareas", exact: true }).first().click();
  await L.sleep(600);
  const bulk = p.getByRole("dialog");
  await bulk.locator("textarea").first().fill("Una de varias");
  await bulk.getByText("Corrección", { exact: true }).first().click();
  const extra = bulk.locator("summary", { hasText: "Campos extra" });
  await extra.click();
  await bulk.locator("#bt-due").evaluate((el) => { el.min = "2027-01-01"; });
  await bulk.locator("#bt-due").fill("2026-01-01");
  await extra.click();
  L.eq("FECHA: «Campos extra», plegado", await bulk.locator("#bt-due").isVisible(), false);
  await bulk.getByRole("button", { name: "Crear 1 tarea", exact: true }).click();
  await L.checkEventually("FECHA: el campo no válido se despliega y tiene el foco", () => p.evaluate(() => document.activeElement?.id === "bt-due" && !!document.activeElement.closest("details").open));
  L.assertNoErrors("FECHA", [s]);
  await s.ctx.close();
  await L.cleanBoard();
}

// --- (Ronda 94) Doble clic por costumbre en un botón que abre un diálogo ---------------------------------------------------
if (only.includes("doble")) {
  L.scenario("doble: el segundo clic no cae dentro del diálogo que abre el primero");
  const s = await L.session({ viewport: { width: 1400, height: 900 } });
  const p = s.page;
  await L.liveOpen(p);
  const dialogs = p.locator("[role=dialog]");
  for (const name of ["Varias tareas", "Nueva tarea", "Archivadas"]) for (const delay of [90, 300]) {
    const b = await p.getByRole("button", { name, exact: true }).first().boundingBox();
    const at = [b.x + b.width / 2, b.y + b.height / 2];
    await p.mouse.click(...at);
    await L.sleep(delay);
    await p.mouse.down({ clickCount: 2 });
    await p.mouse.up({ clickCount: 2 });
    await L.sleep(400);
    L.eq(`DOBLE: «${name}» (${delay} ms) queda abierto, y uno`, await dialogs.count(), 1);
    await p.keyboard.press("Escape");
    await L.eqEventually(`DOBLE: «${name}» se cierra`, () => dialogs.count(), 0);
  }
  await s.ctx.close();
  // Una pregunta que sale justo bajo el dedo (o con el foco puesto): el segundo golpe no la acepta; leída, sí.
  await L.seedTasks(COL.backlog, ["Doble uno", "Doble dos"]);
  const left = async () => Number((await L.q(`SELECT count(*)::int AS n FROM "Task" WHERE title LIKE 'Doble %'`))[0].n);
  const m = await L.session({ viewport: { width: 375, height: 720 }, mobile: true });
  await L.liveOpen(m.page);
  for (const t of ["Doble uno", "Doble dos"]) await L.cardLoc(m.page, t).locator("[aria-label=Seleccionar]").tap();
  const bar = m.page.locator("[data-selection-bar]");
  const del = bar.getByRole("button", { name: "Borrar" });
  const r = await del.boundingBox();
  await del.click({ position: { x: r.width * 0.85, y: r.height / 2 } });
  const yes = m.page.getByRole("dialog").getByRole("button", { name: "Borrar", exact: true });
  await yes.waitFor();
  await yes.evaluate((el, [x, y]) => {
    // El botón que acepta, justo bajo el dedo, sea cual sea el alto del texto.
    const b = el.getBoundingClientRect();
    el.style.transform = `translate(${x - b.x - b.width / 2}px, ${y - b.y - b.height / 2}px)`;
  }, [r.x + r.width * 0.85, r.y + r.height / 2]);
  await m.page.mouse.click(r.x + r.width * 0.85, r.y + r.height / 2);
  await L.sleep(500);
  L.eq("DOBLE: el segundo toque no acepta «Borrar»", [await left(), await m.page.getByRole("dialog").count()], [2, 1]);
  await L.sleep(300);
  await yes.click();
  await L.eqEventually("DOBLE: leída la pregunta, sí se borran", left, 0);
  L.assertNoErrors("DOBLE", [m]);
  await m.ctx.close();
  await L.cleanBoard();
}

// --- (Ronda 94) El formato de la barra, tal como se ve en la tarea guardada ---------------------------------------------
if (only.includes("formato")) {
  L.scenario("formato: negrita, cursiva, subrayado, tachado y una dirección, guardados y vueltos a abrir");
  const [id, old] = await L.seedTasks(COL.backlog, ["Con formato", "De antes"]);
  // Así quedó guardado un subrayado con la v1.83.1 a la v1.87.0.
  await L.q(`UPDATE "Task" SET description='Hola <u>importante</u> fin' WHERE id=$1`, [old]);
  const s = await L.session();
  const p = s.page;
  await U.openTask(p, "Con formato");
  const d = U.dialog(p);
  await openDesc(d);
  await editor(d).click();
  /** Cada trozo, con sus atajos puestos antes y quitados después. */
  for (const [text, ...keys] of [["Aviso:", "b"], [" lunes, "], ["ojo", "u"], [", "], ["quizá", "i"], [" y "], ["no", "Shift+s"], [". Mira https://example.com/mi_pagina"]]) {
    for (const k of keys) await p.keyboard.press(`Control+${k}`);
    await p.keyboard.type(text);
    for (const k of keys) await p.keyboard.press(`Control+${k}`);
  }
  await p.keyboard.press("Control+Enter");
  const view = d.locator(".prose-md").first();
  const marks = () => view.evaluate((el) => [...el.querySelectorAll("strong,u,em,del,a")].map((x) => `${x.tagName.toLowerCase()} ${x.tagName === "A" ? x.getAttribute("href") : x.textContent}`));
  const ALL = ["strong Aviso:", "u ojo", "em quizá", "del no", "a https://example.com/mi_pagina"];
  await L.eqEventually("FORMATO: cada trozo se ve con lo suyo", marks, ALL);
  L.eq("FORMATO: sin marcas a la vista", (await view.innerText()).trim(), "Aviso: lunes, ojo, quizá y no. Mira https://example.com/mi_pagina");
  L.eq("FORMATO: el subrayado se guarda como ++texto++", (await row(id)).description, "**Aviso:** lunes, ++ojo++, *quizá* y ~~no~~. Mira https://example.com/mi_pagina");
  await openDesc(d);
  L.eq("FORMATO: al volver a editar, también se ve subrayado", await editor(d).locator("u").allInnerTexts(), ["ojo"]);
  await editor(d).click();
  await p.keyboard.press("Control+End");
  await p.keyboard.type(" hoy");
  await p.keyboard.press("Control+Enter");
  await L.eqEventually("FORMATO: y tras editarlo, igual", marks, ALL);
  await U.closeDialog(p);
  await U.openTask(p, "De antes");
  const o = U.dialog(p);
  await L.eqEventually("FORMATO: lo subrayado con una versión anterior ya no enseña «<u>»", async () => [(await o.locator(".prose-md").first().innerText()).trim(), await o.locator(".prose-md u").allInnerTexts()], ["Hola importante fin", ["importante"]]);
  L.assertNoErrors("FORMATO", [s]);
  await s.ctx.close();
  await L.cleanBoard();
}

// --- (Ronda 94) Solo con el teclado: la flecha no elige sola y el foco no se cae al cuerpo de la página -------------------
if (only.includes("focos")) {
  L.scenario("focos: desplegables, barra de selección, comentarios y bloqueo, con el teclado");
  const [a, b, c, d] = await L.seedTasks(COL.backlog, ["Foco A", "Foco B", "Foco C", "Foco D"]);
  const [me] = await L.q(`SELECT id FROM "User" WHERE email=$1`, [L.ADMIN]);
  for (const [i, body] of ["primero", "segundo", "tercero"].entries()) {
    await L.q(`INSERT INTO "TaskComment"(id,"taskId","authorId",body,"createdAt") VALUES ($1,$2,$3,$4,now() - ($5 || ' minutes')::interval)`, [`foco94_${i}`, a, me.id, body, String(10 - i)]);
  }
  const s = await L.session({ viewport: { width: 1400, height: 900 } });
  const p = s.page;
  /** Dónde está el foco: el nombre del control, o el de la tarjeta. */
  const focus = () => p.evaluate(() => {
    const el = document.activeElement;
    if (!el || el === document.body) return "BODY";
    return el.dataset.taskCard ?? (el.getAttribute("aria-label") || el.id || el.textContent.trim());
  });
  const columnOf = async (id) => (await L.q(`SELECT c.name FROM "Task" t JOIN "Column" c ON c.id=t."columnId" WHERE t.id=$1`, [id]))[0]?.name;
  const picker = () => p.evaluate(() => { const el = document.activeElement; let open = 0; const real = HTMLSelectElement.prototype.showPicker; HTMLSelectElement.prototype.showPicker = function () { open++; }; const free = el.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true })); HTMLSelectElement.prototype.showPicker = real; return [open, free]; });
  await L.liveOpen(p);
  const bar = p.locator("[data-selection-bar]");
  /** La tarjeta, seleccionada con Espacio. */
  const select = async (id) => { await p.locator(`[data-task-card="${id}"]`).focus(); await p.keyboard.press("Space"); await bar.waitFor(); };
  // «Mover a…»: una flecha abre la lista; antes movía las tarjetas a la primera columna.
  await select(b);
  await bar.locator("select").focus();
  L.eq("FOCOS: la flecha abre la lista de columnas y no elige", await picker(), [1, false]);
  L.eq("FOCOS: y la tarjeta sigue donde estaba", await columnOf(b), COL.backlog);
  await bar.getByRole("button", { name: "Limpiar selección" }).focus();
  await p.keyboard.press("Enter");
  await L.eqEventually("FOCOS: quitar la selección deja el foco en la tarjeta", focus, b);
  await select(b);
  await bar.getByRole("button", { name: "Archivar" }).focus();
  await p.keyboard.press("Enter");
  await L.eqEventually("FOCOS: archivar, en la de al lado", focus, c);
  await select(c);
  await bar.getByRole("button", { name: "Borrar" }).focus();
  await p.keyboard.press("Enter");
  await p.getByRole("dialog").getByRole("button", { name: "Borrar", exact: true }).focus();
  await L.sleep(600); // un Intro seguido no acepta la pregunta
  await p.keyboard.press("Enter");
  await L.eqEventually("FOCOS: borrar, en la de al lado", focus, d);
  // Comentarios: cancelar la edición, guardarla y borrar.
  await U.openTask(p, "Foco A");
  const dlg = U.dialog(p);
  const comment = (i) => dlg.locator(`[data-comment-id=foco94_${i}]`);
  const edit = async (i) => { await comment(i).getByRole("button", { name: "Editar comentario" }).focus(); await p.keyboard.press("Enter"); await comment(i).locator("textarea").waitFor(); };
  const inComment = () => p.evaluate(() => [document.activeElement?.closest("[data-comment-id]")?.dataset.commentId ?? "fuera", document.activeElement?.getAttribute("aria-label")]);
  await edit(1);
  await p.keyboard.press("Escape");
  await L.eqEventually("FOCOS: Escape al editar un comentario vuelve a su «Editar»", inComment, ["foco94_1", "Editar comentario"]);
  await edit(1);
  await p.keyboard.type(" bis");
  await p.keyboard.press("Control+Enter");
  await L.eqEventually("FOCOS: y guardarlo, también", inComment, ["foco94_1", "Editar comentario"]);
  await comment(1).getByRole("button", { name: "Borrar", exact: true }).focus();
  await p.keyboard.press("Enter");
  await p.getByRole("dialog").last().getByRole("button", { name: "Borrar", exact: true }).focus();
  await L.sleep(600);
  await p.keyboard.press("Enter");
  await L.eqEventually("FOCOS: borrado, pasa al siguiente", inComment, ["foco94_2", "Editar comentario"]);
  // Enviar uno nuevo con su botón: se apaga al vaciarse el campo.
  await dlg.getByRole("textbox", { name: "Nuevo comentario" }).fill("cuarto");
  await dlg.getByRole("button", { name: "Comentar", exact: true }).focus();
  await p.keyboard.press("Space");
  await L.eqEventually("FOCOS: comentar con el botón deja el foco en el campo, vacío", () => p.evaluate(() => [document.activeElement?.getAttribute("aria-label"), document.activeElement?.value]), ["Nuevo comentario", ""], 3000);
  // «Bloqueada por»: Escape, elegir y quitar.
  const blocker = dlg.locator("[data-blocker-picker]");
  await blocker.getByRole("button", { name: "Elegir tarea…" }).focus();
  await p.keyboard.press("Enter");
  await p.keyboard.press("Escape");
  await L.eqEventually("FOCOS: Escape en el buscador de «Bloqueada por» vuelve al botón", focus, "Elegir tarea…");
  await p.keyboard.press("Enter");
  await p.keyboard.type("Foco D");
  await p.keyboard.press("Enter");
  await L.eqEventually("FOCOS: elegida, en «Cambiar…»", focus, "Cambiar…");
  await blocker.getByRole("button", { name: "Quitar el bloqueo" }).focus();
  await p.keyboard.press("Enter");
  await L.eqEventually("FOCOS: quitada, en «Elegir tarea…»", focus, "Elegir tarea…");
  // La paleta de «Color» de «Nueva tarea»: solo el color elegido está en el orden de Tab; al salir se cierra y se sigue desde su botón.
  await L.goto(p, L.BASE + "/");
  await L.board(p);
  await p.getByRole("button", { name: "Nueva tarea", exact: true }).first().click();
  await dlg.waitFor();
  const color = dlg.getByRole("button", { name: /^Color: / });
  const palette = p.getByRole("dialog", { name: "Color", exact: true });
  await color.focus();
  await p.keyboard.press("Enter");
  await palette.waitFor();
  await L.eqEventually("FOCOS: la paleta se abre en el color elegido", focus, "Sin color");
  await p.keyboard.press("Tab");
  await L.checkEventually("FOCOS: Tab cierra la paleta y sigue dentro de la tarea", async () => (await palette.count()) === 0 && (await dlg.evaluate((el) => el.contains(document.activeElement) && el !== document.activeElement)));
  await color.focus();
  await p.keyboard.press("Enter");
  await palette.waitFor();
  await p.keyboard.press("Shift+Tab");
  await L.eqEventually("FOCOS: y Mayús+Tab vuelve a su botón", focus, "Color: Sin color");
  L.eq("FOCOS: con la paleta cerrada", await palette.count(), 0);
  L.assertNoErrors("FOCOS", [s]);
  await s.ctx.close();
  await L.cleanBoard();
}

await L.closeBrowser(); await L.closeDb();
const failed = L.results.filter((r) => !r.pass);
console.log(`\n${L.results.length - failed.length}/${L.results.length} OK`);
for (const f of failed) console.log("FAIL", f.name, f.detail);
process.exitCode = failed.length ? 1 : 0;
