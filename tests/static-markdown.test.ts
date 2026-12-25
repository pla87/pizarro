// Páginas públicas con texto fijo (privacidad, condiciones, licencia): el Markdown se pinta en el servidor
// (StaticMarkdown), así react-markdown y remark (~44 KB comprimidos) no se descargan en el navegador.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { markdownComponents } from "../src/components/ui/markdown-parts";
import { safeMarkdownUrl } from "../src/lib/safe-url";

const read = (f: string) => readFileSync(f, "utf8");

test("StaticMarkdown es un componente de servidor y comparte los elementos con Markdown", () => {
  const server = read("src/components/ui/StaticMarkdown.tsx");
  assert.doesNotMatch(server, /^["']use client["']/m);
  assert.doesNotMatch(server, /useT|useState|useEffect/);
  for (const f of ["src/components/ui/StaticMarkdown.tsx", "src/components/ui/Markdown.tsx"]) {
    const src = read(f);
    assert.match(src, /markdownComponents\(t\)/, f);
    assert.match(src, /markdownSource\(children\)/, f);
    assert.match(src, /tooDeepMarkdown\(source\)/, f);
    // Toda dirección pasa por safeMarkdownUrl, también la que cambia la Documentación (`resolveUrl`).
    assert.match(src, /urlTransform: (?:safeMarkdownUrl,|resolveUrl \? \(url, key\) => \(key === "href" \|\| key === "src" \? safeMarkdownUrl\(resolveUrl\(url, key\)\) : safeMarkdownUrl\(url\)\) : safeMarkdownUrl,)/, f);
    assert.match(src, /remarkPlugins: (?:\[remarkGfm\]|keepBreaks \? REMARK_BREAKS : REMARK),/, f);
    // Siempre con el tope de renderMarkdown, nunca directamente.
    assert.match(src, /renderMarkdown\(\{/, f);
    assert.doesNotMatch(src, /from "react-markdown"/, f);
  }
  assert.doesNotMatch(read("src/components/ui/markdown-parts.tsx"), /^["']use client["']/m);
});

test("privacidad, condiciones y licencia usan StaticMarkdown, no el Markdown del navegador", () => {
  for (const f of ["src/components/auth/LegalPage.tsx", "src/app/licencia/page.tsx"]) {
    const src = read(f);
    assert.match(src, /<StaticMarkdown t=\{t\}>/, f);
    assert.doesNotMatch(src, /components\/ui\/Markdown"/, f);
  }
});

test("un enlace con un esquema prohibido o sin destino sale como texto, no como enlace a la propia página", () => {
  const Link = markdownComponents(((s: string) => s) as never).a as unknown as (p: { href?: string; children: string }) => { type: unknown; props: { href?: string; children: string } };
  assert.equal(safeMarkdownUrl("javascript:alert(1)"), "");
  for (const href of ["", undefined]) {
    const el = Link({ href, children: "pulsa" });
    assert.notEqual(el.type, "a");
    assert.equal(el.props.children, "pulsa");
  }
  assert.equal(Link({ href: "https://example.com", children: "web" }).type, "a");
});

test("cada casilla «- [ ]» se llama como el texto de su línea, sin lo que cuelga de ella ni HTML de la persona", () => {
  // En un proceso aparte: con la condición react-server no se puede importar react-markdown (ver attachment-refs.test.ts).
  const script = `
    import { createElement } from "react";
    import { renderToStaticMarkup } from "react-dom/server";
    import ReactMarkdown from "react-markdown";
    import remarkGfm from "remark-gfm";
    import { markdownComponents, markdownSource } from "./src/components/ui/markdown-parts";
    import { rehypeEmailSafe } from "./src/components/ui/EmailSafe";
    import { rehypeTaskLabels } from "./src/lib/task-line-labels";
    process.stdout.write(renderToStaticMarkup(createElement(ReactMarkdown, { remarkPlugins: [remarkGfm], rehypePlugins: [rehypeTaskLabels, rehypeEmailSafe], components: markdownComponents((s) => s) }, markdownSource(process.argv[1]))));
  `;
  const md = '- [ ] Llamar a **Ana** y a @[Bea](user:u1)\n  - [x] Hija\n- [x] "><img src=x onerror=alert(1)> ana@example.com\n- normal\n\n1. [ ] Suelta\n\n   Otro párrafo\n\n2. [ ] Última';
  const html = execFileSync(process.execPath, ["--import", "tsx", "--input-type=module", "-e", script, "--", md], { encoding: "utf8" });
  assert.deepEqual(
    [...html.matchAll(/<input type="checkbox"[^>]*? aria-label="([^"]*)"/g)].map((m) => m[1]),
    ["Llamar a Ana y a @Bea", "Hija", "&quot;&gt;&lt;img src=x onerror=alert(1)&gt; ana@example.com", "Suelta", "Última"],
    html,
  );
  assert.equal(html.match(/<input/g)?.length, 5, html);
  assert.doesNotMatch(html, /<img/, html);
  // Los dos componentes lo llevan.
  assert.match(read("src/components/ui/StaticMarkdown.tsx"), /rehypePlugins: \[rehypeTaskLabels, /);
  assert.match(read("src/components/ui/Markdown.tsx"), /PLUGINS = \[rehypeTaskLabels, /);
});

test("un comentario se ve con los saltos de línea con los que se escribió", () => {
  // `npm test` corre con la condición react-server (sin react-dom/server): se pinta en un proceso aparte.
  const script = `
    import { createElement } from "react";
    import { renderToStaticMarkup } from "react-dom/server";
    import ReactMarkdown from "react-markdown";
    import remarkGfm from "remark-gfm";
    import { remarkKeepBreaks } from "./src/lib/markdown-breaks";
    const html = (md) => renderToStaticMarkup(createElement(ReactMarkdown, { remarkPlugins: [remarkGfm, remarkKeepBreaks], children: md }));
    process.stdout.write(JSON.stringify(JSON.parse(process.argv[1]).map(html)));
  `;
  const cases = [
    ["Horario:\n9:00 Ana\n11:30 **Pepe**\ny Luis", "<p>Horario:<br/>\n9:00 Ana<br/>\n11:30 <strong>Pepe</strong><br/>\ny Luis</p>"],
    ["- uno\n  sigue\n- dos", "<ul>\n<li>uno<br/>\nsigue</li>\n<li>dos</li>\n</ul>"],
    // El código, igual; y un salto escrito como tal en Markdown no sale dos veces.
    ["```\na\nb\n```", "<pre><code>a\nb\n</code></pre>"],
    ["a  \nb", "<p>a<br/>\nb</p>"],
  ];
  const out = execFileSync(process.execPath, ["--import", "tsx", "--input-type=module", "-e", script, JSON.stringify(cases.map(([md]) => md))], { encoding: "utf8", timeout: 60_000 });
  assert.deepEqual(JSON.parse(out), cases.map(([, html]) => html));
  for (const f of ["src/components/board/TaskComments.tsx", "src/components/board/ArchivedTaskView.tsx"]) assert.match(read(f), /<Markdown keepBreaks>\{c\.body\}/, f);
});

test("miles de signos, citas o puntos de lista seguidos no paran la página: sale el texto tal cual; lo de verdad se ve igual", () => {
  const script = `
    import { readFileSync } from "node:fs";
    import { createElement } from "react";
    import { renderToStaticMarkup } from "react-dom/server";
    import ReactMarkdown from "react-markdown";
    import remarkGfm from "remark-gfm";
    import { StaticMarkdown } from "./src/components/ui/StaticMarkdown";
    import { renderMarkdown } from "./src/lib/markdown-budget";
    const { heavy, files } = JSON.parse(process.argv[1]);
    const t = (s) => s;
    const out = heavy.map(([piece, times]) => {
      const start = performance.now();
      const html = renderToStaticMarkup(createElement(StaticMarkdown, { t, children: piece.repeat(times) }));
      return [Math.round(performance.now() - start), html.slice(0, 60)];
    });
    const same = files.map((f) => {
      const children = readFileSync(f, "utf8");
      const el = renderMarkdown({ children, remarkPlugins: [remarkGfm] });
      return !!el && renderToStaticMarkup(el) === renderToStaticMarkup(createElement(ReactMarkdown, { children, remarkPlugins: [remarkGfm] }));
    });
    process.stdout.write(JSON.stringify({ out, same }));
  `;
  const heavy: [string, number][] = [["*a", 25_000], ["~a", 25_000], ["_~]", 15_000], ["[a](b", 10_000], ["> a\n\n", 10_000], ["- a\n\nb\n\n", 6_000], ["a  \n", 20_000], ["- a\n", 50_000], ["# h\n", 50_000], ["|x|y|\n", 33_000]];
  const files = ["docs/MANUAL.md", "CHANGELOG.md", "README.md", "LICENSE.md"];
  const run = execFileSync(process.execPath, ["--import", "tsx", "--input-type=module", "-e", script, JSON.stringify({ heavy, files })], { encoding: "utf8", timeout: 110_000 });
  const { out, same } = JSON.parse(run) as { out: [number, string][]; same: boolean[] };
  out.forEach(([ms, html], i) => {
    assert.match(html, /^<div class="prose-md whitespace-pre-wrap">/, heavy[i]![0]);
    assert.ok(ms < 6000, `${JSON.stringify(heavy[i]![0])}: ${ms} ms`);
  });
  assert.deepEqual(same, files.map(() => true));
});
