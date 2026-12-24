// Ronda 92 (interfaz en el teléfono y con ayudas): la vista «Lista» se desplaza sola, sin que la página entera baje con
// ella; un botón pegado a otro no se queda con parte de su zona de toque; los botones flotantes conservan el foco al cerrar el diálogo y un segundo toque seguido no abre otra tarea; deslizar
// de lado no hace el «atrás» del navegador; con el teclado en pantalla el aviso sale por encima (iOS) y el pie de una nota
// se recoge (Android); los campos miden 16 px también en horizontal; la letra al 150 % no aplasta el título ni saca el
// detalle de la pantalla; un menú abierto se cierra al girar si su botón deja de verse, y el foco no se pierde; el aviso de
// versión nueva se puede quitar; tras un acceso fallido el foco va a la contraseña, y «Recuperar contraseña» anuncia el
// resultado; y en alto contraste (forced-colors) lo elegido y los colores se distinguen.
// Misma base y servidor que tablero-e2e.mjs:
//   cd e2e && BASE=http://localhost:3231 DATABASE_URL=$DBURL node interfaz-movil-e2e.mjs      # PART=lista,flotantes,toque,teclado,letra,girar,version,acceso,contraste
import * as L from "./qa/lib.mjs";
import * as U from "./qa/ui.mjs";
const { COL, sleep } = L;
const only = (process.env.PART || "lista,flotantes,toque,teclado,letra,girar,version,acceso,contraste").split(",");
const PHONE = { width: 390, height: 844 };

await L.prepareUsers();
await L.q(`UPDATE "User" SET "editorMode"='WYSIWYG' WHERE email=$1`, [L.ADMIN]);
const project = await L.project();
const focused = (p) => p.evaluate(() => document.activeElement?.getAttribute("aria-label") || document.activeElement?.id || document.activeElement?.tagName);
/** Lo que se puede desplazar la página por fuera de la lista: el documento o su `main`, que es quien lleva el contenido. */
const pageScroll = (p) => p.evaluate(() => Math.max(...[document.scrollingElement, document.querySelector("main")].map((e) => e.scrollHeight - e.clientHeight)));
/** Toques reales (por CDP) a lo ancho de la pantalla, como un dedo. */
async function swipe(p, x1, x2, y) {
  const c = await p.context().newCDPSession(p);
  const touch = (type, x) => c.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y }] });
  await touch("touchStart", x1);
  for (let i = 1; i <= 12; i++) { await touch("touchMove", x1 + ((x2 - x1) * i) / 12); await sleep(12); }
  await touch("touchEnd");
}

// --- La lista larga ---------------------------------------------------------------------------------------------------
if (only.includes("lista")) {
  L.scenario("lista: solo se desplaza la lista");
  await L.cleanBoard();
  await L.seedTasks(COL.backlog, Array.from({ length: 40 }, (_, i) => `Fila ${i + 1}`));
  await L.q(`UPDATE "Task" SET "dueDate" = CURRENT_DATE - 3`); // el texto oculto «(Plazo vencido)» es el que alargaba la página
  for (const viewport of [PHONE, { width: 1280, height: 800 }]) {
    const s = await L.session({ viewport, mobile: viewport === PHONE });
    await L.goto(s.page, `${L.BASE}/p/${project.id}?vista=lista`);
    await s.page.getByText("Fila 1", { exact: true }).first().waitFor();
    L.eq(`lista a ${viewport.width} px: la página entera no se desplaza`, await pageScroll(s.page), 0);
    await s.ctx.close();
  }
}

// --- Zonas de toque ----------------------------------------------------------------------------------------------------
if (only.includes("toque")) {
  L.scenario("toque: un botón pegado a otro no se queda con parte de él");
  await L.cleanBoard();
  await L.seedTasks(COL.backlog, ["Una"]);
  const s = await L.session({ viewport: PHONE, mobile: true });
  const p = s.page;
  /** Botones con una franja que activa a otro: 9×9 puntos en cada uno. */
  const stolen = (labels) => p.evaluate((labels) => {
    const all = [...document.querySelectorAll("button, a")].filter((e) => e.getClientRects().length && labels.some((l) => (e.getAttribute("aria-label") || "").startsWith(l)));
    const bad = [];
    for (const e of all) {
      const b = e.getBoundingClientRect();
      if (b.left < 0 || b.right > innerWidth || b.top < 0 || b.bottom > innerHeight) continue;
      for (let i = 0; i < 81; i++) {
        const at = document.elementFromPoint(b.left + (b.width * ((i % 9) + 0.5)) / 9, b.top + (b.height * (Math.floor(i / 9) + 0.5)) / 9)?.closest("button, a");
        if (at && at !== e) { bad.push(`${e.getAttribute("aria-label")} → ${at.getAttribute("aria-label")}`); break; }
      }
    }
    return { n: all.length, bad };
  }, labels);
  const header = await stolen(["Añadir tarea en", "Opciones de columna"]);
  L.check("toque: el «+» y el menú de la columna", header.n >= 2 && !header.bad.length, JSON.stringify(header));
  await U.openTask(p, "Una");
  const actions = await stolen(["Archivar", "Duplicar", "Borrar"]);
  L.check("toque: Archivar, Duplicar y Borrar en el detalle", actions.n >= 3 && !actions.bad.length, JSON.stringify(actions));
  await s.ctx.close();
}

// --- Botones flotantes, doble toque y deslizar ------------------------------------------------------------------------
if (only.includes("flotantes")) {
  L.scenario("flotantes: foco, doble toque y deslizar de lado");
  await L.cleanBoard();
  await L.seedTasks(COL.backlog, ["Una"]);
  const s = await L.session({ viewport: PHONE, mobile: true });
  const p = s.page;
  // Por atributo: con el diálogo abierto, lo de detrás no está en el árbol de accesibilidad.
  const fab = p.locator("[data-board-fab]").last();
  await fab.tap();
  await U.dialog(p).waitFor();
  L.check("flotantes: con el diálogo abierto no se ven ni se tocan", await fab.evaluate((e) => { const cs = getComputedStyle(e); return cs.opacity === "0" && cs.pointerEvents === "none"; }).catch(() => false));
  await U.dialog(p).getByRole("button", { name: "Cancelar" }).tap();
  await U.dialog(p).waitFor({ state: "detached" });
  await L.eqEventually("flotantes: al cerrar, el foco vuelve al «+»", () => focused(p), "Nueva tarea o captura");

  // Dos toques seguidos sobre «Crear tarea»: el segundo caía en el «+» que reaparece debajo.
  await sleep(500);
  const plus = await fab.boundingBox();
  await fab.tap();
  await U.dialog(p).waitFor();
  await p.keyboard.type("Con doble toque");
  const create = await U.dialog(p).getByRole("button", { name: /^Crear/ }).filter({ visible: true }).last().boundingBox();
  const [x, y] = [Math.max(create.x + 4, plus.x + 6), Math.min(create.y + create.height - 4, plus.y + plus.height - 6)];
  await p.touchscreen.tap(x, y); await sleep(120); await p.touchscreen.tap(x, y);
  await L.checkEventually("flotantes: el doble toque crea la tarea", async () => !!(await L.dbTask("Con doble toque")));
  await sleep(900);
  L.eq("flotantes: … y no abre otra", await p.locator("[role=dialog]").count(), 0);
  L.eq("flotantes: … ni crea dos", (await L.dbOrder(COL.backlog)).filter((t) => t === "Con doble toque").length, 1);

  // Deslizar a la derecha en la primera columna: el navegador lo tomaba por «atrás».
  await L.goto(p, `${L.BASE}/my-tasks`); await L.goto(p, `${L.BASE}/p/${project.id}`);
  await p.locator("[data-mobile-tabs] button").first().tap(); await sleep(400);
  await swipe(p, 120, 360, 500); await sleep(1200);
  L.check("deslizar de lado en la primera columna no sale del tablero", p.url().includes(`/p/${project.id}`), p.url());
  await s.ctx.close();
}

// --- Teclado en pantalla ----------------------------------------------------------------------------------------------
if (only.includes("teclado")) {
  L.scenario("teclado en pantalla");
  await L.cleanBoard();
  await L.seedTasks(COL.backlog, ["Una"]);
  // iOS: la página no encoge, solo la zona visible (visualViewport simulado).
  const init = () => {
    const vv = window.visualViewport; let h = null;
    Object.defineProperty(vv, "height", { get: () => h ?? window.innerHeight });
    Object.defineProperty(vv, "scale", { get: () => 1 });
    window.__keyboard = (visible) => { h = visible; vv.dispatchEvent(new Event("resize")); };
  };
  const s = await L.session({ viewport: PHONE, mobile: true, init });
  const p = s.page;
  await p.locator("[data-board-fab]").last().tap();
  await U.dialog(p).waitFor();
  await p.keyboard.type("Sin red");
  await p.evaluate(() => window.__keyboard(430)); await sleep(300);
  await s.ctx.setOffline(true);
  await U.dialog(p).getByRole("button", { name: /^Crear/ }).filter({ visible: true }).last().tap();
  const toast = p.locator("[data-toasts] > div").last();
  await toast.waitFor();
  const box = await toast.boundingBox();
  L.check("iOS: el aviso sale por encima del teclado", box.y + box.height <= 430, JSON.stringify(box));
  await s.ctx.setOffline(false);
  await p.evaluate(() => window.__keyboard(null)); await sleep(200);
  L.eq("iOS: sin teclado, la medida se retira", await p.evaluate(() => document.documentElement.style.getPropertyValue("--keyboard-inset")), "");
  await s.ctx.close();

  // Android: encoge la página. El pie de la nota se queda en los botones y se ve lo que se escribe.
  const a = await L.session({ viewport: { width: 320, height: 568 }, mobile: true });
  const n = a.page;
  await L.goto(n, `${L.BASE}/p/${project.id}/docs`); await sleep(1000);
  await n.getByRole("button", { name: "Nueva nota" }).filter({ visible: true }).first().tap();
  const editor = n.locator("[role=dialog] [contenteditable=true]").last();
  await editor.waitFor(); await editor.tap();
  await n.setViewportSize({ width: 320, height: 300 }); await sleep(300);
  for (let i = 1; i <= 6; i++) { await n.keyboard.type(`Línea ${i}`); await n.keyboard.press("Enter"); }
  await n.keyboard.type("Última"); await sleep(400);
  L.check("Android a 320 px: se ve la línea que se escribe", await editor.evaluate((e) => { const r = [...e.querySelectorAll("p")].at(-1).getBoundingClientRect(); return e.contains(document.elementFromPoint(r.left + 10, (r.top + r.bottom) / 2)); }));
  await a.ctx.close();

  // Teléfono en horizontal: los campos siguen a 16 px (con menos, iOS amplía la página al enfocarlos).
  const h = await L.session({ viewport: { width: 844, height: 390 }, mobile: true });
  await h.page.locator("[data-board-fab]").last().tap();
  await U.dialog(h.page).waitFor();
  const small = await U.dialog(h.page).evaluate((d) => [...d.querySelectorAll("input:not([type=checkbox],[type=radio],[type=color],[type=file]),select,textarea,[contenteditable=true]")].filter((e) => e.getClientRects().length && parseFloat(getComputedStyle(e).fontSize) < 16).map((e) => e.outerHTML.slice(0, 60)));
  L.eq("en horizontal: ningún campo por debajo de 16 px", small, []);
  await h.ctx.close();
}

// --- Letra grande -----------------------------------------------------------------------------------------------------
if (only.includes("letra")) {
  L.scenario("letra al 150 %");
  await L.cleanBoard();
  await L.seedTasks(COL.backlog, ["Preparar el informe del trimestre"]);
  const [task] = await L.q(`SELECT id FROM "Task" WHERE title=$1`, ["Preparar el informe del trimestre"]);
  const [me] = await L.q(`SELECT id FROM "User" WHERE email=$1`, [L.ADMIN]);
  await L.q(`INSERT INTO "TaskComment"(id,"taskId","authorId",body) VALUES ('mv_c1',$1,$2,'Comentario')`, [task.id, me.id]);
  const s = await L.session({ viewport: PHONE, mobile: true });
  const p = s.page;
  await L.goto(p, `${L.BASE}/p/${project.id}?task=${task.id}`);
  await U.dialog(p).waitFor();
  await p.addStyleTag({ content: "html{font-size:150% !important}" }); await sleep(600);
  const title = await U.dialog(p).getByRole("button", { name: "Título" }).boundingBox();
  L.check("letra al 150 %: el título tiene al menos media pantalla", title.width >= 190, `${Math.round(title.width)} px`);
  const wide = await U.dialog(p).evaluate((d) => [...d.querySelectorAll("*")].filter((e) => /auto|scroll/.test(getComputedStyle(e).overflowY) && e.scrollWidth > e.clientWidth + 1).map((e) => `${e.scrollWidth}>${e.clientWidth}`));
  L.eq("letra al 150 %: el detalle no se desplaza de lado", wide, []);
  await s.ctx.close();
}

// --- Girar el teléfono con un menú abierto ----------------------------------------------------------------------------
if (only.includes("girar")) {
  L.scenario("girar con un menú abierto");
  await L.cleanBoard();
  await L.seedTasks(COL.backlog, ["Una"]);
  const s = await L.session({ viewport: PHONE, mobile: true });
  const p = s.page;
  const filter = p.locator("button:visible[aria-label^='Filtros']").first();
  await filter.tap(); await sleep(400);
  L.eq("girar: el panel de filtros está abierto", await filter.getAttribute("aria-expanded"), "true");
  await p.setViewportSize({ width: 844, height: 390 }); await sleep(500);
  const lost = await p.evaluate(() => [...document.querySelectorAll("[aria-expanded=true][aria-label^='Filtros']")].length);
  L.eq("girar: si su botón ya no se ve, el panel se cierra", lost, 0);
  L.check("girar: el foco no se pierde", (await focused(p)) !== "BODY", await focused(p));
  await s.ctx.close();
}

// --- Aviso de versión nueva -------------------------------------------------------------------------------------------
if (only.includes("version")) {
  L.scenario("aviso de versión nueva");
  const s = await L.session({ viewport: PHONE, mobile: true });
  const p = s.page;
  // Con algo a medio escribir no se recarga sola: ofrece el botón.
  await p.locator("[data-board-fab]").last().tap();
  await U.dialog(p).waitFor();
  await p.keyboard.type("A medias");
  await p.route("**/api/version*", (r) => r.fulfill({ json: { version: "99.0.0", build: "otra" } }));
  await p.evaluate(() => { window.dispatchEvent(new Event("focus")); document.dispatchEvent(new Event("visibilitychange")); });
  const banner = p.getByText("Hay una versión nueva de Pizarro. Recarga para seguir.");
  await banner.waitFor({ timeout: 15000 });
  await p.getByRole("button", { name: "Ahora no" }).tap();
  await banner.waitFor({ state: "detached", timeout: 3000 });
  L.check("versión nueva: «Ahora no» quita el aviso y deja ver la cabecera", (await banner.count()) === 0);
  await p.evaluate(() => { window.dispatchEvent(new Event("focus")); document.dispatchEvent(new Event("visibilitychange")); });
  await sleep(1200);
  L.eq("versión nueva: … y no vuelve a salir enseguida", await banner.count(), 0);
  await s.ctx.close();
}

// --- Acceso y recuperar la contraseña ---------------------------------------------------------------------------------
if (only.includes("acceso")) {
  L.scenario("acceso: foco y anuncios");
  const ctx = await (await L.getBrowser()).newContext({ viewport: PHONE, isMobile: true, hasTouch: true, locale: "es-ES" });
  const p = await ctx.newPage();
  await L.goto(p, `${L.BASE}/login`);
  await p.fill("#email", "nadie@example.com"); await p.fill("#password", "mala-clave-1");
  await p.locator("button[type=submit]").tap();
  await p.getByText("Credenciales incorrectas.").waitFor();
  await L.eqEventually("acceso fallido: el foco va a la contraseña", () => focused(p), "password");
  await L.goto(p, `${L.BASE}/forgot-password`);
  if (await p.locator("input[type=email]").count()) {
    await p.locator("input[type=email]").fill("nadie@example.com");
    await p.locator("button[type=submit]").tap();
    await p.getByText(/Si existe una cuenta con ese email/).waitFor();
    await L.eqEventually("recuperar contraseña: el resultado recibe el foco", () => p.evaluate(() => document.activeElement?.textContent?.slice(0, 18)), "Si existe una cuen");
  } else L.note("recuperar contraseña: sin email configurado no hay formulario");
  await ctx.close();
}

// --- Alto contraste ---------------------------------------------------------------------------------------------------
if (only.includes("contraste")) {
  L.scenario("alto contraste (forced-colors)");
  await L.cleanBoard();
  const s = await L.session({ viewport: { width: 1500, height: 900 } });
  const p = s.page;
  await p.emulateMedia({ forcedColors: "active" });
  await L.goto(p, `${L.BASE}/settings?tab=preferencias`);
  const choice = (name) => p.getByRole("radio", { name, exact: true }).first();
  await choice("Español").waitFor();
  const outline = (name) => choice(name).evaluate((e) => getComputedStyle(e).outlineStyle);
  L.eq("alto contraste: el idioma elegido lleva contorno", [await outline("Español"), await outline("English")], ["solid", "none"]);
  await L.goto(p, `${L.BASE}/p/${project.id}`);
  await p.getByRole("button", { name: /^Nueva tarea/ }).first().click();
  await U.dialog(p).waitFor();
  const palette = U.dialog(p).getByRole("button", { name: /Sin color/ });
  if (await palette.count()) await palette.first().click();
  await p.locator("[role=radio][aria-label^='Color ']").first().waitFor();
  const swatches = await p.locator("[role=radio][aria-label^='Color ']").evaluateAll((all) => new Set(all.map((e) => getComputedStyle(e).forcedColorAdjust)).size === 1 && getComputedStyle(all[0]).forcedColorAdjust);
  L.eq("alto contraste: las muestras de color conservan su color", swatches, "none");
  await s.ctx.close();
}

await L.closeBrowser(); await L.closeDb();
const failed = L.results.filter((r) => !r.pass);
console.log(`\n${L.results.length - failed.length}/${L.results.length} OK`);
for (const f of failed) console.log("FAIL", f.name, f.detail);
process.exitCode = failed.length ? 1 : 0;
