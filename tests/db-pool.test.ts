// Pool de PostgreSQL de la app (lib/db.ts → lib/db-pool.ts): tope de conexión, tamaño validado y mensaje claro.
import assert from "node:assert/strict";
import { createServer, type Socket } from "node:net";
import { test } from "node:test";
import pg from "pg";
import { closeWhenSilent, dbConnectErrorMessage, dbPoolConfig, dbTarget, DEFAULT_CONNECT_TIMEOUT_MS, DEFAULT_POOL_SIZE } from "../src/lib/db-pool";

test("sin variables: 10 conexiones y 20 s de tope para conectar", () => {
  assert.deepEqual(dbPoolConfig({}), { max: DEFAULT_POOL_SIZE, connectionTimeoutMillis: DEFAULT_CONNECT_TIMEOUT_MS, warnings: [] });
  assert.equal(DEFAULT_CONNECT_TIMEOUT_MS, 20_000);
  assert.deepEqual(dbPoolConfig({ DATABASE_POOL_SIZE: " ", DATABASE_CONNECT_TIMEOUT_MS: "" }).warnings, []);
});

test("DATABASE_POOL_SIZE y DATABASE_CONNECT_TIMEOUT_MS válidos se usan", () => {
  const c = dbPoolConfig({ DATABASE_POOL_SIZE: " 25 ", DATABASE_CONNECT_TIMEOUT_MS: "3000" });
  assert.equal(c.max, 25);
  assert.equal(c.connectionTimeoutMillis, 3000);
  assert.deepEqual(c.warnings, []);
});

test("un valor que no es un entero razonable: aviso y valor por defecto (antes NaN = pool sin límite)", () => {
  for (const bad of ["diez", "0", "-3", "2.5", "1e3", "9999", "10 conexiones"]) {
    const c = dbPoolConfig({ DATABASE_POOL_SIZE: bad });
    assert.equal(c.max, DEFAULT_POOL_SIZE, bad);
    assert.equal(c.warnings.length, 1, bad);
    assert.match(c.warnings[0]!, /DATABASE_POOL_SIZE/);
  }
  for (const bad of ["10s", "0", "50", "999999999"]) {
    const c = dbPoolConfig({ DATABASE_CONNECT_TIMEOUT_MS: bad });
    assert.equal(c.connectionTimeoutMillis, DEFAULT_CONNECT_TIMEOUT_MS, bad);
    assert.match(c.warnings[0] ?? "", /DATABASE_CONNECT_TIMEOUT_MS/, bad);
  }
});

test("el mensaje del log dice qué servidor y por qué, sin usuario ni contraseña", () => {
  const url = "postgresql://pizarro:s3creta@db.example.com:5433/pizarro?sslmode=require";
  assert.equal(dbTarget(url), "db.example.com:5433, base pizarro");
  const timeout = dbConnectErrorMessage(new Error("timeout exceeded when trying to connect"), url, 10_000);
  assert.match(timeout, /No se puede conectar con PostgreSQL \(db\.example\.com:5433, base pizarro\): no ha respondido en 10 s/);
  assert.doesNotMatch(timeout, /s3creta|pizarro:/);
  assert.match(dbConnectErrorMessage(Object.assign(new Error("connect ECONNREFUSED"), { code: "ECONNREFUSED" }), url, 10_000), /rechazado la conexión/);
  assert.match(dbConnectErrorMessage(Object.assign(new Error("getaddrinfo ENOTFOUND"), { code: "ENOTFOUND" }), url, 10_000), /no se encuentra el servidor/);
  assert.equal(dbTarget("no es una url"), "DATABASE_URL no válida");
});

test("con ese tope, un servidor que acepta la conexión y no contesta da error en vez de colgar", async () => {
  // Simula una base de datos colgada (o un cortafuegos que deja pasar el SYN y se calla): acepta y nunca responde.
  const sockets: Socket[] = [];
  const server = createServer((s) => void sockets.push(s));
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const { port } = server.address() as { port: number };
  const pool = new pg.Pool({ connectionString: `postgresql://x:y@127.0.0.1:${port}/z`, connectionTimeoutMillis: 300, max: 1 });
  try {
    const start = performance.now();
    await assert.rejects(pool.query("SELECT 1"), (err: Error) => /timeout/i.test(err.message));
    assert.ok(performance.now() - start < 5000);
  } finally {
    await pool.end().catch(() => undefined);
    for (const s of sockets) s.destroy();
    server.close();
  }
});

test("conexión muda: con una consulta en marcha se cierra y falla; sin nada en marcha, no se toca", async () => {
  // Servidor que acepta la sesión y contesta a la primera consulta; a las demás no contesta nunca (la red cortada sin avisar).
  const msg = (type: string, body: Buffer) => Buffer.concat([Buffer.from(type), Buffer.from(Uint32Array.of(0).buffer), body]);
  const framed = (type: string, body = Buffer.alloc(0)) => { const m = msg(type, body); m.writeUInt32BE(body.length + 4, 1); return m; };
  const ready = framed("Z", Buffer.from("I"));
  let queries = 0;
  const sockets: Socket[] = [];
  const server = createServer((sock) => {
    sockets.push(sock);
    let started = false;
    sock.on("error", () => {});
    sock.on("data", () => {
      if (!started) { started = true; sock.write(Buffer.concat([framed("R", Buffer.alloc(4)), ready])); return; }
      if (++queries === 1) sock.write(Buffer.concat([framed("C", Buffer.from("SELECT 0\0")), ready]));
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const client = new pg.Client({ host: "127.0.0.1", port: (server.address() as { port: number }).port, user: "u", database: "d", ssl: false });
  let closed = false;
  client.on("error", () => {});
  client.on("end", () => { closed = true; });
  try {
    await client.connect();
    closeWhenSilent(client as unknown as pg.PoolClient, 150);
    await client.query("SELECT 1");
    await new Promise((r) => setTimeout(r, 400));
    assert.equal(closed, false, "una conexión sin nada en marcha sigue abierta");
    const t0 = Date.now();
    await assert.rejects(() => client.query("SELECT 2"));
    assert.ok(Date.now() - t0 < 3000);
  } finally {
    for (const s of sockets) s.destroy();
    server.close();
  }
});
