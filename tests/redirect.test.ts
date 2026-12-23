import assert from "node:assert/strict";
import { test } from "node:test";
import { loginUrl, safeNextPath } from "../src/lib/redirect";

test("permite rutas internas", () => {
  assert.equal(safeNextPath("/p/abc?task=1"), "/p/abc?task=1");
  assert.equal(safeNextPath("/settings"), "/settings");
});

test("conserva solo el fragmento #task=<id>", () => {
  assert.equal(safeNextPath("/p/abc#task=t_1-x"), "/p/abc#task=t_1-x");
  assert.equal(safeNextPath("/p/abc?vista=lista#task=t1"), "/p/abc?vista=lista#task=t1");
  assert.equal(safeNextPath("/p/abc#otra"), "/p/abc");
  assert.equal(safeNextPath("/p/abc#task=a%20b"), "/p/abc");
  assert.equal(safeNextPath("/p/abc#task="), "/p/abc");
});

test("bloquea redirecciones externas", () => {
  for (const bad of ["https://evil.com", "//evil.com", "/\\evil.com", "/\t/evil.com", "/\n/evil.com", "evil", "", "javascript:alert(1)", "/.//evil.com", "/a/..//evil.com", "/%2e//evil.com", "/%2E%2E//evil.com", "/./\\evil.com"]) {
    assert.equal(safeNextPath(bad), "/", JSON.stringify(bad));
  }
});

test("la dirección del acceso recuerda la página pedida (solo interna; la portada, no) y el motivo", () => {
  assert.equal(loginUrl("/p/abc?task=1"), "/login?next=%2Fp%2Fabc%3Ftask%3D1");
  assert.equal(loginUrl("/p/abc", "rate"), "/login?error=rate&next=%2Fp%2Fabc");
  assert.equal(loginUrl("/", "rate"), "/login?error=rate");
  assert.equal(loginUrl(""), "/login");
  assert.equal(loginUrl("//evil.com"), "/login");
});
