import assert from "node:assert/strict";
import { test } from "node:test";
import { addDaysIso, daysBetween, dueStatus, formatDay, fullYear, isoInZone, msUntilNextDay, todayIso } from "../src/lib/dates";
import { excerpt, extractMentionIds, mentionToken, mentionsToMarkdown, mentionsToPlain } from "../src/lib/mentions";

test("estado de plazo", () => {
  const today = "2026-10-18";
  assert.equal(dueStatus(null, false, today), "none");
  assert.equal(dueStatus("2026-10-10", true, today), "done");
  assert.equal(dueStatus("2026-10-17", false, today), "overdue");
  assert.equal(dueStatus("2026-10-18", false, today), "today");
  assert.equal(dueStatus("2026-10-21", false, today), "soon");
  assert.equal(dueStatus("2026-10-30", false, today), "ok");
  assert.equal(daysBetween("2026-10-30", "2026-11-02"), 3);
  assert.match(formatDay("2026-11-02", "2026-10-18"), /2 nov/);
});

test("una fecha tecleada con el año en dos cifras es de este siglo", () => {
  assert.equal(fullYear("0027-12-31"), "2027-12-31");
  assert.equal(fullYear("0000-01-02"), "2000-01-02");
  for (const same of ["2027-12-31", "0202-01-01", "1999-01-01", ""]) assert.equal(fullYear(same), same);
});

test("menciones", () => {
  const text = `Hola ${mentionToken("Ana [QA]", "abc123")} y ${mentionToken("Luis", "def456")} y otra vez ${mentionToken("Ana", "abc123")}`;
  assert.deepEqual(extractMentionIds(text), ["abc123", "def456"]);
  assert.equal(mentionsToPlain("x @[Ana](user:abc123) y"), "x @Ana y");
  assert.equal(mentionsToPlain("x @[Ana](user:abc123) y", false), "x Ana y");
  assert.equal(mentionsToMarkdown("@[Ana](user:abc123)"), "[@Ana](#mention-abc123)");
  assert.deepEqual(extractMentionIds("@[Ana](user:../../x) @[B](javascript:1)"), []);
  assert.equal(excerpt("a".repeat(300)).length, 180);
});

test("menciones: un nombre con corchetes, asteriscos u otros signos se guarda y se ve tal cual", async () => {
  const { splitMentions, withoutMentions } = await import("../src/lib/mentions");
  const { MentionChip } = await import("../src/lib/editor-mention");
  const { markdownToHtml } = await import("../src/lib/markdown-html");
  for (const name of ["Zoë O'Brien [QA] (x) *y*", "Ana_B_ ~~c~~ `d`", "R&D <equipo> | a!", "[QA] Luis", "a\\b"]) {
    const token = mentionToken(name, "abc123");
    assert.equal(token, `@[${name}](user:abc123)`);
    const text = `Hola ${token}, ¿lo miras? [web](https://example.com)`;
    assert.deepEqual(splitMentions(text)[1], { name, id: "abc123" });
    assert.deepEqual(extractMentionIds(text), ["abc123"]);
    assert.equal(mentionsToPlain(token), `@${name}`);
    // Pintada: el nombre entero dentro de la mención, sin cursivas ni otro formato.
    const html = markdownToHtml(token);
    const shown = html.replace(/<[^>]+>/g, "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&#39;/g, "'").replace(/&amp;/g, "&").trim();
    assert.equal(shown, `@${name}`);
    assert.doesNotMatch(html, /<(em|code|del)\b/);
    // En el editor, al abrir y al guardar.
    const tokenizer = (MentionChip.config as unknown as { markdownTokenizer: { tokenize: (s: string) => { raw: string; mentionLabel: string } | undefined } }).markdownTokenizer;
    assert.deepEqual([tokenizer.tokenize(`${token} y más`)?.raw, tokenizer.tokenize(token)?.mentionLabel], [token, name]);
  }
  // Los corchetes sueltos (o que harían de enlace) romperían la mención: se quitan, como antes.
  for (const [name, saved] of [["Ana [QA", "Ana QA"], ["Ana] QA", "Ana QA"], ["a [b [c]]", "a b c"], ["x [y](z)", "x y(z)"]] as const) assert.equal(mentionToken(name, "u1"), `@[${saved}](user:u1)`);
  // Un texto de fuera no deja ninguna mención, tampoco una dentro de otra.
  for (const s of ["@[Ana](user:u1)", "@[@[Ana](user:u1)](user:u2)", "@[@[@[Ana](user:u1)](user:u2)](user:u3)", "@[a [b] @[Ana](user:u1)](user:u2)"]) assert.deepEqual(extractMentionIds(withoutMentions(s)), [], s);
  assert.equal(withoutMentions("Hola @[Ana](user:u1) y [web](https://example.com)"), "Hola @Ana y [web](https://example.com)");
});

test("fechas límite: solo días reales y años razonables", async () => {
  const { dayIso } = await import("../src/lib/validation");
  assert.equal(dayIso.parse("2026-02-28"), "2026-02-28");
  for (const bad of ["2026-02-31", "2026-13-01", "0000-01-01", "0002-10-18", "26-10-18"]) {
    assert.equal(dayIso.safeParse(bad).success, false, bad);
  }
  assert.equal(dayIso.parse(null), null);
});

test("lo que falta para el día siguiente, en la zona de la app", () => {
  // 23:59:30 en Madrid (UTC+1 en noviembre): faltan 30 s, aunque en UTC sean las 22:59.
  assert.equal(msUntilNextDay("Europe/Madrid", new Date("2026-11-20T22:59:30.000Z")), 30_000);
  assert.equal(msUntilNextDay("UTC", new Date("2026-11-20T12:00:00.250Z")), 12 * 3_600_000 - 250);
  // Justo a medianoche: un día entero.
  assert.equal(msUntilNextDay("America/New_York", new Date("2026-11-21T05:00:00.000Z")), 86_400_000);
});

test("formatDay, todayIso e isoInZone reutilizan el formateador y dan lo mismo que uno nuevo cada vez", () => {
  const zones = ["Europe/Madrid", "America/Los_Angeles", "Asia/Tokyo"];
  const at = new Date("2026-03-28T23:30:00Z");
  const days = Array.from({ length: 400 }, (_, i) => addDaysIso("2025-12-20", i));
  const run = () => {
    for (const locale of ["es-ES", "en-GB", "en-US"]) for (const d of days) formatDay(d, "2026-01-01", locale);
    for (const z of zones) { todayIso(z, at); isoInZone(at, z); }
  };
  run();
  const Original = Intl.DateTimeFormat;
  const toLocale = Date.prototype.toLocaleDateString;
  let made = 0;
  try {
    Intl.DateTimeFormat = new Proxy(Original, { construct: (target, args) => { made++; return Reflect.construct(target, args) as object; } });
    Date.prototype.toLocaleDateString = function (...args: Parameters<typeof toLocale>) { made++; return toLocale.apply(this, args); };
    run();
  } finally {
    Intl.DateTimeFormat = Original;
    Date.prototype.toLocaleDateString = toLocale;
  }
  assert.equal(made, 0);
  for (const locale of ["es-ES", "en-GB", "en-US"]) {
    for (const d of days) {
      const year = d.startsWith("2026") ? undefined : ("numeric" as const);
      assert.equal(formatDay(d, "2026-01-01", locale), new Date(`${d}T00:00:00Z`).toLocaleDateString(locale, { day: "numeric", month: "short", year, timeZone: "UTC" }));
    }
  }
  assert.deepEqual(zones.map((z) => isoInZone(at, z)), ["2026-03-29", "2026-03-28", "2026-03-29"]);
  assert.equal(formatDay("no es un día"), "Invalid Date");
});
