import assert from "node:assert/strict";
import { test } from "node:test";

process.env.SESSION_SECRET = "x".repeat(48);
// notify importa el cliente de BD; no se conecta hasta la primera consulta.
process.env.DATABASE_URL ??= "postgresql://test:test@localhost:5432/test";

const { encryptSecret, decryptSecret } = await import("../src/lib/crypto");
const { mentionEmail } = await import("../src/lib/notify");
const { whatsappPayload } = await import("../src/lib/messaging-core");
const { makeT } = await import("../src/i18n/core");
const { phoneE164 } = await import("../src/lib/validation");

test("cifrado AES-GCM de tokens", () => {
  const enc = encryptSecret("1//refresh-token");
  assert.notEqual(enc, encryptSecret("1//refresh-token"), "IV aleatorio");
  assert.equal(decryptSecret(enc), "1//refresh-token");
  // Se cambia un carácter de verdad y lejos del final (los últimos pueden llevar bits que no cuentan).
  const at = enc.length - 8;
  const tampered = enc.slice(0, at) + (enc[at] === "A" ? "B" : "A") + enc.slice(at + 1);
  assert.notEqual(tampered, enc);
  assert.throws(() => decryptSecret(tampered));
});

const msg = { actorName: "Ana <script>", taskTitle: "Pantalla", projectName: "Web", excerpt: "Mira esto & dime", url: "https://app.example.com/p/1?task=2" };

test("email de mención escapa HTML", () => {
  const m = mentionEmail(msg);
  assert.match(m.subject, /Ana <script> te ha mencionado/);
  assert.ok(m.html.includes("Ana &lt;script&gt;"));
  assert.ok(!m.html.includes("<script>"));
  // Idioma declarado: un lector de pantalla lee cada email con la voz del suyo.
  assert.match(m.html, /^<div lang="es" /);
  assert.ok(m.text.includes(msg.url));
});

test("aviso de comentario: el Markdown sale como texto (email y Telegram) y un «<b>» escrito tal cual se conserva", async () => {
  const { telegramNoticeText } = await import("../src/lib/messaging-core");
  const { excerpt } = await import("../src/lib/mentions");
  const { makeT } = await import("../src/i18n/core");
  const body = "**Urgente**: revisa [el documento](https://example.com/doc) \\* 5 &lt;b&gt; @[Ana](user:u1)";
  const m = { ...msg, type: "COMMENT" as const, excerpt: excerpt(body) };
  const mail = mentionEmail(m);
  assert.ok(mail.text.includes("Urgente: revisa el documento (https://example.com/doc) * 5 <b> @Ana"), mail.text);
  assert.ok(!mail.text.includes("**"));
  assert.ok(mail.html.includes("Urgente: revisa el documento (https://example.com/doc) * 5 &lt;b&gt; @Ana"), mail.html);
  const tg = telegramNoticeText(m, makeT("es"));
  // Como cita de quien lo ha escrito (bloque de cita de Telegram).
  assert.ok(tg.includes("<blockquote>Urgente: revisa el documento (https://example.com/doc) * 5 &lt;b&gt; @Ana</blockquote>"), tg);
});

test("email de aviso: asunto con el título recortado y pie en texto y HTML", () => {
  const m = mentionEmail({ ...msg, taskTitle: "t".repeat(400) });
  assert.ok(m.subject.length < 200, String(m.subject.length));
  assert.match(m.subject, /t…»$/);
  for (const body of [m.text, m.html]) {
    assert.ok(body.includes("Puedes desactivar estos avisos en «Mi perfil» de Pizarro."));
    assert.ok(body.includes("No respondas a este email: contesta en Pizarro."));
  }
});

test("payload de WhatsApp: plantilla antigua mencion_pizarro con 4 parámetros", () => {
  const p = whatsappPayload("+34600111222", msg, { templateName: "mencion_pizarro", templateLang: "es", templateLangEn: "", legacy: true }, makeT("es"));
  assert.equal(p.to, "34600111222");
  assert.equal(p.template.name, "mencion_pizarro");
  assert.equal(p.template.language.code, "es");
  assert.deepEqual(p.template.components[0]!.parameters.map((x) => x.text), ["Ana <script>", "Pantalla", "Web", msg.url]);
});

test("payload de WhatsApp: plantilla aviso_pizarro con 3 parámetros, en el idioma de la persona", () => {
  const cfg = { templateName: "aviso_pizarro", templateLang: "es", templateLangEn: "en_US", legacy: false };
  const es = whatsappPayload("+34600111222", { ...msg, type: "ASSIGNED" as const }, cfg, makeT("es"));
  assert.deepEqual(es.template.components[0]!.parameters.map((x) => x.text), ["Ana <script> te ha asignado «Pantalla»", "Web", msg.url]);
  assert.equal(es.template.language.code, "es");
  const en = whatsappPayload("+34600111222", { ...msg, type: "ASSIGNED" as const }, cfg, makeT("en"), true);
  assert.equal(en.template.language.code, "en_US");
  assert.match(en.template.components[0]!.parameters[0]!.text, /assigned “Pantalla”/, "comillas del idioma, como en el email");
  // Meta no admite saltos de línea en las variables.
  const multi = whatsappPayload("+34600111222", { ...msg, taskTitle: "a\n\tb    c" }, cfg, makeT("es"));
  assert.ok(!/[\n\t]| {5}/.test(multi.template.components[0]!.parameters[0]!.text));
});

test("teléfono E.164", () => {
  assert.equal(phoneE164.parse(" +34 600 11 12 22 "), "+34600111222");
  assert.equal(phoneE164.parse("00 34 600-111-222"), "+34600111222");
  assert.equal(phoneE164.safeParse("000111222333").success, false);
  assert.equal(phoneE164.parse(""), null);
  assert.equal(phoneE164.safeParse("600111222").success, false);
});
