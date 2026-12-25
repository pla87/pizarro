import { BOX_FILLER } from "./list-marker";
// Nombre de las casillas «- [ ]» de un Markdown pintado (Markdown.tsx y StaticMarkdown.tsx): el texto de su línea, para el
// lector de pantalla (salían como «casilla, no marcada», sin decir de qué). El de «Compartir fuera», en share-out-page.ts.

type HastNode = { type: string; tagName?: string; value?: string; properties?: Record<string, unknown>; children?: HastNode[] };

/** Donde acaba la línea de la casilla: lo que va debajo de ella (subtareas, una cita…) no es suyo. */
const BLOCK = /^(?:ul|ol|p|pre|blockquote|table|hr|h[1-6])$/;

/** Con el HTML escrito por la persona (`raw`), que se ve como texto. */
const textOf = (node: HastNode): string =>
  node.type === "text" || node.type === "raw" ? (node.value ?? "") : node.tagName === "img" ? String(node.properties?.alt ?? "") : (node.children ?? []).map(textOf).join("");

/** Plugin de rehype (react-markdown): pone `aria-label` a cada casilla. Es texto del propio documento: React lo escapa. */
export function rehypeTaskLabels() {
  return (tree: HastNode) => {
    const walk = (node: HastNode) => {
      const children = node.children ?? [];
      const at = children.findIndex((c) => c.tagName === "input" && c.properties?.type === "checkbox");
      if (at >= 0) {
        const rest = children.slice(at + 1);
        const end = rest.findIndex((c) => BLOCK.test(c.tagName ?? ""));
        const label = rest.slice(0, end < 0 ? undefined : end).map(textOf).join("").replace(/\s+/g, " ").trim();
        if (label && label !== BOX_FILLER) children[at]!.properties = { ...children[at]!.properties, ariaLabel: label };
      }
      children.forEach(walk);
    };
    walk(tree);
  };
}
