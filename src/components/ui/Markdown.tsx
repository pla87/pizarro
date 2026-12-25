"use client";

import { memo, useMemo } from "react";
import remarkGfm from "remark-gfm";
import { useT } from "@/i18n/client";
import { rehypeHeadingIds } from "@/lib/heading-ids";
import { remarkKeepBreaks } from "@/lib/markdown-breaks";
import { renderMarkdown } from "@/lib/markdown-budget";
import { tooDeepMarkdown } from "@/lib/markdown-depth";
import { safeMarkdownUrl } from "@/lib/safe-url";
import { rehypeSearchHighlight } from "@/lib/search-highlight";
import { rehypeTaskLabels } from "@/lib/task-line-labels";
import { DeepText, markdownComponents, markdownSource } from "./markdown-parts";
import { rehypeEmailSafe } from "./EmailSafe";

/**
 * Markdown seguro: react-markdown no interpreta HTML y las URLs pasan por una lista blanca propia. Para un texto que no
 * cambia en el navegador (páginas legales, licencia), StaticMarkdown: el mismo resultado sin enviar react-markdown.
 */
const PLUGINS = [rehypeTaskLabels, rehypeEmailSafe];
const HEADING_IDS = [...PLUGINS, rehypeHeadingIds];
const REMARK = [remarkGfm];
const REMARK_BREAKS = [remarkGfm, remarkKeepBreaks];

/**
 * `headingIds`: cada título lleva su `id` (heading-ids.ts), para llegar a un «#apartado» (visor de la Documentación).
 * `highlight`: lo buscado, resaltado en los nodos de texto (search-highlight.ts; antes de rehypeEmailSafe, que parte los
 * emails en varios nodos). `resolveUrl`: cambia la dirección de enlaces e imágenes antes de comprobar que es segura
 * (Documentación: enlaces entre sus archivos, resolveMarkdownUrl). `keepBreaks`: cada salto de línea se ve (comentarios).
 *
 * Con `memo` y los componentes guardados: escribir un comentario repinta la lista entera en cada tecla, y sin ellos se volvía
 * a leer el Markdown de todos y se creaban de nuevo sus enlaces e imágenes.
 */
export const Markdown = memo(function Markdown({ children, headingIds = false, highlight = "", keepBreaks = false, resolveUrl }: { children: string; headingIds?: boolean; highlight?: string; keepBreaks?: boolean; resolveUrl?: (url: string, kind: "href" | "src") => string }) {
  const t = useT();
  const plugins = useMemo(() => {
    const base = headingIds ? HEADING_IDS : PLUGINS;
    return highlight ? [() => rehypeSearchHighlight(highlight), ...base] : base;
  }, [headingIds, highlight]);
  const components = useMemo(() => markdownComponents(t), [t]);
  const content = useMemo(() => {
    const source = markdownSource(children);
    if (tooDeepMarkdown(source)) return null;
    return renderMarkdown({
      children: source, remarkPlugins: keepBreaks ? REMARK_BREAKS : REMARK, rehypePlugins: plugins, components,
      urlTransform: resolveUrl ? (url, key) => (key === "href" || key === "src" ? safeMarkdownUrl(resolveUrl(url, key)) : safeMarkdownUrl(url)) : safeMarkdownUrl,
    });
  }, [children, keepBreaks, plugins, components, resolveUrl]);
  return content ? <div className="prose-md">{content}</div> : <DeepText text={children} />;
});
