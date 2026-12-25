import assert from "node:assert/strict";
import { test } from "node:test";
import { FEED_LOG_EVERY_MS, feedHttpsUrl, feedLogDue, feedRejectedStep, feedWebcalUrl, FEED_TOKEN_LENGTH, googleSubscribeUrl, hashFeedToken, isFeedTokenShape, newFeedToken, sequenceOf, snippet, tokenFromFilename } from "../src/lib/calendar-feed-core";
import { buildIcs, escapeIcsText, foldIcsLine } from "../src/lib/ics";
import { formatAgo, formatDate } from "../src/lib/format";

process.env.SESSION_SECRET ??= "x".repeat(40);

test("el token tiene 32 bytes aleatorios y su hash no es el token", () => {
  const a = newFeedToken();
  const b = newFeedToken();
  assert.notEqual(a, b);
  assert.equal(a.length, FEED_TOKEN_LENGTH);
  assert.equal(Buffer.from(a, "base64url").length, 32);
  assert.ok(isFeedTokenShape(a));
  assert.notEqual(hashFeedToken(a), a);
  assert.equal(hashFeedToken(a), hashFeedToken(a));
  assert.notEqual(hashFeedToken(a), hashFeedToken(b));
});

test("isFeedTokenShape descarta basura", () => {
  assert.equal(isFeedTokenShape(""), false);
  assert.equal(isFeedTokenShape("a".repeat(42)), false);
  assert.equal(isFeedTokenShape("a".repeat(44)), false);
  assert.equal(isFeedTokenShape("a".repeat(42) + "/"), false);
  assert.equal(isFeedTokenShape("a".repeat(43)), true);
});

test("tokenFromFilename", () => {
  assert.equal(tokenFromFilename("abc.ics"), "abc");
  assert.equal(tokenFromFilename("abc"), null);
  assert.equal(tokenFromFilename("abc.ics.txt"), null);
});

test("direcciones: https, webcal y Google Calendar con el webcal codificado", () => {
  const https = feedHttpsUrl("https://app.example.com/", "TOK");
  assert.equal(https, "https://app.example.com/api/calendar/TOK.ics");
  const webcal = feedWebcalUrl(https);
  assert.equal(webcal, "webcal://app.example.com/api/calendar/TOK.ics");
  assert.equal(googleSubscribeUrl(webcal), `https://calendar.google.com/calendar/r?cid=${encodeURIComponent(webcal)}`);
  assert.equal(feedWebcalUrl("http://localhost:3000/x"), "webcal://localhost:3000/x");
});

test("sequenceOf crece con la fecha y cabe en 32 bits", () => {
  const a = sequenceOf(new Date("2026-11-01T10:00:00Z"));
  const b = sequenceOf(new Date("2026-11-01T10:00:01Z"));
  assert.equal(b, a + 1);
  assert.ok(b < 2 ** 31);
});

test("escapado RFC 5545: barra, punto y coma, coma, saltos y controles", () => {
  assert.equal(escapeIcsText("a\\b;c,d\ne\r\nf\u0000g"), "a\\\\b\\;c\\,d\\ne\\nfg");
});

test("plegado a 75 octetos sin partir UTF-8 y sin perder texto", () => {
  const line = "DESCRIPTION:" + "áñ€😀".repeat(40);
  const lines = foldIcsLine(line).split("\r\n");
  assert.ok(lines.length > 1);
  for (const l of lines) assert.ok(Buffer.byteLength(l, "utf8") <= 75);
  assert.equal(lines.map((l, i) => (i ? l.slice(1) : l)).join(""), line);
});

// foldIcsLine tiene un atajo para las líneas que ya caben: la salida tiene que ser la del plegado carácter a carácter.
test("plegado: el atajo de las líneas que ya caben da lo mismo que plegar carácter a carácter", () => {
  const reference = (line: string): string => {
    const parts: string[] = [];
    let current = "";
    let bytes = 0;
    let limit = 75;
    for (const ch of line) {
      const size = Buffer.byteLength(ch, "utf8");
      if (bytes + size > limit) {
        parts.push(current);
        current = "";
        bytes = 0;
        limit = 74;
      }
      current += ch;
      bytes += size;
    }
    parts.push(current);
    return parts.join("\r\n ");
  };
  // Letras de 1, 2, 3 y 4 octetos, y una suplente suelta (3 octetos al codificarla).
  const alphabet = ["a", "ñ", "€", "😀", "\ud800", ";"];
  let seed = 7;
  const rnd = (n: number) => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) % n);
  const cases: string[] = ["", "corta", "UID:t1@pizarro", "x".repeat(75), "x".repeat(76), "€".repeat(25), "€".repeat(26), "😀".repeat(18), "😀".repeat(19)];
  for (const len of [1, 17, 18, 19, 24, 25, 26, 37, 38, 74, 75, 76, 77, 150]) {
    for (let k = 0; k < 40; k++) cases.push(Array.from({ length: len }, () => alphabet[rnd(alphabet.length)]).join(""));
  }
  for (const line of cases) assert.equal(foldIcsLine(line), reference(line), JSON.stringify(line));
});

test("evento de día completo con rango, SEQUENCE, DTSTAMP propio y refresco", () => {
  const modifiedAt = new Date("2026-10-30T08:15:30Z");
  const ics = buildIcs({
    name: "Mis tareas",
    now: new Date("2026-11-02T00:00:00Z"),
    refreshMinutes: 60,
    events: [
      { uid: "t1@pizarro", date: "2026-11-10", endDate: "2026-11-12", summary: "[P] Hacer, algo; ya", description: "Línea 1\nLínea 2", url: "https://app.example.com/p/1?task=t1", modifiedAt, sequence: 1793348130, category: "Tarea" },
      { uid: "d1@pizarro", date: "2026-12-31", summary: "[P] Entrega" },
    ],
  });
  assert.ok(ics.startsWith("BEGIN:VCALENDAR\r\nVERSION:2.0\r\n"));
  assert.ok(ics.endsWith("END:VCALENDAR\r\n"));
  assert.ok(!/[^\r]\n/.test(ics), "todas las líneas acaban en CRLF");
  assert.match(ics, /REFRESH-INTERVAL;VALUE=DURATION:PT60M/);
  assert.match(ics, /DTSTART;VALUE=DATE:20261110\r\nDTEND;VALUE=DATE:20261113\r\n/);
  assert.match(ics, /DTSTART;VALUE=DATE:20261231\r\nDTEND;VALUE=DATE:20270101\r\n/);
  assert.match(ics, /DTSTAMP:20261030T081530Z/);
  assert.match(ics, /DTSTAMP:20261102T000000Z/);
  assert.match(ics, /LAST-MODIFIED:20261030T081530Z/);
  assert.match(ics, /SEQUENCE:1793348130/);
  assert.match(ics, /SUMMARY:\[P\] Hacer\\, algo\\; ya/);
  assert.match(ics, /DESCRIPTION:Línea 1\\nLínea 2/);
  assert.match(ics, /CATEGORIES:Tarea/);
  assert.equal((ics.match(/BEGIN:VEVENT/g) ?? []).length, 2);
});

test("sin los campos nuevos la salida del .ics de la Agenda no cambia", () => {
  const ics = buildIcs({ name: "A", now: new Date("2026-11-02T00:00:00Z"), events: [{ uid: "x", date: "2026-11-10", summary: "S" }] });
  assert.ok(!ics.includes("SEQUENCE"));
  assert.ok(!ics.includes("REFRESH-INTERVAL"));
  assert.ok(!ics.includes("LAST-MODIFIED"));
});

test("snippet no parte un par sustituto (emoji) al recortar", () => {
  assert.equal(snippet("corto", 10), "corto");
  // 299 emojis seguidos de más texto: el corte cae justo en medio de un emoji si se corta por unidades UTF-16.
  const out = snippet("😀".repeat(400), 300);
  assert.equal(Array.from(out).length, 300);
  assert.ok(out.endsWith("😀…"));
  assert.ok(!/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/.test(out), "sin sustitutos sueltos");
  assert.equal(snippet("ab cd ef", 5), "ab c…");
  assert.equal(snippet("ab  cd", 4), "ab…");
});

test("registro muestreado: la primera consulta de cada clave y después una cada 6 h, con las calladas", () => {
  const state = new Map<string, { at: number; skipped: number }>();
  const t0 = 1_000_000;
  assert.equal(FEED_LOG_EVERY_MS, 6 * 3_600_000);
  assert.equal(feedLogDue(state, "a", t0), 0);
  // Un cliente que consulta cada 5 minutos: nada durante 6 horas…
  let logged = 0;
  for (let m = 5; m < 360; m += 5) if (feedLogDue(state, "a", t0 + m * 60_000) !== null) logged++;
  assert.equal(logged, 0);
  // …y a las 6 h, una línea que cuenta las que se callaron.
  assert.equal(feedLogDue(state, "a", t0 + FEED_LOG_EVERY_MS), 71);
  assert.equal(feedLogDue(state, "a", t0 + FEED_LOG_EVERY_MS + 1), null);
  // Otra clave (otro enlace u otra IP) no espera a la primera.
  assert.equal(feedLogDue(state, "b", t0 + 1), 0);
  // Periodo propio (el aviso de exceso de ritmo, cada hora).
  assert.equal(feedLogDue(state, "c", t0, 3_600_000), 0);
  assert.equal(feedLogDue(state, "c", t0 + 3_600_000, 3_600_000), 0);
  // Memoria acotada: con muchas claves se olvidan las más antiguas.
  for (let i = 0; i < 6000; i++) feedLogDue(state, `k${i}`, t0);
  assert.ok(state.size <= 5000);
  assert.ok(!state.has("a"));
});

test("«Último uso» del enlace: horas o días en el idioma de la app; menos de una hora, null; desde 30 días, la fecha", () => {
  const now = new Date("2026-11-21T12:00:00Z");
  const H = 3_600_000;
  const ago = (ms: number, locale?: string) => formatAgo(new Date(now.getTime() - ms), now, locale);
  assert.equal(ago(0), null);
  assert.equal(ago(59 * 60_000), null);
  assert.equal(ago(-H), null, "en el futuro (reloj desajustado): como «menos de una hora»");
  assert.equal(ago(2 * H + 5 * 60_000), "hace 2 h");
  assert.equal(ago(47 * H), "hace 47 h");
  assert.equal(ago(3 * 24 * H), "hace 3 d");
  assert.match(ago(2 * H, "en-US")!, /^2 hr\.? ago$/);
  assert.equal(ago(3 * 24 * H, "en-US"), "3 days ago");
  // Acepta la fecha en ISO (como llega de la acción).
  assert.equal(formatAgo(new Date(now.getTime() - 5 * H).toISOString(), now), "hace 5 h");
  const old = new Date(now.getTime() - 40 * 24 * H);
  assert.equal(formatAgo(old, now), formatDate(old, "date"));
});

test("muchas consultas con enlaces que no valen desde el mismo sitio se dicen al llegar a 100 y a 1000, no seis horas después", () => {
  const state = new Map<string, { at: number; skipped: number }>();
  const steps: number[] = [];
  for (let i = 0; i < 1500; i++) {
    if (feedLogDue(state, "404|x", 1000 + i) !== null) continue;
    const n = feedRejectedStep(state, "404|x");
    if (n !== null) steps.push(n);
  }
  assert.deepEqual(steps, [100, 1000]);
  assert.equal(feedRejectedStep(state, "404|otra"), null);
});
