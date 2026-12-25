import assert from "node:assert/strict";
import { test } from "node:test";
import { BACKUP_STALE_MS, backupAlertFor, backupAlertMailDue, shrinkText } from "../src/lib/backup-alert-core";
import { formatDate, formatDateTimeZone } from "../src/lib/format";

const now = Date.parse("2026-10-30T12:00:00Z");
const h = (n: number) => n * 3600_000;

test("aviso de copia: reciente no avisa; pasadas 48 h sí", () => {
  assert.equal(backupAlertFor({ key: "ok", lastOkAt: now - h(2), now }).active, false);
  assert.equal(backupAlertFor({ key: "ok", lastOkAt: now - BACKUP_STALE_MS, now }).active, false);
  const stale = backupAlertFor({ key: "ok", lastOkAt: now - h(49), now });
  assert.deepEqual([stale.active, stale.reason, stale.lastAt], [true, "stale", new Date(now - h(49)).toISOString()]);
});

test("aviso de copia: con clave y ninguna copia avisa; sin clave no", () => {
  assert.deepEqual(backupAlertFor({ key: "ok", lastOkAt: null, now }), { active: true, reason: "none", lastAt: null });
  assert.equal(backupAlertFor({ key: "ok", lastOkAt: Number.NaN, now }).reason, "none");
  assert.equal(backupAlertFor({ key: "missing", lastOkAt: null, now }).active, false);
  assert.equal(backupAlertFor({ key: "invalid", lastOkAt: null, now }).active, false);
});

test("aviso de copia: había copias y la clave ya no está o no vale: también se avisa, a las 48 h", () => {
  assert.equal(backupAlertFor({ key: "missing", lastOkAt: now - h(20), now }).active, false);
  for (const key of ["missing", "invalid"] as const) {
    assert.deepEqual(backupAlertFor({ key, lastOkAt: now - h(49), now }), { active: true, reason: "stale", lastAt: new Date(now - h(49)).toISOString(), key });
  }
  // Quitada a propósito: al mes deja de insistir. Una que no vale es siempre un error.
  assert.deepEqual([backupAlertFor({ key: "missing", lastOkAt: now - h(24 * 31), now }).active, backupAlertFor({ key: "invalid", lastOkAt: now - h(24 * 31), now }).active], [false, true]);
});

test("aviso de copia: recién arrancado, que aún no haya ninguna no es un aviso; una atrasada, sí", () => {
  const none = { active: false, reason: null, lastAt: null };
  assert.deepEqual(backupAlertFor({ key: "ok", lastOkAt: null, now, waiting: true }), none);
  assert.deepEqual(backupAlertFor({ key: "ok", lastOkAt: null, now, waiting: true, external: { configured: true, lastOkAt: null, waiting: true } }), none);
  assert.equal(backupAlertFor({ key: "ok", lastOkAt: now - h(49), now, waiting: true }).reason, "stale");
  // Con la primera copia hecha y su subida pendiente, tampoco; si la subida ya ha fallado, sí.
  const first = now - h(0.1);
  assert.equal(backupAlertFor({ key: "ok", lastOkAt: first, now, waiting: true, external: { configured: true, lastOkAt: null, waiting: true } }).active, false);
  assert.equal(backupAlertFor({ key: "ok", lastOkAt: first, now, waiting: true, external: { configured: true, lastOkAt: null, waiting: false } }).reason, "externalNone");
  assert.equal(backupAlertFor({ key: "ok", lastOkAt: first, now, external: { configured: true, lastOkAt: now - h(50), waiting: true } }).reason, "externalStale");
});

test("aviso de copia: con las copias al día, avisa si la última prueba de restauración falló; lo atrasado va antes", () => {
  const failedTest = { at: "2026-10-30T03:00:00.000Z", error: "Faltan 1 de 6 ficheros" };
  const lastOkAt = now - h(2);
  assert.deepEqual(backupAlertFor({ key: "ok", lastOkAt, now, failedTest }), { active: true, reason: "testFailed", lastAt: new Date(lastOkAt).toISOString(), test: failedTest });
  assert.equal(backupAlertFor({ key: "ok", lastOkAt: now - h(49), now, failedTest }).reason, "stale");
  assert.equal(backupAlertFor({ key: "ok", lastOkAt, now, failedTest, external: { configured: true, lastOkAt: null } }).reason, "externalNone");
  assert.equal(backupAlertFor({ key: "missing", lastOkAt, now, failedTest }).active, false);
  assert.equal(backupAlertFor({ key: "ok", lastOkAt, now, failedTest: null }).active, false);
});

test("aviso de copia externa: solo si hay destino configurado y tras 48 h sin subida correcta", () => {
  const local = now - h(2);
  assert.equal(backupAlertFor({ key: "ok", lastOkAt: local, now, external: { configured: false, lastOkAt: null } }).active, false);
  assert.deepEqual(backupAlertFor({ key: "ok", lastOkAt: local, now, external: { configured: true, lastOkAt: null } }), { active: true, reason: "externalNone", lastAt: null });
  assert.equal(backupAlertFor({ key: "ok", lastOkAt: local, now, external: { configured: true, lastOkAt: now - h(30) } }).active, false);
  const stale = backupAlertFor({ key: "ok", lastOkAt: local, now, external: { configured: true, lastOkAt: now - h(50) } });
  assert.deepEqual([stale.reason, stale.lastAt], ["externalStale", new Date(now - h(50)).toISOString()]);
  // La copia local atrasada tiene prioridad.
  assert.equal(backupAlertFor({ key: "ok", lastOkAt: now - h(60), now, external: { configured: true, lastOkAt: null } }).reason, "stale");
  assert.equal(backupAlertFor({ key: "missing", lastOkAt: null, now, external: { configured: true, lastOkAt: null } }).active, false);
});

test("email de aviso: como mucho cada 24 h", () => {
  assert.equal(backupAlertMailDue(null, now), true);
  assert.equal(backupAlertMailDue(now - h(23), now), false);
  assert.equal(backupAlertMailDue(now - h(24), now), true);
  assert.equal(backupAlertMailDue(Number.NaN, now), true);
  // Enviado con el reloj adelantado: no calla los avisos hasta esa fecha. Con unos minutos de diferencia, sí cuenta.
  assert.equal(backupAlertMailDue(now + h(24 * 90), now), true);
  assert.equal(backupAlertMailDue(now + h(0.5), now), false);
});

test("aviso de copia mucho menor que la última buena: después de «atrasada» y antes que la externa", () => {
  const shrink = { what: "core" as const, local: 3, remote: 400, stem: "pizarro-backup-20261030T031500Z", goodStem: "pizarro-backup-20261020T031500Z", at: null, goodAt: null };
  const recent = now - h(2);
  assert.deepEqual(backupAlertFor({ key: "ok", lastOkAt: recent, now, shrink }), { active: true, reason: "shrunk", lastAt: new Date(recent).toISOString(), shrink });
  assert.equal(backupAlertFor({ key: "ok", lastOkAt: recent, now, shrink: null }).active, false);
  assert.equal(backupAlertFor({ key: "ok", lastOkAt: now - h(60), now, shrink }).reason, "stale");
  assert.equal(backupAlertFor({ key: "ok", lastOkAt: recent, now, shrink, external: { configured: true, lastOkAt: null } }).reason, "shrunk");
  assert.equal(backupAlertFor({ key: "missing", lastOkAt: recent, now, shrink }).active, false);
  // Texto: según lo que se redujo, con las fechas si las hay.
  const t = (s: string, v?: Record<string, string | number>) => s.replace(/\{(\w+)\}/g, (_, k: string) => String(v?.[k]));
  assert.equal(shrinkText(shrink, t, (iso) => iso), `La copia del ${shrink.stem} tiene 3 personas, proyectos y tareas, y la última copia buena, del ${shrink.goodStem}, tenía 400.`);
  assert.match(shrinkText({ ...shrink, what: "files", at: "2026-10-30T03:15:00.000Z", goodAt: "2026-10-20T03:15:00.000Z" }, t, (iso) => iso.slice(0, 10)), /^La copia del 2026-10-30 tiene 3 ficheros, y la última copia buena, del 2026-10-20, tenía 400\.$/);
});

test("aviso de reducción: la hora de las copias lleva segundos (dos copias del mismo minuto se distinguen)", () => {
  const t = (s: string, v?: Record<string, string | number>) => s.replace(/\{(\w+)\}/g, (_, k: string) => String(v?.[k]));
  const shrink = { what: "core" as const, local: 3, remote: 400, stem: "pizarro-backup-20261030T031542Z", goodStem: "pizarro-backup-20261030T031507Z", at: "2026-10-30T03:15:42.000Z", goodAt: "2026-10-30T03:15:07.000Z" };
  for (const locale of ["es-ES", "en-GB", "en-US"]) {
    const text = shrinkText(shrink, t, (iso) => formatDate(iso, "dateTimeSeconds", locale));
    assert.match(text, /:15:42\b.*:15:07\b/, `${locale}: ${text}`);
  }
  // Las demás fechas siguen sin segundos.
  assert.doesNotMatch(formatDate("2026-10-30T03:15:42.000Z", "dateTime", "es-ES"), /:42/);
});

// Las fechas con hora de los emails llevan la zona: quien lo lee puede estar en otra (antes salía «30 oct 2026, 4:15» sin más).
test("fecha y hora de los emails con la zona horaria de la app", () => {
  for (const locale of ["es-ES", "en-GB", "en-US"]) {
    assert.match(formatDateTimeZone("2026-10-30T03:15:42.000Z", locale), /\d{1,2}:15( [AP]M)? \((CET|CEST|GMT[+-]\d+|UTC|[A-Z]{2,5})\)$/, locale);
    assert.match(formatDateTimeZone("2026-10-30T03:15:42.000Z", locale, "dateTimeSeconds"), /:15:42\b.*\(/, locale);
  }
});

