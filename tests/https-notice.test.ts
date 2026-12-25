// Aviso de /login cuando la página se abre por http y la instalación es de https (la cookie de sesión lleva Secure).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { insecureHere } from "../src/components/auth/insecure-here";

test("ronda 94: solo se avisa donde el navegador descarta la cookie: http fuera de este ordenador", () => {
  assert.equal(insecureHere({ protocol: "http:" }, false), true);
  assert.equal(insecureHere({ protocol: "http:" }, true), false, "localhost es un contexto seguro: la guarda");
  assert.equal(insecureHere({ protocol: "https:" }, true), false);
  // Sin cookie Secure (instalación por http en la red de casa) no hay nada que avisar.
  assert.match(readFileSync("src/app/login/page.tsx", "utf8"), /cookieSecure\(\) && process\.env\.APP_URL && <HttpsNotice/);
});
