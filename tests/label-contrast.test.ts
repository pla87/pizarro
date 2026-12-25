// Texto de las etiquetas sobre su color (onColor): el que más se lee de blanco y casi negro, y blanco si ya da 4,5:1.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { onColor, PALETTE } from "../src/lib/constants";
import { PRIORITY_COLOR } from "../src/lib/task-fields";

function lum(c: string): number {
  const h = c.slice(1);
  return [0, 2, 4]
    .map((i) => parseInt(h.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
    .reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i]!, 0);
}
const ratio = (a: string, b: string) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x! + 0.05) / (y! + 0.05);
};

test("onColor: blanco con 4,5:1 o más; si no, el de más contraste", () => {
  for (const c of PALETTE) {
    const fg = onColor(c);
    const white = ratio(c, "#ffffff");
    const dark = ratio(c, "#0f172a");
    if (white >= 4.5) assert.equal(fg, "#ffffff", c);
    else assert.equal(fg, dark > white ? "#0f172a" : "#ffffff", c);
  }
  assert.equal(onColor("#ffffff"), "#0f172a");
  assert.equal(onColor("#eab308"), "#0f172a", "amarillo con texto oscuro");
  assert.equal(onColor("#ef4444"), "#0f172a", "rojo con texto oscuro (3,8:1 con blanco)");
  assert.equal(onColor("#1e3a8a"), "#ffffff");
  assert.equal(onColor("#FFF"), "#0f172a", "#rgb y mayúsculas");
  assert.equal(onColor("rojo"), "#ffffff", "lo que no es un color hexadecimal, en blanco como antes");
});

test("emails: el pie (con el enlace de baja) y los recuentos en gris medio, no en #94a3b8 (2,6:1 sobre blanco)", () => {
  assert.ok(ratio("#64748b", "#ffffff") >= 4.5);
  for (const f of ["notify", "digest", "periodic-mail", "auth-mail"]) {
    const src = readFileSync(`src/lib/${f}.ts`, "utf8");
    assert.ok(!src.includes("#94a3b8"), f);
  }
});

test("insignias de prioridad: el texto blanco se lee sobre todas (4,5:1 o más; «Alta» daba 3,2:1)", () => {
  for (const [p, c] of Object.entries(PRIORITY_COLOR)) assert.ok(ratio(c, "#ffffff") >= 4.5, `${p} ${c}: ${ratio(c, "#ffffff").toFixed(2)}`);
});

// Color OKLCH con la luminosidad y el croma cambiados, como `oklch(from var(--kind) l calc(c * f) h)` del CSS.
function tone(hex: string, l: number, f: number): string {
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(1 + i, 3 + i), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)) as [number, number, number];
  const L = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const M = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const S = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const A = (1.9779984951 * L - 2.428592205 * M + 0.4505937099 * S) * f;
  const B = (0.0259040371 * L + 0.7827717662 * M - 0.808675766 * S) * f;
  const [x, y, z] = [l + 0.3963377774 * A + 0.2158037573 * B, l - 0.1055613458 * A - 0.0638541728 * B, l - 0.0894841775 * A - 1.291485548 * B].map((v) => v ** 3) as [number, number, number];
  const rgb = [4.0767416621 * x - 3.3077115913 * y + 0.2309699292 * z, -1.2684380046 * x + 2.6097574011 * y - 0.3413193965 * z, -0.0041960863 * x - 0.7034186147 * y + 1.707614701 * z];
  return "#" + rgb.map((v) => Math.min(1, Math.max(0, v))).map((v) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055)).map((v) => Math.round(v * 255).toString(16).padStart(2, "0")).join("");
}
const mix = (c: string, bg: string, p: number) => "#" + [1, 3, 5].map((i) => Math.round(parseInt(c.slice(i, i + 2), 16) * p + parseInt(bg.slice(i, i + 2), 16) * (1 - p)).toString(16).padStart(2, "0")).join("");

test("ronda 94: una tarea terminada en el Calendario se lee en claro y en oscuro (con transparencia quedaba en 2,3:1)", () => {
  const css = readFileSync("src/app/globals.css", "utf8");
  const rules = [...css.matchAll(/\.kind-badge\.kind-done \{\s*color: oklch\(from var\(--kind\) ([\d.]+) calc\(c \* ([\d.]+)\) h\);\s*background-color: color-mix\(in srgb, var\(--kind\) (\d+)%/g)];
  assert.equal(rules.length, 2, "claro y oscuro");
  for (const [i, bg] of ["#ffffff", "#0f172a"].entries()) {
    const [, l, f, p] = rules[i]!.map(Number) as [number, number, number, number];
    for (const c of PALETTE) {
      const got = ratio(tone(c, l, f), mix(c, bg, p / 100));
      assert.ok(got >= 4.5, `${c} sobre ${bg}: ${got.toFixed(2)}`);
    }
  }
  assert.doesNotMatch(readFileSync("src/components/calendar/CalendarView.tsx", "utf8"), /opacity-\d+ line-through/);
});
