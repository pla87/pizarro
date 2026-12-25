// Lógica pura del asistente de primer arranque: cuándo está pendiente, código de un solo uso y ajustes.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { NextRequest } from "next/server";
import { proxy } from "../src/proxy";
import { AUTH_LINK_HEADER } from "../src/lib/auth-link-path";
import { setupLocale } from "../src/lib/landing-locale";
import { envTimeZone, formatDate, resolveTimeZone, validTimeZone } from "../src/lib/format";
import { parseInstance } from "../src/lib/instance-core";
import {
  SETUP_CODE_TTL_MS,
  generateSetupCode,
  hashSetupCode,
  normalizeSetupCode,
  parseSetupEmail,
  parseStoredCode,
  setupCodeSource,
  setupPending,
  verifySetupCode,
} from "../src/lib/setup-core";
import { browserTimeZone, parseSetupDraft, setupDraftJson, type SetupDraft } from "../src/lib/setup-draft";
import { timeZoneOptions } from "../src/lib/time-zones";

describe("setupPending", () => {
  test("pendiente solo sin usuarios y sin SEED_ADMIN_*", () => {
    assert.equal(setupPending(0, {}), true);
    assert.equal(setupPending(1, {}), false);
    assert.equal(setupPending(0, { SEED_ADMIN_EMAIL: "a@example.com", SEED_ADMIN_PASSWORD: "una-clave-larga" }), false);
  });
  test("con solo una de las dos variables SEED sigue pendiente (el seed no crearía nada)", () => {
    assert.equal(setupPending(0, { SEED_ADMIN_EMAIL: "a@example.com" }), true);
    assert.equal(setupPending(0, { SEED_ADMIN_PASSWORD: "una-clave-larga" }), true);
    assert.equal(setupPending(0, { SEED_ADMIN_EMAIL: "  ", SEED_ADMIN_PASSWORD: "x" }), true);
  });
});

describe("código de configuración", () => {
  test("formato XXXX-XXXX sin caracteres ambiguos y distinto cada vez", () => {
    const codes = new Set(Array.from({ length: 50 }, generateSetupCode));
    assert.equal(codes.size, 50);
    for (const c of codes) assert.match(c, /^[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}$/);
  });

  test("se guarda con hash: el valor guardado no contiene el código", () => {
    const code = "ABCD-EFGH";
    const stored = hashSetupCode(code, 1000);
    assert.ok(!JSON.stringify(stored).includes("ABCDEFGH"));
    assert.equal(stored.expiresAt, 1000 + SETUP_CODE_TTL_MS);
    assert.match(stored.hash, /^[0-9a-f]{64}$/);
    // La sal hace que el mismo código dé hashes distintos.
    assert.notEqual(hashSetupCode(code).hash, hashSetupCode(code).hash);
  });

  test("verifica ignorando mayúsculas, guion y espacios; rechaza otros", () => {
    const stored = hashSetupCode("ABCD-EFGH", 0);
    assert.equal(verifySetupCode("ABCD-EFGH", stored, 1), true);
    assert.equal(verifySetupCode("abcd efgh", stored, 1), true);
    assert.equal(verifySetupCode("ABCDEFGH", stored, 1), true);
    assert.equal(verifySetupCode("ABCD-EFGJ", stored, 1), false);
    assert.equal(verifySetupCode("", stored, 1), false);
    assert.equal(verifySetupCode("----", stored, 1), false);
    assert.equal(verifySetupCode("ABCD-EFGH", null, 1), false);
  });

  test("caduca a las 24 horas", () => {
    const stored = hashSetupCode("ABCD-EFGH", 0);
    assert.equal(verifySetupCode("ABCD-EFGH", stored, SETUP_CODE_TTL_MS), true);
    assert.equal(verifySetupCode("ABCD-EFGH", stored, SETUP_CODE_TTL_MS + 1), false);
  });

  test("SETUP_TOKEN también vale (mínimo 8 caracteres), incluso caducado el código", () => {
    const stored = hashSetupCode("ABCD-EFGH", 0);
    const late = SETUP_CODE_TTL_MS * 2;
    assert.equal(verifySetupCode("mi-token-secreto", stored, late, "mi-token-secreto"), true);
    assert.equal(verifySetupCode("mi-token-secreto", null, late, "mi-token-secreto"), true);
    assert.equal(verifySetupCode("otro-token-mas", stored, 1, "mi-token-secreto"), false);
    // Un token demasiado corto no se acepta (evita un SETUP_TOKEN=1 olvidado).
    assert.equal(verifySetupCode("abc", null, 1, "abc"), false);
    assert.equal(verifySetupCode("x", stored, 1, ""), false);
  });

  test("normalize y parseStoredCode", () => {
    assert.equal(normalizeSetupCode(" ab-cd 12 "), "ABCD12");
    const stored = hashSetupCode("ABCD-EFGH", 5);
    assert.deepEqual(parseStoredCode(JSON.stringify(stored)), stored);
    for (const bad of [null, undefined, "", "no json", "{}", '{"salt":1,"hash":"x","expiresAt":2}']) assert.equal(parseStoredCode(bad as string | null), null);
  });
});

describe("ajustes de la instalación", () => {
  test("APP_TIMEZONE gana al valor guardado y este a Europe/Madrid", () => {
    assert.equal(resolveTimeZone("America/Mexico_City", "Asia/Tokyo"), "America/Mexico_City");
    assert.equal(resolveTimeZone(undefined, "Asia/Tokyo"), "Asia/Tokyo");
    assert.equal(resolveTimeZone("", ""), "Europe/Madrid");
    assert.equal(resolveTimeZone(undefined, undefined), "Europe/Madrid");
  });

  test("una zona mal escrita no se usa: ni en la variable, ni en lo guardado ni en data-tz", () => {
    const warned: string[] = [];
    const warn = (tz: string) => warned.push(tz);
    assert.equal(resolveTimeZone("Europe/Madird", "Asia/Tokyo", warn), "Asia/Tokyo");
    assert.equal(resolveTimeZone("Europe/Madird", "Mars/Olympus", warn), "Europe/Madrid");
    assert.equal(resolveTimeZone(" America/Lima ", undefined, warn), "America/Lima");
    assert.equal(resolveTimeZone(undefined, "No/Existe", warn), "Europe/Madrid");
    assert.deepEqual(warned, ["Europe/Madird", "Europe/Madird"]);
    assert.equal(envTimeZone({ APP_TIMEZONE: "Europe/Madird" }), null);
    assert.equal(envTimeZone({ APP_TIMEZONE: "" }), null);
    assert.equal(envTimeZone({}), null);
    assert.equal(envTimeZone({ APP_TIMEZONE: "Europe/Lisbon" }), "Europe/Lisbon");
    // Con la variable mal escrita, formatear una fecha no lanza RangeError (antes tumbaba cada página).
    const prev = process.env.APP_TIMEZONE;
    process.env.APP_TIMEZONE = "Europe/Madird";
    const origWarn = console.warn;
    console.warn = () => {};
    try {
      assert.equal(formatDate(new Date("2026-03-01T12:00:00Z"), "date"), "1 mar 2026");
    } finally {
      console.warn = origWarn;
      if (prev === undefined) delete process.env.APP_TIMEZONE;
      else process.env.APP_TIMEZONE = prev;
    }
  });

  test("parseInstance descarta valores no válidos", () => {
    assert.deepEqual(parseInstance([]), { orgName: "", locale: "es", timeZone: "" });
    assert.deepEqual(
      parseInstance([
        { key: "instance.orgName", value: " Acme " },
        { key: "instance.locale", value: "en" },
        { key: "instance.timeZone", value: "Europe/Lisbon" },
      ]),
      { orgName: "Acme", locale: "en", timeZone: "Europe/Lisbon" },
    );
    assert.equal(parseInstance([{ key: "instance.timeZone", value: "No/Existe" }]).timeZone, "");
    assert.equal(parseInstance([{ key: "instance.locale", value: "fr" }]).locale, "es");
  });

  test("validTimeZone", () => {
    assert.equal(validTimeZone("Europe/Madrid"), true);
    assert.equal(validTimeZone("UTC"), true);
    assert.equal(validTimeZone("Mars/Olympus"), false);
  });
});

describe("parseSetupEmail (email del administrador y de prueba)", () => {
  test("acepta direcciones normales y las normaliza como el resto de la app", () => {
    assert.equal(parseSetupEmail("  Admin@Example.com "), "admin@example.com");
    assert.equal(parseSetupEmail("nombre.apellido+avisos@sub.example.com"), "nombre.apellido+avisos@sub.example.com");
  });
  test("rechaza comillas, < > ; y espacios en la parte local (podrían colar destinatarios en la cabecera To)", () => {
    for (const bad of ['"a"@example.com', '"a b"@example.com', "a>b@example.com", "a<b@example.com", "a;b@example.com", "x@example.com;y@example.com", "a b@example.com", "a@example.com>"]) {
      assert.equal(parseSetupEmail(bad), null, bad);
    }
  });
  test("rechaza lo que no es un email y lo demasiado largo", () => {
    for (const bad of ["", "admin", "admin@", "@example.com", "admin@example", null, undefined, 42, `${"a".repeat(195)}@example.com`]) {
      assert.equal(parseSetupEmail(bad), null, String(bad));
    }
  });
});

describe("setupCodeSource (dónde ver el código del asistente)", () => {
  test("Railway manda; si no, lo que fija el arranque (start.sh o start-local.mjs)", () => {
    assert.equal(setupCodeSource({ RAILWAY_ENVIRONMENT: "production", PIZARRO_LAUNCHER: "docker" }), "railway");
    assert.equal(setupCodeSource({ RAILWAY_PROJECT_ID: "x" }), "railway");
    assert.equal(setupCodeSource({ PIZARRO_LAUNCHER: "npm" }), "npm");
    assert.equal(setupCodeSource({ PIZARRO_LAUNCHER: "docker" }), "docker");
    assert.equal(setupCodeSource({}), "unknown");
  });

  test("Render y Fly.io (con la imagen de Docker): manda la plataforma sobre PIZARRO_LAUNCHER", () => {
    assert.equal(setupCodeSource({ RENDER: "true", PIZARRO_LAUNCHER: "docker" }), "render");
    assert.equal(setupCodeSource({ RENDER_SERVICE_ID: "srv-x" }), "render");
    assert.equal(setupCodeSource({ FLY_APP_NAME: "pizarro", PIZARRO_LAUNCHER: "docker" }), "fly");
    assert.equal(setupCodeSource({ FLY_MACHINE_ID: "x" }), "fly");
  });
});

describe("idioma del asistente de instalación", () => {
  test("el del navegador: español si lo prefiere, inglés si prefiere otro", () => {
    assert.equal(setupLocale("es-ES,es;q=0.9,en;q=0.8"), "es");
    assert.equal(setupLocale("en-GB,en;q=0.9"), "en");
    assert.equal(setupLocale("de-DE,de;q=0.9"), "en", "uno que Pizarro no tiene");
    assert.equal(setupLocale("fr-FR,fr;q=0.9,es;q=0.5"), "es", "el primero que sí tiene");
    assert.equal(setupLocale(null), "es");
    assert.equal(setupLocale("*"), "es");
  });

  test("el proxy marca solo las peticiones a /setup (una marca que traiga el navegador no vale)", async () => {
    const marked = async (path: string, extra: Record<string, string> = {}) => {
      const res = await proxy(new NextRequest(`http://localhost${path}`, { headers: extra }));
      return res.headers.get(`x-middleware-request-${AUTH_LINK_HEADER}`);
    };
    assert.equal(await marked("/setup"), "/setup");
    assert.equal(await marked("/login", { [AUTH_LINK_HEADER]: "/setup" }), null);
  });
});

describe("recargar el asistente a medias", () => {
  const zones = timeZoneOptions(Intl.supportedValuesOf("timeZone"));
  const draft: SetupDraft = { step: 3, lang: "en", orgName: "Acme", timeZone: "Europe/Lisbon", adminName: "Ada", adminEmail: "ada@example.com" };

  test("se recupera lo escrito y el paso; con la contraseña ya escrita se vuelve al 3, donde se pide", () => {
    assert.deepEqual(parseSetupDraft(setupDraftJson(draft), zones), draft);
    assert.equal(parseSetupDraft(setupDraftJson({ ...draft, step: 4 }), zones)?.step, 3);
    assert.equal(parseSetupDraft(setupDraftJson({ ...draft, timeZone: null }), zones)?.timeZone, null, "sin elegir: la propuesta");
  });

  test("ni el código ni la contraseña se guardan, aunque se pasen", () => {
    const json = setupDraftJson({ ...draft, code: "ABCD-EFGH", adminPassword: "una-clave-larga" } as SetupDraft);
    assert.deepEqual(Object.keys(JSON.parse(json)).sort(), ["adminEmail", "adminName", "lang", "orgName", "step", "timeZone"]);
    assert.doesNotMatch(json, /ABCD|clave/);
  });

  test("nada, algo roto o el paso 1 no recuperan nada; una zona que no existe no vale", () => {
    for (const raw of [null, "", "{", "null", "3", "{}", '{"step":1}', '{"step":"3"}']) assert.equal(parseSetupDraft(raw, zones), null, String(raw));
    assert.deepEqual(parseSetupDraft('{"step":2,"orgName":7,"timeZone":"Marte/Olimpo"}', zones), { step: 2, lang: "es", orgName: "", timeZone: null, adminName: "", adminEmail: "" });
  });

  test("la zona propuesta es la del navegador, con su nombre actual y solo si está en la lista", (t) => {
    let timeZone = "America/Bogota";
    t.mock.method(Intl, "DateTimeFormat", () => ({ resolvedOptions: () => ({ timeZone }) }) as unknown as Intl.DateTimeFormat);
    assert.equal(browserTimeZone(zones), "America/Bogota");
    timeZone = "Asia/Calcutta";
    assert.equal(browserTimeZone(zones), "Asia/Kolkata");
    timeZone = "Etc/Unknown";
    assert.equal(browserTimeZone(zones), null);
  });
});
