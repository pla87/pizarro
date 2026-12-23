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
