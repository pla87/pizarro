// Búsquedas sin distinguir mayúsculas ni tildes: la del navegador (normalizeSearch, buscadores del tablero, documentos,
// changelog, menciones y «Bloqueada por») y la que se compara con translate() en PostgreSQL (foldAccents, foldedPattern).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { accentPattern, ACCENTED, foldAccents, foldedPattern, normalizeSearch, OTHER, OTHER_BASE, slugify, UNACCENTED } from "../src/lib/search-accents";

test("normalizeSearch: minúsculas y sin marcas diacríticas", () => {
  assert.equal(normalizeSearch("Canción del PINGÜINO"), "cancion del pinguino");
  assert.equal(normalizeSearch("Ñandú · Çà"), "nandu · ca");
  // Compuesta o descompuesta da lo mismo.
  assert.equal(normalizeSearch("Guía"), normalizeSearch("Guía"));
  assert.equal(normalizeSearch("sin tildes 123"), "sin tildes 123");
});

test("normalizeSearch y foldAccents coinciden en el español", () => {
  for (const s of ["Revisar el CAMIÓN", "Pingüino", "Año nuevo", "Acción rápida"]) assert.equal(normalizeSearch(s), foldAccents(s), s);
});

/** La columna como la deja translate(lower(…), ACCENTED, UNACCENTED) en la base. */
const column = (s: string) => [...s.toLowerCase()].map((c) => (ACCENTED.includes(c) ? UNACCENTED[ACCENTED.indexOf(c)] : c)).join("");

test("las letras de otras lenguas se encuentran sin su signo, y la búsqueda del navegador y la del servidor coinciden", () => {
  assert.equal(normalizeSearch("Łukasz Sørensen, Åre, Škoda, Đorđe, Ħal, Ærø, Œuvre, Straße, ISPARTA ılık, İzmir, Þór"), "lukasz sorensen, are, skoda, dorde, hal, aero, oeuvre, strasse, isparta ilik, izmir, thor");
  assert.equal(OTHER.length, OTHER_BASE.length);
  [...OTHER].forEach((c, i) => assert.equal(normalizeSearch(c), OTHER_BASE[i], c));
  const texts = ["Łukasz Sørensen", "Åre y Škoda", "Đorđe Ğül", "Ærø", "Grüße aus der Straße", "ırmak", "Œuvre", "Þórr", "Camión 50% a_b (x)", "cass", "mississippi", "żółć", "Ħamrun", "ąęė"];
  const queries = ["lukasz", "Łukasz", "sorensen", "sørensen", "are", "åre", "skoda", "dorde", "đorđe", "gul", "aero", "ærø", "ero", "strasse", "straße", "stras", "gruse", "grusse", "ß", "s", "se", "irmak", "ırmak", "oeuvre", "œuvre", "uvre", "thorr", "horr", "camion", "50%", "a_b", "(x)", "x.", "cass", "ss", "issi", "zolc", "żółć", "hamrun", "aee", "nada", "é"];
  for (const text of texts) {
    for (const q of queries) assert.equal(new RegExp(foldedPattern(q)).test(column(text)), normalizeSearch(text).includes(normalizeSearch(q)), `«${q}» en «${text}»: ${foldedPattern(q)}`);
  }
  // Lo que no conoce la búsqueda del servidor se busca tal cual, como siempre.
  assert.ok(new RegExp(foldedPattern("ŵй")).test(column("ŴЙ")));
});

test("foldedPattern y accentPattern: pocas letras por sitio, para que el índice trigram siga sirviendo (256 combinaciones como mucho)", () => {
  const size = (pattern: string) => [...pattern.matchAll(/\[([^\]]+)\]|./g)].reduce((n, m) => n * (m[1]?.length ?? 1), 1);
  const [vowels, consonants] = [[..."aeiou"], [..."bcdghklnrstyz"]];
  for (const v1 of vowels) for (const v2 of vowels) for (const c of consonants) {
    assert.ok(size(accentPattern(`x${v1}${c}${v2}x`)) <= 256, `x${v1}${c}${v2}x`);
    assert.ok(size(foldedPattern(`${v1}${c}${v2}`)) <= 256, `${v1}${c}${v2}`);
  }
});

test("slugify: sin tildes, minúsculas y con guiones; da lo mismo que las copias que sustituye", () => {
  assert.equal(slugify("Canción nº 2"), "cancion-n-2");
  assert.equal(slugify("  --Mi Proyecto Ñandú: v2!--  "), "mi-proyecto-nandu-v2");
  assert.equal(slugify("¡¡¡"), "");
  // Las versiones anteriores (informes y .ics; .pizarro.zip; anclas de la web), tal como estaban.
  const pdf = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-|-$/g, "").toLowerCase();
  const zip = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  const anchor = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const alphabet = ["a", "Z", "é", "Ñ", "ü", "İ", "K", "Å", "ß", "ẞ", "1", " ", "-", "_", ".", "😀", "ç", "Ω", "\u0301", "ﬁ", "²"];
  let seed = 7;
  const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  for (let n = 0; n < 5000; n++) {
    let s = "";
    for (let i = 0, len = 1 + Math.floor(rnd() * 12); i < len; i++) s += alphabet[Math.floor(rnd() * alphabet.length)];
    const out = slugify(s);
    assert.equal(out, pdf(s), JSON.stringify(s));
    assert.equal(out, zip(s), JSON.stringify(s));
    assert.equal(out, anchor(s), JSON.stringify(s));
  }
});

test("search_fold (índice de la búsqueda de releases) pliega las mismas letras que ACCENTED → UNACCENTED", () => {
  const sql = readFileSync("prisma/migrations/20261127103000_indice_busqueda_releases/migration.sql", "utf8");
  const m = /pg_catalog\.translate\(pg_catalog\.lower\(\$1\), '([^']*)', '([^']*)'\)/.exec(sql);
  assert.ok(m, "la migración define search_fold con translate(lower($1), …)");
  assert.equal(m[1], ACCENTED);
  assert.equal(m[2], UNACCENTED);
  assert.equal(ACCENTED.length, UNACCENTED.length);
});

test("el índice de la búsqueda en Archivadas pliega las mismas letras que ACCENTED → UNACCENTED", () => {
  const sql = readFileSync("prisma/migrations/20261213100000_indice_busqueda_archivadas/migration.sql", "utf8");
  const m = /translate\(lower\("title"\), '([^']*)', '([^']*)'\)/.exec(sql);
  assert.ok(m, "la migración indexa translate(lower(\"title\"), …)");
  assert.equal(m[1], ACCENTED);
  assert.equal(m[2], UNACCENTED);
});
