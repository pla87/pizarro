import { Marked } from "marked";
import { COPY_MARKER } from "./markdown-copy";
import { UNDERLINE_HREF, underlineToLink } from "./markdown-underline";
import { escapeHtml } from "./html-escape";
import { isAttachmentSrc } from "./attachment-refs";
import { BOX_FILLER, emptyBoxes } from "./list-marker";
import { tooHeavyMarkdown } from "./markdown-depth";
import { mentionsToMarkdown, mentionsToPlain } from "./mentions";

/**
 * HTML de un Markdown de descripción para el portapapeles (Docs, Gmail…): negrita, listas, títulos, enlaces.
 * Sin HTML en bruto (se escapa); menciones como «@Nombre» en negrita; subrayado como <u>;
 * imágenes de adjuntos con ruta absoluta. El contenedor lleva COPY_MARKER para reconocerlo al pegar en Pizarro.
 */
export function markdownToHtml(markdown: string, origin = ""): string {
  const marked = new Marked({ gfm: true, breaks: false });
  marked.use({
    renderer: {
      html: ({ text }) => escapeHtml(text),
      link({ href, tokens }) {
        const inner = this.parser.parseInline(tokens);
        if (href === UNDERLINE_HREF) return `<u>${inner}</u>`;
        if (href.startsWith("#mention-")) return `<strong>${inner}</strong>`;
        return /^(https?:|mailto:|\/)/i.test(href) ? `<a href="${escapeHtml(href)}">${inner}</a>` : inner;
      },
      image: ({ href, text }) => (isAttachmentSrc(href) ? `<img alt="${escapeHtml(text)}" src="${escapeHtml(origin + href)}">` : escapeHtml(text)),
    },
  });
  const source = mentionsToMarkdown(underlineToLink(emptyBoxes(markdown, BOX_FILLER)));
  const body = tooHeavyMarkdown(source) ? `<p>${escapeHtml(mentionsToPlain(markdown)).replace(/\r\n|\r|\n/g, "<br>")}</p>` : marked.parse(source, { async: false });
  return `<div ${COPY_MARKER}="1">${body}</div>`.replace(new RegExp(`(<input [^>]*> )${BOX_FILLER}`, "g"), "$1");
}
