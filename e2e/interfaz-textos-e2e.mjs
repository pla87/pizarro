// Ronda 49 (textos breves): descripciones de una línea con el resto en notas «i» fuera de «Ajustes del proyecto»
// (Administración, Mi perfil) y botones desactivados cuando no harían nada (guardar sin cambios, «Limpiar» los logs sin
// filtros, «Todas»/«Ninguna» al generar una release, «Partir del texto por defecto» con ese texto ya puesto).
// Una nota «i» dentro de un diálogo se cierra con Escape sin cerrar el diálogo. Misma base y servidor que tablero-e2e.mjs:
//   cd e2e && BASE=http://localhost:3231 DATABASE_URL=$DBURL node interfaz-textos-e2e.mjs      # PART=admin,profile,release,traductor
import os from "node:os";
import * as L from "./qa/lib.mjs";
const SHOTS = process.env.SHOTS_DIR || os.tmpdir();
const only = (process.env.PART || "admin,profile,release,traductor").split(",");

await L.prepareUsers();
await L.cleanBoard();
const bodyText = (page) => page.locator("body").innerText();
const tip = (page) => page.locator("[role=dialog][aria-label^='Más información']");

if (only.includes("admin")) {
  L.scenario("admin: textos breves, notas «i» y botones sin efecto");
  // Las dos sesiones antes de pasar a administrador (como administrador, entrar pide la verificación en dos pasos).
  const s = await L.session();
  const m = await L.session({ viewport: { width: 390, height: 844 }, mobile: true });
  const { page } = s;
  await L.q(`UPDATE "User" SET role='ADMIN' WHERE email=$1`, [L.ADMIN]);
  try {
    // Usuarios: una línea a la vista; el «por qué» en la nota.
    await page.goto(`${L.BASE}/admin/users`);
    await page.getByRole("heading", { name: "Usuarios" }).waitFor({ timeout: 20000 });
    const text = await bodyText(page);
    L.check("USERS: el recuento va solo, sin la explicación larga", /\d+ (?:de \d+ )?(?:usuarios? )?activos?/.test(text) && !text.includes("No hay registro público"));
    await page.getByRole("button", { name: "Más información: Usuarios" }).click();
    await L.eqEventually("USERS: la nota «i» se abre con la explicación", async () => (await tip(page).count()) && (await tip(page).innerText()).includes("No hay registro público"), true);
    await page.keyboard.press("Escape");
    await L.eqEventually("USERS: Escape cierra la nota", () => tip(page).count(), 0);

    // Nota «i» dentro de un diálogo: Escape cierra la nota y el diálogo sigue abierto.
    await page.getByRole("button", { name: "Borrar Segunda Persona" }).click();
    const dlg = page.getByRole("dialog", { name: "Borrar a Segunda Persona" });
    await dlg.waitFor({ timeout: 10000 });
    await dlg.getByRole("button", { name: "Más información: Borrar usuario" }).click();
    await L.eqEventually("USERS: la nota del diálogo de borrar se abre", async () => (await tip(page).count()) > 0 && (await tip(page).innerText()).includes("proyectos privados"), true);
    await page.screenshot({ path: `${SHOTS}/r49-textos-nota-en-dialogo.png` });
    await page.keyboard.press("Escape");
    await L.eqEventually("USERS: Escape cierra la nota", () => tip(page).count(), 0);
    L.eq("USERS: …y el diálogo sigue abierto", await dlg.count(), 1);
    await page.keyboard.press("Escape");
    await L.eqEventually("USERS: un segundo Escape cierra el diálogo", () => dlg.count(), 0);

    // Forzar el cambio de contraseña otra vez, con el primer enlace aún válido: se dice antes y después que ese deja de valer.
    const [second] = await L.q(`SELECT id, "passwordHash", "mustChangePassword" FROM "User" WHERE email=$1`, [L.USER2]);
    const again = page.getByText("Ya se le pidió antes y aún tiene un enlace que vale.", { exact: false });
    const replaced = page.getByText("El que ya tenía ha dejado de valer: solo sirve este.", { exact: false });
    const force = async (noticeBefore, noticeAfter, name) => {
      await page.reload();
      await page.getByRole("button", { name: "Forzar cambio de contraseña de Segunda Persona" }).click();
      const ask = page.getByRole("dialog", { name: "Forzar cambio de contraseña de Segunda Persona" });
      await ask.waitFor({ timeout: 10000 });
      L.eq(`USERS: forzar el cambio ${name}: aviso antes de seguir`, await again.count(), noticeBefore);
      // Con email configurado, el botón que enseña el enlace es otro.
      await ask.getByRole("button", { name: /^(Generar enlace|Copiar enlace en lugar de enviarlo)$/ }).click();
      await page.getByTestId("reset-link").waitFor({ timeout: 10000 });
      L.eq(`USERS: … y con el enlace`, await replaced.count(), noticeAfter);
      await page.getByRole("button", { name: "Cerrar", exact: true }).last().click();
      await L.eqEventually("USERS: … que se cierra", () => page.getByTestId("reset-link").count(), 0);
    };
    try {
      await L.q(`INSERT INTO "KnownDevice"(id, "userId", "deviceHash") VALUES ('e2e-r95', $1, 'e2e-r95')`, [second.id]);
      await force(0, 0, "la primera vez");
      await force(1, 1, "la segunda");
    } finally {
      await L.q(`DELETE FROM "KnownDevice" WHERE id='e2e-r95'`);
      await L.q(`DELETE FROM "AuthToken" WHERE "userId"=$1`, [second.id]);
      await L.q(`UPDATE "User" SET "passwordHash"=$2, "mustChangePassword"=$3 WHERE id=$1`, [second.id, second.passwordHash, second.mustChangePassword]);
    }

    // Logs: «Limpiar» sin filtros no es un enlace (atenuado); con un filtro, sí.
    await page.goto(`${L.BASE}/admin/logs`);
    const clear = page.getByText("Limpiar", { exact: true });
    await clear.waitFor({ timeout: 20000 });
    L.eq("LOGS: sin filtros, «Limpiar» está desactivado", await clear.getAttribute("aria-disabled"), "true");
    await page.goto(`${L.BASE}/admin/logs?level=error`);
    const clearLink = page.getByRole("link", { name: "Limpiar", exact: true });
    await clearLink.waitFor({ timeout: 20000 }).catch(() => {});
    L.eq("LOGS: con un filtro, «Limpiar» es un enlace", await clearLink.count(), 1);

    // Ajustes → Almacenamiento: «Guardar» solo con cambios.
    await page.goto(`${L.BASE}/admin/settings`);
    const storage = page.locator("section[aria-labelledby=storage-title]");
    await storage.waitFor({ timeout: 20000 });
    const saveQuota = storage.getByRole("button", { name: "Guardar", exact: true });
    L.eq("SETTINGS: sin cambios, «Guardar» las cuotas está desactivado", await saveQuota.isEnabled(), false);
    await storage.locator("#quota-total").fill("5000");
    L.eq("SETTINGS: con un cambio, se activa", await saveQuota.isEnabled(), true);
    await storage.locator("#quota-total").fill("");
    L.eq("SETTINGS: al deshacerlo, vuelve a desactivarse", await saveQuota.isEnabled(), false);
    L.check("SETTINGS: la explicación del diagnóstico va en su nota", !(await bodyText(page)).includes("No lleva datos personales, mensajes de los logs"));
    // Ajustes e Integraciones son dos pestañas: el email, Google y Telegram/WhatsApp ya no están en Ajustes.
    L.eq("SETTINGS: sin las secciones de integraciones", await page.locator("section#avisos-email, section#acceso-google, section#mensajeria").count(), 0);
    L.eq("SETTINGS: con la zona horaria elegible (sin APP_TIMEZONE), con búsqueda", await page.locator("input#instance-tz[list]").count(), 1);
    await page.getByRole("link", { name: "Integraciones", exact: true }).click();
    await page.locator("section#avisos-email").waitFor({ timeout: 20000 });
    L.eq("INTEGRATIONS: pestaña propia en /admin/integrations", new URL(page.url()).pathname, "/admin/integrations");
    L.eq("INTEGRATIONS: email, Google y mensajería", await page.locator("section#avisos-email, section#acceso-google, section#mensajeria").count(), 3);
    L.eq("INTEGRATIONS: la pestaña activa", await page.getByRole("link", { name: "Integraciones", exact: true }).getAttribute("aria-current"), "page");

    // Quitar el secreto de Google o apagar el email borra credenciales: se pregunta antes. Y quien abrió la página antes
    // de un cambio de otra persona recibe el aviso al guardar.
    const setState = (key, value) => L.q(`INSERT INTO "AppState"(key,value,"updatedAt") VALUES ($1,$2,NOW()) ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value`, [key, value]);
    const stateOf = async (key) => (await L.q(`SELECT value FROM "AppState" WHERE key=$1`, [key]))[0]?.value;
    const contactBefore = await stateOf("google.publicContactEmail");
    try {
      await setState("google.clientId", "1234567890-e2e.apps.googleusercontent.com");
      await setState("google.clientSecretEnc", "no-descifrable");
      await setState("mail.host", "smtp.example.com");
      await setState("mail.fromAddress", "a@example.com");
      await page.reload();
      const google = page.locator("section#acceso-google");
      await google.waitFor({ timeout: 20000 });
      const ask = page.getByRole("dialog", { name: "Desactivar el acceso con Google" });
      await google.getByRole("button", { name: "Quitar", exact: true }).click();
      await ask.waitFor({ timeout: 10000 });
      L.check("INTEGRATIONS: «Quitar» el secreto pregunta y dice qué se pierde", (await ask.innerText()).includes("Nadie podrá entrar con Google"));
      await ask.getByRole("button", { name: "Cancelar" }).click();
      await L.eqEventually("INTEGRATIONS: al cancelar se cierra…", () => ask.count(), 0);
      L.eq("INTEGRATIONS: …y el secreto sigue guardado", await stateOf("google.clientSecretEnc"), "no-descifrable");
      const mail = page.locator("section#avisos-email");
      await L.q(`UPDATE "User" SET "twoFactorMethod"='EMAIL' WHERE email=$1`, [L.ADMIN]);
      await page.reload();
      await mail.waitFor({ timeout: 20000 });
      const askMail = page.getByRole("dialog", { name: "Desactivar el envío de emails" });
      await mail.getByRole("button", { name: "Desactivar el envío de emails" }).click();
      await askMail.waitFor({ timeout: 10000 });
      L.check("INTEGRATIONS: …y dice quién se quedaría fuera (entra con un código por email)", (await askMail.innerText()).includes("no podrás volver a entrar"), await askMail.innerText());
      await L.q(`UPDATE "User" SET "twoFactorMethod"=NULL WHERE email=$1`, [L.ADMIN]);
      await askMail.getByRole("button", { name: "Cancelar" }).click();
      await L.eqEventually("INTEGRATIONS: «Desactivar el envío de emails» pregunta; al cancelar se cierra…", () => askMail.count(), 0);
      L.eq("INTEGRATIONS: …y el servidor sigue guardado", await stateOf("mail.host"), "smtp.example.com");
      // Con email configurado, al cambiar el de otra persona se dice que se avisará a la dirección antigua.
      // Puesta aquí en la base (no con «Guardar»), el servidor tarda hasta 30 s en releerla: se abre otra vez hasta que la tiene.
      const edit = page.getByRole("dialog", { name: "Editar usuario" });
      const openEdit = async () => {
        await page.goto(`${L.BASE}/admin/users`);
        await page.getByRole("button", { name: "Editar Segunda Persona" }).click();
        await edit.locator("#u-email").waitFor({ timeout: 10000 });
      };
      await openEdit();
      const oldAddress = edit.getByText("Se avisará por email a la dirección antigua del cambio.");
      L.eq("USERS: sin cambiar el email, sin aviso", await oldAddress.count(), 0);
      await edit.locator("#u-email").fill("otra-direccion@example.com");
      for (const end = Date.now() + 40000; !(await oldAddress.count()) && Date.now() < end; ) {
        await L.sleep(3000);
        await openEdit();
        await edit.locator("#u-email").fill("otra-direccion@example.com");
      }
      await L.eqEventually("USERS: al cambiar el email de otra persona se dice que se avisará a la antigua", () => oldAddress.count(), 1);
      await edit.getByRole("button", { name: "Cancelar" }).click();
      await page.goto(`${L.BASE}/admin/integrations`);
      await google.waitFor({ timeout: 20000 });
      // Sin navigator.clipboard (la app abierta por http en una red local), «Copiar» también copia.
      await page.evaluate(() => {
        Object.defineProperty(navigator, "clipboard", { value: undefined, configurable: true });
        for (const d of document.querySelectorAll("section#mensajeria details")) d.open = true;
      });
      await page.getByRole("button", { name: "Copiar Español (es)" }).click();
      await L.eqEventually("INTEGRATIONS: sin https, «Copiar» funciona", () => page.getByRole("button", { name: "Copiar Español (es)" }).innerText().then((x) => x.trim()), "Copiada");
      await setState("google.workspaceDomain", "otra-persona.example");
      await google.locator("input[type=email]").fill("nuevo-contacto@example.com");
      await google.getByRole("button", { name: "Guardar", exact: true }).click();
      await L.eqEventually("INTEGRATIONS: Google cambiado por otra persona: aviso al guardar", () => google.getByTestId("edit-conflict").count(), 1);
      L.eq("INTEGRATIONS: …sin pisar su cambio", await stateOf("google.workspaceDomain"), "otra-persona.example");
      await page.reload();
      await google.waitFor({ timeout: 20000 });
      await google.getByRole("button", { name: "Desactivar el acceso con Google" }).click();
      await ask.getByRole("button", { name: "Desactivar", exact: true }).click();
      await L.eqEventually("INTEGRATIONS: al confirmar se apaga y se borra el secreto", () => stateOf("google.clientSecretEnc"), undefined);

      // Otro bot de Telegram desconecta a todo el mundo y no tiene vuelta atrás: con alguien conectado, se pregunta antes.
      for (const [key, value] of [["tokenEnc", "no-descifrable"], ["tokenLast4", "abcd"], ["botId", "111111111"], ["botUsername", "bot_e2e"], ["enabled", "false"]]) await setState(`telegram.${key}`, value);
      await L.q(`INSERT INTO "UserChannel"(id, "userId", channel, address, "verifiedAt", "updatedAt") SELECT 'e2e-tg', id, 'TELEGRAM', '5550001', NOW(), NOW() FROM "User" WHERE email=$1`, [L.ADMIN]);
      await page.reload();
      const telegram = page.getByTestId("telegram-admin");
      await telegram.getByRole("button", { name: "Reemplazar" }).click();
      await telegram.locator("#tg-token").fill("222222222:AAHfiqksKZ8WmR2zSjiQ7_v4TMAKdiHm9T0");
      await telegram.getByRole("button", { name: "Guardar y activar" }).click();
      const other = page.getByRole("dialog", { name: "Cambiar de bot" });
      await other.waitFor({ timeout: 10000 });
      L.check("INTEGRATIONS: cambiar de bot con alguien conectado pregunta y dice a quién afecta", (await other.innerText()).includes("@bot_e2e dejará de recibir avisos"));
      await other.getByRole("button", { name: "Cancelar" }).click();
      await L.eqEventually("INTEGRATIONS: …al cancelar se cierra", () => other.count(), 0);
      L.eq("INTEGRATIONS: …y el bot sigue siendo el mismo", await stateOf("telegram.botId"), "111111111");
    } finally {
      await L.q(`DELETE FROM "UserChannel" WHERE id='e2e-tg'`);
      await L.q(`DELETE FROM "AppState" WHERE key LIKE 'google.%' OR key LIKE 'mail.%' OR key LIKE 'telegram.%'`);
      if (contactBefore !== undefined) await setState("google.publicContactEmail", contactBefore);
      // La página relee la configuración: el servidor deja de creer que hay email y Google.
      await page.reload();
    }

    // Textos legales: «Partir del texto por defecto» con ese texto ya puesto no haría nada.
    await page.goto(`${L.BASE}/admin/legal`);
    const editor = page.getByTestId("legal-editor-privacy");
    await editor.waitFor({ timeout: 20000 });
    const fromDefault = editor.getByRole("button", { name: "Partir del texto por defecto" });
    L.eq("LEGAL: con el texto vacío, «Partir del texto por defecto» está activo", await fromDefault.isEnabled(), true);
    await fromDefault.click();
    L.eq("LEGAL: con el texto por defecto ya puesto, se desactiva", await fromDefault.isEnabled(), false);
    // Con un texto propio sin guardar, cambiarlo entero pregunta antes; vacío o con el de fábrica (arriba), no.
    const restore = editor.getByRole("button", { name: "Restaurar texto por defecto" });
    await restore.click();
    L.eq("LEGAL: con el texto por defecto, «Restaurar» lo quita sin preguntar", [await page.getByRole("dialog").count(), await restore.isEnabled()], [0, false]);
    const legalBox = editor.locator("[contenteditable=true], textarea").first();
    await legalBox.click();
    await page.keyboard.insertText("Texto propio sin guardar");
    await restore.click();
    const lose = page.getByRole("dialog", { name: "Cambios sin guardar" });
    await lose.waitFor({ timeout: 10000 });
    await lose.getByRole("button", { name: "Seguir editando" }).click();
    await lose.waitFor({ state: "detached" });
    L.check("LEGAL: con un texto propio sin guardar pregunta, y «Seguir editando» lo conserva", (await editor.innerText()).includes("Texto propio sin guardar") || (await legalBox.inputValue().catch(() => "")).includes("Texto propio sin guardar"));
    await fromDefault.click();
    await lose.getByRole("button", { name: "Descartar cambios" }).click();
    await L.eqEventually("LEGAL: al aceptar, pone el texto por defecto", () => fromDefault.isEnabled(), false);
    // Un texto que no cabe se queda entero (antes se cortaba sin decirlo), avisa con el recuento y no se puede guardar.
    await restore.click();
    await legalBox.click();
    await page.keyboard.insertText("a".repeat(50_001));
    await L.eqEventually("LEGAL: un texto demasiado largo avisa con el recuento", async () => (await editor.getByTestId("too-long").count()) && /50\.001 \/ 50\.000/.test(await editor.getByTestId("too-long").innerText()), true);
    L.eq("LEGAL: … y no se puede guardar", await editor.getByRole("button", { name: "Guardar" }).isEnabled(), false);

    // Móvil: la nota cabe en la pantalla.
    await m.page.goto(`${L.BASE}/admin/users`);
    await m.page.getByRole("button", { name: "Más información: Usuarios" }).click();
    await tip(m.page).waitFor({ timeout: 10000 });
    const box = await tip(m.page).boundingBox();
    L.check("MÓVIL: la nota cabe en 390 px", !!box && box.x >= 0 && box.x + box.width <= 390, JSON.stringify(box));
    await m.page.screenshot({ path: `${SHOTS}/r49-textos-nota-390.png` });
    L.assertNoErrors("ADMIN", [s, m]);
  } finally {
    await L.q(`UPDATE "User" SET role='MEMBER' WHERE email=$1`, [L.ADMIN]);
    await m.ctx.close();
    await s.ctx.close();
  }
}

if (only.includes("profile")) {
  L.scenario("profile: guardar solo con cambios");
  const s = await L.session();
  const { page } = s;
  await page.goto(`${L.BASE}/settings`);
  const name = page.locator("#pf-name");
  await name.waitFor({ timeout: 20000 });
  const saveName = page.locator("form").filter({ has: name }).getByRole("button", { name: "Guardar", exact: true });
  L.eq("PERFIL: sin cambios, «Guardar» está desactivado", await saveName.isEnabled(), false);
  const before = await name.inputValue();
  await name.fill(before + " X");
  L.eq("PERFIL: al cambiar el nombre, se activa", await saveName.isEnabled(), true);
  await name.fill(before);
  L.eq("PERFIL: al volver al nombre guardado, se desactiva", await saveName.isEnabled(), false);
  const changePw = page.getByRole("button", { name: "Cambiar contraseña", exact: true });
  L.eq("PERFIL: «Cambiar contraseña» sin rellenar está desactivado", await changePw.isEnabled(), false);

  // Las casillas de email solo se ven con la casilla principal «Recibir avisos por email» marcada (v1.79).
  await L.q(`UPDATE "User" SET "emailNotices"=true WHERE email=$1`, [L.ADMIN]);
  await page.goto(`${L.BASE}/settings?tab=avisos`);
  const emailCard = page.locator("section").filter({ hasText: "Avisos por email" });
  await emailCard.waitFor({ timeout: 20000 });
  L.eq("AVISOS: la tarjeta de email tiene un solo botón «Guardar»", await emailCard.getByRole("button", { name: "Guardar", exact: true }).count(), 1);
  const saveMention = emailCard.getByRole("button", { name: "Guardar", exact: true });
  L.eq("AVISOS: sin cambios, «Guardar» de email está desactivado", await saveMention.isEnabled(), false);
  await emailCard.getByRole("checkbox", { name: "Menciones en tareas y notas" }).click();
  L.eq("AVISOS: al marcar una casilla, se activa", await saveMention.isEnabled(), true);
  await emailCard.getByRole("checkbox", { name: "Menciones en tareas y notas" }).click();
  L.eq("AVISOS: al volver a como estaba, se desactiva", await saveMention.isEnabled(), false);
  // Lo marcado en una casilla y en otra se guarda junto (antes eran dos tarjetas y guardar una perdía lo de la otra).
  const prefsBefore = (await L.q(`SELECT "notifyEmail" n, "notifyCommentEmail" c FROM "User" WHERE email=$1`, [L.ADMIN]))[0];
  await emailCard.getByRole("checkbox", { name: "Menciones en tareas y notas" }).click();
  await emailCard.getByRole("checkbox", { name: "Comentarios y respuestas en tareas que sigo" }).click();
  await saveMention.click();
  await page.getByText("Preferencias guardadas").first().waitFor({ timeout: 10000 });
  const saved = (await L.q(`SELECT "notifyEmail" n, "notifyCommentEmail" c FROM "User" WHERE email=$1`, [L.ADMIN]))[0];
  L.eq("AVISOS: un solo «Guardar» guarda las dos casillas", [saved.n, saved.c], [!prefsBefore.n, !prefsBefore.c]);
  L.eq("AVISOS: tras guardar, vuelve a estar desactivado", await saveMention.isEnabled(), false);
  await L.q(`UPDATE "User" SET "notifyEmail"=$2, "notifyCommentEmail"=$3 WHERE email=$1`, [L.ADMIN, prefsBefore.n, prefsBefore.c]);
  L.check("AVISOS: la descripción es de una línea", !(await bodyText(page)).includes("Cuando alguien te menciona con @"));
  // Avisos en este dispositivo (push, v1.78): la sección aparece y, sin permiso concedido, deja activarlo con el
  // interruptor o explica por qué no se puede (permiso bloqueado, navegador sin push, iPhone sin instalar…).
  const push = page.getByTestId("push-section");
  await push.waitFor({ timeout: 10000 });
  L.eq("AVISOS: sección «Avisos en este dispositivo»", await push.getByRole("heading", { name: "Avisos en este dispositivo" }).count(), 1);
  await push.locator('[role="switch"], [data-testid="push-note"]').first().waitFor({ timeout: 10000 });
  L.check("AVISOS: push con su interruptor o con la explicación", (await push.locator('[role="switch"], [data-testid="push-note"]').count()) >= 1);
  L.assertNoErrors("PROFILE", [s]);
  await s.ctx.close();
}

if (only.includes("release")) {
  L.scenario("release: «Todas» y «Ninguna» solo cuando cambian algo");
  await L.seedTasks(L.COL.next, ["R49 textos uno", "R49 textos dos"]);
  const s = await L.session();
  const { page } = s;
  await page.getByRole("button", { name: "Generar release" }).first().click();
  const dlg = page.getByRole("dialog", { name: /Generar release/ });
  await dlg.waitFor({ timeout: 15000 });
  const all = dlg.getByRole("button", { name: "Todas", exact: true });
  const none = dlg.getByRole("button", { name: "Ninguna", exact: true });
  L.eq("RELEASE: con todas marcadas, «Todas» desactivado y «Ninguna» activo", [await all.isEnabled(), await none.isEnabled()], [false, true]);
  await none.click();
  L.eq("RELEASE: sin ninguna, «Todas» activo y «Ninguna» desactivado", [await all.isEnabled(), await none.isEnabled()], [true, false]);
  await dlg.getByRole("checkbox").first().click();
  L.eq("RELEASE: con una marcada, los dos activos", [await all.isEnabled(), await none.isEnabled()], [true, true]);
  await page.screenshot({ path: `${SHOTS}/r49-textos-release.png` });
  L.assertNoErrors("RELEASE", [s]);
  await s.ctx.close();
  await L.cleanBoard();
}

// El traductor del navegador mete cada texto en un <font>: con React, la pantalla se caía al cambiar ese texto. Se imita
// respetando translate="no" (como Chrome, Edge, Firefox y Safari) y se cuenta lo que se habría traducido.
if (only.includes("traductor")) {
  L.scenario("traductor: el del navegador no toca la aplicación; las páginas que solo se leen, sí se dejan traducir");
  const ctx = await (await L.getBrowser()).newContext({ locale: "es-ES" });
  const page = await ctx.newPage();
  const translate = () => page.evaluate(() => {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const nodes = [];
    while (walker.nextNode()) {
      const el = walker.currentNode.parentElement;
      if (walker.currentNode.data.trim() && !el.closest("script,style") && el.closest("[translate]")?.getAttribute("translate") !== "no") nodes.push(walker.currentNode);
    }
    for (const n of nodes) {
      const font = document.createElement("font");
      n.replaceWith(font);
      font.append(Object.assign(document.createElement("font"), { textContent: n.data }));
    }
    return nodes.length;
  });
  await page.goto(`${L.BASE}/login`);
  await page.getByLabel("Email").waitFor({ timeout: 20000 });
  L.eq("TRADUCTOR: en el acceso no traduce nada", await translate(), 0);
  await page.getByLabel("Email").fill("nadie.traductor@example.com");
  await page.getByLabel("Contraseña", { exact: true }).fill("no-es-esta-clave-1");
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await L.checkEventually("TRADUCTOR: entrar con una contraseña mala da su mensaje (la pantalla no se cae)", async () => { const text = await bodyText(page); return [/incorrect/i.test(text) && !text.includes("Algo ha fallado"), text.slice(0, 200)]; });
  for (const path of ["/privacy", "/terms", "/licencia", "/presentacion"]) {
    await page.goto(`${L.BASE}${path}`);
    await page.locator("[translate=yes]").first().waitFor({ timeout: 20000 });
    // Con el texto de fábrica, las dos páginas legales también dicen de cuándo es (la política promete su fecha).
    if (path === "/privacy" || path === "/terms") L.eq(`LEGAL: ${path} enseña la fecha del texto de fábrica`, /^Última actualización: \d{1,2} de \p{L}+ de \d{4}$/u.test((await page.getByTestId("legal-updated").innerText()).trim()), true);
    const n = await translate();
    L.check(`TRADUCTOR: ${path} sí se puede traducir`, n > 5, String(n));
  }
  await ctx.close();
}

await L.closeBrowser(); await L.closeDb();
const failed = L.results.filter((r) => !r.pass);
console.log(`\n${L.results.length - failed.length}/${L.results.length} OK`);
for (const f of failed) console.log("FAIL", f.name, f.detail);
process.exitCode = failed.length ? 1 : 0;
