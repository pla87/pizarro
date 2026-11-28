import assert from "node:assert/strict";
import { test } from "node:test";
import { safeNextPath } from "../src/lib/redirect";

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
