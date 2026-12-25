// Tareas que se repiten: «Repetir» en «Nueva tarea» (se guarda al crear, junto a la fecha límite, compacto también a 390 px),
// sus apariciones futuras en el calendario (tenues, con el icono de repetir, abren la tarea original; nada antes de hoy ni de
// una tarea repetida sin fecha límite) y en el .ics (una serie con RRULE en la suscripción y en el de la columna Agenda).
// «Deshacer» del calendario quita su cambio de fecha y nunca otro posterior de la misma tarea, y en el móvil la cabecera sigue
// a la vista con previsiones de tareas repetidas.
// Ronda 94: Ctrl+Z deshace los cambios del calendario uno a uno.
// Ronda 93: soltar una barra de varios días fuera de la cuadrícula no la mueve (ratón y dedo).
// Mover algo que otra persona ha borrado lo quita de la vista sin perder el foco.
// Releases, Mis tareas y Calendario se ponen al día al volver a la pestaña.
// Ronda 95: si en un mes hay más tareas de las que se enseñan (1000), un aviso dice desde qué día faltan.
// Misma base y servidor que tablero-e2e.mjs:
//   cd e2e && BASE=http://localhost:3231 DATABASE_URL=$DBURL node calendario-repetir-e2e.mjs
import os from "node:os";
import * as L from "./qa/lib.mjs";
import * as U from "./qa/ui.mjs";
const { sleep } = L;
const SHOTS = process.env.SHOTS_DIR || os.tmpdir();
const only = (process.env.PART || "new,cal,ics,mobile,undo,suelta,borrada,volver,tope").split(",");

await L.prepareUsers();
await L.cleanBoard();
await L.q(`DELETE FROM "CalendarFeed"`);
const p = await L.project();
const TITLE = "Regar plantas r49";
const UNDATED = "Repaso diario r49";

const addDays = (iso, n) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const weekday = (iso) => new Date(`${iso}T00:00:00Z`).getUTCDay() || 7; // 1 = lunes … 7 = domingo
/** Hoy en la zona horaria de la instalación (la que pinta la página en <html data-tz>). */
const appToday = (page) => page.evaluate(() => new Intl.DateTimeFormat("en-CA", { timeZone: document.documentElement.dataset.tz || undefined }).format(new Date()));
/** Ninguna caja del diálogo se sale por los lados ni hay scroll horizontal. */
const dialogOverflow = (page) => page.evaluate(() => {
  const dlg = document.querySelector("[role=dialog]");
  const vw = document.documentElement.clientWidth;
  const bad = [];
  for (const el of dlg.querySelectorAll("input, select, button, label")) {
    if (!el.getClientRects().length) continue;
    const b = el.getBoundingClientRect();
    if (b.right > vw + 0.5 || b.left < -0.5) bad.push(el.getAttribute("aria-label") || el.id || el.textContent.trim().slice(0, 30));
  }
  if (document.documentElement.scrollWidth > vw + 1) bad.push("scroll horizontal de la página");
  return bad;
});

let today = null;
let due = null;
let taskId = null;

// --- «Nueva tarea»: el campo «Repetir» junto a la fecha límite, y crear lo guarda ------------------------------------
if (only.includes("new")) {
  L.scenario("new: «Repetir» en Nueva tarea");
  const s = await L.session();
  const { page } = s;
  today = await appToday(page);
  due = addDays(today, 10);
  await page.getByRole("button", { name: "Nueva tarea", exact: true }).first().click();
  const dlg = U.dialog(page);
  await dlg.waitFor();
  await dlg.getByRole("textbox", { name: "Título", exact: true }).fill(TITLE);
  const repeat = dlg.getByLabel("Repetir", { exact: true });
  L.eq("NEW: «Repetir» empieza en «No se repite»", await repeat.inputValue(), "NONE");
  L.eq("NEW: sin día mientras no se repite", await dlg.getByLabel("Día de la semana").count(), 0);
  const dueInput = dlg.getByLabel("Fecha límite", { exact: true });
  // Justo debajo de la fecha límite y de la persona asignada (la fila siguiente de la misma cuadrícula).
  const [dueBox, repBox] = [await dueInput.boundingBox(), await repeat.boundingBox()];
  L.check("NEW: «Repetir» va en la fila de debajo de la fecha límite", repBox.y > dueBox.y && repBox.y - (dueBox.y + dueBox.height) < 60, JSON.stringify({ dueBox, repBox }));
  await repeat.selectOption("WEEKLY");
  const daySel = dlg.getByLabel("Día de la semana");
  L.check("NEW: semanal muestra el día de la semana", await daySel.isVisible());
  const dayBox = await daySel.boundingBox();
  L.check("NEW: el día va al lado de la regla (misma fila)", Math.abs(dayBox.y - repBox.y) < 4 && dayBox.x > repBox.x, JSON.stringify({ dayBox, repBox }));
  // Sin fecha, el día por defecto es el de hoy; al poner la fecha límite sigue a la fecha (no se eligió a mano).
  L.eq("NEW: sin fecha límite, el día es el de hoy", Number(await daySel.inputValue()), weekday(today));
  await dueInput.fill(due);
  L.eq("NEW: con fecha límite, el día pasa a ser el de la fecha", Number(await daySel.inputValue()), weekday(due));
  await page.screenshot({ path: `${SHOTS}/r49-nueva-tarea-1500.png` });
  await page.getByRole("button", { name: "Crear tarea" }).click();
  await L.eqEventually("NEW: la tarea se crea con la repetición semanal", async () => {
    const t = await L.dbTask(TITLE);
    return t ? [t.recurrence, t.recurrenceDay, t.dueDate?.toISOString().slice(0, 10)] : null;
  }, ["WEEKLY", weekday(due), due]);
  taskId = (await L.dbTask(TITLE)).id;
  await L.eqEventually("NEW: la tarjeta lleva el icono de repetir", () => L.cardLoc(page, TITLE).locator("[aria-label^='Cada semana']").count(), 1);

  // Otra, diaria y sin fecha límite (no tendrá previsión en el calendario).
  await page.getByRole("button", { name: "Nueva tarea", exact: true }).first().click();
  await dlg.waitFor();
  await dlg.getByRole("textbox", { name: "Título", exact: true }).fill(UNDATED);
  await dlg.getByLabel("Repetir", { exact: true }).selectOption("DAILY");
  L.eq("NEW: diaria sin selector de día", await dlg.locator("select").filter({ has: page.locator("option[value='7']") }).count(), 0);
  await page.getByRole("button", { name: "Crear tarea" }).click();
  await L.eqEventually("NEW: la diaria sin fecha se guarda", async () => {
    const t = await L.dbTask(UNDATED);
    return t ? [t.recurrence, t.recurrenceDay, t.dueDate] : null;
  }, ["DAILY", null, null]);

  // El detalle usa el mismo selector y muestra lo guardado.
  await U.openTask(page, TITLE);
  L.eq("NEW: el detalle muestra «Cada semana»", await U.dialog(page).getByLabel("Repetir", { exact: true }).inputValue(), "WEEKLY");
  L.eq("NEW: y el día de la fecha límite", Number(await U.dialog(page).getByLabel("Día de la semana").inputValue()), weekday(due));
  await U.closeDialog(page);
  L.assertNoErrors("NEW", [s]);
  await s.ctx.close();
}

// Si se lanza una parte suelta, la tarea se prepara por SQL.
if (!taskId) {
  const s = await L.session();
  today = await appToday(s.page);
  await s.ctx.close();
  due = addDays(today, 10);
  const [id] = await L.seedTasks(L.COL.backlog, [TITLE]);
  await L.q(`UPDATE "Task" SET recurrence='WEEKLY', "recurrenceDay"=$2, "dueDate"=$3 WHERE id=$1`, [id, weekday(due), due]);
  const [id2] = await L.seedTasks(L.COL.backlog, [UNDATED]);
  await L.q(`UPDATE "Task" SET recurrence='DAILY' WHERE id=$1`, [id2]);
  taskId = id;
}
const expected = [7, 14, 21, 28, 35, 42].map((n) => addDays(due, n));

// --- Calendario: apariciones futuras tenues, con icono, que abren la tarea original ------------------------------------
if (only.includes("cal")) {
  L.scenario("cal: apariciones previstas en el calendario");
  const s = await L.session();
  const { page } = s;
  const month = expected[1].slice(0, 7);
  await page.goto(`${L.BASE}/calendar?month=${month}`);
  await page.locator("[data-week]").first().waitFor({ timeout: 20000 });
  const shown = await page.locator("[data-repeat]").evaluateAll((els) => els.filter((e) => e.getClientRects().length).map((e) => e.dataset.repeatDay));
  const grid = await page.locator("[data-day]").evaluateAll((els) => els.map((e) => e.dataset.day));
  const want = expected.filter((d) => grid.includes(d));
  L.check("CAL: hay apariciones previstas en el mes", want.length >= 2, want.join(","));
  L.eq("CAL: una por semana, el día de la regla, en las celdas visibles", [...shown].sort(), want);
  L.check("CAL: ninguna el día de la tarea ni antes", shown.every((d) => d > due && d > today), shown.join(","));
  L.eq("CAL: todas son de la tarea original", [...new Set(await page.locator("[data-repeat]").evaluateAll((els) => els.map((e) => e.dataset.repeat)))], [taskId]);
  const chip = page.locator(`[data-repeat-day="${want[0]}"]`).first();
  const look = await chip.evaluate((el) => ({ opacity: Number(getComputedStyle(el).opacity), border: getComputedStyle(el).borderTopStyle, icon: !!el.querySelector("svg"), draggable: el.getAttribute("draggable") }));
  L.check("CAL: más tenue que una tarea", look.opacity < 1, String(look.opacity));
  L.eq("CAL: borde discontinuo, icono de repetir y no se arrastra", [look.border, look.icon, look.draggable], ["dashed", true, "false"]);
  L.check("CAL: el título dice que es una repetición prevista", ((await chip.getAttribute("title")) ?? "").includes("Repetición prevista"));
  L.check("CAL: leyenda de las repeticiones", await page.getByText("Repeticiones previstas: se crean al terminar la anterior.", { exact: false }).first().isVisible());
  L.eq("CAL: la tarea sin fecha límite no se pinta", await page.locator("a", { hasText: UNDATED }).count(), 0);
  await page.screenshot({ path: `${SHOTS}/r49-calendario-1500.png` });
  await chip.click();
  await page.waitForURL((u) => u.pathname === `/p/${p.id}` && u.searchParams.get("task") === taskId, { timeout: 20000 });
  await U.dialog(page).waitFor({ timeout: 20000 });
  L.check("CAL: al pulsarla se abre la tarea original", (await U.dialog(page).getByLabel("Repetir", { exact: true }).inputValue()) === "WEEKLY");
  await U.closeDialog(page);

  // El mes actual: nada antes de mañana (la tarea en sí, en su fecha límite, como siempre).
  await page.goto(`${L.BASE}/calendar?month=${today.slice(0, 7)}`);
  await page.locator("[data-week]").first().waitFor({ timeout: 20000 });
  const now = await page.locator("[data-repeat]").evaluateAll((els) => els.map((e) => e.dataset.repeatDay));
  L.check("CAL: en el mes actual, ninguna hoy ni antes", now.every((d) => d > today), now.join(","));
  // Un mes lejano (dos años): sigue habiendo una por semana, sin recorrer los meses de en medio.
  const farMonth = addDays(today, 730).slice(0, 7);
  await page.goto(`${L.BASE}/calendar?month=${farMonth}`);
  await page.locator("[data-week]").first().waitFor({ timeout: 20000 });
  const far = await page.locator("[data-repeat]").evaluateAll((els) => els.filter((e) => e.getClientRects().length).map((e) => e.dataset.repeatDay));
  L.check("CAL: dos años después, 5 o 6 por cuadrícula, todas en el día de la semana", far.length >= 5 && far.length <= 6 && far.every((d) => weekday(d) === weekday(due)), far.join(","));
  L.assertNoErrors("CAL", [s]);
  await s.ctx.close();
}

// --- .ics: serie con RRULE en la suscripción y en el de la columna Agenda ------------------------------------------------
if (only.includes("ics")) {
  L.scenario("ics: serie RRULE");
  const s = await L.session();
  const { page } = s;
  await page.goto(`${L.BASE}/calendar`);
  await page.locator("[data-week]").first().waitFor({ timeout: 20000 });
  await page.getByRole("button", { name: /Suscribirse/ }).first().click();
  await page.getByRole("button", { name: "Generar enlace de suscripción" }).click();
  const link = page.locator("input[readonly]").first();
  await link.waitFor({ timeout: 10000 });
  const path = new URL(await link.inputValue()).pathname;
  const res = await fetch(`${L.BASE}${path}`);
  const ics = (await res.text()).replace(/\r\n /g, "");
  L.eq("ICS: la suscripción responde", res.status, 200);
  const vevent = (uid) => ics.split("BEGIN:VEVENT").find((b) => b.includes(`UID:${uid}\r\n`)) ?? "";
  const serie = vevent(`${taskId}-repeat@pizarro`);
  const BYDAY = ["MO", "TU", "WE", "TH", "FR", "SA", "SU"][weekday(due) - 1];
  L.check("ICS: un VEVENT de serie con RRULE semanal", serie.includes(`RRULE:FREQ=WEEKLY;BYDAY=${BYDAY}\r\n`), serie.slice(0, 400));
  L.check("ICS: empieza en la primera aparición prevista (día completo)", serie.includes(`DTSTART;VALUE=DATE:${expected[0].replace(/-/g, "")}\r\n`));
  L.check("ICS: enlaza a la tarea original", serie.includes(`/p/${p.id}?task=${taskId}`));
  L.check("ICS: la tarea en sí sigue con su evento, sin RRULE", vevent(`${taskId}@pizarro`).includes(`DTSTART;VALUE=DATE:${due.replace(/-/g, "")}`) && !vevent(`${taskId}@pizarro`).includes("RRULE"));
  L.eq("ICS: una sola serie (ni copias por semana ni la de la tarea sin fecha)", ics.split("\r\n").filter((l) => l.startsWith("RRULE:")).length, 1);
  L.eq("ICS: ningún evento suelto de la serie", (ics.match(new RegExp(`UID:${taskId}-repeat-`, "g")) ?? []).length, 0);

  // (El .ics de la columna «Agenda» ya no existe: el rol se retiró y las fechas llegan por la suscripción de arriba.)
  L.assertNoErrors("ICS", [s]);
  await s.ctx.close();
}

// --- Móvil (390 px): «Nueva tarea» sin desbordes y el calendario en lista ----------------------------------------------
if (only.includes("mobile")) {
  L.scenario("mobile: 390 px");
  const s = await L.session({ viewport: { width: 390, height: 844 }, mobile: true });
  const { page } = s;
  await page.getByRole("button", { name: "Nueva tarea o captura" }).tap();
  const dlg = U.dialog(page);
  await dlg.waitFor();
  await sleep(400);
  const repeat = dlg.getByLabel("Repetir", { exact: true });
  await repeat.scrollIntoViewIfNeeded();
  await repeat.selectOption("MONTHLY");
  const daySel = dlg.getByLabel("Día del mes");
  L.check("MOBILE: mensual muestra el día del mes", await daySel.isVisible());
  const [a, b] = [await repeat.boundingBox(), await daySel.boundingBox()];
  L.check("MOBILE: regla y día en la misma fila", Math.abs(a.y - b.y) < 4, JSON.stringify({ a, b }));
  L.eq("MOBILE: nada del diálogo se sale de la pantalla", await dialogOverflow(page), []);
  await sleep(200);
  await page.screenshot({ path: `${SHOTS}/r49-nueva-tarea-390.png` });
  await dlg.getByRole("button", { name: "Cancelar" }).tap();
  await dlg.waitFor({ state: "detached" });

  await page.goto(`${L.BASE}/calendar?month=${expected[1].slice(0, 7)}`);
  await page.locator("h1").first().waitFor({ timeout: 20000 });
  const items = await page.locator("[data-repeat]").evaluateAll((els) => els.filter((e) => e.getClientRects().length).map((e) => ({ day: e.dataset.repeatDay, right: e.getBoundingClientRect().right })));
  L.check("MOBILE: la lista del mes muestra las apariciones previstas", items.length >= 2 && items.every((x) => expected.includes(x.day)), JSON.stringify(items));
  L.check("MOBILE: sin salirse de la pantalla", items.every((x) => x.right <= 390.5) && (await page.evaluate(() => document.documentElement.scrollWidth <= 391)));
  await page.locator(`[data-repeat-day="${items[0].day}"]`).filter({ visible: true }).first().scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${SHOTS}/r49-calendario-390.png` });
  await page.locator(`[data-repeat-day="${items[0].day}"]`).filter({ visible: true }).first().click();
  await page.waitForURL((u) => u.searchParams.get("task") === taskId, { timeout: 20000 });
  L.check("MOBILE: al tocarla se abre la tarea original", await U.dialog(page).waitFor({ timeout: 20000 }).then(() => true, () => false));
  L.assertNoErrors("MOBILE", [s]);
  await s.ctx.close();
}

// --- «Deshacer» del calendario y cabecera del móvil (ronda 89) -------------------------------------------------------------
if (only.includes("undo")) {
  L.scenario("undo: «Deshacer» del calendario con otro cambio por medio, y la cabecera en el móvil");
  await L.cleanBoard();
  await L.seedTasks(L.COL.backlog, ["Mover r89", "Diaria r89"]);
  await L.q(`UPDATE "Task" SET "dueDate"='2027-01-12' WHERE title='Mover r89'`);
  await L.q(`UPDATE "Task" SET "dueDate"=(now() - interval '3 days')::date, recurrence='DAILY' WHERE title='Diaria r89'`);
  const [{ id }] = await L.q(`SELECT id FROM "Task" WHERE title='Mover r89'`);
  const state = async () => (await L.q(`SELECT title, "dueDate"::date::text AS due FROM "Task" WHERE id=$1`, [id])).map((r) => [r.title, r.due])[0];
  const s = await L.session();
  await s.page.goto(`${L.BASE}/calendar?month=2027-01`);
  const chip = s.page.locator(`[data-chip="${id}"]`).first();
  await chip.waitFor();
  await sleep(500);
  await chip.focus();
  await s.page.keyboard.press("Alt+ArrowRight");
  await L.eqEventually("UNDO: la fecha cambia", state, ["Mover r89", "2027-01-13"]);
  // En otra pestaña, el título de la misma tarea.
  const tab = await s.ctx.newPage();
  await tab.goto(`${L.BASE}/p/${p.id}?task=${id}`);
  const title = U.dialog(tab).getByLabel("Título").first();
  await title.waitFor();
  await sleep(500);
  await title.fill("Título corregido r89");
  await tab.keyboard.press("Tab");
  await L.eqEventually("UNDO: y el título, en otra pestaña", state, ["Título corregido r89", "2027-01-13"]);
  await s.page.bringToFront();
  await s.page.getByRole("button", { name: "Deshacer", exact: true }).click();
  L.check("UNDO: con otro cambio por medio, lo dice", await s.page.getByText("Has hecho otro cambio después").first().waitFor({ timeout: 8000 }).then(() => true, () => false));
  L.eq("UNDO: y no deshace el título", await state(), ["Título corregido r89", "2027-01-13"]);
  await tab.close();
  await chip.focus();
  await s.page.keyboard.press("Alt+ArrowRight");
  await L.eqEventually("UNDO: otro cambio de fecha", state, ["Título corregido r89", "2027-01-14"]);
  await s.page.getByRole("button", { name: "Deshacer", exact: true }).click();
  await L.eqEventually("UNDO: siendo el último, «Deshacer» lo quita", state, ["Título corregido r89", "2027-01-13"]);

  // Ronda 94: Ctrl+Z quita los cambios del calendario uno a uno, del último al primero.
  await s.page.reload();
  await chip.waitFor(); await sleep(500);
  for (const day of ["14", "15", "16"]) {
    await chip.focus();
    await s.page.keyboard.press("Alt+ArrowRight");
    await L.eqEventually(`UNDO: tres cambios seguidos, al ${day}`, async () => (await state())[1], `2027-01-${day}`);
    await sleep(400);
  }
  for (const day of ["15", "14", "13"]) {
    await s.page.keyboard.press("Control+z");
    await L.eqEventually(`UNDO: Ctrl+Z vuelve al ${day}`, async () => (await state())[1], `2027-01-${day}`);
    await sleep(600);
  }
  await s.page.keyboard.press("Control+z");
  L.check("UNDO: sin más cambios, lo dice", await s.page.getByText("No hay nada que deshacer.").first().waitFor({ timeout: 8000 }).then(() => true, () => false));
  L.eq("UNDO: y no toca nada de antes", (await state())[1], "2027-01-13");
  // Con las teclas pulsadas, una sola cosa: antes lo deshacía todo de golpe.
  for (const day of ["14", "15"]) {
    await chip.focus();
    await s.page.keyboard.press("Alt+ArrowRight");
    await L.eqEventually(`UNDO: otros dos cambios, al ${day}`, async () => (await state())[1], `2027-01-${day}`);
    await sleep(400);
  }
  await s.page.keyboard.down("Control");
  for (let i = 0; i < 12; i++) { await s.page.keyboard.down("z"); await sleep(100); }
  await s.page.keyboard.up("z"); await s.page.keyboard.up("Control");
  await sleep(600);
  L.eq("UNDO: mantener Ctrl+Z pulsado deshace solo uno", (await state())[1], "2027-01-14");
  await s.page.keyboard.press("Control+z");
  await L.eqEventually("UNDO: y otra pulsación, el otro", async () => (await state())[1], "2027-01-13");
  await sleep(400);
  // Otra persona la movió y esta pantalla sigue enseñando la fecha de antes: se guarda, se dice y «Deshacer» vuelve a la suya.
  await L.q(`UPDATE "Task" SET "dueDate"='2027-01-26' WHERE id=$1`, [id]);
  await chip.focus();
  await s.page.keyboard.press("Alt+ArrowRight");
  await L.eqEventually("UNDO: con la pantalla atrasada, se mueve desde lo que se ve", async () => (await state())[1], "2027-01-14");
  L.check("UNDO: y avisa de que la habían cambiado", await s.page.getByText(/desde que abriste el calendario se había cambiado al 26 ene/).first().waitFor({ timeout: 8000 }).then(() => true, () => false));
  await sleep(400);
  await s.page.keyboard.press("Control+z");
  await L.eqEventually("UNDO: Ctrl+Z la devuelve a donde la puso la otra persona", async () => (await state())[1], "2027-01-26");
  await L.eqEventually("UNDO: y así se ve en el calendario", () => chip.evaluate((el) => el.closest("[data-day]")?.getAttribute("data-day") ?? null), "2027-01-26");
  await L.q(`UPDATE "Task" SET "dueDate"='2027-01-13' WHERE id=$1`, [id]);
  // Lo que ya no se puede deshacer (la tarea la han borrado) no tapa al anterior, que es de otra tarea.
  const [other] = await L.seedTasks(L.COL.backlog, ["Segunda r94"]);
  await L.q(`UPDATE "Task" SET "dueDate"='2027-01-20' WHERE id=$1`, [other]);
  await s.page.reload();
  const second = s.page.locator(`[data-chip="${other}"]`).first();
  await second.waitFor(); await sleep(500);
  await chip.focus(); await s.page.keyboard.press("Alt+ArrowRight");
  await L.eqEventually("UNDO: se mueve la primera", async () => (await state())[1], "2027-01-14");
  await sleep(400);
  await second.focus(); await s.page.keyboard.press("Alt+ArrowRight");
  await L.eqEventually("UNDO: y la segunda", async () => (await L.q(`SELECT "dueDate"::date::text AS due FROM "Task" WHERE id=$1`, [other]))[0].due, "2027-01-21");
  await sleep(400);
  await L.q(`DELETE FROM "Task" WHERE id=$1`, [other]);
  await s.page.keyboard.press("Control+z");
  L.check("UNDO: de la borrada dice que no se ha podido", await s.page.getByText("No se ha podido deshacer").first().waitFor({ timeout: 8000 }).then(() => true, () => false));
  await sleep(600);
  await s.page.keyboard.press("Control+z");
  await L.eqEventually("UNDO: y el siguiente Ctrl+Z sigue con la anterior", async () => (await state())[1], "2027-01-13");
  L.assertNoErrors("UNDO", [s]);
  await s.ctx.close();

  const m = await L.session({ viewport: { width: 390, height: 844 }, mobile: true });
  await m.page.goto(`${L.BASE}/calendar`);
  await m.page.locator("[data-repeat-day]").first().waitFor({ state: "attached" });
  await sleep(1200);
  const head = () => m.page.evaluate(() => { const r = document.querySelector("header").getBoundingClientRect(); return Math.round(r.top); });
  L.eq("UNDO: en el móvil la cabecera sigue arriba con previsiones", await head(), 0);
  await m.page.getByLabel("Mes siguiente").click();
  await m.page.waitForURL(/month=/);
  await sleep(500);
  L.eq("UNDO: también al cambiar de mes", await head(), 0);
  L.assertNoErrors("UNDO móvil", [m]);
  await m.ctx.close();
}

// --- Barras de varios días: soltar fuera de la cuadrícula cancela (ronda 93) --------------------------------------------
if (only.includes("suelta")) {
  L.scenario("suelta: arrastrar una barra de varios días y soltarla fuera de la cuadrícula la deja donde estaba");
  await L.cleanBoard();
  await L.q(`UPDATE "Project" SET "taskFields"='{startDate}' WHERE id=$1`, [p.id]);
  const [range] = await L.seedTasks(L.COL.backlog, ["Franja r93"]);
  await L.q(`UPDATE "Task" SET "startDate"='2027-01-12', "dueDate"='2027-01-14' WHERE id=$1`, [range]);
  await L.q(`INSERT INTO "Deliverable"(id,"projectId",name,"dueDate",position) VALUES ('qa_del_r93',$1,'Entrega r93','2027-01-22',1)`, [p.id]);
  const dates = async () => (await L.q(`SELECT (SELECT "startDate"::date::text || ' ' || "dueDate"::date::text FROM "Task" WHERE id=$1) AS t, (SELECT "dueDate"::date::text FROM "Deliverable" WHERE id='qa_del_r93') AS d`, [range])).map((r) => [r.t, r.d])[0];
  const before = ["2027-01-12 2027-01-14", "2027-01-22"];
  const center = async (loc) => { const b = await loc.boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };
  const place = (page, id) => page.locator(`[data-band="${id}"]`).evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.width)]; }).sort((a, b) => a[1] - b[1]));
  const open = async (page) => {
    await L.goto(page, `${L.BASE}/calendar?month=2027-01`);
    await page.locator(`[data-band="${range}"]`).first().waitFor({ timeout: 20000 });
    await sleep(500);
  };

  const s = await L.session();
  await open(s.page);
  const mouse = s.page.mouse;
  for (const [name, id] of [["una tarea de varios días", range], ["un entregable", "qa_del_r93"]]) {
    const was = await place(s.page, id);
    const from = await center(s.page.locator(`[data-band="${id}"]`).first());
    const other = await center(s.page.locator(`[data-day="2027-01-06"]`).first());
    const out = await center(s.page.locator("h1").first());
    await mouse.move(from.x, from.y);
    await mouse.down();
    await mouse.move(other.x, other.y, { steps: 8 });
    await sleep(200);
    L.check(`SUELTA: ${name}: dentro de la cuadrícula se ve dónde caería`, JSON.stringify(await place(s.page, id)) !== JSON.stringify(was));
    await mouse.move(out.x, out.y, { steps: 8 });
    await sleep(200);
    L.eq(`SUELTA: ${name}: fuera vuelve a verse en su sitio`, await place(s.page, id), was);
    await mouse.up();
    await sleep(900);
    L.eq(`SUELTA: ${name}: soltarla fuera no guarda nada`, await dates(), before);
  }
  L.eq("SUELTA: ni sale ningún aviso ni se abre la tarea", [await s.page.getByRole("button", { name: "Deshacer", exact: true }).count(), new URL(s.page.url()).pathname], [0, "/calendar"]);
  // Salir y volver a entrar sin soltar: sigue siendo un arrastre, y dentro sí se guarda.
  const from = await center(s.page.locator(`[data-band="${range}"]`).first());
  const target = await center(s.page.locator(`[data-day="2027-01-06"]`).first());
  const out = await center(s.page.locator("h1").first());
  await mouse.move(from.x, from.y);
  await mouse.down();
  await mouse.move(out.x, out.y, { steps: 8 });
  await mouse.move(target.x, target.y, { steps: 8 });
  await mouse.up();
  await L.eqEventually("SUELTA: salir, volver a entrar y soltar en un día sí la mueve (con su duración)", async () => (await dates())[0], "2027-01-05 2027-01-07");
  await L.q(`UPDATE "Task" SET "startDate"='2027-01-12', "dueDate"='2027-01-14' WHERE id=$1`, [range]);
  L.assertNoErrors("SUELTA", [s]);
  await s.ctx.close();

  // Con el dedo (tableta): pulsación larga, arrastrar y levantar fuera.
  const m = await L.session({ viewport: { width: 1100, height: 900 }, mobile: true });
  await open(m.page);
  const cdp = await m.page.context().newCDPSession(m.page);
  const touch = (type, pt) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: pt ? [pt] : [] });
  const glide = async (a, b) => { for (let i = 1; i <= 8; i++) { await touch("touchMove", { x: a.x + ((b.x - a.x) * i) / 8, y: a.y + ((b.y - a.y) * i) / 8 }); await sleep(25); } };
  const was = await place(m.page, range);
  const a = await center(m.page.locator(`[data-band="${range}"]`).first());
  const b = await center(m.page.locator(`[data-day="2027-01-06"]`).first());
  const c = await center(m.page.locator("h1").first());
  await touch("touchStart", a);
  await sleep(700);
  await glide(a, b);
  await sleep(200);
  L.check("SUELTA: con el dedo, dentro de la cuadrícula se ve dónde caería", JSON.stringify(await place(m.page, range)) !== JSON.stringify(was));
  await glide(b, c);
  await sleep(200);
  await touch("touchEnd");
  await sleep(900);
  L.eq("SUELTA: con el dedo, levantarlo fuera la deja donde estaba", [await place(m.page, range), await dates()], [was, before]);
  L.assertNoErrors("SUELTA con el dedo", [m]);
  await m.ctx.close();
  await L.q(`DELETE FROM "Deliverable" WHERE id='qa_del_r93'`);
  await L.q(`UPDATE "Project" SET "taskFields"='{}' WHERE id=$1`, [p.id]);
}

// --- Mover algo que otra persona ha borrado: desaparece y el foco no se pierde (ronda 93) -----------------------------------
if (only.includes("borrada")) {
  L.scenario("borrada: mover en el calendario una tarea o un entregable que otra persona ha borrado");
  await L.cleanBoard();
  await L.q(`UPDATE "Project" SET "taskFields"='{startDate}' WHERE id=$1`, [p.id]);
  const [one, two, range, last] = await L.seedTasks(L.COL.backlog, ["Uno r93", "Dos r93", "Franja borrada r93", "Queda r93"]);
  await L.q(`UPDATE "Task" SET "dueDate"='2027-03-10' WHERE id = ANY($1)`, [[one, two]]);
  await L.q(`UPDATE "Task" SET "startDate"='2027-03-16', "dueDate"='2027-03-18' WHERE id=$1`, [range]);
  await L.q(`UPDATE "Task" SET "dueDate"='2027-03-24' WHERE id=$1`, [last]);
  await L.q(`INSERT INTO "Deliverable"(id,"projectId",name,"dueDate",position) VALUES ('qa_del_r93',$1,'Entrega r93','2027-03-05',1)`, [p.id]);
  const s = await L.session();
  const { page } = s;
  await L.goto(page, `${L.BASE}/calendar?month=2027-03`);
  const at = (id) => page.locator(`[data-chip="${id}"]:visible, [data-band="${id}"]:visible`);
  await at(one).first().waitFor({ timeout: 20000 });
  await sleep(500);
  const focused = () => page.evaluate(() => { const e = document.activeElement; return e?.dataset.chip ?? e?.dataset.band ?? (e === document.body ? "BODY" : e?.textContent.trim()); });
  const gone = page.getByText("No encontrado o sin acceso.");

  // Si no se guarda por otra cosa (aquí, la red), vuelve a su día y el foco sigue en ella.
  await page.route("**/calendar**", (r) => (r.request().method() === "POST" ? r.abort() : r.continue()));
  await at(one).first().focus();
  await page.keyboard.press("Alt+ArrowRight");
  await L.checkEventually("BORRADA: sin red vuelve a su día", async () => (await page.locator(`[data-day="2027-03-10"] [data-chip="${one}"]`).count()) === 1 && (await page.getByText(/Sin conexión/).count()) > 0);
  await sleep(300);
  L.eq("BORRADA: y conserva el foco", await focused(), one);
  await page.unroute("**/calendar**");
  await L.checkEventually("BORRADA: vuelve la conexión", async () => (await page.getByText(/^Sin conexión/).count()) === 0, { timeout: 40000 });

  await L.q(`DELETE FROM "Task" WHERE id=$1`, [one]);
  await at(one).first().focus();
  await page.keyboard.press("Alt+ArrowRight");
  L.check("BORRADA: lo dice", await gone.first().waitFor({ timeout: 8000 }).then(() => true, () => false));
  await L.eqEventually("BORRADA: la tarea deja de verse", () => at(one).count(), 0);
  await L.eqEventually("BORRADA: y el foco pasa a la de al lado", focused, two);
  await page.screenshot({ path: `${SHOTS}/r93-calendario-borrada.png` });

  await at(range).first().focus();
  await L.q(`DELETE FROM "Task" WHERE id=$1`, [range]);
  await page.keyboard.press("Alt+ArrowRight");
  await L.eqEventually("BORRADA: una franja de varios días también", () => at(range).count(), 0);
  await L.eqEventually("BORRADA: con el foco en lo siguiente", focused, last);

  await L.q(`DELETE FROM "Task" WHERE id=$1`, [last]);
  await page.keyboard.press("Alt+ArrowRight");
  await L.eqEventually("BORRADA: la última del mes, también", () => at(last).count(), 0);
  await L.eqEventually("BORRADA: y el foco va a la anterior", focused, two);

  await at("qa_del_r93").first().focus();
  await L.q(`DELETE FROM "Deliverable" WHERE id='qa_del_r93'`);
  await page.keyboard.press("Alt+ArrowRight");
  await L.eqEventually("BORRADA: un entregable, también", () => at("qa_del_r93").count(), 0);
  await L.eqEventually("BORRADA: y el foco pasa a lo que queda", focused, two);
  await L.q(`DELETE FROM "Task" WHERE id=$1`, [two]);
  await page.keyboard.press("Alt+ArrowRight");
  await L.eqEventually("BORRADA: y lo último que quedaba", () => at(two).count(), 0);
  await L.eqEventually("BORRADA: sin nada más en el mes, el foco va a «Hoy»", focused, "Hoy");

  // Con el ratón.
  const [drag] = await L.seedTasks(L.COL.backlog, ["Arrastrada r93"]);
  await L.q(`UPDATE "Task" SET "dueDate"='2027-03-10' WHERE id=$1`, [drag]);
  await L.goto(page, `${L.BASE}/calendar?month=2027-03`);
  await at(drag).first().waitFor({ timeout: 20000 });
  await sleep(500);
  await L.q(`DELETE FROM "Task" WHERE id=$1`, [drag]);
  await at(drag).first().dragTo(page.locator('[data-day="2027-03-17"]').first());
  L.check("BORRADA: arrastrándola con el ratón, lo dice", await gone.first().waitFor({ timeout: 8000 }).then(() => true, () => false));
  await L.eqEventually("BORRADA: y deja de verse", () => at(drag).count(), 0);
  L.assertNoErrors("BORRADA", [{ errors: s.errors.filter((e) => !/ERR_FAILED|Failed to fetch|Failed to load resource/i.test(e)) }]);
  await s.ctx.close();
  await L.q(`UPDATE "Project" SET "taskFields"='{}' WHERE id=$1`, [p.id]);
}

// --- Releases, Mis tareas y Calendario, al volver a la pestaña (ronda 93) -------------------------------------------------
if (only.includes("volver")) {
  L.scenario("volver: al volver a la pestaña se ponen al día, como mucho una vez por minuto y sin perder nada");
  await L.cleanBoard();
  const ids = await L.seedTasks(L.COL.backlog, Array.from({ length: 40 }, (_, i) => `Mía ${i + 1} r93`));
  const [me] = await L.q(`SELECT id FROM "User" WHERE email=$1`, [L.ADMIN]);
  await L.q(`UPDATE "Task" SET "assigneeId"=$2, "dueDate"='2027-01-13' WHERE id = ANY($1)`, [ids, me.id]);
  await L.q(`INSERT INTO "Release"(id,"projectId",number,title,content) VALUES ('qa_rel_r93',$1,993,'Release r93','Texto de la release')`, [p.id]);
  const s = await L.session();
  const { page } = s;
  const asked = [];
  page.on("request", (r) => { if (r.headers().rsc && !r.headers()["next-router-prefetch"]) asked.push(new URL(r.url()).pathname); });
  // El reloj de la página, adelantado: es lo que mira para saber cuánto hace que tiene los datos.
  const ahead = (ms) => page.evaluate((n) => { const now = Date.now; Date.now = () => now() + n; }, ms);
  // Al volver llegan los dos avisos del navegador seguidos.
  const comeBack = () => page.evaluate(() => { window.dispatchEvent(new Event("focus")); document.dispatchEvent(new Event("visibilitychange")); });
  const scroller = () => page.evaluate(() => { const m = document.querySelector("main"); return Math.round(m.scrollTop); });
  const pages = [
    ["Mis tareas", "/my-tasks", () => L.q(`UPDATE "Task" SET title='Cambiada r93' WHERE id=$1`, [ids[39]]), () => page.getByText("Cambiada r93").count()],
    ["Calendario", "/calendar?month=2027-01", () => L.q(`UPDATE "Task" SET "dueDate"='2027-01-20' WHERE id=$1`, [ids[39]]), () => page.locator('[data-day="2027-01-20"] [data-chip]').count()],
    ["Releases", `/p/${p.id}/releases`, () => L.q(`UPDATE "Release" SET title='Otro título r93' WHERE id='qa_rel_r93'`), () => page.getByText("Otro título r93").count()],
  ];
  for (const [name, url, change, seen] of pages) {
    await L.goto(page, `${L.BASE}${url}`);
    await page.locator("h1").first().waitFor({ timeout: 20000 });
    await sleep(1200);
    await page.evaluate(() => document.querySelector("main").scrollTo(0, 200));
    const top = await scroller();
    await change();
    asked.length = 0;
    await comeBack();
    await sleep(1200);
    L.eq(`VOLVER: ${name}: recién cargada, no pide nada`, [asked.length, await seen()], [0, 0]);
    await ahead(61_000);
    // Con un diálogo abierto no se toca lo que hay detrás (lo pone la prueba: mira solo si hay alguno).
    await page.evaluate(() => { const d = document.createElement("div"); d.setAttribute("role", "dialog"); d.id = "qa-dialogo"; document.body.append(d); });
    await comeBack();
    await sleep(800);
    L.eq(`VOLVER: ${name}: con un diálogo abierto, tampoco`, asked.length, 0);
    await page.evaluate(() => document.getElementById("qa-dialogo").remove());
    await comeBack();
    await L.checkEventually(`VOLVER: ${name}: pasado un minuto, se pone al día`, async () => { const n = await seen(); return [n > 0, n]; });
    await sleep(600);
    L.eq(`VOLVER: ${name}: con una sola petición y sin moverse de donde estaba`, [asked.length, await scroller()], [1, top]);
    asked.length = 0;
    await comeBack();
    await sleep(800);
    L.eq(`VOLVER: ${name}: y no otra hasta dentro de un minuto`, asked.length, 0);
  }
  // Lo que se estaba escribiendo en el buscador de Releases sigue ahí.
  const search = page.locator("main input").first();
  await search.fill("título");
  await page.waitForURL(/q=/, { timeout: 8000 });
  await sleep(800);
  await search.pressSequentially(" r9", { delay: 20 });
  await ahead(61_000);
  await comeBack();
  await sleep(1500);
  L.eq("VOLVER: Releases: lo escrito en el buscador y el foco se quedan", [await search.inputValue(), await search.evaluate((e) => e === document.activeElement)], ["título r9", true]);
  L.assertNoErrors("VOLVER", [s]);
  await s.ctx.close();
  await L.q(`DELETE FROM "Release" WHERE id='qa_rel_r93'`);
}

// --- Más tareas en un mes de las que se enseñan (ronda 95) ---------------------------------------------------------------
if (only.includes("tope")) {
  L.scenario("tope: con más de 1000 tareas en el mes, se dice desde qué día faltan");
  await L.cleanBoard();
  const ids = await L.seedTasks(L.COL.backlog, Array.from({ length: 1001 }, (_, i) => `Muchas ${i + 1} r95`));
  await L.q(`UPDATE "Task" SET "dueDate"='2027-05-04' WHERE id = ANY($1)`, [ids.slice(0, 1000)]);
  await L.q(`UPDATE "Task" SET "dueDate"='2027-05-20' WHERE id=$1`, [ids[1000]]);
  const s = await L.session();
  const { page } = s;
  await L.goto(page, `${L.BASE}/calendar?month=2027-05`);
  const notice = page.getByText("faltan tareas");
  await notice.waitFor({ timeout: 20000 }).catch(() => {});
  L.check("TOPE: dice el día desde el que faltan", /desde el jueves,? 20 de mayo faltan tareas/.test((await notice.textContent().catch(() => "")) ?? ""), await notice.textContent().catch(() => "sin aviso"));
  // Con las justas, están todas y no hay aviso.
  await L.q(`DELETE FROM "Task" WHERE id=$1`, [ids[0]]);
  await L.goto(page, `${L.BASE}/calendar?month=2027-05`);
  await page.locator('[data-day="2027-05-20"] [data-chip]').first().waitFor({ timeout: 20000 });
  L.eq("TOPE: con 1000 justas, ningún aviso", await notice.count(), 0);
  L.assertNoErrors("TOPE", [s]);
  await s.ctx.close();
  await L.cleanBoard();
}

await L.closeBrowser(); await L.closeDb();
const failed = L.results.filter((r) => !r.pass);
console.log(`\n${L.results.length - failed.length}/${L.results.length} OK`);
for (const f of failed) console.log("FAIL", f.name, f.detail);
process.exitCode = failed.length ? 1 : 0;
