import type { Components } from "react-markdown";
import type { T } from "@/i18n/core";
import { isAttachmentSrc } from "@/lib/attachment-refs";
import { UNDERLINE_HREF, underlineToLink } from "@/lib/markdown-underline";
import { BOX_FILLER, emptyBoxes } from "@/lib/list-marker";
import { mentionsToMarkdown, mentionsToPlain } from "@/lib/mentions";
import { MISSING_DOC_HREF } from "@/lib/safe-url";

// Lo común del Markdown seguro que se pinta en el navegador (Markdown.tsx) y del que se pinta en el servidor
// (StaticMarkdown.tsx): mismos elementos y mismo texto de entrada. Sin "use client": lo importan los dos.

/** Elementos propios: subrayado, menciones, enlaces que abren aparte e imágenes solo de adjuntos de la app. */
export function markdownComponents(t: T): Components {
  return {
    a: ({ node: _node, href, children, ...props }) =>
      href === UNDERLINE_HREF ? (
        <u>{children}</u>
      ) : href?.startsWith("#mention-") ? (
        <span className="rounded bg-brand-50 px-1 font-medium text-brand-700 dark:bg-brand-500/15 dark:text-brand-100">{children}</span>
      ) : href === MISSING_DOC_HREF ? (
        // Solo en la Documentación (resolveMarkdownUrl): un archivo que no está. Igual que en un HTML, no lleva a ninguna parte.
        <span className="cursor-not-allowed underline decoration-dotted opacity-60" title={t("Enlace a otro archivo que no está en la Documentación")}>{children}</span>
      ) : !href ? (
        // Esquema prohibido (`javascript:`) o sin destino: con `href=""` parecía un enlace y abría esta misma página en otra pestaña.
        <>{children}</>
      ) : (
        <a {...props} href={href} target="_blank" rel="noopener noreferrer nofollow">
          {children}
        </a>
      ),
    img: ({ node: _node, alt, src }) =>
      isAttachmentSrc(src) ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img alt={alt ?? ""} src={src} loading="lazy" decoding="async" className="max-w-full rounded" />
      ) : (
        <span className="text-slate-500">{t("[imagen: {alt}]", { alt: alt ?? "" })}</span>
      ),
  };
}

/** Un texto demasiado anidado o cargado de signos para pintarlo (tooDeepMarkdown, markdown-budget): tal cual, sin formato. */
export const DeepText = ({ text }: { text: string }) => <div className="prose-md whitespace-pre-wrap">{mentionsToPlain(text)}</div>;

/** Texto que recibe react-markdown: el subrayado y las menciones guardados, convertidos a enlaces especiales. */
export const markdownSource = (text: string): string => mentionsToMarkdown(underlineToLink(emptyBoxes(text, BOX_FILLER)));
