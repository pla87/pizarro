// Conexión SMTP reutilizable (src/lib/mail.ts): una sola conexión para varios emails, otra si el servidor la cierra y
// cierre al cambiar la configuración o al apagar. Contra un servidor SMTP mínimo en un puerto local.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import { promisify } from "node:util";
import nodemailer from "nodemailer";
import { fakeSmtp, type FakeSmtp } from "./fake-smtp";

// mail.ts carga el registro (y este, el cliente de la base, que no llega a conectar).
process.env.DATABASE_URL ??= "postgresql://test:test@localhost:5432/test";

const ENV_KEYS = ["SMTP_HOST", "SMTP_PORT", "SMTP_FROM", "SMTP_USER", "SMTP_PASS", "SMTP_SECURE", "MAIL_OUTBOX_DIR"] as const;
const saved = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
let smtp: FakeSmtp;
let other: FakeSmtp;

const pointAt = (s: FakeSmtp) => {
  process.env.SMTP_HOST = "127.0.0.1";
  process.env.SMTP_PORT = String(s.port);
  process.env.SMTP_FROM = "Pizarro <pizarro@example.com>";
};
const waitFor = async (cond: () => boolean, ms = 3000) => {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) throw new Error("tiempo agotado");
    await new Promise((r) => setTimeout(r, 10));
  }
};

before(async () => {
  smtp = await fakeSmtp();
  other = await fakeSmtp();
  for (const k of ENV_KEYS) delete process.env[k];
  pointAt(smtp);
});

after(async () => {
  const { closeMailTransport } = await import("../src/lib/mail");
  closeMailTransport();
  for (const s of [smtp, other]) {
    for (const socket of s.sockets) socket.destroy();
    await new Promise<void>((r) => s.server.close(() => r()));
  }
  for (const k of ENV_KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
});

describe("transporte SMTP", () => {
  test("varios emails, también a la vez, por una sola conexión", async () => {
    const { sendMail } = await import("../src/lib/mail");
    await sendMail({ to: "a@example.com", subject: "uno", text: "1" });
    await Promise.all([2, 3, 4].map((n) => sendMail({ to: "a@example.com", subject: `n${n}`, text: String(n) })));
    assert.deepEqual(smtp.subjects.sort(), ["n2", "n3", "n4", "uno"]);
    assert.equal(smtp.connections, 1);
  });

  test("si el servidor cierra la conexión, el siguiente email abre otra y sale", async () => {
    const { sendMail } = await import("../src/lib/mail");
    const before = smtp.connections;
    for (const socket of smtp.sockets) socket.destroy();
    await waitFor(() => smtp.sockets.size === 0);
    await new Promise((r) => setTimeout(r, 50));
    await sendMail({ to: "a@example.com", subject: "tras el corte", text: "x" });
    assert.ok(smtp.subjects.includes("tras el corte"));
    assert.equal(smtp.connections, before + 1);
  });

  test("al cambiar la configuración se cierra la conexión anterior (después de sus envíos en curso)", async () => {
    const { sendMail } = await import("../src/lib/mail");
    assert.ok(smtp.sockets.size > 0, "la conexión anterior sigue abierta para reutilizarla");
    const pending = sendMail({ to: "a@example.com", subject: "antes del cambio", text: "x" });
    pointAt(other);
    await sendMail({ to: "a@example.com", subject: "con la nueva", text: "y" });
    await pending;
    assert.ok(smtp.subjects.includes("antes del cambio"));
    assert.deepEqual(other.subjects, ["con la nueva"]);
    await waitFor(() => smtp.sockets.size === 0);
  });

  test("al apagar se cierra la conexión; un envío posterior abre otra", async () => {
    const { closeMailTransport, sendMail } = await import("../src/lib/mail");
    assert.equal(other.sockets.size, 1);
    closeMailTransport();
    await waitFor(() => other.sockets.size === 0);
    await sendMail({ to: "a@example.com", subject: "después", text: "z" });
    assert.equal(other.connections, 2);
  });
});

describe("servidor en la propia máquina que ofrece cifrado con un certificado suyo", () => {
  let own: FakeSmtp;
  let dir: string;
  before(async () => {
    dir = await mkdtemp(path.join(tmpdir(), "pz-smtp-"));
    const [key, cert] = [path.join(dir, "k.pem"), path.join(dir, "c.pem")];
    await promisify(execFile)("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "2", "-subj", "/CN=servidor.example.com", "-keyout", key, "-out", cert]);
    own = await fakeSmtp({ key: await readFile(key, "utf8"), cert: await readFile(cert, "utf8") });
  });
  after(async () => {
    (await import("../src/lib/mail")).closeMailTransport();
    for (const socket of own.sockets) socket.destroy();
    await new Promise<void>((r) => own.server.close(() => r()));
    await rm(dir, { recursive: true, force: true });
    pointAt(smtp);
  });

  test("el email sale, y cifrado (antes: «unable to verify the first certificate» y no salía ninguno)", async () => {
    const { sendMail } = await import("../src/lib/mail");
    pointAt(own);
    await sendMail({ to: "a@example.com", subject: "cifrado local", text: "x" });
    assert.deepEqual([own.subjects, own.encrypted], [["cifrado local"], 1]);
  });

  test("en cualquier otra máquina el certificado se sigue comprobando", async () => {
    const { envMailConfig, resolveMailConfig } = await import("../src/lib/mail-settings-core");
    const base = { SMTP_FROM: "a@example.com" };
    for (const env of [{ SMTP_PORT: "587" }, { SMTP_PORT: "465" }, { SMTP_PORT: "25", SMTP_ALLOW_PLAINTEXT: "1" }]) {
      for (const host of ["smtp.example.com", "192.168.1.5", "localhost.example.com"]) assert.equal(envMailConfig({ ...base, ...env, SMTP_HOST: host })!.anyCert, undefined, host);
      assert.equal(envMailConfig({ ...base, ...env, SMTP_HOST: "127.0.0.1" })!.anyCert, true);
    }
    // Lo guardado en Administración nunca lo salta. Y, de verdad, un certificado que no vale para el envío.
    const db = resolveMailConfig({}, { host: "127.0.0.1", port: 25, secure: false, user: "", fromName: "", fromAddress: "a@example.com" } as never, "");
    assert.equal(db.anyCert, undefined);
    const strict = nodemailer.createTransport({ host: "127.0.0.1", port: own.port, requireTLS: true });
    await assert.rejects(strict.sendMail({ from: "a@example.com", to: "b@example.com", text: "x" }), /certificate|self.signed/i);
  });
});

describe("cabeceras y remitente", () => {
  test("cada email lleva Auto-Submitted y X-Auto-Response-Suppress (sin respuestas automáticas)", async () => {
    const { sendMail } = await import("../src/lib/mail");
    pointAt(smtp);
    await sendMail({ to: "a@example.com", subject: "cabeceras", text: "x" });
    const head = smtp.heads.at(-1)!;
    assert.match(head, /^Auto-Submitted: auto-generated$/m);
    assert.match(head, /^X-Auto-Response-Suppress: All$/m);
    assert.match(head, /^From: Pizarro <pizarro@example\.com>$/m);
  });

  test("un remitente sin nombre sale con el de la organización o, sin ella, «Pizarro»", async () => {
    const { sendMail } = await import("../src/lib/mail");
    pointAt(smtp);
    // Sin base de datos (esta prueba no la tiene) no hay nombre de organización: «Pizarro».
    process.env.SMTP_FROM = "avisos@example.com";
    await sendMail({ to: "a@example.com", subject: "sin nombre", text: "x" });
    assert.match(smtp.heads.at(-1)!, /^From: Pizarro <avisos@example\.com>$/m);
  });
});

describe("reintento de un fallo pasajero", () => {
  const send = async (subject: string) => {
    const { mailRetry, sendMailRetrying } = await import("../src/lib/mail");
    mailRetry.delayMs = 50;
    pointAt(smtp);
    const settled: { error: string | null; deferred: boolean }[] = [];
    await sendMailRetrying({ to: "a@example.com", subject, text: "x" }, (error, deferred) => void settled.push({ error: error?.message ?? null, deferred }));
    return settled;
  };
  const received = (subject: string) => smtp.subjects.filter((s) => s === subject).length;
  const pause = () => new Promise((r) => setTimeout(r, 250));

  for (const fault of ["451", "data451"] as const) {
    test(`un ${fault} se reintenta una vez y, si sale, cuenta como enviado`, async () => {
      smtp.faults = [fault];
      const settled = await send(`pasajero ${fault}`);
      assert.deepEqual(settled, [], "el primer fallo no da el envío por perdido");
      await waitFor(() => settled.length === 1);
      assert.deepEqual(settled, [{ error: null, deferred: true }]);
    });
  }

  test("si el reintento también falla, se da el error y no hay un tercero", async () => {
    smtp.faults = ["451", "451"];
    const before = smtp.attempts;
    const settled = await send("dos fallos");
    await waitFor(() => settled.length === 1);
    assert.match(settled[0]!.error!, /451/);
    await pause();
    assert.equal(smtp.attempts, before + 2);
    assert.equal(received("dos fallos"), 0);
  });

  test("un 550 no se reintenta", async () => {
    smtp.faults = ["550"];
    const before = smtp.attempts;
    const settled = await send("rechazado");
    assert.equal(settled.length, 1);
    assert.equal(settled[0]!.deferred, false);
    await pause();
    assert.equal(smtp.attempts, before + 1);
  });

  test("un corte tras mandar el contenido no se reintenta", async () => {
    smtp.faults = ["cutAfter"];
    const settled = await send("cortado al final");
    assert.equal(settled.length, 1);
    assert.equal(settled[0]!.deferred, false);
    assert.ok(settled[0]!.error);
    await pause();
    assert.equal(received("cortado al final"), 1, "no se manda dos veces");
  });

  test("conexión rechazada: se reintenta", async () => {
    const { mailRetry, sendMailRetrying } = await import("../src/lib/mail");
    mailRetry.delayMs = 50;
    const closed = await fakeSmtp();
    await new Promise<void>((r) => closed.server.close(() => r()));
    pointAt(closed);
    const settled: (string | null)[] = [];
    await sendMailRetrying({ to: "a@example.com", subject: "rechazada", text: "x" }, (e) => void settled.push(e?.message ?? null));
    assert.deepEqual(settled, []);
    pointAt(smtp);
    await waitFor(() => settled.length === 1);
    assert.deepEqual(settled, [null]);
    assert.equal(received("rechazada"), 1);
  });

  test("en segundo plano, sendMail no falla hasta que falla el reintento", async () => {
    const { mailRetry, sendMail, sendMailInBackground } = await import("../src/lib/mail");
    mailRetry.delayMs = 50;
    pointAt(smtp);
    smtp.faults = ["451"];
    sendMailInBackground("prueba", () => sendMail({ to: "a@example.com", subject: "de fondo", text: "x" }));
    await waitFor(() => received("de fondo") === 1);
    // Fuera de segundo plano, quien espera la respuesta recibe el error al momento.
    smtp.faults = ["451"];
    await assert.rejects(sendMail({ to: "a@example.com", subject: "esperando", text: "x" }), /451/);
    await pause();
    assert.equal(received("esperando"), 0);
  });

  test("al apagar, un reintento pendiente se da por fallido sin esperar", async () => {
    const { mailRetry } = await import("../src/lib/mail");
    const { resetShutdownForTests, runShutdown } = await import("../src/lib/shutdown");
    smtp.faults = ["451"];
    const settled = await send("apagado");
    mailRetry.delayMs = 60_000;
    smtp.faults = ["451"];
    const slow: string[] = [];
    const { sendMailRetrying } = await import("../src/lib/mail");
    await sendMailRetrying({ to: "a@example.com", subject: "apagado lento", text: "x" }, (e) => void slow.push(e?.message ?? ""));
    await runShutdown("SIGTERM", { flushLogs: async () => {}, logEvent: () => {}, closeStreams: () => 0, stopListening: async () => ({ closed: 0, drained: async () => 0 }), exit: () => {}, graceMs: 2000, flushMs: 100 });
    resetShutdownForTests();
    assert.equal(slow.length, 1);
    assert.match(slow[0]!, /451/);
    await waitFor(() => settled.length === 1);
  });
});
