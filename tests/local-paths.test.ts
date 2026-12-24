// `npm start` (scripts/start-local.mjs): las rutas de datos relativas se resuelven contra la raíz del proyecto, no
// contra .next/standalone (server.js hace process.chdir(__dirname) y cada compilación borra esa carpeta).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { test } from "node:test";
import { uploadDir } from "../src/lib/upload-dir";

type Fn = (env: Record<string, string | undefined>, root: string) => Record<string, string>;
// Especificador no literal: el script es .mjs (lo ejecuta node sin compilar) y tsc no tiene sus tipos.
const { absoluteDataPaths } = (await import(new URL("../scripts/local-paths.mjs", import.meta.url).href)) as { absoluteDataPaths: Fn };

const root = path.resolve("/srv/pizarro");

test("UPLOAD_DIR relativa (la de .env.example) o sin definir: dentro del proyecto, nunca en .next/standalone", () => {
  assert.deepEqual(absoluteDataPaths({ UPLOAD_DIR: "./uploads" }, root), { UPLOAD_DIR: path.join(root, "uploads") });
  assert.deepEqual(absoluteDataPaths({ UPLOAD_DIR: "datos/subidas " }, root), { UPLOAD_DIR: path.join(root, "datos", "subidas") });
  assert.deepEqual(absoluteDataPaths({}, root), { UPLOAD_DIR: path.join(root, "uploads") });
});

test("UPLOAD_DIR vacía, entre comillas o con espacios: nunca dentro de .next/standalone (cada compilación la borra)", () => {
  assert.deepEqual(absoluteDataPaths({ UPLOAD_DIR: "" }, root), { UPLOAD_DIR: path.join(root, "uploads") });
  assert.deepEqual(absoluteDataPaths({ UPLOAD_DIR: "  " }, root), { UPLOAD_DIR: path.join(root, "uploads") });
  assert.deepEqual(absoluteDataPaths({ UPLOAD_DIR: ' "/data/subidas" ' }, root), { UPLOAD_DIR: "/data/subidas" });
  const before = process.env.UPLOAD_DIR;
  try {
    for (const [raw, dir] of [["", path.resolve("uploads")], ["'/data/subidas'", "/data/subidas"], [" /data/subidas", "/data/subidas"]] as const) {
      process.env.UPLOAD_DIR = raw;
      assert.equal(uploadDir(), dir, raw);
    }
  } finally {
    if (before === undefined) delete process.env.UPLOAD_DIR;
    else process.env.UPLOAD_DIR = before;
  }
});

test("start.sh limpia UPLOAD_DIR igual que la app", () => {
  const head = readFileSync("scripts/start.sh", "utf8").split("\n").filter((l) => l.startsWith("UPLOAD_DIR=") || l.startsWith("export UPLOAD_DIR=")).join("\n");
  for (const [raw, dir] of [["", "/app/uploads"], ["  ", "/app/uploads"], [' "/data/mis subidas" ', "/data/mis subidas"], ["'/data'", "/data"], ["/data", "/data"]] as const) {
    const r = spawnSync("sh", ["-c", `${head}\nprintf '%s' "$UPLOAD_DIR"`], { env: { PATH: process.env.PATH, UPLOAD_DIR: raw } as unknown as NodeJS.ProcessEnv, encoding: "utf8" });
    assert.equal(r.stdout, dir, raw);
  }
});

test("las rutas absolutas (Docker, Railway) y las demás vacías no se tocan", () => {
  assert.deepEqual(absoluteDataPaths({ UPLOAD_DIR: "/app/uploads", BACKUP_EXTERNAL_DIR: "/mnt/usb", MAIL_OUTBOX_DIR: "" }, root), {});
});

test("también el buzón de pruebas y el destino externo de las copias, si son relativos", () => {
  assert.deepEqual(absoluteDataPaths({ UPLOAD_DIR: "/app/uploads", MAIL_OUTBOX_DIR: "outbox", BACKUP_EXTERNAL_DIR: "../copias" }, root), {
    MAIL_OUTBOX_DIR: path.join(root, "outbox"),
    BACKUP_EXTERNAL_DIR: path.resolve(root, "..", "copias"),
  });
});

test("npm start pasa por el lanzador, y el contenedor sigue arrancando server.js con /app/uploads", () => {
  const pkg = JSON.parse(readFileSync("package.json", "utf8")) as { scripts: Record<string, string> };
  assert.match(pkg.scripts.start!, /scripts\/start-local\.mjs$/);
  assert.match(readFileSync("Dockerfile", "utf8"), /UPLOAD_DIR=\/app\/uploads/);
  assert.match(readFileSync("scripts/start.sh", "utf8"), /exec node server\.js/);
});
