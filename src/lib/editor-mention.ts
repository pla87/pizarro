import Mention from "@tiptap/extension-mention";
import { MENTION_SOURCE, mentionToken } from "./mentions";

const MENTION_MD_RE = new RegExp(`^${MENTION_SOURCE}`, "i");

/**
 * Mención como chip no editable. En Markdown se guarda exactamente como @[Nombre](user:ID)
 * (ver src/lib/mentions.ts). La sugerencia (`@`) se configura desde el editor.
 */
export const MentionChip = Mention.extend({
  // Pegada como HTML: solo si con su nombre y su id sale una mención de verdad; si no, queda el texto que se ve.
  parseHTML() {
    return [
      {
        tag: `span[data-type="${this.name}"]`,
        getAttrs: (el) => {
          const token = mentionToken(el.getAttribute("data-label") ?? "", el.getAttribute("data-id") ?? "");
          return MENTION_MD_RE.exec(token)?.[0] === token ? null : false;
        },
      },
    ];
  },
  markdownTokenName: "mention",
  markdownTokenizer: {
    name: "mention",
    level: "inline",
    start: (src: string) => src.indexOf("@["),
    tokenize: (src: string) => {
      const m = MENTION_MD_RE.exec(src);
      if (!m) return undefined;
      return { type: "mention", raw: m[0], mentionId: m[2], mentionLabel: m[1] };
    },
  },
  parseMarkdown: (token, helpers) =>
    helpers.createNode("mention", { id: (token as { mentionId?: string }).mentionId, label: (token as { mentionLabel?: string }).mentionLabel }),
  renderMarkdown: (node) => mentionToken(String(node.attrs?.label ?? ""), String(node.attrs?.id ?? "")),
});
