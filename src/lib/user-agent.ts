import type { T } from "@/i18n/core";

// Resumen sencillo del User-Agent (navegador y sistema) para mostrar dispositivos; sin dependencias.

interface DeviceSummary {
  browser: string | null;
  os: string | null;
}

// Orden importante: Edge, Opera y Chrome en iOS también dicen «Chrome» o «Safari». El grupo es la versión mayor (Safari la
// lleva aparte, en «Version/»). «HeadlessChrome» también es Chrome.
const BROWSERS: readonly (readonly [name: string, re: RegExp, version?: RegExp])[] = [
  ["Edge", /\bEdg(?:e|A|iOS)?\/(\d+)?/],
  ["Opera", /\b(?:OPR\/|Opera\b\/?)(\d+)?/],
  ["Firefox", /\b(?:Firefox|FxiOS)\/(\d+)?/],
  ["Samsung Internet", /\bSamsungBrowser\/(\d+)?/],
  ["Chrome", /(?:Chrome|\bCriOS)\/(\d+)?/],
  ["Safari", /\bSafari\//, /\bVersion\/(\d+(?:\.\d+)?)/],
];

const findBrowser = (ua: string) => BROWSERS.find(([, re]) => re.test(ua));

/** Versión mayor del navegador de summarizeUserAgent, o null si no la dice. */
export function browserVersion(ua: string): string | null {
  const [, re, version = re] = findBrowser(ua) ?? [];
  return version?.exec(ua)?.[1] ?? null;
}

export function summarizeUserAgent(ua: string | null | undefined): DeviceSummary {
  if (!ua) return { browser: null, os: null };
  const os =
    /\bWindows\b/.test(ua) ? "Windows"
    : /\bAndroid\b/.test(ua) ? "Android"
    : /\biPhone\b|\biPad\b|\biPod\b/.test(ua) ? "iOS"
    : /\bMac OS X\b|\bMacintosh\b/.test(ua) ? "macOS"
    : /\bCrOS\b/.test(ua) ? "ChromeOS"
    : /\bLinux\b|\bX11\b/.test(ua) ? "Linux"
    : null;
  return { browser: findBrowser(ua)?.[0] ?? null, os };
}

/** «Chrome en Windows», con los huecos traducidos. */
export function deviceLabel(ua: string | null | undefined, t: T): string {
  const { browser, os } = summarizeUserAgent(ua);
  if (browser && os) return t("{browser} en {os}", { browser, os });
  return browser ?? os ?? t("Dispositivo desconocido");
}
