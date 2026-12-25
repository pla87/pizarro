// Textos legales editables: texto por defecto, marcadores, regla de idioma y validación (parte pura).
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import { defaultLegalMarkdown, fillLegalPlaceholders, LEGAL_MAX, pickLegalText, validateLegalText } from "../src/lib/legal-core";
import { pushEndpointHost, pushServiceName } from "../src/lib/web-push-core";

/** Nombres de cookie escritos en el código («tablon_…», «pz_…»), sin el prefijo __Host-. */
function cookiesInCode(): string[] {
  const root = path.join(import.meta.dirname, "../src");
  const found = new Set<string>();
  for (const e of readdirSync(root, { recursive: true, withFileTypes: true })) {
    const file = path.join(e.parentPath, e.name);
    if (!e.isFile() || !/\.tsx?$/.test(e.name) || /[\\/](generated|i18n)[\\/]/.test(file) || e.name === "legal-defaults.ts") continue;
    for (const m of readFileSync(file, "utf8").matchAll(/["'`](?:__Host-)?((?:tablon|pz)_[a-z0-9_]+)(?=["'`=])/g)) found.add(m[1]!);
  }
  return [...found].sort();
}

describe("textos legales: lógica pura", () => {
  test("el texto por defecto lleva los marcadores y existe en los dos idiomas", () => {
    for (const kind of ["privacy", "terms"] as const) {
      const es = defaultLegalMarkdown(kind, "es");
      const en = defaultLegalMarkdown(kind, "en");
      assert.match(es, /\{email\}/);
      assert.match(en, /\{email\}/);
      assert.notEqual(es, en);
    }
    assert.match(defaultLegalMarkdown("privacy", "es"), /\{responsable\}/);
  });

  test("los textos por defecto cubren los apartados RGPD y no dejan marcadores desconocidos", () => {
    for (const l of ["es", "en"] as const) {
      const priv = defaultLegalMarkdown("privacy", l);
      assert.match(priv, /aepd\.es/);
      assert.match(priv, /pz_device/);
      assert.match(priv, /\{responsable\}/);
    }
    assert.match(defaultLegalMarkdown("privacy", "es"), /Plazos de conservación/);
    assert.match(defaultLegalMarkdown("privacy", "en"), /Retention periods/);
    assert.match(defaultLegalMarkdown("terms", "es"), /Ley aplicable/);
    assert.match(defaultLegalMarkdown("terms", "en"), /Governing law/);
    assert.match(defaultLegalMarkdown("terms", "es"), /Licencia del software[\s\S]*\/licencia[\s\S]*licencia comercial/);
    assert.match(defaultLegalMarkdown("terms", "en"), /Software license[\s\S]*\/licencia[\s\S]*commercial license/);
    for (const kind of ["privacy", "terms"] as const)
      for (const l of ["es", "en"] as const) {
        const unknown = [...defaultLegalMarkdown(kind, l).matchAll(/\{(\w+)\}/g)].map((m) => m[1]).filter((k) => k !== "responsable" && k !== "email");
        assert.deepEqual(unknown, []);
      }
  });

  test("la política nombra todas las cookies que usa el código, y ninguna que ya no exista", () => {
    const code = cookiesInCode();
    assert.ok(code.includes("tablon_session") && code.includes("tablon_last_project") && code.includes("tablon_google_state"), code.join(", "));
    for (const l of ["es", "en"] as const) {
      const named = new Set([...defaultLegalMarkdown("privacy", l).matchAll(/`(?:__Host-)?((?:tablon|pz)_[a-z0-9_]+)`/g)].map((m) => m[1]!));
      assert.deepEqual([...named].sort(), code, l);
    }
  });

  test("la política nombra los servicios de fuera a los que pueden ir los avisos, y no dice que sea software libre ni que haya foto de perfil", () => {
    const push = ["https://fcm.googleapis.com/x", "https://updates.push.services.mozilla.com/x", "https://web.push.apple.com/x", "https://wns2.notify.windows.com/x"]
      .map((u) => pushServiceName(pushEndpointHost(u)!));
    assert.deepEqual(push, ["Google", "Mozilla", "Apple", "Microsoft"]);
    for (const l of ["es", "en"] as const) {
      const priv = defaultLegalMarkdown("privacy", l);
      for (const name of [...push, "Telegram", "WhatsApp (Meta)"]) assert.ok(priv.includes(name), `${l}: ${name}`);
      assert.doesNotMatch(priv, /software libre|código abierto|free software|open source|foto de perfil|profile picture/i);
    }
    assert.match(defaultLegalMarkdown("privacy", "es"), /código disponible/);
    assert.match(defaultLegalMarkdown("privacy", "en"), /source-available/);
  });

  test("los marcadores se sustituyen; sin valores queda «el administrador de esta instalación»", () => {
    assert.equal(fillLegalPlaceholders("Lo opera {responsable} ({email})", "es", "Empresa Ejemplo", "privacidad@example.com"), "Lo opera Empresa Ejemplo (privacidad@example.com)");
    assert.equal(fillLegalPlaceholders("{responsable} / {email}", "es", "", ""), "el administrador de esta instalación / el administrador de esta instalación");
    assert.equal(fillLegalPlaceholders("{responsable} / {email}", "en", "", ""), "this installation's administrator / this installation's administrator");
    // Sin email se nombra al responsable
    assert.equal(fillLegalPlaceholders("contacta con {email}", "es", "Empresa Ejemplo", ""), "contacta con Empresa Ejemplo");
    // Otros marcadores no se tocan
    assert.equal(fillLegalPlaceholders("{otro}", "es", "x", "y"), "{otro}");
  });

  test("regla de idioma: propio, luego español propio (solo en inglés), luego genérico", () => {
    assert.deepEqual(pickLegalText({ es: "ES", en: "EN" }, "en"), { source: "custom", text: "EN", locale: "en" });
    assert.deepEqual(pickLegalText({ es: "ES", en: "" }, "en"), { source: "custom-es-fallback", text: "ES", locale: "es" });
    assert.equal(pickLegalText({ es: "ES", en: "  " }, "en").source, "custom-es-fallback");
    assert.equal(pickLegalText({ es: "", en: "EN" }, "es").source, "default");
    assert.equal(pickLegalText({ es: "", en: "" }, "en").source, "default");
    assert.equal(pickLegalText({ es: "ES", en: "EN" }, "es").text, "ES");
  });

  test("validación: normaliza saltos de línea, recorta y limita la longitud", () => {
    assert.deepEqual(validateLegalText("  a\r\nb  "), { ok: true, value: "a\nb" });
    assert.equal(validateLegalText("x".repeat(LEGAL_MAX)).ok, true);
    assert.equal(validateLegalText("x".repeat(LEGAL_MAX + 1)).ok, false);
    assert.equal(validateLegalText(5).ok, false);
  });
});
