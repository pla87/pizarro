// Apariencia (Mi perfil) y capas sobre los diálogos: comprobaciones sobre el CSS y los componentes, sin navegador.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";

const css = readFileSync(new URL("../src/app/globals.css", import.meta.url), "utf8");
const profile = readFileSync(new URL("../src/app/(app)/settings/ProfileSettings.tsx", import.meta.url), "utf8");

test("las muestras de «Tarjetas» usan el color del tema elegido (antes, índigo fijo también con «Mostaza»)", () => {
  assert.match(profile, /const sample = "var\(--color-brand-500\)"/);
  assert.doesNotMatch(profile, /const sample = "#/);
  // Cada tema de color define ese color (si no, la muestra tomaría el del tema por defecto).
  const accents = [...css.matchAll(/:root\[data-accent="(\w+)"\] \{([\s\S]*?)\n\}/g)];
  assert.ok(accents.length >= 5, "temas de color en globals.css");
  for (const [, name, body] of accents) assert.match(body!, /--color-brand-500:/, `el tema ${name} define --color-brand-500`);
});

test("un diálogo centrado encima de otro oculta las copias flotantes de Deshacer y «Nueva tarea»", () => {
  // Las copias (data-pz-layer, z-70) quedaban por encima del fondo de «Cambios sin guardar», brillantes y pulsables.
  assert.match(css, /body:has\(> \[data-pz-modal\] ~ \[data-pz-modal\]\[data-pz-side="center"\]\) > button\[data-pz-layer\] \{\s*display: none;/);
  const modal = readFileSync(new URL("../src/components/ui/Modal.tsx", import.meta.url), "utf8");
  assert.match(modal, /data-pz-side=\{side\}/);
});

/** Luminancia de un color `#rrggbb` o `oklch(L% C H)` (los de Tailwind). */
function luminance(color: string): number {
  if (color.startsWith("#")) {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16) / 255).map((x) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
  }
  const [l, c, h] = /^oklch\(([\d.]+)% ([\d.]+) ([\d.]+)/.exec(color)!.slice(1).map(Number) as [number, number, number];
  const [a, b] = [c * Math.cos((h * Math.PI) / 180), c * Math.sin((h * Math.PI) / 180)];
  const [x, y, z] = [0.3963377774 * a + 0.2158037573 * b, -0.1055613458 * a - 0.0638541728 * b, -0.0894841775 * a - 1.291485548 * b].map((v) => (l / 100 + v) ** 3) as [number, number, number];
  const rgb = [4.0767416621 * x - 3.3077115913 * y + 0.2309699292 * z, -1.2684380046 * x + 2.6097574011 * y - 0.3413193965 * z, -0.0041960863 * x - 0.7034186147 * y + 1.707614701 * z];
  return rgb.map((v) => Math.min(1, Math.max(0, v))).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i]!, 0);
}
const ratio = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
};
/** La escala slate de un tema de color, en claro y en oscuro: la de Tailwind con lo que cambie su bloque de globals.css. */
function slate(accent: string): { light: Record<string, string>; dark: Record<string, string> } {
  const theme = readFileSync(new URL("../node_modules/tailwindcss/theme.css", import.meta.url), "utf8");
  const read = (text: string) => Object.fromEntries([...text.matchAll(/--color-slate-(\d+): (#[0-9a-f]{6}|oklch\([^)]*\))/g)].map((m) => [m[1]!, m[2]!]));
  const base = read(theme);
  if (accent === "azul") return { light: base, dark: base };
  const rest = css.slice(css.indexOf(`:root[data-accent="${accent}"] {`));
  const [own, dark] = rest.slice(0, rest.indexOf("\n}\n")).split("@variant dark");
  const light = { ...base, ...read(own!) };
  return { light, dark: { ...light, ...read(dark ?? "") } };
}

test("texto pequeño en gris: 4,5:1 o más en todos los temas de color, en claro y en oscuro", () => {
  for (const accent of ["azul", "forest", "sienna", "mustard", "mono", "eva"]) {
    const { light, dark } = slate(accent);
    const check = (what: string, text: string, bg: string) => assert.ok(ratio(text, bg) >= 4.5, `${accent}, ${what}: ${ratio(text, bg).toFixed(2)}`);
    // Secundario (slate-500; en oscuro, slate-400): sobre las tarjetas y sobre el fondo de la página.
    for (const [bg, name] of [["#ffffff", "blanco"], [light[50]!, "slate-50"]] as const) check(`slate-500 sobre ${name}`, light[500]!, bg);
    for (const n of [900, 950]) check(`oscuro: slate-400 sobre slate-${n}`, dark[400]!, dark[n]!);
    // Sobre un fondo gris (las columnas del tablero, un contador, una insignia) el secundario no llega: slate-600 y slate-300.
    for (const n of [100, 200]) check(`slate-600 sobre slate-${n}`, light[600]!, light[n]!);
    check("oscuro: slate-300 sobre slate-800", dark[300]!, dark[800]!);
  }
});

test("ningún texto va en slate-400 o slate-300 en claro (2,6:1): solo iconos y adornos", () => {
  /** Clases guardadas en una constante o en un elemento que solo lleva un icono. */
  const ICONS = new Map([
    ["app/(app)/p/[projectId]/docs/DocsManager.tsx", "icono de cada tipo de documento"],
    ["components/ui/DescriptionTools.tsx", "botones de icono"],
    ["components/ui/PasswordInput.tsx", "botón del ojo"],
    ["components/ui/ScrollTabs.tsx", "flecha que indica que hay más pestañas"],
  ]);
  const root = new URL("../src/", import.meta.url).pathname;
  const bad: string[] = [];
  for (const file of readdirSync(root, { recursive: true, encoding: "utf8" })) {
    if (!/\.tsx?$/.test(file) || file.startsWith("generated")) continue;
    const src = readFileSync(`${root}${file}`, "utf8");
    for (const m of src.matchAll(/(?<![\w:-])text-slate-(?:300|400)\b/g)) {
      // La etiqueta que lleva la clase: un icono (<Search …>) o un elemento con solo un icono dentro.
      const tag = /[\s\S]*(<[A-Za-z][\w.]*\s[\s\S]*)/.exec(src.slice(0, m.index))?.[1] ?? "";
      const inside = /^[\s\S]*?[^=]>\s*(\S[\s\S]{0,30})/.exec(src.slice(m.index))?.[1] ?? "";
      const decoration = src.slice(m.index).startsWith('text-slate-400" aria-hidden');
      if (/^<[A-Z]/.test(tag) || /^<[A-Z]/.test(inside) || decoration || ICONS.has(file)) continue;
      bad.push(`${file}: ${src.slice(m.index - 40, m.index + 40).replace(/\s+/g, " ")}`);
    }
  }
  assert.deepEqual(bad, [], "usa text-slate-500 (en oscuro pasa solo a slate-400)");
  // El texto de ejemplo de los campos, igual.
  assert.match(css, /input, textarea \{\s*&::placeholder \{\s*color: var\(--color-slate-500\);\s*\}\s*@variant dark \{\s*&::placeholder \{\s*color: var\(--color-slate-400\);/);
});

test("alto contraste (forced-colors): los botones principales llevan borde, que sin su fondo parecían texto suelto", () => {
  const block = css.slice(css.lastIndexOf("@media (forced-colors: active) {"));
  assert.match(block, /\.btn-primary, \.btn-danger, :is\(a, button\):is\(\.bg-brand-600, \.bg-red-600\) \{\s*border: 2px solid ButtonText;/);
});
