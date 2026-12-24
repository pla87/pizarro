// Caza de bugs 51b. Mover con el teclado varias veces seguidas: la respuesta del servidor a un movimiento ya no pisa lo
// que ha pintado otro posterior de la misma tarjeta. Antes, con Alt+→ y Alt+← seguidos, la respuesta del primero llegaba
// después de pintar el segundo y dejaba la tarjeta con la posición de la otra columna: el Alt+↑ siguiente la subía dos
// puestos o no hacía nada. Para que siempre llegue tarde, las acciones del servidor tardan medio segundo (red lenta).
// Misma base y servidor que tablero-e2e.mjs:
// También (R75) el anillo de foco de las filas del panel de fijas («Siempre en la release»): rodea la fila entera, chips
// incluidos, y el Tab siguiente va al interruptor de cadencia.
//   cd e2e && BASE=http://localhost:3231 DATABASE_URL=$DBURL node tablero-teclado-e2e.mjs      # PART=atajos,foco,fijas
// QA_CPU_THROTTLE=4 frena la CPU de las páginas (como con la máquina cargada; ver e2e/qa/lib.mjs).
import os from "node:os";
import * as L from "./qa/lib.mjs";
import * as U from "./qa/ui.mjs";
const { COL } = L;
const only = (process.env.PART || "atajos,foco,fijas").split(",");

await L.prepareUsers();

// --- Alt+flechas seguidas ---------------------------------------------------------------------------------------------
if (only.includes("atajos")) {
  L.scenario("atajos: Alt+flechas seguidas en un tablero grande");
  await L.cleanBoard();
  // Muchas tarjetas: cada dibujo del tablero tarda, y la segunda pulsación llega antes de que acabe.
  await L.seedTasks(COL.backlog, Array.from({ length: 250 }, (_, i) => `Relleno ${i + 1}`));
  await L.seedTasks(COL.doing, ["X", "Y", "B"]);
  const s = await L.session({ viewport: U.WIDE });
  const p = s.page;
  const ROUNDS = Number(process.env.ROUNDS || 3);
  const reset = async () => {
    await L.q(`UPDATE "Task" t SET "columnId"=c.id, position=v.pos FROM "Column" c, (VALUES ('X',1024),('Y',2048),('B',3072)) v(title,pos) WHERE t.title=v.title AND c.name=$1 AND c."projectId"=t."projectId"`, [COL.doing]);
    await L.reload(p);
    await L.eqEventually("preparado: X, Y, B en «En progreso»", () => U.uiOrder(p, COL.doing), ["X", "Y", "B"]);
  };
  const focusB = async () => {
    await L.cardLoc(p, "B").focus();
    await L.checkEventually("la tarjeta B tiene el foco", () => p.evaluate(() => document.activeElement?.textContent?.includes("B") && document.activeElement.hasAttribute("data-task-card")));
  };
  // Red lenta para las acciones del servidor (no para el resto): la respuesta de cada movimiento llega medio segundo tarde.
  let slow = false;
  await p.route("**/*", async (route) => {
    if (slow && route.request().method() === "POST" && route.request().headers()["next-action"]) await L.sleep(500);
    await route.continue();
  });
  for (let r = 1; r <= ROUNDS; r++) {
    await reset();
    await focusB();
    slow = false;
    // Dos Alt+↑ seguidos: B sube dos puestos.
    await p.keyboard.press("Alt+ArrowUp");
    await p.keyboard.press("Alt+ArrowUp");
    await L.eqEventually(`ronda ${r}: dos Alt+↑ seguidos suben B dos puestos (BD)`, () => L.dbOrder(COL.doing), ["B", "X", "Y"]);
    await L.eqEventually(`ronda ${r}: … y en el tablero`, () => U.uiOrder(p, COL.doing), ["B", "X", "Y"]);
    await reset();
    await focusB();
    slow = true;
    // Alt+→ y Alt+← seguidos: B vuelve al final de «En progreso» al momento…
    await p.keyboard.press("Alt+ArrowRight");
    await p.keyboard.press("Alt+ArrowLeft");
    await L.eqEventually(`ronda ${r}: Alt+→ y Alt+← seguidos: B al final de «En progreso» en el tablero`, () => U.uiOrder(p, COL.doing), ["X", "Y", "B"]);
    // …y ahí sigue cuando llega la respuesta del Alt+→ (antes la ponía entre X e Y, o delante, con la posición de la otra columna).
    await L.sleep(800);
    L.eq(`ronda ${r}: la respuesta del Alt+→ no la mueve de sitio`, await U.uiOrder(p, COL.doing), ["X", "Y", "B"]);
    await p.keyboard.press("Alt+ArrowUp");
    await L.eqEventually(`ronda ${r}: y Alt+↑ la sube un puesto (BD)`, async () => [await L.dbOrder(COL.doing), await L.dbOrder(COL.next)], [["X", "B", "Y"], []], { timeout: 10000 });
    await L.eqEventually(`ronda ${r}: … y en el tablero`, () => U.uiOrder(p, COL.doing), ["X", "B", "Y"]);
    await L.checkEventually(`ronda ${r}: el foco sigue en B`, () => p.evaluate(() => !!document.activeElement?.hasAttribute("data-task-card") && document.activeElement.textContent.includes("B")));
  }
  // «Mover a…» de la barra y, antes de que responda, otro movimiento de una de ellas: cada una se queda donde está de verdad.
  slow = false;
  await reset();
  for (const title of ["X", "Y"]) await L.cardLoc(p, title).locator('[aria-label="Seleccionar"]').click();
  slow = true;
  await p.locator("[data-selection-bar] select").selectOption({ label: COL.closed });
  await L.eqEventually("barra: las dos pasan a «Cerrado» al momento", () => U.uiOrder(p, COL.closed), ["X", "Y"]);
  await L.cardLoc(p, "X").focus();
  await p.keyboard.press("Alt+ArrowLeft");
  await L.eqEventually("barra: X se guarda en «En producción» e Y en «Cerrado»", async () => [await L.dbOrder(COL.prod), await L.dbOrder(COL.closed)], [["X"], ["Y"]], { timeout: 10000 });
  await L.sleep(800);
  L.eq("barra: … y así se ven al llegar las dos respuestas", [await U.uiOrder(p, COL.prod), await U.uiOrder(p, COL.closed)], [["X"], ["Y"]]);
  slow = false;
  await p.unroute("**/*");
  // Con un filtro, un puesto es el siguiente de los que se ven (antes se cruzaba con una oculta y parecía no hacer nada).
  await L.cleanBoard();
  await L.seedTasks(COL.doing, ["Filtro 1", "Otra 1", "Otra 2", "Filtro 2", "Otra 3"]);
  await L.reload(p);
  await p.locator("input[aria-label='Filtrar tarjetas']:visible").first().fill("Filtro");
  await L.eqEventually("filtro: solo se ven las dos que coinciden", () => U.uiOrder(p, COL.doing), ["Filtro 1", "Filtro 2"]);
  await L.cardLoc(p, "Filtro 2").focus();
  await p.keyboard.press("Alt+ArrowUp");
  await L.eqEventually("filtro: Alt+↑ la pone por encima de la que se ve", () => U.uiOrder(p, COL.doing), ["Filtro 2", "Filtro 1"]);
  await L.eqEventually("filtro: … y en la BD las ocultas no cambian de orden", () => L.dbOrder(COL.doing), ["Filtro 2", "Filtro 1", "Otra 1", "Otra 2", "Otra 3"]);
  await L.checkEventually("filtro: el foco sigue en ella", () => p.evaluate(() => !!document.activeElement?.textContent.includes("Filtro 2")));
  await p.keyboard.press("Alt+ArrowDown");
  await L.eqEventually("filtro: Alt+↓ la devuelve debajo", () => L.dbOrder(COL.doing), ["Filtro 1", "Filtro 2", "Otra 1", "Otra 2", "Otra 3"]);
  L.assertNoErrors("atajos", [s]);
  await s.ctx.close();
  await L.cleanBoard();
}

// --- Foco al cerrar el detalle ----------------------------------------------------------------------------------------
if (only.includes("foco")) {
  L.scenario("foco: al cerrar el detalle con Esc el foco vuelve a la tarjeta");
  await L.cleanBoard();
  await L.seedTasks(COL.backlog, ["Foco A", "Foco B"]);
  const s = await L.session({ viewport: U.WIDE });
  const p = s.page;
  await L.reload(p);
  const onCard = (name) => p.evaluate((n) => !!document.activeElement?.hasAttribute("data-task-card") && document.activeElement.textContent.includes(n), name);
  await L.cardLoc(p, "Foco B").focus();
  await p.keyboard.press("Enter");
  await L.checkEventually("Enter abre el detalle", () => p.evaluate(() => !!document.querySelector("[role=dialog]")));
  await p.keyboard.press("Escape");
  await L.checkEventually("Esc lo cierra", () => p.evaluate(() => !document.querySelector("[role=dialog]")));
  await L.checkEventually("el foco vuelve a la tarjeta abierta", () => onCard("Foco B"));
  // Si el usuario ya ha puesto el foco en otro sitio, no se le roba.
  await p.keyboard.press("Enter");
  await L.checkEventually("se abre de nuevo", () => p.evaluate(() => !!document.querySelector("[role=dialog]")));
  await p.keyboard.press("Escape");
  // En cuanto se cierra (antes de los dos fotogramas que espera restoreCardFocus), el usuario enfoca otra tarjeta.
  await p.evaluate(() => new Promise((done) => {
    const tick = () => {
      if (document.querySelector("[role=dialog]")) return requestAnimationFrame(tick);
      [...document.querySelectorAll("[data-task-card]")].find((el) => el.textContent.includes("Foco A"))?.focus();
      done();
    };
    tick();
  }));
  await L.checkEventually("cerrado", () => p.evaluate(() => !document.querySelector("[role=dialog]")));
  await L.sleep(300);
  L.check("el foco que puso el usuario en otra tarjeta se respeta", await onCard("Foco A"));
  // Archivar o borrar desde el detalle (ronda 93): la tarjeta se va y el foco pasa a la de al lado; sin más, a su columna.
  await L.seedTasks(COL.doing, ["Vecina 1", "Vecina 2", "Vecina 3"]);
  await L.reload(p);
  const openWithEnter = async (name) => {
    await L.cardLoc(p, name).focus();
    await p.keyboard.press("Enter");
    await U.dialog(p).getByLabel("Título").first().waitFor();
  };
  await openWithEnter("Vecina 2");
  await p.keyboard.press("Alt+a");
  await L.checkEventually("archivar con Alt+A desde el detalle: el foco va a la de debajo", () => onCard("Vecina 3"));
  await openWithEnter("Vecina 3");
  await p.keyboard.press("Alt+a");
  await L.checkEventually("la última de la columna: a la de encima", () => onCard("Vecina 1"));
  await openWithEnter("Vecina 1");
  await p.keyboard.press("Alt+a");
  await L.checkEventually("la única de la columna: a la cabecera de su columna", () => p.evaluate((name) => { const el = document.activeElement; return !!el?.hasAttribute("data-column-handle") && !!el.closest("[data-column-id]").textContent.includes(name); }, COL.doing));
  await L.q(`DELETE FROM "Task" WHERE title LIKE 'Vecina %'`);
  // Archivadas (ronda 90): al restaurar con el teclado, el foco pasa al «Restaurar» de la siguiente; en la última, al buscador.
  await L.q(`UPDATE "Task" SET "archivedAt"=NOW() - (CASE title WHEN 'Foco A' THEN 0 ELSE 60 END) * INTERVAL '1 second' WHERE title LIKE 'Foco %'`);
  await L.reload(p);
  await p.getByRole("button", { name: "Archivadas", exact: true }).click();
  const archived = p.getByRole("dialog", { name: "Tareas archivadas" });
  const rows = archived.getByRole("button", { name: /^Restaurar «/ });
  await L.eqEventually("archivadas: dos filas", () => rows.count(), 2);
  await rows.first().focus();
  await p.keyboard.press("Enter");
  await L.eqEventually("archivadas: restaurada la primera", () => rows.count(), 1);
  await L.eqEventually("archivadas: el foco está en el «Restaurar» de la siguiente", () => p.evaluate(() => document.activeElement?.getAttribute("data-restore") ?? null), (await L.q(`SELECT id FROM "Task" WHERE title LIKE 'Foco %' AND "archivedAt" IS NOT NULL`))[0]?.id);
  await p.keyboard.press("Enter");
  await L.eqEventually("archivadas: restaurada la segunda", () => rows.count(), 0);
  await L.eqEventually("archivadas: sin filas, el foco va al buscador", () => p.evaluate(() => document.activeElement?.tagName), "INPUT");
  // Mantener Intro un instante de más (ronda 92) restaura solo la elegida, aunque el foco pase a la siguiente.
  await L.seedTasks(COL.backlog, ["Mantenida 1", "Mantenida 2", "Mantenida 3"]);
  await L.q(`UPDATE "Task" SET "archivedAt"=NOW() WHERE title LIKE 'Mantenida %'`);
  await L.reload(p);
  await p.getByRole("button", { name: "Archivadas", exact: true }).click();
  await L.eqEventually("archivadas: tres filas", () => rows.count(), 3);
  await rows.first().focus();
  await p.keyboard.down("Enter");
  await L.eqEventually("archivadas: con Intro mantenido, restaurada la primera", () => rows.count(), 2);
  for (let i = 0; i < 12; i++) { await L.sleep(40); await p.keyboard.down("Enter"); }
  await p.keyboard.up("Enter");
  await L.sleep(600);
  L.eq("archivadas: y las demás siguen archivadas", Number((await L.q(`SELECT count(*) AS n FROM "Task" WHERE title LIKE 'Mantenida %' AND "archivedAt" IS NOT NULL`))[0].n), 2);
  L.assertNoErrors("foco", [s]);
  await s.ctx.close();
  await L.cleanBoard();
}

// --- Panel de fijas: el foco resalta la fila entera ---------------------------------------------------------------------
if (only.includes("fijas")) {
  L.scenario("fijas: el anillo de foco rodea toda la fila del panel de fijas");
  await L.cleanBoard();
  const ids = await L.seedTasks(COL.next, ["Fija Uno", "Bug Hunt"]);
  await L.q(`UPDATE "Task" SET evergreen=true, "evergreenEvery"=3 WHERE id = ANY($1)`, [ids]);
  const s = await L.session({ viewport: U.WIDE });
  const p = s.page;
  await L.reload(p);
  const toggle = L.colLoc(p, COL.next).locator("button[aria-controls^=evergreen-]");
  if ((await toggle.getAttribute("aria-expanded")) !== "true") await toggle.click();
  const rows = p.locator("[data-evergreen-row]");
  await L.eqEventually("el panel enseña las dos fijas", () => rows.count(), 2);
  // Con el teclado: del interruptor de cadencia de la primera, Tab a la parte que abre la segunda.
  await rows.nth(0).getByTestId("evergreen-every").focus();
  await p.keyboard.press("Tab");
  const state = () => p.evaluate(() => {
    const row = [...document.querySelectorAll("[data-evergreen-row]")][1];
    const open = row.querySelector("[role=button]");
    const chip = row.querySelector('[data-testid="evergreen-every"]');
    const st = (el) => `${getComputedStyle(el).outlineStyle} ${getComputedStyle(el).outlineWidth}`;
    const a = document.activeElement;
    return { on: a === open ? "open" : a === chip ? "chip" : a?.tagName ?? null, row: st(row), open: st(open), chip: st(chip) };
  });
  let st = await state();
  L.eq("Tab lleva el foco a la parte que abre «Bug Hunt»", st.on, "open");
  L.eq("el anillo va en la fila entera (con los chips)", st.row, "solid 3px");
  L.check("y no solo alrededor del título", st.open.startsWith("none"), st.open);
  await p.screenshot({ path: `${process.env.SHOTS_DIR || os.tmpdir()}/r75-fija-foco.png`, clip: await rows.nth(1).boundingBox().then((b) => ({ x: b.x - 12, y: b.y - 12, width: b.width + 24, height: b.height + 24 })) });
  await p.keyboard.press("Tab");
  st = await state();
  L.eq("el Tab siguiente va al interruptor «Cada tres»", st.on, "chip");
  L.check("la fila ya no lleva anillo; lo lleva el interruptor", st.row.startsWith("none") && st.chip === "solid 2px", JSON.stringify(st));
  // Enter en la parte enfocada sigue abriendo la tarea.
  await p.keyboard.press("Shift+Tab");
  await p.keyboard.press("Enter");
  await L.checkEventually("Enter abre «Bug Hunt»", () => p.evaluate(() => !!document.querySelector("[role=dialog]")));
  await p.keyboard.press("Escape");
  await L.checkEventually("Esc lo cierra", () => p.evaluate(() => !document.querySelector("[role=dialog]")));
  L.assertNoErrors("fijas", [s]);
  await s.ctx.close();
  await L.cleanBoard();
}

await L.closeBrowser(); await L.closeDb();
const failed = L.results.filter((r) => !r.pass);
console.log(`\n${L.results.length - failed.length}/${L.results.length} OK`);
for (const f of failed) console.log("FAIL", f.name, f.detail);
process.exitCode = failed.length ? 1 : 0;
