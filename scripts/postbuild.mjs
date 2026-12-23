// Tras `next build`:
// 1. Empaqueta el worker de los PDF (src/lib/report-pdf-worker.ts) con @react-pdf/renderer y todas sus dependencias en
//    un solo fichero, dist/pdf-worker.mjs: el servidor de Next no carga @react-pdf (solo le pasa datos al worker), así
//    que el standalone no lo incluye. En Docker, dist/ se copia entero a la imagen (Dockerfile); para `npm start`, el
//    fichero se copia también a .next/standalone/dist (server.js se ejecuta desde esa carpeta).
// 2. Copia los recursos estáticos dentro de .next/standalone, tanto para `npm start` como para Docker (el Dockerfile ya no los copia).
// 3. Quita del standalone los datos y secretos que no deben ir en él (ver más abajo).
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { Worker } from "node:worker_threads";
import path from "node:path";
import { build } from "esbuild";

// pdfkit carga las 14 fuentes estándar (Helvetica…) con un require() creado en tiempo de ejecución
// (createRequire + "#standard-fonts/…" hasta la 0.20; "./standard-fonts/….cjs" desde la 0.21), que esbuild no puede
// seguir: sin esto, el worker empaquetado las buscaría en
// un node_modules que la imagen no tiene. Se cambian por imports normales (unos 190 KB) para que queden dentro.
const pdfkitStandardFonts = {
  name: "pdfkit-standard-fonts",
  setup(b) {
    b.onLoad({ filter: /[\\/]pdfkit[\\/]js[\\/]pdfkit\.node\.mjs$/ }, (args) => {
      const imports = [];
      const contents = readFileSync(args.path, "utf8").replace(/\brequire\$1\('(?:#|\.\/)standard-fonts\/(\w+)(?:\.cjs)?'\)/g, (_, font) => {
        imports.push(`import __pdfkitFont_${font} from "pdfkit/standard-fonts/${font}";`);
        return `__pdfkitFont_${font}`;
      });
      if (imports.length !== 14) throw new Error(`pdfkit: se esperaban 14 fuentes estándar y hay ${imports.length}; revisa este plugin`);
      return { contents: `${imports.join("\n")}\n${contents}`, loader: "js" };
    });
  },
};

// unicode-properties (de fontkit) carga desde la 2.0 su tabla con readFileSync(new URL("./data.trie", import.meta.url))
// en Node: empaquetado, la buscaría junto a dist/pdf-worker.mjs y el worker no arrancaría (ENOENT). Su versión para
// navegador lleva la misma tabla en base64 dentro del JavaScript: se usa esa.
const unicodeTrieInline = {
  name: "unicode-properties-trie",
  setup(b) {
    b.onResolve({ filter: /^#binary-trie$/ }, (args) => {
      if (!/[\\/]unicode-properties[\\/]/.test(args.importer)) return undefined;
      return { path: path.join(path.dirname(args.importer), "binaryTrie.browser.js") };
    });
  },
};

await build({
  entryPoints: ["src/lib/report-pdf-worker.ts"],
  outfile: "dist/pdf-worker.mjs",
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22",
  // React en modo producción (más rápido y sin avisos de desarrollo).
  define: { "process.env.NODE_ENV": '"production"' },
  // Algunas dependencias usan require() de CommonJS: en ESM hay que crearlo.
  banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
  legalComments: "none",
  logLevel: "warning",
  plugins: [pdfkitStandardFonts, unicodeTrieInline],
});

// Prueba de humo: el worker, copiado solo a una carpeta temporal (como en la imagen, sin node_modules al lado), genera
// un PDF. Una dependencia que lea un fichero suyo al cargar (unicode-properties 2.0) o fuentes que el plugin no
// encuentre (pdfkit 0.21) rompían aquí la release, no en las comprobaciones de los PR (que no empaquetan el worker).
{
  const dir = mkdtempSync(path.join(tmpdir(), "pz-pdf-worker-"));
  try {
    const file = path.join(dir, "pdf-worker.mjs");
    cpSync("dist/pdf-worker.mjs", file);
    const worker = new Worker(file);
    const job = { kind: "program", locale: "es", input: { project: "Prueba ñ", today: "2026-01-01", withAssignee: false, sessions: [] } };
    const reply = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("el worker no respondió en 60 s")), 60_000);
      worker.once("message", (m) => { clearTimeout(timer); resolve(m); });
      worker.once("error", (e) => { clearTimeout(timer); reject(e); });
      worker.postMessage({ id: 1, job });
    }).finally(() => worker.terminate());
    if (!reply.ok) throw new Error(reply.error);
    if (Buffer.from(reply.pdf).subarray(0, 5).toString() !== "%PDF-") throw new Error("no devolvió un PDF");
  } catch (err) {
    throw new Error(`dist/pdf-worker.mjs no genera PDF: ${err instanceof Error ? err.message : err}`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

mkdirSync(".next/standalone/dist", { recursive: true });
cpSync("dist/pdf-worker.mjs", ".next/standalone/dist/pdf-worker.mjs");
cpSync(".next/static", ".next/standalone/.next/static", { recursive: true });
if (existsSync("public")) cpSync("public", ".next/standalone/public", { recursive: true });
// Fuera de Docker (donde .dockerignore los aparta) el standalone acababa con COPIAS de datos y secretos: Next copia el
// .env por su cuenta, y con Turbopack el trazado de instrumentation.js (al que no se aplica outputFileTracingExcludes de
// next.config.ts, que sí cubre las rutas) arrastra la carpeta de subidas del proyecto (path.resolve("./uploads") en
// upload-dir.ts) con sus copias de seguridad. No hacen falta: `npm start` lee el .env del proyecto y el contenedor
// recibe las variables del entorno. Borrarlas no toca datos reales: `npm start` (scripts/start-local.mjs) resuelve
// UPLOAD_DIR relativa contra la raíz del proyecto antes de que server.js cambie a .next/standalone, así que el
// servidor nunca escribe aquí (antes, con UPLOAD_DIR="./uploads", las subidas acababan en .next/standalone/uploads y
// cada compilación las borraba).
const standalone = ".next/standalone";
const uploadRel = path.relative(process.cwd(), path.resolve(process.env.UPLOAD_DIR?.trim() || "./uploads"));
const unwanted = [
  ...readdirSync(standalone).filter((f) => f.startsWith(".env")),
  "uploads",
  "backups",
  ...(uploadRel && !uploadRel.startsWith("..") && !path.isAbsolute(uploadRel) ? [uploadRel] : []),
  ...(existsSync(`${standalone}/deploy`) ? readdirSync(`${standalone}/deploy`).filter((f) => f.startsWith(".env") || f.startsWith("recovery-kit")).map((f) => `deploy/${f}`) : []),
];
for (const f of new Set(unwanted)) rmSync(path.join(standalone, f), { recursive: true, force: true });
