// Asistente de primer arranque contra PostgreSQL real: código en AppState, creación del administrador y bloqueo de una segunda ejecución.
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { db, logout } from "./helpers";
import { getLocale } from "../../src/i18n/server";
import { AUTH_LINK_HEADER } from "../../src/lib/auth-link-path";
import { verifyPassword } from "../../src/lib/password";
import { SETUP_CODE_KEY, announceSetup, checkSetupCode, completeSetup, isSetupPending, resetSetupCache, type SetupInput } from "../../src/lib/setup";
import { parseStoredCode } from "../../src/lib/setup-core";
import { seed } from "../../src/lib/seed";

const ENV = { APP_URL: "https://pizarro.example.com" } as Record<string, string | undefined>;

const input = (code: string, over: Partial<SetupInput> = {}): SetupInput => ({
  code,
  orgName: "Acme",
  locale: "en",
  timeZone: "Europe/Lisbon",
  adminName: "Admin Uno",
  adminEmail: "Primero@Example.com",
  adminPassword: "una-clave-larga-1",
  ...over,
});

const cleanup = async () => {
  await db.user.deleteMany();
  await db.project.deleteMany();
  await db.appState.deleteMany({ where: { OR: [{ key: SETUP_CODE_KEY }, { key: { startsWith: "instance." } }, { key: "exampleProjectSeeded" }] } });
  resetSetupCache();
};

// Estos tests necesitan una instalación sin usuarios: los demás ficheros de tests/db crean los suyos.
before(cleanup);
after(cleanup);

describe("asistente de primer arranque", () => {
  test("sin usuarios, /setup sale en el idioma del navegador (textos, <html lang> y descripción salen de getLocale)", async () => {
    const request = (globalThis as unknown as { __pzTestRequest: { headers?: Record<string, string> } }).__pzTestRequest;
    logout();
    // Con las variables SEED_ADMIN_* (las del .env de desarrollo) el asistente no está pendiente.
    const { SEED_ADMIN_EMAIL, SEED_ADMIN_PASSWORD } = process.env;
    delete process.env.SEED_ADMIN_EMAIL;
    delete process.env.SEED_ADMIN_PASSWORD;
    try {
      request.headers = { [AUTH_LINK_HEADER]: "/setup", "accept-language": "en-US,en;q=0.9" };
      assert.equal(await getLocale(), "en");
      request.headers = { [AUTH_LINK_HEADER]: "/setup", "accept-language": "es-ES" };
      assert.equal(await getLocale(), "es");
      // Fuera del asistente, el de la instalación.
      request.headers = { "accept-language": "en-US" };
      assert.equal(await getLocale(), "es");
    } finally {
      delete request.headers;
      if (SEED_ADMIN_EMAIL !== undefined) process.env.SEED_ADMIN_EMAIL = SEED_ADMIN_EMAIL;
      if (SEED_ADMIN_PASSWORD !== undefined) process.env.SEED_ADMIN_PASSWORD = SEED_ADMIN_PASSWORD;
    }
  });

  test("sin usuarios y sin SEED_ADMIN_* está pendiente; con SEED_ADMIN_* no", async () => {
    assert.equal(await isSetupPending(db, ENV), true);
    assert.equal(await isSetupPending(db, { ...ENV, SEED_ADMIN_EMAIL: "a@example.com", SEED_ADMIN_PASSWORD: "una-clave-larga" }), false);
  });

  test("SEED_ADMIN_* pide lo mismo que el asistente: con un email o una contraseña que no valen, el arranque lo dice y no crea la cuenta", async () => {
    const saved = { ...process.env };
    const run = (email: string, password: string) => {
      Object.assign(process.env, { SEED_ADMIN_EMAIL: email, SEED_ADMIN_PASSWORD: password });
      return seed(db, () => {});
    };
    try {
      await assert.rejects(run("ana", "una-clave-larga"), /SEED_ADMIN_EMAIL no es un email válido/);
      await assert.rejects(run("ana@example.com", "corta"), /SEED_ADMIN_PASSWORD no vale: .*al menos 10/);
      await assert.rejects(run("ana@example.com", "x".repeat(250)), /SEED_ADMIN_PASSWORD no vale: .*demasiado larga/);
      assert.equal(await db.user.count(), 0);
      // Entre comillas (docker --env-file), vale igual.
      await run('"Ana@Example.com"', "una-clave-larga");
      assert.deepEqual((await db.user.findMany({ select: { email: true } })).map((u) => u.email), ["ana@example.com"]);
    } finally {
      for (const k of ["SEED_ADMIN_EMAIL", "SEED_ADMIN_PASSWORD"]) if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k];
      await cleanup();
    }
  });

  test("el arranque imprime el código, lo guarda con hash y lo regenera cada vez", async () => {
    const lines: string[] = [];
    const code1 = await announceSetup(db, (m) => lines.push(m), ENV);
    assert.match(code1 ?? "", /^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    assert.ok(lines.some((l) => l.includes(`Abre https://pizarro.example.com/setup e introduce el código: ${code1}`)));
    const row = await db.appState.findUniqueOrThrow({ where: { key: SETUP_CODE_KEY } });
    assert.ok(!row.value.includes(code1!.replace("-", "")));
    const stored = parseStoredCode(row.value)!;
    assert.ok(stored.expiresAt > Date.now() + 23 * 3600_000 && stored.expiresAt <= Date.now() + 24 * 3600_000);

    const code2 = await announceSetup(db, () => {}, ENV);
    assert.notEqual(code1, code2);
    assert.equal(await checkSetupCode(db, code1!, Date.now(), ENV), false, "el código anterior deja de valer");
    assert.equal(await checkSetupCode(db, code2!, Date.now(), ENV), true);
    assert.equal(await checkSetupCode(db, code2!, Date.now() + 25 * 3600_000, ENV), false, "caducado");
    assert.equal(await checkSetupCode(db, "OTRO-CODE", Date.now(), ENV), false);
  });

  test("en Railway sin APP_URL, el enlace del log usa la dirección pública de Railway", async () => {
    const lines: string[] = [];
    const code = await announceSetup(db, (m) => lines.push(m), { RAILWAY_PUBLIC_DOMAIN: "pizarro-production.up.railway.app" });
    assert.ok(lines.some((l) => l.includes(`Abre https://pizarro-production.up.railway.app/setup e introduce el código: ${code}`)), lines.join("\n"));
  });

  test("SETUP_TOKEN: el log solo dice que vale si es así; con menos de 8 caracteres, avisa", async () => {
    const boot = async (SETUP_TOKEN: string) => {
      const lines: string[] = [];
      await announceSetup(db, (m) => lines.push(m), { ...ENV, SETUP_TOKEN });
      return lines.filter((l) => l.includes("SETUP_TOKEN"));
    };
    assert.deepEqual(await boot("abc123"), ["[setup] SETUP_TOKEN no se usa: tiene menos de 8 caracteres."]);
    assert.equal(await checkSetupCode(db, "abc123", Date.now(), { ...ENV, SETUP_TOKEN: "abc123" }), false);
    assert.deepEqual(await boot("abc12345"), ["[setup] También vale el valor de SETUP_TOKEN."]);
    assert.equal(await checkSetupCode(db, "abc12345", Date.now(), { ...ENV, SETUP_TOKEN: "abc12345" }), true);
  });

  test("un código incorrecto no crea nada", async () => {
    await assert.rejects(completeSetup(db, input("AAAA-AAAA"), ENV), /código/);
    assert.equal(await db.user.count(), 0);
  });

  test("datos no válidos se rechazan antes de crear nada", async () => {
    const code = (await announceSetup(db, () => {}, ENV))!;
    await assert.rejects(completeSetup(db, input(code, { adminPassword: "corta" }), ENV), /10 caracteres/);
    await assert.rejects(completeSetup(db, input(code, { adminEmail: "no-es-email" }), ENV), /email/);
    await assert.rejects(completeSetup(db, input(code, { timeZone: "Mars/Olympus" }), ENV), /Zona horaria/);
    await assert.rejects(completeSetup(db, input(code, { orgName: "  " }), ENV), /organización/);
    assert.equal(await db.user.count(), 0);
  });

  test("dos finalizaciones a la vez: solo se crea un administrador", async () => {
    const code = (await announceSetup(db, () => {}, ENV))!;
    const results = await Promise.allSettled([
      completeSetup(db, input(code, { adminEmail: "a@example.com" }), ENV),
      completeSetup(db, input(code, { adminEmail: "b@example.com" }), ENV),
    ]);
    assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
    assert.equal(await db.user.count(), 1);
    // Se deshace para comprobar el flujo completo en limpio.
    await cleanup();
  });

  test("la finalización crea el administrador, guarda los ajustes y borra el código", async () => {
    const code = (await announceSetup(db, () => {}, ENV))!;
    const { adminId } = await completeSetup(db, input(code), ENV);
    const admin = await db.user.findUniqueOrThrow({ where: { id: adminId }, include: { releaseTemplates: true } });
    assert.equal(admin.role, "ADMIN");
    assert.equal(admin.email, "primero@example.com");
    assert.equal(admin.name, "Admin Uno");
    assert.equal(admin.locale, "EN");
    assert.equal(admin.mustChangePassword, false);
    assert.equal(admin.twoFactorMethod, null, "el segundo paso se configura en el primer acceso");
    assert.equal(await verifyPassword("una-clave-larga-1", admin.passwordHash), true);
    assert.equal(admin.releaseTemplates.length, 2);

    const state = Object.fromEntries((await db.appState.findMany({ where: { key: { startsWith: "instance." } } })).map((r) => [r.key, r.value]));
    assert.deepEqual(state, { "instance.orgName": "Acme", "instance.locale": "en", "instance.timeZone": "Europe/Lisbon" });
    assert.equal(await db.appState.count({ where: { key: SETUP_CODE_KEY } }), 0, "el código se borra");
    assert.equal(await db.project.count(), 1, "proyecto de ejemplo como con el seed");
    // Instalación en inglés: el proyecto de ejemplo y las plantillas del administrador, también en inglés y sin jerga.
    const project = await db.project.findFirstOrThrow({ include: { columns: true, labels: true, tasks: { include: { subtasks: true } }, deliverables: true } });
    assert.equal(project.name, "Example project");
    assert.doesNotMatch(project.description, /seed/i);
    assert.match(project.description, /trying out Pizarro/);
    assert.ok(project.columns.some((c) => c.name === "In progress"), "columnas en inglés");
    assert.ok(project.labels.some((l) => l.name === "Urgent"));
    assert.equal(project.deliverables[0]?.name, "Closed beta");
    assert.ok(project.tasks.some((t) => t.title === "Data export screen" && t.subtasks.map((s) => s.title).join() === "Design,Implementation,Testing"));
    assert.deepEqual(admin.releaseTemplates.map((r) => r.name).sort(), ["AI context", "Release checklist"]);
    // Si después se borran todos los proyectos, un reinicio (el seed del arranque) no vuelve a crear el de ejemplo.
    await db.project.deleteMany();
    await seed(db, () => {});
    assert.equal(await db.project.count(), 0, "el ejemplo no reaparece");
  });

  test("si el primer arranque se corta al crear el ejemplo, no queda a medias y el siguiente lo crea entero", async () => {
    await db.appState.deleteMany({ where: { key: "exampleProjectSeeded" } });
    // Falla en la tercera tarea (la que lleva subtareas), con el proyecto y dos tareas ya creados.
    await db.$executeRawUnsafe(`CREATE FUNCTION pz_corte() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'corte'; END $$`);
    await db.$executeRawUnsafe(`CREATE TRIGGER pz_corte BEFORE INSERT ON "Subtask" FOR EACH ROW EXECUTE FUNCTION pz_corte()`);
    try {
      await assert.rejects(seed(db, () => {}), /corte/);
    } finally {
      await db.$executeRawUnsafe("DROP FUNCTION pz_corte() CASCADE");
    }
    assert.equal(await db.project.count(), 0);
    await seed(db, () => {});
    assert.deepEqual([await db.project.count(), await db.task.count(), await db.subtask.count()], [1, 6, 3]);
    await db.project.deleteMany();
  });

  test("una segunda ejecución se bloquea (también con el código válido o SETUP_TOKEN)", async () => {
    assert.equal(await isSetupPending(db, ENV), false);
    const env = { ...ENV, SETUP_TOKEN: "token-de-prueba-123" };
    await assert.rejects(completeSetup(db, input("token-de-prueba-123", { adminEmail: "otro@example.com" }), env), /ya está configurada/);
    // Aunque el estado en memoria no lo supiera, la comprobación dentro de la transacción lo impide.
    resetSetupCache();
    await assert.rejects(completeSetup(db, input("token-de-prueba-123", { adminEmail: "otro@example.com" }), env), /ya está configurada/);
    assert.equal(await db.user.count(), 1);
    // Un nuevo arranque con usuarios no deja ningún código vivo.
    await db.appState.create({ data: { key: SETUP_CODE_KEY, value: "{}" } });
    assert.equal(await announceSetup(db, () => {}, ENV), null);
    assert.equal(await db.appState.count({ where: { key: SETUP_CODE_KEY } }), 0);
  });
});
