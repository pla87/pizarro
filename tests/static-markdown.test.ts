// Páginas públicas con texto fijo (privacidad, condiciones, licencia): el Markdown se pinta en el servidor
// (StaticMarkdown), así react-markdown y remark (~44 KB comprimidos) no se descargan en el navegador.
import assert from "node:assert/strict";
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
    // Toda dirección pasa por safeMarkdownUrl, también la que cambia la Documentación (`resolveUrl`).
    assert.match(src, /urlTransform=\{(?:safeMarkdownUrl|resolveUrl \? \(url, key\) => \(key === "href" \|\| key === "src" \? safeMarkdownUrl\(resolveUrl\(url, key\)\) : safeMarkdownUrl\(url\)\) : safeMarkdownUrl)\}/, f);
    assert.match(src, /remarkPlugins=\{\[remarkGfm\]\}/, f);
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
