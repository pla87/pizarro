import assert from "node:assert/strict";
import { test } from "node:test";
import { makeT } from "../src/i18n/core";
import { BUY_URL, buyHref, buyNote, LICENSE_PRICE_EUR, sitePriceUrl } from "../src/lib/product";
import { localeFromAcceptLanguage, pickLandingLocale } from "../src/lib/landing-locale";

test("idioma de la presentación: ?lang manda, luego el navegador, luego la instalación", () => {
  assert.equal(pickLandingLocale({ lang: "en", acceptLanguage: "es-ES", fallback: "es" }), "en");
  assert.equal(pickLandingLocale({ lang: "xx", acceptLanguage: "en-GB,en;q=0.8", fallback: "es" }), "en");
  assert.equal(pickLandingLocale({ acceptLanguage: "fr-FR,fr;q=0.9", fallback: "en" }), "en");
  assert.equal(pickLandingLocale({ acceptLanguage: null, fallback: "es" }), "es");
  assert.equal(localeFromAcceptLanguage("fr;q=0.9, es;q=0.5, en;q=0.7"), "en");
  assert.equal(localeFromAcceptLanguage("en;q=0, es"), "es");
  assert.equal(localeFromAcceptLanguage("*"), null);
});

test("presentación: «100 € + IVA, pago único por servidor» en los dos idiomas y botón Comprar", () => {
  const es = makeT("es");
  const en = makeT("en");
  assert.equal(`${es("{price} € + IVA", { price: LICENSE_PRICE_EUR })}, ${es("pago único por servidor")}`, "100 € + IVA, pago único por servidor");
  assert.equal(`${en("{price} € + IVA", { price: LICENSE_PRICE_EUR })}, ${en("pago único por servidor")}`, "€100 + VAT, one-off payment per server");
  assert.equal(en("Comprar"), "Buy");
  // Mismo destino que en Administración → Licencia: sin enlace de compra, el precio en la web del producto.
  assert.equal(buyHref("es", ""), sitePriceUrl("es"));
});

test("frase de compra: solo promete tarjeta y factura automática si hay enlace de pago (BUY_URL)", () => {
  for (const locale of ["es", "en"] as const) {
    const t = makeT(locale);
    assert.match(buyNote(t, "https://buy.example.com/x"), locale === "es" ? /tarjeta/ : /card/);
    const without = buyNote(t, "   ");
    assert.doesNotMatch(without, /tarjeta|automática|card|automatic/i);
    assert.match(without, locale === "es" ? /^Se compra en getpizarro\.com.*factura/ : /^You buy it at getpizarro\.com.*invoice/);
  }
  // Con el BUY_URL real vacío (hasta que el autor lo publique) la frase por defecto no promete pasarela.
  if (!BUY_URL.trim()) assert.doesNotMatch(buyNote(makeT("es")), /tarjeta/);
});

test("Administración → Licencia: los marcadores de los campos se traducen", () => {
  const en = makeT("en");
  assert.equal(en("Empresa Ejemplo, S.L."), "Example Company, Ltd.");
  assert.equal(en("compras@example.com"), "purchases@example.com");
});
