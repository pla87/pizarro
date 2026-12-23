// Datos del producto (no de cada instalación): Pizarro se vende desde un único sitio.
// Ver docs/VENTA.md para crear el enlace de pago y pegarlo en BUY_URL.
import type { T } from "../i18n/core";

/** Enlace de compra (p. ej. un Payment Link de Stripe). Vacío hasta que el autor lo publique. */
export const BUY_URL: string = "";

/**
 * Dirección para preguntar por la licencia (una del producto, no de una persona): sale bajo el precio en getpizarro.com,
 * que es donde la licencia (§10) dice que está. Vacía hasta que el autor la elija: entonces la web no enseña ninguna.
 * @public (scripts/build-site.mjs)
 */
export const SALES_EMAIL: string = "";

/**
 * A dónde llegan los informes de «Informar de un error o enviar una sugerencia» (el botón junto a «Cerrar sesión»): una
 * dirección del producto, no de una persona. Las instalaciones oficiales que envían emails los mandan en privado desde su
 * propio servidor de correo (/api/feedback); las que no, ofrecen «Enviar por email» (mailto:, desde el programa de correo
 * de quien informa) y GitHub como alternativa pública. Si se vaciara, el diálogo solo abriría el formulario de GitHub.
 */
export const FEEDBACK_EMAIL: string = "feedback@getpizarro.com";

/** Precio de la licencia comercial, en euros y sin IVA (pago único por servidor). */
export const LICENSE_PRICE_EUR = 100;

/** Web del producto (sitio estático de `site/`, publicado con GitHub Pages: ver docs/VENTA.md). */
export const SITE_URL = "https://getpizarro.com";

/** Código fuente. */
export const REPO_URL = "https://github.com/pla87/pizarro";
/**
 * Guía de instalación para usuarios, en la web (la genera scripts/build-site.mjs desde docs/web/instalar.md y
 * docs/web/en/install.md). La referencia técnica completa sigue en docs/INSTALL.md, en el repositorio.
 */
export const INSTALL_URL = `${SITE_URL}/instalar/`;
/** @public (scripts/build-site.mjs comprueba que coincide con la guía en inglés) */
export const INSTALL_URL_EN = `${SITE_URL}/en/install/`;
export const installUrl = (locale: string = "es"): string => (locale === "en" ? INSTALL_URL_EN : INSTALL_URL);
/**
 * Secciones de la guía que enlaza la app: sus identificadores fijos ({#…}) en docs/web/instalar.md y
 * docs/web/en/install.md. @public (scripts/build-site.mjs comprueba que existen en las dos guías)
 */
export const INSTALL_SECTIONS = {
  email: { es: "email", en: "email" },
  backups: { es: "copias-de-seguridad", en: "backups" },
  restore: { es: "restaurar", en: "restore" },
  troubleshooting: { es: "problemas", en: "troubleshooting" },
  lockedOut: { es: "sin-acceso", en: "locked-out" },
} as const;
export const installSectionUrl = (section: keyof typeof INSTALL_SECTIONS, locale: string = "es"): string =>
  `${installUrl(locale)}#${INSTALL_SECTIONS[section][locale === "en" ? "en" : "es"]}`;
/** Apartado del precio en la web. @public (scripts/build-site.mjs comprueba que las dos páginas lo tienen) */
export const PRICE_ANCHOR = { es: "precio", en: "pricing" } as const;
export const sitePriceUrl = (locale: string = "es"): string => (locale === "en" ? `${SITE_URL}/en/#${PRICE_ANCHOR.en}` : `${SITE_URL}/#${PRICE_ANCHOR.es}`);
/** @public (scripts/build-site.mjs) */
export const IMAGE_URL = `${REPO_URL}/pkgs/container/pizarro`;

/**
 * A dónde lleva el botón «Comprar»: el enlace de compra si esta versión lo trae; si no, el precio en la web del producto,
 * que siempre tiene el último. Nunca al email de contacto público de la instalación: es el de quien la administra, es
 * decir, el del propio comprador.
 */
export function buyHref(locale: string = "es", buyUrl: string = BUY_URL): string {
  return buyUrl.trim() || sitePriceUrl(locale);
}

/** Frase bajo el precio de la presentación. Solo promete pago con tarjeta y factura automática si hay enlace de pago. */
export function buyNote(t: T, buyUrl: string = BUY_URL): string {
  if (buyUrl.trim()) return t("Pago con tarjeta en la web y factura automática con los datos de tu empresa o con los tuyos (el DNI o NIF es opcional). El IVA se suma después.");
  return t("Se compra en getpizarro.com; emitimos factura con los datos de tu empresa. El IVA se suma después.");
}
