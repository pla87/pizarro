// Ronda 92 (interfaz en el teléfono y con ayudas): la vista «Lista» se desplaza sola, sin que la página entera baje con
// ella; un botón pegado a otro no se queda con parte de su zona de toque; los botones flotantes conservan el foco al cerrar el diálogo y un segundo toque seguido no abre otra tarea; deslizar
// de lado no hace el «atrás» del navegador; con el teclado en pantalla el aviso sale por encima (iOS) y el pie de una nota
// se recoge (Android); los campos miden 16 px también en horizontal; la letra al 150 % no aplasta el título ni saca el
// detalle de la pantalla; un menú abierto se cierra al girar si su botón deja de verse, y el foco no se pierde; el aviso de
// versión nueva se puede quitar; tras un acceso fallido el foco va a la contraseña, y «Recuperar contraseña» anuncia el
// resultado; y en alto contraste (forced-colors) lo elegido y los colores se distinguen.
// Ronda 93: «atrás» cierra el desplegable abierto y no sale de la página, sin dejar entradas de más en el historial ni anular
// la navegación que lanza una opción; las casillas de las subtareas y los botones de un comentario responden en 40 px de alto
// sin pisarse; las casillas de una descripción y la página del tablero tienen nombre para el lector de pantalla; y los textos
// de la barra de selección, de Novedades y de «Proyectos existentes» caben en pantallas estrechas.
// Ronda 94: en la imagen ampliada, deslizar el dedo pasa de una a otra; y Ajustes → Tablero cabe a 320 px con nombres largos
// sin espacios; y con el teclado abierto en Android los avisos no tapan el título de «Nueva tarea», ni el margen del sistema
// (muesca) corta la cabecera.
// Misma base y servidor que tablero-e2e.mjs:
//   cd e2e && BASE=http://localhost:3231 DATABASE_URL=$DBURL node interfaz-movil-e2e.mjs      # PART=lista,flotantes,visor,toque,atras,teclado,cabecera,letra,girar,estrecho,lector,version,acceso,contraste
import * as L from "./qa/lib.mjs";
import * as U from "./qa/ui.mjs";
const { COL, sleep } = L;
const only = (process.env.PART || "lista,flotantes,visor,toque,atras,teclado,cabecera,letra,girar,estrecho,lector,version,acceso,contraste").split(",");
const PHONE = { width: 390, height: 844 };

await L.prepareUsers();
await L.q(`UPDATE "User" SET "editorMode"='WYSIWYG' WHERE email=$1`, [L.ADMIN]);
const project = await L.project();
const focused = (p) => p.evaluate(() => document.activeElement?.getAttribute("aria-label") || document.activeElement?.id || document.activeElement?.tagName);
/** Lo que se puede desplazar la página por fuera de la lista: el documento o su `main`, que es quien lleva el contenido. */
const pageScroll = (p) => p.evaluate(() => Math.max(...[document.scrollingElement, document.querySelector("main")].map((e) => e.scrollHeight - e.clientHeight)));
/** Toques reales (por CDP) a lo ancho de la pantalla, como un dedo. */
async function swipe(p, x1, x2, y, y2 = y) {
  const c = await p.context().newCDPSession(p);
  const touch = (type, i = 0) => c.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x: x1 + ((x2 - x1) * i) / 12, y: y + ((y2 - y) * i) / 12 }] });
  await touch("touchStart");
  for (let i = 1; i <= 12; i++) { await touch("touchMove", i); await sleep(12); }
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

  // Subtareas y comentarios: 40 px de alto por botón, medidos en lo que de verdad responde, y sin quitarse sitio unos a otros.
  const [task] = await L.q(`SELECT id FROM "Task" WHERE title='Una'`);
  const [me] = await L.q(`SELECT id FROM "User" WHERE email=$1`, [L.ADMIN]);
  for (const [i, title] of ["Primera", "Segunda, con un texto bastante más largo que ocupa dos o tres líneas en un móvil estrecho", "Tercera"].entries())
    await L.q(`INSERT INTO "Subtask"(id,"taskId",title,position) VALUES ($1,$2,$3,$4)`, [`mv_s${i}`, task.id, title, (i + 1) * 1024]);
  await L.q(`INSERT INTO "TaskComment"(id,"taskId","authorId",body,"parentId") VALUES ('mv_t1',$1,$2,'Uno',NULL),('mv_t2',$1,$2,'Respuesta','mv_t1'),('mv_t3',$1,$2,'Dos',NULL)`, [task.id, me.id]);
  try {
    for (const [width, locale] of [[390, "ES"], [320, "EN"]]) {
      await L.q(`UPDATE "User" SET locale=$1::"Locale" WHERE email=$2`, [locale, L.ADMIN]);
      const n = await L.session({ viewport: { width, height: 844 }, mobile: true });
      await L.goto(n.page, `${L.BASE}/p/${project.id}?task=${task.id}`);
      await n.page.locator("[data-comment-id=mv_t3]").waitFor();
      await sleep(600);
      const zones = await U.dialog(n.page).evaluate((d) => {
        const HOT = "button, a, label, textarea, [contenteditable=true], input:not([type=checkbox])";
        const all = [...d.querySelectorAll("li button[aria-roledescription], li label[for], [data-comment-id] button"), ...d.querySelectorAll("section > button[aria-expanded]")];
        return all.map((e) => {
          e.scrollIntoView({ block: "center" });
          const b = e.getBoundingClientRect();
          const [cx, cy] = [b.left + b.width / 2, b.top + b.height / 2];
          const mine = (x, y) => document.elementFromPoint(x, y)?.closest(HOT) === e;
          const reach = (dx, dy) => { let i = 0; while (i < 60 && mine(cx + dx * i, cy + dy * i)) i++; return i; };
          let stolen = 0;
          for (let i = 0; i < 81; i++) if (!mine(b.left + 1 + ((b.width - 2) * (i % 9)) / 8, b.top + 1 + ((b.height - 2) * Math.floor(i / 9)) / 8)) stolen++;
          return { name: (e.getAttribute("aria-label") || e.textContent || e.control.getAttribute("aria-label")).trim().slice(0, 20), w: reach(-1, 0) + reach(1, 0) - 1, h: reach(0, -1) + reach(0, 1) - 1, stolen };
        });
      });
      const at = `toque a ${width} px (${locale}):`;
      L.eq(`${at} asa y casilla de 3 subtareas, 9 botones de comentario y el historial`, zones.length, 16);
      L.eq(`${at} todas responden en unos 40 px de alto y 24 de ancho o más`, zones.filter((z) => z.h < 38 || z.w < 24).map((z) => JSON.stringify(z)), []);
      L.eq(`${at} ninguna se queda con parte de otra`, zones.filter((z) => z.stolen).map((z) => JSON.stringify(z)), []);
      // La zona de alrededor de la casilla la marca de verdad.
      if (width === 390) {
        const near = n.page.locator("li label[for]").first();
        await near.scrollIntoViewIfNeeded();
        const box = await near.boundingBox();
        for (const [k, [x, y]] of [[box.width - 3, 3], [3, box.height - 3]].entries()) {
          await n.page.touchscreen.tap(box.x + x, box.y + y);
          await L.eqEventually(`${at} tocar junto a la casilla ${k ? "la desmarca" : "la marca"}`, async () => (await L.q(`SELECT done FROM "Subtask" WHERE id='mv_s0'`))[0].done, !k);
        }
      }
      await n.ctx.close();
    }
  } finally {
    await L.q(`UPDATE "User" SET locale='ES' WHERE email=$1`, [L.ADMIN]);
  }
  // En una tableta no hay ratón que pasar por encima: editar y borrar una subtarea se ven siempre.
  const tab = await L.session({ viewport: { width: 1024, height: 768 }, mobile: true });
  await L.goto(tab.page, `${L.BASE}/p/${project.id}?task=${task.id}`);
  const own = U.dialog(tab.page).locator("li", { hasText: "Primera" }).first();
  await own.waitFor();
  L.eq("toque: en una tableta se ven «Editar» y «Borrar» de la subtarea", await own.locator("button.btn-icon").evaluateAll((els) => els.map((e) => getComputedStyle(e).opacity)), ["1", "1"]);
  await tab.ctx.close();
  // Con ratón, las filas siguen como estaban.
  const m = await L.session({ viewport: { width: 1500, height: 900 } });
  await L.goto(m.page, `${L.BASE}/p/${project.id}?task=${task.id}`);
  const row = U.dialog(m.page).locator("li", { hasText: "Primera" }).first();
  await row.waitFor();
  L.eq("toque: con ratón, la fila de una subtarea no crece", await row.evaluate((e) => [e.offsetHeight, e.querySelector("input").getBoundingClientRect().left - e.getBoundingClientRect().left]), [32, 26]);
  await m.ctx.close();
}

// --- «Atrás» con un desplegable abierto --------------------------------------------------------------------------------
if (only.includes("atras")) {
  L.scenario("«atrás» cierra el desplegable abierto y se queda en la página");
  await L.cleanBoard();
  await L.seedTasks(COL.backlog, ["Una"]);
  await L.seedTasks(COL.doing, ["Vencida"]);
  await L.q(`UPDATE "Task" SET "dueDate" = CURRENT_DATE - 3 WHERE title='Vencida'`);
  const [me] = await L.q(`SELECT id FROM "User" WHERE email=$1`, [L.ADMIN]);
  await L.q(`INSERT INTO "Project"(id,name,description,"isPrivate","privateOwnerId",position,"updatedAt") VALUES ('mv_otro','Otro proyecto','',true,$1,999960,NOW()) ON CONFLICT DO NOTHING`, [me.id]);
  await L.q(`INSERT INTO "ProjectMember"("projectId","userId") VALUES ('mv_otro',$1) ON CONFLICT DO NOTHING`, [me.id]);
  try {
    const s = await L.session({ viewport: PHONE, mobile: true });
    const p = s.page;
    const board = `/p/${project.id}`;
    const path = () => p.evaluate(() => location.pathname + location.search);
    const opened = () => p.evaluate(() => [...document.querySelectorAll("[role=menu], [role=dialog]")].map((e) => e.getAttribute("aria-label") ?? "diálogo"));
    /** Entradas propias que quedan puestas y largo del historial: iguales antes y después de abrir y cerrar. */
    const trail = () => p.evaluate(() => [(history.state?.pzModals ?? []).length, history.length]);
    const show = async (button) => { await button.tap(); await sleep(300); };
    const back = async () => { await p.goBack(); await sleep(300); };
    const column = p.locator("button:visible[aria-label='Opciones de columna']").first();
    const filter = p.locator("button:visible[aria-label^='Filtros']").first();

    await L.goto(p, `${L.BASE}/my-tasks`); await sleep(400);
    await L.goto(p, `${L.BASE}${board}`); await sleep(800);
    for (const [name, button] of [["Opciones de columna", column], ["Filtros", filter]]) {
      await show(button);
      L.eq(`atrás: «${name}» está abierto`, await opened(), [name]);
      const inside = (await trail())[1];
      await back();
      L.eq(`atrás: cierra «${name}» y se queda en el tablero`, [await opened(), await path()], [[], board]);
      await show(button); await p.keyboard.press("Escape"); await sleep(300);
      await show(button); await p.touchscreen.tap(20, 800); await sleep(300);
      L.eq(`atrás: cerrar «${name}» con Escape o tocando fuera no deja entradas de más`, [await opened(), await trail()], [[], [0, inside]]);
    }

    // De un menú a un diálogo: «atrás» cierra el diálogo; el siguiente sale de la página, sin pasos vacíos.
    await show(column);
    await p.getByRole("menuitem", { name: /^Límite de tarjetas/ }).tap(); await sleep(400);
    L.eq("atrás: la opción abre su diálogo", await opened(), ["diálogo"]);
    await back();
    L.eq("atrás: cierra ese diálogo", [await opened(), await path()], [[], board]);
    await p.goBack(); await p.waitForURL(/my-tasks/, { timeout: 5000 }).catch(() => {});
    L.eq("atrás: con todo cerrado, sale a la página anterior a la primera", await path(), "/my-tasks");

    // Un menú dentro de una tarea: primero el menú y luego la tarea.
    await L.goto(p, `${L.BASE}${board}`); await sleep(800);
    await U.openTask(p, "Una");
    await U.dialog(p).locator("[data-task-json=more]").tap(); await sleep(300);
    L.eq("atrás: menú abierto dentro de la tarea", (await opened()).length, 2);
    await back();
    L.eq("atrás: cierra el menú y la tarea sigue", await opened(), ["Una"]);
    await back();
    L.eq("atrás: y luego la tarea", [await opened(), await path()], [[], board]);

    // Filtrar salta a la columna con resultados: cerrar el panel con «atrás» no vuelve a la que se quedó vacía.
    await p.locator("[data-mobile-tabs] button").first().tap(); await sleep(300);
    await show(filter);
    await p.getByRole("button", { name: "Vencidas" }).tap(); await sleep(400);
    await back();
    L.check("atrás: tras filtrar se sigue viendo la columna con resultados", await L.cardLoc(p, "Vencida").isVisible(), JSON.stringify(await opened()));
    await show(filter); await p.getByRole("button", { name: "Vencidas" }).tap(); await p.keyboard.press("Escape"); await sleep(300);

    // Una opción que lleva a otra página: se va, y «atrás» vuelve al tablero de una vez.
    await show(p.locator("header button[aria-haspopup=menu]").first());
    await p.getByRole("menuitem", { name: "Otro proyecto" }).tap();
    await p.waitForURL(/mv_otro/, { timeout: 8000 }).catch(() => {});
    await sleep(600);
    L.eq("atrás: elegir otro proyecto lleva a él", [await opened(), await path()], [[], "/p/mv_otro"]);
    await p.goBack(); await p.waitForURL(new RegExp(project.id), { timeout: 5000 }).catch(() => {}); await sleep(600);
    L.eq("atrás: y «atrás» vuelve al primero", [await path(), (await trail())[0]], [board, 0]);

    // Lo mismo desde el menú lateral, que también se cierra: ni él ni el selector dejan su entrada.
    await p.getByRole("button", { name: "Abrir menú" }).tap(); await sleep(400);
    await p.locator("#app-drawer button[aria-haspopup=menu]").first().tap(); await sleep(300);
    await p.getByRole("menuitem", { name: "Otro proyecto" }).tap();
    await p.waitForURL(/mv_otro/, { timeout: 8000 }).catch(() => {}); await sleep(600);
    L.eq("atrás: elegir otro proyecto desde el menú lateral lleva a él", [await opened(), await path()], [[], "/p/mv_otro"]);
    await p.goBack(); await p.waitForURL(new RegExp(project.id), { timeout: 5000 }).catch(() => {}); await sleep(600);
    L.eq("atrás: … y se vuelve sin pasos vacíos", [await path(), (await trail())[0]], [board, 0]);

    // Al recargar con un panel abierto queda su entrada, con su marca: el siguiente panel tiene que seguir cerrándose.
    await show(filter); await L.reload(p); await sleep(600);
    await show(filter); await back();
    L.eq("atrás: tras recargar con el panel abierto, también cierra el siguiente", [await opened(), await path()], [[], board]);

    // Un cambio en vivo que recarga los datos reescribe el historial: el panel y la tarea abiertos siguen teniendo su entrada.
    const other = await L.session({ email: L.USER2, viewport: { width: 1280, height: 800 } });
    const refresh = async () => {
      await other.page.locator("button:visible[aria-label='Opciones de columna']").first().click();
      await other.page.getByRole("menuitem", { name: /uenta como terminada|Contar como terminada/ }).click();
      return L.waitFor(async () => (await trail())[0] === 0);
    };
    await L.goto(p, `${L.BASE}/my-tasks`); await L.goto(p, `${L.BASE}${board}`); await sleep(800); await L.liveOpen(p);
    await show(filter);
    L.check("atrás: (el cambio en vivo ha llegado con el panel abierto)", await refresh(), JSON.stringify(await trail()));
    await p.keyboard.press("Escape"); await sleep(400);
    await p.goBack(); await p.waitForURL(/my-tasks/, { timeout: 5000 }).catch(() => {});
    L.eq("atrás: cerrado después de un cambio en vivo, tampoco deja su entrada", await path(), "/my-tasks");
    await L.goto(p, `${L.BASE}${board}`); await sleep(800); await L.liveOpen(p);
    await p.locator("[data-mobile-tabs] button").first().tap(); await sleep(300);
    await U.openTask(p, "Una"); await sleep(600);
    L.check("atrás: (el cambio en vivo ha llegado con la tarea abierta)", await refresh(), JSON.stringify(await trail()));
    await U.dialog(p).locator("[data-task-json=more]").tap(); await sleep(300);
    await back();
    L.eq("atrás: después de un cambio en vivo, cierra el menú y no la tarea", await opened(), ["Una"]);
    await back();
    L.eq("atrás: … y luego la tarea", [await opened(), await path()], [[], board]);
    await other.ctx.close();

    // Calendario: suscribirse, y los filtros que se aplican al cerrar su panel.
    await L.goto(p, `${L.BASE}/calendar`); await sleep(800);
    await show(p.getByRole("button", { name: /Suscribirse/ }));
    L.eq("atrás: «Suscribirse al calendario» está abierto", await opened(), ["Suscribirse al calendario"]);
    await back();
    L.eq("atrás: lo cierra y sigue en el calendario", [await opened(), await path()], [[], "/calendar"]);
    const projects = p.getByRole("button", { name: /^Proyectos: / });
    await show(projects);
    await p.getByRole("checkbox", { name: "Otro proyecto" }).tap();
    await back();
    await L.eqEventually("atrás: cierra «Proyectos» y aplica lo elegido", path, "/calendar?project=mv_otro");
    await sleep(500);
    await show(projects);
    await p.getByRole("checkbox", { name: "Todos los proyectos" }).tap();
    await p.touchscreen.tap(20, 830);
    await L.eqEventually("atrás: tocando fuera también se aplica", path, "/calendar"); await sleep(600);
    L.eq("atrás: … y se queda aplicado", [await path(), await opened()], ["/calendar", []]);

    // Girar con el panel abierto lo cierra: tampoco deja una entrada.
    await L.goto(p, `${L.BASE}${board}`); await sleep(800);
    await show(filter);
    await p.setViewportSize({ width: 844, height: 390 }); await sleep(500);
    L.eq("atrás: girar cierra el panel sin dejar su entrada", [await opened(), (await trail())[0]], [[], 0]);
    await p.setViewportSize(PHONE);

    // La lista de «@» sale al escribir: no toca el historial.
    await U.openTask(p, "Una");
    await U.dialog(p).locator("textarea").last().tap(); await sleep(300);
    const before = await trail();
    await p.keyboard.type("Hola @");
    await p.locator("[role=listbox]").waitFor({ timeout: 4000 });
    L.eq("atrás: la lista de «@» no añade entradas", await trail(), before);
    L.assertNoErrors("atrás", [s]);
    await s.ctx.close();

    // Con ratón, «atrás» es el del navegador: cambia de página.
    const d = await L.session({ viewport: { width: 1280, height: 800 } });
    await L.goto(d.page, `${L.BASE}/my-tasks`); await L.goto(d.page, `${L.BASE}${board}`); await sleep(800);
    await d.page.locator("button:visible[aria-label='Opciones de columna']").first().click(); await sleep(300);
    L.eq("con ratón: abrir un menú no toca el historial", await d.page.evaluate(() => (history.state?.pzModals ?? []).length), 0);
    await d.page.goBack(); await d.page.waitForURL(/my-tasks/, { timeout: 5000 }).catch(() => {});
    L.check("con ratón: «atrás» va a la página anterior", d.page.url().includes("/my-tasks"), d.page.url());
    await d.ctx.close();
  } finally {
    await L.q(`DELETE FROM "Project" WHERE id='mv_otro'`);
  }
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

// --- Imagen ampliada: deslizar pasa de una a otra (ronda 94) -----------------------------------------------------------
if (only.includes("visor")) {
  L.scenario("visor: deslizar el dedo pasa de imagen");
  await L.cleanBoard();
  const [id] = await L.seedTasks(COL.backlog, ["Con fotos"]);
  const s = await L.session({ viewport: PHONE, mobile: true });
  const p = s.page;
  await L.goto(p, `${L.BASE}/p/${project.id}?task=${id}`);
  const dlg = U.dialog(p);
  await dlg.waitFor(); await sleep(600);
  // Tres imágenes que se distinguen por su ancho.
  const images = await p.evaluate(() => [1, 2, 3].map((n) => { const c = document.createElement("canvas"); c.width = 100 * n; c.height = 80; c.getContext("2d").fillRect(0, 0, 100 * n, 80); return c.toDataURL("image/png").split(",")[1]; }));
  await dlg.locator("input[type=file][multiple]").first().setInputFiles(images.map((data, i) => ({ name: `foto-${i + 1}.png`, mimeType: "image/png", buffer: Buffer.from(data, "base64") })));
  await L.eqEventually("visor: las tres fotos quedan subidas", async () => Number((await L.q(`SELECT count(*) AS n FROM "TaskAttachment" WHERE "taskId"=$1`, [id]))[0].n), 3, { timeout: 15000 });
  const big = p.getByRole("dialog", { name: "Imagen ampliada" });
  const shown = () => big.locator("img").evaluate((e) => (e.complete ? e.naturalWidth / 100 : 0)).catch(() => null);
  const thumb = dlg.locator("img[alt='foto-1.png']").first();
  await thumb.scrollIntoViewIfNeeded(); await thumb.tap();
  await big.waitFor();
  await L.eqEventually("visor: se abre la primera", shown, 1);
  await swipe(p, 300, 90, 420);
  await L.eqEventually("visor: a la izquierda, la siguiente", shown, 2);
  await swipe(p, 300, 90, 420);
  await L.eqEventually("visor: y la siguiente", shown, 3);
  // El «atrás» del navegador cerraba la imagen al deslizar a la derecha.
  await swipe(p, 90, 300, 420);
  await L.eqEventually("visor: a la derecha, la anterior", shown, 2);
  await swipe(p, 200, 170, 420); await sleep(400);
  L.eq("visor: un roce de lado no la cambia, y vuelve a su sitio", [await shown(), await big.locator("img").evaluate((e) => e.style.transform)], [2, ""]);
  await swipe(p, 200, 200, 500, 200); await sleep(400);
  L.eq("visor: deslizar arriba tampoco la cambia ni la cierra", await shown(), 2);
  const c = await s.ctx.newCDPSession(p);
  const touch = (type, points) => c.send("Input.dispatchTouchEvent", { type, touchPoints: points.map(([x, y], n) => ({ x, y, id: n })) });
  await touch("touchStart", [[200, 420]]);
  await touch("touchStart", [[200, 420], [240, 420]]);
  for (let i = 1; i <= 8; i++) { await touch("touchMove", [[200 - i * 15, 420], [240 + i * 10, 420]]); await sleep(12); }
  await touch("touchEnd", []);
  await sleep(500);
  L.eq("visor: ampliar con dos dedos no la cambia", [await shown(), await p.evaluate(() => visualViewport.scale > 1.2)], [2, true]);
  await swipe(p, 300, 90, 420); await sleep(400);
  L.eq("visor: ampliada, un dedo la recorre y no la cambia", await shown(), 2);
  await p.keyboard.press("Escape");
  await big.waitFor({ state: "detached" });
  L.check("visor: al cerrarla, la tarea sigue abierta", await dlg.isVisible());
  L.assertNoErrors("visor", [s]);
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

  // Android: encoge la página. En «Nueva tarea», los avisos salen entre el título y los botones, sin tapar ninguno.
  const f = await L.session({ viewport: PHONE, mobile: true });
  await f.page.locator("[data-board-fab]").last().tap();
  await U.dialog(f.page).waitFor();
  await f.page.setViewportSize({ width: 390, height: 350 }); await sleep(300);
  await f.page.keyboard.type("Sin red");
  await f.ctx.setOffline(true);
  const create = U.dialog(f.page).getByRole("button", { name: /^Crear/ }).filter({ visible: true }).last();
  await create.tap();
  await f.page.locator("[data-toasts] > div").last().waitFor(); await f.page.locator("[data-connection=offline]").waitFor(); await sleep(300);
  const [titleBox, createBox, noticeBox, toastBox] = await Promise.all([U.dialog(f.page).getByLabel("Título").first(), create, f.page.locator("[data-connection]"), f.page.locator("[data-toasts] > div").last()].map((x) => x.boundingBox()));
  const apart = (a, b) => a.y + a.height <= b.y || b.y + b.height <= a.y;
  L.check("Android: los avisos no tapan el título ni los botones de «Nueva tarea»", [noticeBox, toastBox].every((x) => apart(x, titleBox) && apart(x, createBox)) && apart(noticeBox, toastBox), JSON.stringify({ titleBox, createBox, noticeBox, toastBox }));
  await f.ctx.setOffline(false);
  await f.ctx.close();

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

// --- Cabecera con margen del sistema arriba (muesca, barra de estado) ---------------------------------------------------
if (only.includes("cabecera")) {
  L.scenario("cabecera: con 47 px del sistema arriba, los botones se ven enteros");
  await L.cleanBoard();
  await L.seedTasks(COL.backlog, ["Una"]);
  const s = await L.session({ viewport: PHONE, mobile: true });
  const p = s.page;
  const boxes = async () => {
    const [header, menu] = [await p.locator("header").first().boundingBox(), await p.getByRole("button", { name: "Abrir menú" }).boundingBox()];
    return { height: header.height, above: Math.round(menu.y), below: Math.round(header.y + header.height - menu.y - menu.height) };
  };
  const plain = await boxes();
  L.eq("sin margen, la cabecera mide lo de siempre", plain.height, 56);
  const cdp = await s.ctx.newCDPSession(p);
  await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets: { top: 47, topMax: 47 } }); await sleep(300);
  const inset = await boxes();
  L.check("con margen, crece lo mismo y los botones bajan enteros", inset.height === 103 && inset.above >= 47 && inset.below >= plain.below - 1, JSON.stringify(inset));
  await p.getByRole("button", { name: "Abrir menú" }).tap();
  const close = await p.getByRole("button", { name: "Cerrar menú" }).last().boundingBox();
  L.check("el menú abierto también: «Cerrar menú» queda por debajo del margen", close.y >= 47, JSON.stringify(close));
  await s.ctx.close();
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
  // La X, en la fila del título (arriba a la derecha) también cuando los botones no caben: con la letra grande y a 320 px.
  const closeInTitleRow = () => U.dialog(p).evaluate((d) => {
    const box = (name) => d.querySelector(`button[aria-label="${name}"]`).getBoundingClientRect();
    const [t, x] = [box("Título"), box("Cerrar")];
    return [Math.abs(x.top - t.top) < 10, x.left >= t.right, x.right <= innerWidth];
  });
  L.eq("letra al 150 %: la X sigue en la fila del título", await closeInTitleRow(), [true, true, true]);
  await p.addStyleTag({ content: "html{font-size:100% !important}" });
  await p.setViewportSize({ width: 320, height: 568 }); await sleep(400);
  L.eq("a 320 px: la X, en la fila del título", await closeInTitleRow(), [true, true, true]);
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

// --- Pantallas estrechas: textos que no cabían -------------------------------------------------------------------------
if (only.includes("estrecho")) {
  L.scenario("textos que caben en pantallas estrechas");
  await L.cleanBoard();
  await L.seedTasks(COL.backlog, ["Una", "Dos"]);
  const long = "Reforma integral de la oficina de Valencia";
  await L.q(`INSERT INTO "Project"(id,name,position,"updatedAt") VALUES ('mv_largo',$1,999961,NOW())`, [long]);
  await L.q(`INSERT INTO "AppVersionLog"(id,version,summary,changes,"releasedAt","syncedAt") VALUES ('mv_v','0.0.1','Prueba',$1,NOW(),NOW())`, [JSON.stringify({ nuevas: [], mejoras: [], correcciones: ["Avisos: NotificationType.ACCESS_REQUEST_APPROVED_BY_ADMINISTRATOR se manda una vez."], tecnicos: [] })]);
  try {
    for (const [locale, next, short] of [["ES", COL.next, COL.next], ["EN", "Next release", "Next release"]]) {
      await L.q(`UPDATE "User" SET locale=$1::"Locale" WHERE email=$2`, [locale, L.ADMIN]);
      await L.q(`UPDATE "Column" SET name=$1 WHERE name=$2 AND "projectId"=$3`, [next, COL.next, project.id]);
      for (const [width, height] of [[844, 390], [1280, 800]]) {
        const s = await L.session({ viewport: { width, height }, mobile: width < 1024 });
        const p = s.page;
        const card = L.cardLoc(p, "Una");
        await card.waitFor(); await card.focus(); await p.keyboard.press("Space");
        const bar = p.locator("[data-selection-bar]");
        await bar.waitFor(); await sleep(200);
        const seen = await bar.evaluate((b) => [...b.querySelectorAll("button span")].filter((e) => e.getClientRects().length).map((e) => (e.scrollWidth > e.clientWidth ? `CORTADO ${e.clientWidth}<${e.scrollWidth} ` : "") + e.textContent));
        L.eq(`barra de selección a ${width} px (${locale}): los textos se leen enteros`, seen, locale === "ES" ? [short, "Release", "Exportar", "Archivar", "Borrar"] : [short, "Release", "Export", "Archive", "Delete"]);
        L.check(`barra de selección a ${width} px (${locale}): en una línea`, (await bar.boundingBox()).height < 60);
        const full = locale === "ES" ? [`Mover a ${next}`, "Release con selección"] : [`Move to ${next}`, "Release with selection"];
        L.eq(`barra de selección a ${width} px (${locale}): el nombre completo, para el lector de pantalla`, [await bar.getByRole("button", { name: full[0], exact: true }).count(), await bar.getByRole("button", { name: full[1], exact: true }).count()], [1, 1]);
        await s.ctx.close();
      }
    }
    const n = await L.session({ viewport: { width: 320, height: 568 }, mobile: true });
    const p = n.page;
    await L.goto(p, `${L.BASE}/changelog#v0.0.1`);
    await p.getByText("ACCESS_REQUEST_APPROVED_BY_ADMINISTRATOR").first().waitFor();
    L.eq("Novedades a 320 px no se desplaza a lo ancho", await p.evaluate(() => Math.max(...[document.scrollingElement, document.querySelector("main")].map((e) => e.scrollWidth - e.clientWidth))), 0);
    await L.q(`UPDATE "User" SET role='ADMIN' WHERE email=$1`, [L.ADMIN]);
    await L.goto(p, `${L.BASE}/projects`);
    const name = p.locator("#existing-project-mv_largo");
    await name.waitFor();
    L.eq("«Existing projects» a 320 px: el nombre se lee entero", await name.evaluate((e) => [e.innerText, e.scrollWidth > e.clientWidth]), [long, false]);
    // Ronda 94: Ajustes → Tablero con nombres largos sin un solo espacio.
    const word = "X".repeat(60);
    await L.q(`INSERT INTO "Label"(id,"projectId",name,color) VALUES ('mv_label',$1,$2,'#2563eb')`, [project.id, word]);
    await L.q(`INSERT INTO "Deliverable"(id,"projectId",name,description,position) VALUES ('mv_del',$1,$2,$2,999)`, [project.id, word]);
    await L.goto(p, `${L.BASE}/p/${project.id}/settings?tab=tablero`);
    const remove = p.getByRole("button", { name: `Delete ${word}`, exact: true });
    await remove.first().waitFor();
    L.eq("Ajustes → Tablero a 320 px no se desplaza a lo ancho", await p.evaluate(() => Math.max(...[document.scrollingElement, document.querySelector("main")].map((e) => e.scrollWidth - e.clientWidth))), 0);
    L.eq("Ajustes → Tablero a 320 px: «Delete» de la etiqueta y del entregable quedan dentro", await remove.evaluateAll((els) => els.map((e) => { const b = e.getBoundingClientRect(); return b.left >= 0 && b.right <= innerWidth && b.width >= 28; })), [true, true]);
    await n.ctx.close();
  } finally {
    await L.q(`DELETE FROM "Label" WHERE id='mv_label'`);
    await L.q(`DELETE FROM "Deliverable" WHERE id='mv_del'`);
    await L.q(`UPDATE "User" SET locale='ES', role='MEMBER' WHERE email=$1`, [L.ADMIN]);
    await L.q(`UPDATE "Column" SET name=$1 WHERE name='Next release' AND "projectId"=$2`, [COL.next, project.id]);
    await L.q(`DELETE FROM "Project" WHERE id='mv_largo'`);
    await L.q(`DELETE FROM "AppVersionLog" WHERE id='mv_v'`);
  }
}

// --- Lector de pantalla ------------------------------------------------------------------------------------------------
if (only.includes("lector")) {
  L.scenario("lector de pantalla: casillas de una descripción y títulos");
  await L.cleanBoard();
  await L.seedTasks(COL.backlog, ["Preparar la mudanza"]);
  await L.q(`UPDATE "Task" SET description=$1`, ["- [ ] Avisar al **casero**\n  - [x] Buscar su número\n- [x] Reservar el camión"]);
  const s = await L.session({ viewport: PHONE, mobile: true });
  const p = s.page;
  const headings = (page) => page.evaluate(() => [...document.querySelectorAll("h1")].filter((e) => e.getClientRects().length).map((e) => e.textContent));
  L.eq("lector: en el móvil el tablero tiene un título de página", await headings(p), [project.name]);
  await U.openTask(p, "Preparar la mudanza");
  L.eq("lector: la tarea abierta se anuncia por su título", await U.dialog(p).getAttribute("aria-label"), "Preparar la mudanza");
  const boxes = U.dialog(p).locator(".prose-md input[type=checkbox]");
  await boxes.first().waitFor();
  L.eq("lector: cada casilla de la descripción se llama como su línea", await boxes.evaluateAll((all) => all.map((e) => e.getAttribute("aria-label"))), ["Avisar al casero", "Buscar su número", "Reservar el camión"]);
  L.eq("lector: … también en el árbol de accesibilidad", await U.dialog(p).getByRole("checkbox", { name: "Reservar el camión", checked: true }).count(), 1);
  await s.ctx.close();
  const d = await L.session({ viewport: { width: 1500, height: 900 } });
  L.eq("lector: en escritorio sigue habiendo un solo título de página", await headings(d.page), [project.name]);
  await d.ctx.close();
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
  // Sin su fondo, el botón principal era un texto suelto: lleva borde, más grueso que el de «Cancelar».
  const border = (name) => U.dialog(p).getByRole("button", { name, exact: true }).first().evaluate((e) => [getComputedStyle(e).borderTopWidth, getComputedStyle(e).borderTopStyle].join(" "));
  L.eq("alto contraste: «Crear tarea» lleva borde", [await border("Crear tarea"), await border("Cancelar")], ["2px solid", "1px solid"]);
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
