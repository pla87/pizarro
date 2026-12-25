import remarkGfm from "remark-gfm";
import type { T } from "@/i18n/core";
import { renderMarkdown } from "@/lib/markdown-budget";
import { tooDeepMarkdown } from "@/lib/markdown-depth";
import { safeMarkdownUrl } from "@/lib/safe-url";
import { rehypeTaskLabels } from "@/lib/task-line-labels";
import { DeepText, markdownComponents, markdownSource } from "./markdown-parts";
import { rehypeEmailSafe } from "./EmailSafe";

/**
 * Markdown seguro pintado en el servidor (componente de servidor): el mismo HTML que <Markdown>, pero react-markdown,
 * remark y sus dependencias (~44 KB comprimidos) no llegan al navegador. Para textos que no cambian en la página:
 * política de privacidad, condiciones y licencia (páginas públicas que se abren sin sesión, a menudo desde el móvil).
 */
export function StaticMarkdown({ children, t }: { children: string; t: T }) {
  const source = markdownSource(children);
  const content = tooDeepMarkdown(source)
    ? null
    : renderMarkdown({ children: source, remarkPlugins: [remarkGfm], rehypePlugins: [rehypeTaskLabels, rehypeEmailSafe], urlTransform: safeMarkdownUrl, components: markdownComponents(t) });
  return content ? <div className="prose-md">{content}</div> : <DeepText text={children} />;
}
