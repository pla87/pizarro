import assert from "node:assert/strict";
import { test } from "node:test";
import { markdownSource } from "../src/components/ui/markdown-parts";
import { markdownToPlain } from "../src/lib/ics";
import { BOX_FILLER } from "../src/lib/list-marker";
import { markdownToPdfBlocks } from "../src/lib/pdf-markdown";
import { shareMarkdownHtml } from "../src/lib/share-out-page";
import { rehypeTaskLabels } from "../src/lib/task-line-labels";
import { COPY_MARKER } from "../src/lib/markdown-copy";
import { escapeHtml } from "../src/lib/html-escape";
import { markdownToHtml } from "../src/lib/markdown-html";
import { markdownToHtml as siteMarkdownToHtml } from "../src/lib/site-markdown";

test("markdownToHtml conserva negrita, listas, títulos, subrayado y menciones, y marca el origen", () => {
  const html = markdownToHtml("## Título\n\n**negrita** y ++sub++\n\n- uno\n- dos\n\nHola @[Ana](user:abc1)");
  assert.ok(html.includes(COPY_MARKER));
  assert.match(html, /<h2>Título<\/h2>/);
  assert.match(html, /<strong>negrita<\/strong>/);
  assert.match(html, /<u>sub<\/u>/);
  assert.match(html, /<ul>[\s\S]*<li>uno<\/li>/);
  assert.match(html, /<strong>@Ana<\/strong>/);
});

test("markdownToHtml no deja pasar HTML en bruto y pone ruta absoluta a los adjuntos", () => {
  const html = markdownToHtml("<script>alert(1)</script>\n\n![x](/api/attachments/a1)", "https://app.example.com");
  assert.ok(!html.includes("<script"));
  assert.ok(html.includes('src="https://app.example.com/api/attachments/a1"'));
});

test("escapeHtml (el mismo en emails, portapapeles y web): también la comilla simple", () => {
  assert.equal(escapeHtml(`<a href="x" title='y'>&</a>`), "&lt;a href=&quot;x&quot; title=&#39;y&#39;&gt;&amp;&lt;/a&gt;");
  const img = markdownToHtml("![it's \"x\"](/api/attachments/a1)", "https://app.example.com");
  assert.ok(img.includes('alt="it&#39;s &quot;x&quot;"'), img);
  assert.equal(siteMarkdownToHtml("Pizarro's <b>"), "<p>Pizarro&#39;s &lt;b&gt;</p>");
});

test("una casilla sin texto se ve como casilla en la tarea, la copia, «Compartir fuera», el PDF y el calendario", () => {
  const md = "- [x] uno\n- [ ]\n- [ ] tres";
  assert.equal(markdownSource(md), `- [x] uno\n- [ ] ${BOX_FILLER}\n- [ ] tres`);
  const copy = markdownToHtml(md);
  const share = shareMarkdownHtml(md, { token: "t", attachments: new Set(), appOrigin: null });
  for (const html of [copy, share]) {
    assert.equal(html.match(/type="checkbox"/g)?.length, 3, html);
    assert.doesNotMatch(html, /\[ \]/);
    // El carácter de relleno no llega al lector de pantalla…
    assert.doesNotMatch(html, new RegExp(`aria-label="${BOX_FILLER}`));
  }
  const box = { type: "element", tagName: "input", properties: { type: "checkbox" } as Record<string, unknown> };
  rehypeTaskLabels()({ type: "element", tagName: "li", children: [box, { type: "text", value: ` ${BOX_FILLER}` }] });
  assert.equal(box.properties.ariaLabel, undefined);
  // … ni al portapapeles.
  assert.ok(!copy.includes(BOX_FILLER));
  const [list] = markdownToPdfBlocks(md);
  assert.ok(list?.t === "list");
  assert.deepEqual(list.items.map((i) => [i.checked, i.blocks]), [[true, [{ t: "p", runs: [{ text: "uno" }] }]], [false, [{ t: "p", runs: [] }]], [false, [{ t: "p", runs: [{ text: "tres" }] }]]]);
  assert.equal(markdownToPlain(md), "[x] uno\n[ ] \n[ ] tres");
});
