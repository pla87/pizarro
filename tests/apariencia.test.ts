// Apariencia (Mi perfil) y capas sobre los diálogos: comprobaciones sobre el CSS y los componentes, sin navegador.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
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

test("texto secundario (slate-500): contraste de 4,5:1 o más sobre blanco y sobre el fondo de la página en todos los temas claros", () => {
  const light = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
  };
  const ratio = (a: string, b: string) => {
    const [hi, lo] = [light(a), light(b)].sort((x, y) => y - x);
    return (hi! + 0.05) / (lo! + 0.05);
  };
  for (const accent of ["forest", "sienna", "mustard", "mono"]) {
    // Lo de antes de «@variant dark» del bloque del tema: sus colores en claro.
    const block = css.slice(css.indexOf(`:root[data-accent="${accent}"] {`)).split("@variant dark")[0]!;
    const color = (n: number) => new RegExp(`--color-slate-${n}: (#[0-9a-f]{6})`).exec(block)![1]!;
    for (const bg of ["#ffffff", color(50)]) assert.ok(ratio(color(500), bg) >= 4.5, `${accent}: ${ratio(color(500), bg).toFixed(2)} sobre ${bg}`);
  }
});
