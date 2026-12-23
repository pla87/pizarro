import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { likeLiteral, sameEmail, sameText } from "../src/lib/same-text";

test("sameText: el texto se busca tal cual", () => {
  assert.deepEqual(sameText("a_b%c\\d"), { equals: "a\\_b\\%c\\\\d", mode: "insensitive" });
  assert.equal(likeLiteral("ana@example.com"), "ana@example.com");
  assert.ok(sameEmail(" Ana@Example.com", "ana@example.com"));
  assert.ok(!sameEmail("a_b@example.com", "a.b@example.com"));
});

test("toda búsqueda por texto sin distinguir mayúsculas pasa por sameText o likeLiteral", () => {
  const files = (readdirSync("src", { recursive: true }) as string[]).filter((f) => /\.tsx?$/.test(f) && !f.startsWith("generated") && f !== "lib/same-text.ts");
  assert.ok(files.length > 300);
  const wrong = files.filter((f) => {
    const text = readFileSync(`src/${f}`, "utf8");
    return /insensitive/.test(text.replace(/\/\/.*$/gm, "").replace(/contains: q, mode: "insensitive"/g, "")) || (/contains: q, mode/.test(text) && !/const q = likeLiteral\(/.test(text));
  });
  assert.deepEqual(wrong, []);
});
