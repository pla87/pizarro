// Caza de bugs 51a (plan de trabajo para IA, botones de columna, programa y plantillas): el Markdown del plan con
// descripciones raras (un bloque de código sin cerrar ya no se traga las tareas siguientes ni el pie; ``` dentro de un
// bloque de ```` no se toca; títulos setext rebajados; saltos de línea forzados conservados), el título de «Generar plan
// de trabajo» y «Generar release» a 390 px con el icono visible y el paso recortado con «…», y con más de 500 tareas
// «Generar» se desactiva con su motivo (antes salía el error de zod en inglés). Un título con `<Select>`, `__init__` o
// `*args` se lee igual en el plan, la release, su vista previa, el editor con barra y el histórico (escapar). El arrastre de una fija entre los paneles
// de dos planes está en tablero-fijas-e2e.mjs (PART=planes). Misma base y servidor que tablero-e2e.mjs:
//   cd e2e && BASE=http://localhost:3231 DATABASE_URL=$DBURL node plan-ia-markdown-e2e.mjs      # PART=markdown,titulo,limite,largo,escapar
import { marked } from "marked";
import os from "node:os";
import * as L from "./qa/lib.mjs";
const { sleep } = L;
const SHOTS = process.env.SHOTS_DIR || os.tmpdir();
const only = (process.env.PART || "markdown,titulo,limite,largo,escapar").split(",");

await L.prepareUsers();
const PID = "bh51a_project";
const NAME = "Zeta bh51a";
const [adm] = await L.q(`SELECT id FROM "User" WHERE email=$1`, [L.ADMIN]);

/** Proyecto privado con «Plan A» y «Plan B» (rol AI_PLAN), «Salto» (release) y «Otra»; `tasks`: [id, columna, título, descripción, fija]. */
async function seed(tasks) {
  await L.q(`DELETE FROM "Project" WHERE id=$1 OR name=$2`, [PID, NAME]);
  await L.q(`UPDATE "User" SET "editorMode"='MARKDOWN', locale='ES' WHERE id=$1`, [adm.id]);
  const users = await L.q(`SELECT id FROM "User" WHERE email IN ($1,$2)`, [L.ADMIN, L.USER2]);
  await L.q(`INSERT INTO "Project"(id,name,"isPrivate","privateOwnerId",position,"updatedAt") VALUES ($1,$2,true,$3,999995,NOW())`, [PID, NAME, adm.id]);
  for (const u of users) await L.q(`INSERT INTO "ProjectMember"("projectId","userId") VALUES ($1,$2)`, [PID, u.id]);
  const cols = [["bh51a_a", "Plan A", "AI_PLAN"], ["bh51a_b", "Plan B", "AI_PLAN"], ["bh51a_salto", "Salto", "NEXT_RELEASE"], ["bh51a_otra", "Otra", "NONE"]];
  for (const [i, [id, name, role]] of cols.entries()) await L.q(`INSERT INTO "Column"(id,"projectId",name,position,role) VALUES ($1,$2,$3,$4,$5)`, [id, PID, name, (i + 1) * 1000, role]);
  for (const [i, [id, col, title, desc, fixed]] of tasks.entries()) {
    await L.q(
      `INSERT INTO "Task"(id,"projectId","columnId",title,"kindId",position,description,evergreen,"createdById","updatedAt") VALUES ($1,$2,$3,$4,'kind_funcionalidad',$5,$6,$7,$8,NOW())`,
      [id, PID, col, title, (i + 1) * 1024, desc ?? "", !!fixed, adm.id],
    );
  }
}
async function openBoard(page) {
  await page.goto(`${L.BASE}/p/${PID}`);
  await L.colLoc(page, "Plan A").waitFor({ timeout: 20000 });
  await L.liveOpen(page);
  await sleep(400);
}
const planDialog = (page) => page.locator("[role=dialog]").filter({ hasText: /Generar plan de trabajo|Generate work plan/ }).first();
async function openPlan(page, col = "Plan A") {
  await L.colLoc(page, col).getByRole("button", { name: "Generar plan de trabajo" }).click();
  const dlg = planDialog(page);
  await dlg.locator("[data-plan-step=select]").waitFor({ timeout: 10000 });
  await sleep(1000);
  return dlg;
}
async function toStep2(dlg) {
  await dlg.getByRole("button", { name: /^\s*Generar con \d+ tarea/ }).click();
  await dlg.locator("[data-plan-step=edit]").waitFor({ timeout: 15000 });
  await sleep(300);
}
const planText = (dlg) => dlg.getByRole("textbox", { name: "Texto del plan de trabajo" }).inputValue();

// --- Markdown con descripciones raras -------------------------------------------------------------------------------------
if (only.includes("markdown")) {
  L.scenario("markdown: bloques de código sin cerrar o anidados, títulos setext y saltos forzados en el plan");
  await seed([
    ["bh51a_m1", "bh51a_a", "Uno ``` con # y | raros 😀", "Texto\n\n````md\n```js\n# dentro\n```\n````\n\n# Título real"],
    ["bh51a_m2", "bh51a_a", "Dos sin cerrar", "Pega esto:\n\n```bash\nnpm test\n# comentario"],
    ["bh51a_m3", "bh51a_a", "Tres setext", "Notas\n---\nCalle Mayor 1  \nMadrid"],
    ["bh51a_m4", "bh51a_a", "Cuatro final", "| a | b |\n|---|---|\n| 1 | 2 |"],
  ]);
  const s = await L.session();
  const { page } = s;
  await openBoard(page);
  const dlg = await openPlan(page);
  await toStep2(dlg);
  const text = await planText(dlg);
  const headings = marked.lexer(text).filter((t) => t.type === "heading").map((t) => `${t.depth} ${t.text}`);
  // (El título de la tarea va escapado desde rv8: «\`» se lee «`».)
  L.eq("MD: las cuatro tareas y el pie son títulos (el bloque sin cerrar no se traga el resto)", headings.filter((h) => /^(3 \d\.|2 Entrega)/.test(h)), [
    "3 1. Uno \\`\\`\\` con # y | raros 😀", "3 2. Dos sin cerrar", "3 3. Tres setext", "3 4. Cuatro final", "2 Entrega",
  ]);
  L.check("MD: el bloque sin cerrar se cierra tras su última línea", text.includes("```bash\nnpm test\n# comentario\n```\n\n### 3. Tres setext"), text.slice(text.indexOf("Dos sin cerrar"), text.indexOf("Tres setext") + 20));
  L.check("MD: ``` dentro de ```` queda tal cual (su «# dentro» no se rebaja)", text.includes("````md\n```js\n# dentro\n```\n````"));
  L.check("MD: el título de la descripción baja a ####", text.includes("\n#### Título real\n"));
  L.check("MD: «Notas» subrayado con --- pasa a ##### (no es un ## dentro de la tarea)", text.includes("\n##### Notas\n") && !headings.includes("2 Notas"));
  L.check("MD: el salto de línea forzado (dos espacios) se conserva", text.includes("Calle Mayor 1  \nMadrid"));
  L.check("MD: la tabla sigue siendo una tabla", marked.lexer(text).some((t) => t.type === "table" && t.header.map((h) => h.text).join() === "a,b"));
  L.check("MD: ni títulos de nivel 1 o 2 sueltos entre las tareas", !headings.some((h) => /^[12] /.test(h) && !/^(1 Plan de trabajo|2 (Instrucciones para la IA|Contexto del proyecto|Tareas|Entrega))/.test(h)), headings.join(" | "));
  await page.keyboard.press("Escape");
  L.assertNoErrors("MD", [s]);
  await s.ctx.close();
}

// --- Título del diálogo a 390 px ------------------------------------------------------------------------------------------
if (only.includes("titulo")) {
  L.scenario("titulo: a 390 px el icono de «Generar plan de trabajo» y de «Generar release» no desaparece y el paso se recorta");
  await seed([["bh51a_t1", "bh51a_a", "Una tarea", ""], ["bh51a_t2", "bh51a_salto", "Para la release", ""]]);
  const s = await L.session({ viewport: { width: 390, height: 844 }, mobile: true });
  const { page } = s;
  await page.goto(`${L.BASE}/p/${PID}`);
  await page.locator("[data-column-action]").first().waitFor({ timeout: 20000 });
  await sleep(600);
  /** Ancho del icono del título, si el nombre se ve entero y si el paso cabe o está recortado con «…». */
  const titleBox = (dlg) => dlg.locator("h2").first().evaluate((h) => {
    const svg = h.querySelector("svg");
    const [name, step] = h.querySelectorAll(":scope > span > span");
    return { icon: Math.round(svg.getBoundingClientRect().width), name: name.scrollWidth <= name.clientWidth + 1, step: getComputedStyle(step).textOverflow, fits: h.scrollWidth <= h.clientWidth + 1 };
  });
  await page.getByRole("button", { name: "Generar plan de trabajo" }).click();
  const dlg = planDialog(page);
  await dlg.locator("[data-plan-step=select]").waitFor();
  await sleep(800);
  await toStep2(dlg);
  L.eq("TIT: en el paso 2 del plan, icono de 18 px, nombre entero y paso con «…»", await titleBox(dlg), { icon: 18, name: true, step: "ellipsis", fits: true });
  await page.screenshot({ path: `${SHOTS}/bh51a-titulo-plan.png` });
  await page.keyboard.press("Escape");
  await dlg.waitFor({ state: "detached" });
  // «Generar release»: la columna «Salto» en el selector de columnas de móvil.
  await page.getByRole("button", { name: /^Salto/ }).first().click();
  await sleep(400);
  await page.getByRole("button", { name: "Generar release" }).click();
  const rel = page.locator("[role=dialog]").filter({ hasText: "Generar release" }).first();
  await rel.getByRole("button", { name: /^\s*Generar con \d+ tarea/ }).click();
  await rel.getByRole("button", { name: "Cambiar tareas" }).waitFor({ timeout: 15000 });
  await sleep(300);
  L.eq("TIT: en el paso 2 de la release, igual", await titleBox(rel), { icon: 18, name: true, step: "ellipsis", fits: true });
  L.assertNoErrors("TIT", [s]);
  await s.ctx.close();
}

// --- Títulos con <Etiqueta>, __x__ o *x* (rv8 n.º 1) ------------------------------------------------------------------------
if (only.includes("escapar")) {
  L.scenario("escapar: un título con <Select>, __init__ o *args se lee igual en el plan, la release, la vista previa, el editor con barra y el histórico");
  const T1 = "Arreglar el <Select> del formulario";
  const T2 = "Renombrar __init__ y *args";
  const T3 = "Usar `npm ci` en C# -> listo 🚀";
  await seed([
    ["bh51a_e1", "bh51a_a", T1, ""], ["bh51a_e2", "bh51a_a", T2, "Con [ ] la subtarea:\n\nnada"],
    ["bh51a_e3", "bh51a_salto", T1, ""], ["bh51a_e4", "bh51a_salto", T2, ""], ["bh51a_e5", "bh51a_salto", T3, ""],
  ]);
  await L.q(`INSERT INTO "Subtask"(id,"taskId",title,position) VALUES ('bh51a_es1','bh51a_e2','Probar <Option> y _x_',1)`);
  /** Texto que se ve en la vista previa (pestaña «Vista previa» del paso 2). */
  const preview = async (dlg) => {
    await dlg.getByRole("tab", { name: "Vista previa" }).click();
    const panel = dlg.getByRole("tabpanel");
    await panel.locator("h3, li").first().waitFor({ timeout: 10000 });
    const text = await panel.innerText();
    await dlg.getByRole("tab", { name: "Editar" }).click();
    return text;
  };
  const releaseDialog = (page) => page.locator("[role=dialog]").filter({ hasText: "Generar release" }).first();
  async function openRelease(page) {
    await L.colLoc(page, "Salto").getByRole("button", { name: "Generar release" }).click();
    const rel = releaseDialog(page);
    await rel.getByText("Paso 1 de 2").waitFor();
    await sleep(1500); // el número de la release llega del servidor al abrir
    await rel.getByRole("button", { name: /^\s*Generar con 3 tarea/ }).click();
    await rel.getByRole("button", { name: "Cambiar tareas" }).waitFor({ timeout: 15000 });
    await sleep(300);
    return rel;
  }
  // Con Markdown: el texto lleva los títulos escapados y la vista previa los enseña tal cual.
  let s = await L.session();
  let page = s.page;
  await openBoard(page);
  let dlg = await openPlan(page);
  await toStep2(dlg);
  const plan = await planText(dlg);
  L.check("ESC: en el plan, «### 1.» lleva el <Select> escapado", plan.includes("### 1. Arreglar el \\<Select> del formulario\n"), plan.slice(plan.indexOf("## Tareas"), plan.indexOf("## Tareas") + 300));
  L.check("ESC: y «### 2.» los guiones bajos y el asterisco", plan.includes("### 2. Renombrar \\_\\_init\\_\\_ y \\*args\n"));
  L.check("ESC: la subtarea, también", plan.includes("- [ ] Probar \\<Option> y \\_x\\_\n"));
  let shown = await preview(dlg);
  L.check("ESC: la vista previa del plan enseña los títulos como en la tarjeta", shown.includes(`1. ${T1}`) && shown.includes(`2. ${T2}`) && shown.includes("Probar <Option> y _x_"), shown.slice(0, 600));
  await page.keyboard.press("Escape");
  await dlg.waitFor({ state: "detached", timeout: 5000 }).catch(() => {});
  let rel = await openRelease(page);
  const md = await rel.getByRole("textbox", { name: "Contenido de la release" }).inputValue();
  L.check("ESC: en la release, el título va escapado tras su código", /- \*\*R\d+F\d\*\* · Arreglar el \\<Select> del formulario\n/.test(md) && md.includes(" · Renombrar \\_\\_init\\_\\_ y \\*args\n") && md.includes(" · Usar \\`npm ci\\` en C# -> listo 🚀\n"), md);
  shown = await preview(rel);
  L.check("ESC: la vista previa de la release enseña los tres títulos tal cual", [T1, T2, T3].every((x) => shown.includes(x)), shown);
  await page.keyboard.press("Escape");
  await rel.waitFor({ state: "detached", timeout: 5000 }).catch(() => {});
  L.assertNoErrors("ESC-MD", [s]);
  await s.ctx.close();

  // Con el editor con barra: se ven igual y, sin tocar nada, Copiar todo y lo desplegado son el mismo Markdown.
  await L.q(`UPDATE "User" SET "editorMode"='WYSIWYG' WHERE id=$1`, [adm.id]);
  s = await L.session();
  page = s.page;
  await s.ctx.grantPermissions(["clipboard-read", "clipboard-write"], { origin: L.BASE });
  await openBoard(page);
  dlg = await openPlan(page);
  await dlg.getByRole("button", { name: /^\s*Generar con \d+ tarea/ }).click();
  const planEditor = dlg.locator("[data-plan-editor=rich] .ProseMirror, .ProseMirror").first();
  await planEditor.waitFor({ timeout: 15000 });
  await sleep(500);
  const planShown = await planEditor.innerText();
  L.check("ESC: el editor con barra del plan enseña los títulos como en la tarjeta", planShown.includes(`1. ${T1}`) && planShown.includes(`2. ${T2}`), planShown.slice(0, 600));
  await page.keyboard.press("Escape");
  await dlg.waitFor({ state: "detached", timeout: 5000 }).catch(() => {});
  rel = await openRelease(page);
  const editor = rel.locator("[data-release-editor=rich] .ProseMirror");
  await editor.waitFor({ timeout: 10000 });
  await sleep(300);
  const relShown = await editor.innerText();
  L.check("ESC: el editor con barra de la release enseña los tres títulos tal cual (sin perder <Select> ni negritas)", [T1, T2, T3].every((x) => relShown.includes(x)) && (await editor.locator("strong", { hasText: "init" }).count()) === 0, relShown);
  await rel.getByRole("button", { name: "Copiar todo" }).click();
  await page.getByText("Copiado al portapapeles").first().waitFor();
  L.eq("ESC: abrir y no tocar: Copiar todo da el mismo Markdown que con el campo de texto", await page.evaluate(() => navigator.clipboard.readText()), md);
  await rel.getByRole("button", { name: "Marcar como desplegado" }).click();
  await page.locator("[role=dialog]").filter({ hasText: "Desplegar la release" }).getByRole("button", { name: "Marcar como desplegado" }).click();
  await L.eqEventually("ESC: la release guardada lleva ese Markdown", async () => (await L.q(`SELECT content FROM "Release" WHERE "projectId"=$1 ORDER BY number DESC LIMIT 1`, [PID]))[0]?.content ?? null, md);
  await L.goto(page, `${L.BASE}/p/${PID}/releases`);
  const entry = page.locator("article h2 button[aria-expanded]").first();
  await entry.waitFor({ timeout: 15000 });
  await entry.click();
  await L.checkEventually("ESC: el histórico enseña los títulos tal cual", async () => {
    const body = await page.locator("main").innerText();
    return [T1, T2, T3].every((x) => body.includes(x));
  });
  await L.q(`UPDATE "User" SET "editorMode"='MARKDOWN' WHERE id=$1`, [adm.id]);
  L.assertNoErrors("ESC", [s]);
  await s.ctx.close();
}

// --- Más de 500 tareas -----------------------------------------------------------------------------------------------------
if (only.includes("limite")) {
  L.scenario("limite: con más de 500 tareas en el plan, «Generar» se desactiva y dice por qué");
  await seed([]);
  await L.q(
    `INSERT INTO "Task"(id,"projectId","columnId",title,"kindId",position,"createdById","updatedAt")
     SELECT 'bh51a_l' || g, $1, 'bh51a_a', 'Tarea ' || g, 'kind_funcionalidad', g * 1024, $2, NOW() FROM generate_series(1, 501) g`,
    [PID, adm.id],
  );
  const s = await L.session();
  const { page } = s;
  await openBoard(page);
  const dlg = await openPlan(page);
  const gen = dlg.getByRole("button", { name: /^\s*Generar con \d+ tarea/ });
  L.eq("LIM: con 501 marcadas, «Generar» desactivado", await gen.isDisabled(), true);
  L.eq("LIM: con el motivo", (await dlg.getByRole("alert").innerText()).trim(), "Un plan de trabajo admite como mucho 500 tareas: quita alguna de la selección.");
  await dlg.getByRole("checkbox").first().uncheck();
  L.eq("LIM: con 500, se puede generar", await gen.isDisabled(), false);
  L.eq("LIM: y el aviso desaparece", await dlg.getByRole("alert").count(), 0);
  await toStep2(dlg);
  L.check("LIM: el plan lleva la tarea 500", (await planText(dlg)).includes("### 500. Tarea 501"));
  await page.keyboard.press("Escape");
  L.assertNoErrors("LIM", [s]);
  await s.ctx.close();
}

// --- Plan de más de 200.000 caracteres con el editor con barra (rv4#2) --------------------------------------------------------
if (only.includes("largo")) {
  L.scenario("largo: un plan que no cabe en Documentación apaga «Guardar en Documentación»; recortarlo con el editor con barra lo enciende");
  await seed([]);
  // 12 tareas de 18.000 caracteres: más de 216.000 en el plan.
  await L.q(
    `INSERT INTO "Task"(id,"projectId","columnId",title,"kindId",position,description,"createdById","updatedAt")
     SELECT 'bh51a_g' || g, $1, 'bh51a_a', 'Larga ' || g, 'kind_funcionalidad', g * 1024, repeat('Texto largo de la descripción. ', 600), $2, NOW() FROM generate_series(1, 12) g`,
    [PID, adm.id],
  );
  await L.q(`UPDATE "User" SET "editorMode"='WYSIWYG' WHERE id=$1`, [adm.id]);
  const s = await L.session();
  const { page } = s;
  await openBoard(page);
  const dlg = await openPlan(page);
  await dlg.getByRole("button", { name: /^\s*Generar con \d+ tarea/ }).click();
  await dlg.locator("[data-plan-step=edit]").waitFor({ timeout: 15000 });
  const editor = dlg.locator("[data-plan-editor=rich] .ProseMirror");
  await editor.waitFor({ timeout: 15000 });
  await sleep(300);
  const save = dlg.getByRole("button", { name: "Guardar en Documentación" });
  L.eq("LARGO: «Guardar en Documentación» desactivado", await save.isDisabled(), true);
  L.check("LARGO: con el motivo y la cifra", /^El plan tiene 2\d{2}\.\d{3} caracteres y en Documentación caben como mucho 200\.000/.test((await dlg.getByRole("alert").innerText()).trim()));
  await editor.click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type("Plan recortado");
  await L.eqEventually("LARGO: recortado con el editor con barra, se enciende", () => save.isDisabled(), false, { timeout: 5000 });
  L.eq("LARGO: y el aviso desaparece", await dlg.getByRole("alert").count(), 0);
  for (let i = 0; i < 40 && !(await save.isDisabled()); i++) {
    await page.keyboard.press("ControlOrMeta+z");
    await sleep(150);
  }
  await L.eqEventually("LARGO: al deshacer (vuelve a pasar del tope) se apaga otra vez", () => save.isDisabled(), true, { timeout: 5000 });
  await L.q(`UPDATE "User" SET "editorMode"='MARKDOWN' WHERE id=$1`, [adm.id]);
  L.assertNoErrors("LARGO", [s]);
  await s.ctx.close();
}

await L.q(`DELETE FROM "Project" WHERE id=$1`, [PID]);
await L.closeBrowser(); await L.closeDb();
const failed = L.results.filter((r) => !r.pass);
console.log(`\n${L.results.length - failed.length}/${L.results.length} OK`);
for (const f of failed) console.log("FAIL", f.name, f.detail);
process.exitCode = failed.length ? 1 : 0;
