import assert from "node:assert/strict";
import { test } from "node:test";
import { NextRequest } from "next/server";
import { proxy } from "../src/proxy";

test("suscripción al calendario: GET y HEAD pasan sin sesión; escribir, no", async () => {
  const status = async (method: string) => (await proxy(new NextRequest("http://localhost/api/calendar/abc_DEF-123.ics", { method }))).status;
  assert.equal(await status("GET"), 200);
  assert.equal(await status("HEAD"), 200);
  assert.equal(await status("POST"), 401);
});

test("sin sesión, una página lleva al acceso; un guardado desde una página abierta llega a su acción (que dice «Sesión caducada»)", async () => {
  const send = async (headers: Record<string, string>, method = "POST") => {
    const res = await proxy(new NextRequest("http://localhost/p/uno?task=dos", { method, headers }));
    return [res.status, res.headers.get("location"), res.headers.get("set-cookie")];
  };
  assert.deepEqual(await send({}, "GET"), [307, "http://localhost/login?next=%2Fp%2Funo%3Ftask%3Ddos", null]);
  assert.deepEqual(await send({}), [307, "http://localhost/login?next=%2Fp%2Funo%3Ftask%3Ddos", null], "un formulario suelto, como antes");
  assert.deepEqual(await send({ "next-action": "x" }, "GET"), [307, "http://localhost/login?next=%2Fp%2Funo%3Ftask%3Ddos", null]);
  assert.deepEqual(await send({ "next-action": "x" }), [200, null, null]);
});
