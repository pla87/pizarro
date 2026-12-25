import assert from "node:assert/strict";
import { configWarnings } from "../src/lib/doctor-core";
import { describe, test } from "node:test";
import { makeT } from "../src/i18n/core";
import {
  emailCodeWarning, envMailConfig, formatFrom, withSenderName, GMAIL_PRESET, isLocalSmtpHost, parseMailSettings, resolveMailConfig, sanitizeSmtpError, smtpErrorHint, smtpPlaintextAllowed, validateMailSettings, EMPTY_MAIL_SETTINGS,
} from "../src/lib/mail-settings-core";

const saved = { ...EMPTY_MAIL_SETTINGS, host: "smtp.example.com", port: 587, secure: false, user: "u@example.com", fromName: "Pizarro", fromAddress: "p@example.com", hasPassword: true };

describe("ajustes de email (parte pura)", () => {
  test("desactivar el email: se dice quién entra con un código por email y se quedaría fuera", () => {
    const es = makeT("es");
    assert.equal(emailCodeWarning({ count: 0, me: false }, es), "");
    assert.match(emailCodeWarning({ count: 1, me: true }, es), /^Tú entras con un código .* no podrás volver a entrar\. Antes hay que cambiar a la app de autenticación/);
    assert.match(emailCodeWarning({ count: 1, me: false }, es), /^1 persona entra /);
    assert.match(emailCodeWarning({ count: 3, me: true }, es), /^3 personas, y tú entre ellas, /);
    assert.match(emailCodeWarning({ count: 3, me: false }, makeT("en")), /^3 people sign in with a code sent by email/);
  });

  test("preajuste de Gmail", () => {
    assert.deepEqual({ ...GMAIL_PRESET }, { host: "smtp.gmail.com", port: 465, secure: true });
  });

  test("precedencia: SMTP_* del servidor gana a lo guardado", () => {
    const env = { SMTP_HOST: "smtp.srv.example", SMTP_FROM: "a@example.com", SMTP_PORT: "465", SMTP_PASS: "e" };
    assert.equal(envMailConfig({ SMTP_HOST: "x" }), null);
    const cfg = resolveMailConfig(env, saved, "bd");
    assert.equal(cfg.source, "env");
    assert.equal(cfg.host, "smtp.srv.example");
    assert.equal(cfg.pass, "e");
    assert.equal(cfg.secure, true);
    const db = resolveMailConfig({}, saved, "bd");
    assert.equal(db.source, "db");
    assert.equal(db.pass, "bd");
    assert.equal(db.requireTLS, true);
    assert.equal(db.from, '"Pizarro" <p@example.com>');
    assert.equal(resolveMailConfig({}, EMPTY_MAIL_SETTINGS, "").source, "none");
  });

  test("SMTP_* sin el puerto 465: STARTTLS obligatorio, salvo servidor local o SMTP_ALLOW_PLAINTEXT", () => {
    const base = { SMTP_HOST: "smtp.srv.example", SMTP_FROM: "a@example.com" };
    const tls = (env: Record<string, string>) => {
      const c = envMailConfig({ ...base, ...env })!;
      return { secure: c.secure, requireTLS: c.requireTLS };
    };
    // 465 (o sin puerto): TLS directo.
    assert.deepEqual(tls({ SMTP_PORT: "465" }), { secure: true, requireTLS: false });
    assert.deepEqual(tls({}), { secure: true, requireTLS: false });
    assert.deepEqual(tls({ SMTP_PORT: "465", SMTP_ALLOW_PLAINTEXT: "1" }), { secure: true, requireTLS: false });
    // 587 o 25 hacia otro servidor: no se baja a texto plano.
    assert.deepEqual(tls({ SMTP_PORT: "587" }), { secure: false, requireTLS: true });
    assert.deepEqual(tls({ SMTP_PORT: "25" }), { secure: false, requireTLS: true });
    // Un valor que no es «1»/«true» no lo permite.
    for (const v of ["0", "false", "", "yes", "2"]) assert.equal(tls({ SMTP_PORT: "587", SMTP_ALLOW_PLAINTEXT: v }).requireTLS, true, v);
    for (const v of ["1", "true", " TRUE "]) assert.equal(tls({ SMTP_PORT: "587", SMTP_ALLOW_PLAINTEXT: v }).requireTLS, false, v);
    // Servidor local: puede ir sin cifrar.
    for (const host of ["localhost", "LOCALHOST", "127.0.0.1", "::1", "[::1]"]) {
      assert.equal(envMailConfig({ ...base, SMTP_HOST: host, SMTP_PORT: "25" })!.requireTLS, false, host);
    }
    for (const host of ["localhost.example.com", "127.0.0.2.example.com", "mail"]) {
      assert.equal(envMailConfig({ ...base, SMTP_HOST: host, SMTP_PORT: "25" })!.requireTLS, true, host);
    }
    assert.equal(isLocalSmtpHost(" localhost "), true);
    assert.equal(smtpPlaintextAllowed({}), false);
  });

  test("lee los ajustes guardados con valores por defecto sensatos", () => {
    const s = parseMailSettings([{ key: "mail.host", value: " smtp.example.com " }, { key: "mail.port", value: "abc" }, { key: "mail.passEnc", value: "v2.x" }]);
    assert.equal(s.host, "smtp.example.com");
    assert.equal(s.port, 465);
    assert.equal(s.secure, true);
    assert.equal(s.hasPassword, true);
  });

  test("el nombre del remitente no puede inyectar cabeceras", () => {
    assert.equal(formatFrom('Evil"\r\nBcc: x@example.com <', "p@example.com"), '"Evil Bcc: x@example.com" <p@example.com>');
    assert.equal(formatFrom("", "p@example.com"), "p@example.com");
  });

  test("remitente sin nombre: el de la organización o «Pizarro»; con nombre, no se toca", () => {
    assert.equal(withSenderName("p@example.com", "Acme"), '"Acme" <p@example.com>');
    assert.equal(withSenderName("p@example.com", "  "), '"Pizarro" <p@example.com>');
    assert.equal(withSenderName('"Soporte" <p@example.com>', "Acme"), '"Soporte" <p@example.com>');
    assert.equal(withSenderName("Soporte <p@example.com>", "Acme"), "Soporte <p@example.com>");
    assert.equal(withSenderName("", "Acme"), "");
    // El nombre de la organización tampoco puede inyectar cabeceras.
    assert.equal(withSenderName("p@example.com", 'A"\r\nBcc: x@example.com'), '"A Bcc: x@example.com" <p@example.com>');
  });

  test("validación", () => {
    const ok = { host: "smtp.example.com", port: 465, secure: true, user: "", fromName: "", fromAddress: "p@example.com" };
    assert.equal(validateMailSettings(ok).ok, true);
    assert.equal(validateMailSettings({ ...ok, host: "a b" }).ok, false);
    assert.equal(validateMailSettings({ ...ok, port: 0 }).ok, false);
    assert.equal(validateMailSettings({ ...ok, fromAddress: "x" }).ok, false);
    assert.deepEqual(validateMailSettings({ ...ok, host: "" }), { ok: true, value: { host: "", port: 465, secure: true, user: "", fromName: "", fromAddress: "", mode: "gmail" } });
  });

  test("los fallos de conexión más comunes dicen qué revisar", () => {
    const hint = (m: string) => smtpErrorHint(m) ?? "";
    assert.match(hint("80B8:error:0A00010B:SSL routines:tls_validate_record_header:wrong version number:../deps"), /465.*587/);
    assert.match(hint("Greeting never received"), /465.*587/);
    assert.match(hint("connect ECONNREFUSED 127.0.0.1:4999"), /puerto/);
    assert.match(hint("getaddrinfo ENOTFOUND smtp.gmial.com"), /no se encuentra/);
    assert.match(hint("self-signed certificate"), /certificado/);
    assert.match(hint("Invalid login: 535 5.7.8"), /contraseña de aplicación/);
    assert.equal(smtpErrorHint("451 4.3.0 temporary failure"), null);
  });

  test("el error de SMTP se limpia: sin secretos, una línea y acotado", () => {
    const msg = sanitizeSmtpError(Object.assign(new Error("Invalid login: clave-123\nfor usuario-x"), { response: "535 5.7.8 clave-123" }), ["clave-123", "usuario-x"]);
    assert.equal(msg.includes("clave-123"), false);
    assert.equal(msg.includes("usuario-x"), false);
    assert.equal(msg.includes("\n"), false);
    assert.ok(sanitizeSmtpError(new Error("x".repeat(1000))).length <= 301);
  });
});

test("parseMailMode: sin modo guardado, un smtp.gmail.com con remitente distinto del usuario o con nombre era un Workspace («company»)", async () => {
  const { parseMailMode } = await import("../src/lib/mail-settings-core");
  const from = (user: string, fromName: string, fromAddress: string) => ({ user, fromName, fromAddress });
  assert.equal(parseMailMode("", "smtp.gmail.com", from("yo@example.com", "", "yo@example.com")), "gmail");
  assert.equal(parseMailMode("", "smtp.gmail.com", from("yo@example.com", "", "")), "gmail");
  assert.equal(parseMailMode("", "smtp.gmail.com", from("yo@example.com", "", "avisos@example.com")), "company");
  assert.equal(parseMailMode("", "smtp.gmail.com", from("yo@example.com", "Equipo", "yo@example.com")), "company");
  assert.equal(parseMailMode("", "smtp.gmail.com"), "gmail");
  assert.equal(parseMailMode("", "", from("", "", "")), "gmail");
  assert.equal(parseMailMode("", "smtp.example.com", from("", "", "")), "company");
  assert.equal(parseMailMode("gmail", "smtp.gmail.com", from("a@example.com", "X", "b@example.com")), "gmail");
});

test("SMTP_PORT vacía o que no es un puerto: 465 (el documentado), y el diagnóstico lo dice si no se entendía", () => {
  const base = { SMTP_HOST: "smtp.example.com", SMTP_FROM: "a@example.com" };
  for (const p of ["", "  ", "abc", "0", "70000", undefined]) {
    const c = envMailConfig({ ...base, SMTP_PORT: p })!;
    assert.deepEqual([c.port, c.secure], [465, true], String(p));
  }
  assert.equal(envMailConfig({ ...base, SMTP_PORT: ' "587" ' })!.port, 587);
  assert.ok(configWarnings({ ...base, SMTP_PORT: "abc" }).some((w) => w.code === "smtp_port_invalid"));
  assert.ok(!configWarnings({ ...base, SMTP_PORT: "" }).some((w) => w.code === "smtp_port_invalid"));
});
