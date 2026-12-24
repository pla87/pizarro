// Administración → Ajustes → Instalación: cambiar después del asistente el nombre de la organización, el idioma por
// defecto y la zona horaria (antes solo se elegían en /setup). Contra PostgreSQL real.
import assert from "node:assert/strict";
import { after, describe, test } from "node:test";
import { flushLogs } from "../../src/lib/log";
import { db, expectFail, expectOk, FORBIDDEN, loginAs, logout, makeUser } from "./helpers";
import { saveAppIcon, saveAppShortName, saveInstallationSettings } from "../../src/actions/settings";
import { APP_ICON_KEY, APP_SHORT_NAME_KEY, FAILURE_TTL_MS, getAppIcon, getAppShortName } from "../../src/lib/app-icon";
import { appStateVersion } from "../../src/lib/edit-conflict";
import { getLocale } from "../../src/i18n/server";
import { getInstanceSettings, invalidateInstance } from "../../src/lib/instance";
import { appTimeZone } from "../../src/lib/format";

const cleanup = async () => {
  await db.appState.deleteMany({ where: { key: { startsWith: "instance." } } });
  invalidateInstance();
};
after(cleanup);

describe("ajustes de la instalación", () => {
  test("el administrador los cambia, se aplican al momento (sin esperar a la caché) y queda en el registro", async () => {
    await cleanup();
    const admin = await makeUser({ role: "ADMIN" });
    await loginAs(admin);
    // Se leen antes: la caché de 30 s tiene ya los valores de antes.
    assert.equal((await getInstanceSettings()).locale, "es");
    const { version, ...res } = expectOk(await saveInstallationSettings({ orgName: "  Acme Lda  ", locale: "en", timeZone: "Europe/Lisbon" }));
    assert.deepEqual(res, { orgName: "Acme Lda", locale: "en", timeZone: "Europe/Lisbon" });
    assert.equal(typeof version, "string");
    assert.deepEqual(await getInstanceSettings(), { orgName: "Acme Lda", locale: "en", timeZone: "Europe/Lisbon" });
    const prevTz = process.env.APP_TIMEZONE;
    delete process.env.APP_TIMEZONE;
    try {
      assert.equal(appTimeZone(), "Europe/Lisbon");
    } finally {
      if (prevTz !== undefined) process.env.APP_TIMEZONE = prevTz;
    }
    // Sin sesión, las pantallas salen ya en el idioma nuevo.
    logout();
    assert.equal(await getLocale(), "en");

    await flushLogs();
    const log = await db.appLog.findFirst({ where: { action: "settings.saveInstallationSettings", userId: admin.id }, orderBy: { createdAt: "desc" } });
    assert.equal(log?.message, "Cambió los ajustes de la instalación");
    assert.match(JSON.stringify(log?.details ?? {}), /Acme Lda/);
  });

  test("datos no válidos se rechazan sin cambiar nada", async () => {
    await cleanup();
    const admin = await makeUser({ role: "ADMIN" });
    await loginAs(admin);
    expectOk(await saveInstallationSettings({ orgName: "Acme", locale: "es", timeZone: "Europe/Madrid" }));
    expectFail(await saveInstallationSettings({ orgName: "   ", locale: "es", timeZone: "Europe/Madrid" }), /nombre de la organización/);
    expectFail(await saveInstallationSettings({ orgName: "x".repeat(81), locale: "es", timeZone: "Europe/Madrid" }), /nombre de la organización/);
    expectFail(await saveInstallationSettings({ orgName: "Acme", locale: "fr", timeZone: "Europe/Madrid" }), /Idioma no válido/);
    expectFail(await saveInstallationSettings({ orgName: "Acme", locale: "es", timeZone: "Marte/Olimpo" }), /Zona horaria no válida\. .*Europe\/Madrid/);
    assert.deepEqual(await getInstanceSettings(), { orgName: "Acme", locale: "es", timeZone: "Europe/Madrid" });
  });

  test("con APP_TIMEZONE la zona guardada no se toca (manda la variable)", async () => {
    await cleanup();
    const admin = await makeUser({ role: "ADMIN" });
    await loginAs(admin);
    expectOk(await saveInstallationSettings({ orgName: "Acme", locale: "es", timeZone: "Europe/Madrid" }));
    const prev = process.env.APP_TIMEZONE;
    process.env.APP_TIMEZONE = "America/Mexico_City";
    try {
      expectOk(await saveInstallationSettings({ orgName: "Acme 2", locale: "es", timeZone: "no-importa" }));
    } finally {
      if (prev === undefined) delete process.env.APP_TIMEZONE;
      else process.env.APP_TIMEZONE = prev;
    }
    assert.deepEqual(await getInstanceSettings(), { orgName: "Acme 2", locale: "es", timeZone: "Europe/Madrid" });
  });

  test("solo administradores", async () => {
    await cleanup();
    const member = await makeUser();
    await loginAs(member);
    expectFail(await saveInstallationSettings({ orgName: "Otra", locale: "en", timeZone: "UTC" }), FORBIDDEN);
    assert.equal((await getInstanceSettings()).orgName, "");
  });

  test("color del icono de la app: lo cambia un administrador, se ve al momento y queda en el registro", async () => {
    await cleanup();
    const admin = await makeUser({ role: "ADMIN" });
    await loginAs(admin);
    assert.equal(await getAppIcon(), "blue");
    assert.deepEqual(expectOk(await saveAppIcon("forest")), { accent: "forest" });
    assert.equal(await getAppIcon(), "forest");
    expectFail(await saveAppIcon("rojo"), /Color no válido/);
    assert.equal(await getAppIcon(), "forest");
    await flushLogs();
    const log = await db.appLog.findFirst({ where: { action: "settings.saveAppIcon", userId: admin.id, message: { startsWith: "Cambió" } }, orderBy: { createdAt: "desc" } });
    assert.deepEqual([log?.message, log?.messageEn], ["Cambió el color del icono de la app de Azul a Verde bosque", "Changed the app icon color from Blue to Forest green"]);
    // Un valor guardado que ya no existe (o estropeado) vuelve al azul.
    await db.appState.update({ where: { key: APP_ICON_KEY }, data: { value: "morado" } });
    assert.equal(await getAppIcon(Date.now() + 60_000), "blue"); // pasada la memoria de 30 s
  });

  test("color del icono de la app: si la consulta falla, el azul se guarda unos segundos y no se reintenta en cada petición", async () => {
    await cleanup();
    const real = db.appState.findUnique;
    let calls = 0;
    const patched = db.appState as unknown as { findUnique: unknown };
    patched.findUnique = () => { calls++; throw new Error("sin base de datos"); };
    try {
      const t0 = Date.now() + 10 * 60_000; // fuera de la memoria que dejaron las pruebas anteriores
      assert.equal(await getAppIcon(t0), "blue");
      assert.equal(await getAppIcon(t0 + 2_000), "blue");
      assert.equal(calls, 1);
      assert.equal(await getAppIcon(t0 + FAILURE_TTL_MS + 1), "blue"); // pasados unos segundos, vuelve a intentarlo
      assert.equal(calls, 2);
    } finally {
      patched.findUnique = real;
    }
    assert.equal(await getAppIcon(Date.now() + 20 * 60_000), "blue");
  });

  test("si la consulta falla, siguen los últimos valores leídos: ni otro nombre, ni otro idioma, ni otro icono", async () => {
    await cleanup();
    await loginAs(await makeUser({ role: "ADMIN" }));
    expectOk(await saveInstallationSettings({ orgName: "Acme", locale: "en", timeZone: "Europe/Lisbon" }));
    expectOk(await saveAppIcon("forest"));
    expectOk(await saveAppShortName("Acme IT", await appStateVersion([APP_SHORT_NAME_KEY])));
    const read = async (at: number) => [await getInstanceSettings(at), await getAppIcon(at), await getAppShortName(at)];
    const now = Date.now();
    const before = await read(now);
    assert.deepEqual(before.slice(1), ["forest", "Acme IT"]);
    const real = { findUnique: db.appState.findUnique, findMany: db.appState.findMany };
    const patched = db.appState as unknown as { findUnique: unknown; findMany: unknown };
    patched.findUnique = patched.findMany = () => { throw new Error("sin base de datos"); };
    try {
      assert.deepEqual(await read(now + 60_000), before);
      assert.deepEqual(await read(now + 60_000 + FAILURE_TTL_MS + 1), before, "también al segundo fallo");
    } finally {
      Object.assign(patched, real);
    }
    // Guardar también vacía la memoria, que se quedó con horas del futuro.
    expectOk(await saveAppIcon("blue"));
    expectOk(await saveAppShortName("", await appStateVersion([APP_SHORT_NAME_KEY])));
    await cleanup();
  });

  test("nombre bajo el icono: etiqueta propia de hasta 12 caracteres, vacía vuelve a la automática, sin pisar a otro administrador", async () => {
    await cleanup();
    await loginAs(await makeUser({ role: "ADMIN" }));
    const opened = await appStateVersion([APP_SHORT_NAME_KEY]);
    const saved = expectOk(await saveAppShortName("  Pruebas   de IT y más ", opened));
    assert.equal(saved.shortName, "Pruebas de I");
    assert.equal(await getAppShortName(), "Pruebas de I");
    await flushLogs();
    const log = await db.appLog.findFirst({ where: { action: "settings.saveAppShortName", message: { startsWith: "Cambió" } }, orderBy: { createdAt: "desc" } });
    assert.equal(log?.messageEn, "Changed the name under the app icon from “automatic” to “Pruebas de I”");
    // Otro administrador con la página abierta desde antes: aviso, sin cambios.
    const other = await saveAppShortName("Otra", opened);
    assert.equal(other.ok, false);
    assert.equal(!other.ok && other.code, "edit_conflict");
    assert.equal(await getAppShortName(), "Pruebas de I");
    // Vacía: se borra y vuelve la automática.
    expectOk(await saveAppShortName("   ", saved.version));
    assert.equal(await db.appState.findUnique({ where: { key: APP_SHORT_NAME_KEY } }), null);
    assert.equal(await getAppShortName(), "");
    // Un NUL (que PostgreSQL no admite en un texto) o un control de dirección se quitan: se guarda sin error.
    const clean = expectOk(await saveAppShortName("Ca\u0000sa‮", await appStateVersion([APP_SHORT_NAME_KEY])));
    assert.equal(clean.shortName, "Casa");
    assert.equal(await getAppShortName(), "Casa");
    expectFail(await saveAppShortName(123 as unknown as string), /Datos no válidos/);
    await loginAs(await makeUser());
    expectFail(await saveAppShortName("Miembro"), FORBIDDEN);
  });

  test("color del icono de la app: solo administradores", async () => {
    await cleanup();
    await loginAs(await makeUser());
    expectFail(await saveAppIcon("sienna"), FORBIDDEN);
    assert.equal(await db.appState.findUnique({ where: { key: APP_ICON_KEY } }), null);
  });
});
