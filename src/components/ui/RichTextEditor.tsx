"use client";

import { Extension, type Editor } from "@tiptap/core";
import { dropCursor } from "@tiptap/pm/dropcursor";
import { Plugin, TextSelection } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
import { EditorContent, useEditor, useEditorState } from "@tiptap/react";
import { Markdown } from "@tiptap/markdown";
import { AtSign, Bold, Check, Code, Code2, Heading2, Heading3, IndentDecrease, IndentIncrease, Italic, Link2, List, ListOrdered, Minus, Pilcrow, Quote, Strikethrough, Underline, Unlink, X } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useT } from "@/i18n/client";
import { ListDeleteFix } from "@/lib/editor-keys";
import { formatExtensions } from "@/lib/editor-extensions";

// Para DescriptionField, que la recibe al cargar el editor (así no importa ProseMirror por su cuenta).
export { insertImageBlocks } from "@/lib/editor-extensions";
import { safeMarkdownUrl } from "@/lib/safe-url";
import { MentionChip } from "@/lib/editor-mention";
import { mentionSuffix } from "@/lib/mention-edit";
import { normalizeEditorMarkdown } from "@/lib/markdown-entities";
import { COPY_MARKER } from "@/lib/markdown-copy";
import { markdownFromPaste } from "@/lib/markdown-paste";
import { htmlHasText } from "@/lib/clipboard-files";
import { replaceHtmlTables } from "@/lib/paste-table";
import type { UserOption } from "@/lib/types";
import { normalizeSearch } from "@/lib/search-accents";
import { Avatar } from "./Avatar";
import { GOOGLE_COMMANDS as COMMANDS, GoogleFileIcon } from "./googleFiles";
import { cn } from "./cn";
import { DictationButton, insertIntoEditor } from "./DictationButton";
import { registerDragEditor } from "./dragMove";
import { pastedFiles } from "./pasteFiles";
import { FormatToolbar, FORMAT_BAR_CLASS, FORMAT_BOX_CLASS, type FormatItems } from "./FormatToolbar";
import { scrollActiveOption, useSuggestionsStyle } from "./suggestionsPopup";
import type { MentionCommand } from "./MentionTextarea";

type Option =
  | { kind: "user"; id: string; label: string }
  | { kind: "command"; id: MentionCommand; label: string; hint: string };


interface Popup {
  items: Option[];
  active: number;
}

const NO_OPTIONS: Option[] = [];

interface Props {
  /** Markdown actual. El editor es la fuente de verdad mientras se escribe. */
  value: string;
  onChange: (markdown: string) => void;
  onSubmit?: () => void;
  onCancel?: () => void;
  id?: string;
  placeholder?: string;
  autoFocus?: boolean;
  className?: string;
  /** Personas mencionables con «@». */
  users?: UserOption[];
  /** Si se indica, @docs, @sheets y @slides aparecen como comandos. Debe abrir la pestaña de forma síncrona. */
  onCommand?: (command: MentionCommand) => void;
  /** El editor ya existe (con `immediatelyRender: false` se crea tras montar): ver el campo provisional de DescriptionField. */
  onReady?: (editor: Editor) => void;
  /**
   * Textos largos (la release): con él, cada cambio solo avisa (sin escribir el Markdown del documento entero en cada
   * tecla) y quien lo usa lo lee del editor cuando lo necesita (onReady). `onChange` no se llama.
   */
  onEdit?: (editor: Editor) => void;
  /**
   * Las imágenes soltadas en el texto se insertan ahí (DescriptionField con `onFiles`): al arrastrarlas sale la línea de
   * soltar. Sin él, los archivos arrastrados solo se adjuntan y el editor no la enseña (ver AttachAwareDropcursor).
   */
  imageDrops?: boolean;
}

/**
 * Línea de soltar (el dropcursor de ProseMirror, la de StarterKit con su mismo aspecto) solo cuando lo soltado va al texto:
 * al arrastrar texto o un bloque del propio editor, o imágenes si el campo las inserta (`showFiles`, ver DescriptionField).
 * Con archivos que solo se adjuntan (un ZIP, o cualquiera en «Nueva tarea»), la caja se queda quieta y el aviso «Suelta
 * para adjuntar» lo dice todo: antes la línea seguía al ratón por el texto como si el archivo fuera a entrar ahí.
 * La vista del dropcursor escucha `dragover` en el editor y llama a su método `dragover` en cada evento: se sustituye en
 * la instancia por uno que ignora esos arrastres (sin `dragover`, la línea no aparece).
 */
const AttachAwareDropcursor = Extension.create<{ showFiles: (e: DragEvent) => boolean }>({
  name: "attachAwareDropcursor",
  addOptions: () => ({ showFiles: () => false }),
  addProseMirrorPlugins() {
    const showFiles = this.options.showFiles;
    const base = dropCursor({ color: "currentColor", width: 1 });
    return [
      new Plugin({
        view(view) {
          const inner = base.spec.view!(view) as ReturnType<NonNullable<typeof base.spec.view>> & { dragover?: (e: DragEvent) => void };
          const dragover = inner.dragover?.bind(inner);
          if (dragover) inner.dragover = (e) => (!draggingFiles(e) || showFiles(e) ? dragover(e) : undefined);
          return inner;
        },
      }),
    ];
  },
});

/** Se arrastran archivos (del sistema o una imagen de otra web), no texto ni un bloque del propio editor. */
const draggingFiles = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes("Files");
/** Alguno de los archivos arrastrados es una imagen (durante el arrastre se sabe el tipo, no el nombre ni el contenido). */
const draggingImages = (e: DragEvent) => Array.from(e.dataTransfer?.items ?? []).some((i) => i.kind === "file" && i.type.startsWith("image/"));

/**
 * Clic a la derecha del texto, en el margen interior del editor (o en su borde): el cursor va al final de esa línea. El
 * navegador lo hacía solo junto al texto; en el margen, según el bloque (un elemento de lista, una cita), lo llevaba al
 * principio de la línea o al de la siguiente. Se busca el punto de la misma altura justo dentro del texto. Solo un clic
 * sencillo sin teclas (ProseMirror no llama a `handleClick` si el ratón se ha movido: seleccionar arrastrando no cambia).
 */
function clickPastLineEnd(view: EditorView, event: MouseEvent): boolean {
  if (event.button !== 0 || event.shiftKey || event.ctrlKey || event.metaKey || event.altKey) return false;
  const dom = view.dom as HTMLElement;
  const s = getComputedStyle(dom);
  const right = dom.getBoundingClientRect().right - parseFloat(s.paddingRight) - parseFloat(s.borderRightWidth);
  if (event.clientX < right) return false;
  const hit = view.posAtCoords({ left: right - 1, top: event.clientY });
  if (!hit || !view.state.doc.resolve(hit.pos).parent.inlineContent) return false;
  // También en el DOM: el navegador ya ha movido allí el cursor al pulsar y, si el estado ya tenía esta misma posición (un
  // segundo clic igual), ProseMirror no lo volvería a escribir y el cursor se quedaba donde lo puso el navegador.
  const { node, offset } = view.domAtPos(hit.pos);
  view.dom.ownerDocument.getSelection()?.collapse(node, offset);
  view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, hit.pos)));
  return true;
}

/** Sangra (1) o desangra (-1) el elemento de lista o de tareas bajo el cursor; fuera de una lista no hace nada. */
function indent(editor: Editor, direction: 1 | -1) {
  const chain = editor.chain().focus();
  const type = editor.isActive("taskItem") ? "taskItem" : "listItem";
  (direction === 1 ? chain.sinkListItem(type) : chain.liftListItem(type)).run();
}

/** Texto de la etiqueta visible del campo (`<label for=id>`), si la hay. */
const fieldName = (id: string | undefined): string | undefined => (id && typeof document !== "undefined" && document.querySelector(`label[for="${CSS.escape(id)}"]`)?.textContent?.trim()) || undefined;

/** Editor con barra de formato (TipTap). Lee y guarda siempre Markdown. */
export function RichTextEditor({ value, onChange, onSubmit, onCancel, id, placeholder, autoFocus, className, users, onCommand, onReady, onEdit, imageDrops = false }: Props) {
  const t = useT();
  // Callbacks siempre actuales sin recrear el editor.
  const handlers = useRef({ onChange, onSubmit, onCancel, onReady, onEdit, imageDrops });
  useEffect(() => {
    handlers.current = { onChange, onSubmit, onCancel, onReady, onEdit, imageDrops };
  });
  // Último Markdown emitido: si `value` cambia desde fuera (p. ej. una plantilla), se recarga.
  const lastEmitted = useRef(value);
  const editorRef = useRef<Editor | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  // Sugerencias de «@»: datos actuales sin recrear el editor.
  const mentionData = useRef({ users, onCommand });
  useEffect(() => {
    mentionData.current = { users, onCommand };
  });
  const [popup, setPopup] = useState<Popup | null>(null);
  // Barra del enlace (dirección): se abre con el botón o con Ctrl+K.
  const [linkUrl, setLinkUrl] = useState<string | null>(null);
  // Espejo síncrono del popup para el manejo de teclado y clic. Sigue aquí si la lista se esconde al salir del editor.
  const popupRef = useRef<{ popup: Popup; run: (o: Option) => void; rect: () => DOMRect | null } | null>(null);
  const { style: listStyle, listRef } = useSuggestionsStyle(!!popup, popup?.items ?? NO_OPTIONS, () => popupRef.current?.rect());

  const editor = useEditor({
    immediatelyRender: false,
    autofocus: autoFocus ? "end" : false,
    extensions: [
      ...formatExtensions(),
      Markdown,
      ListDeleteFix,
      // Los refs solo se leen dentro de callbacks (nunca durante el render).
      // eslint-disable-next-line react-hooks/refs
      AttachAwareDropcursor.configure({ showFiles: (e) => handlers.current.imageDrops && draggingImages(e) }),
      // eslint-disable-next-line react-hooks/refs
      MentionChip.configure({
        HTMLAttributes: { class: "mention-chip" },
        suggestion: {
          char: "@",
          allowedPrefixes: [" ", "("],
          items: ({ query }): Option[] => {
            const q = normalizeSearch(query);
            const { users: list = [], onCommand: cmd } = mentionData.current;
            const cmds: Option[] = cmd
              ? COMMANDS.filter((c) => !q || c.keys.some((k) => k.startsWith(q))).map((c) => ({ kind: "command", id: c.id, label: c.label, hint: c.hint }))
              : [];
            const people: Option[] = list
              .filter((u) => !q || normalizeSearch(u.name).split(/\s+/).some((part) => part.startsWith(q)) || normalizeSearch(u.name).startsWith(q))
              .slice(0, 6)
              .map((u) => ({ kind: "user", id: u.id, label: u.name }));
            return [...people, ...cmds];
          },
          command: ({ editor: ed, range, props }) => {
            const opt = props as Option;
            if (opt.kind === "user") {
              // Detrás, un espacio para seguir escribiendo; si el texto ya sigue con uno, no se pone otro y el cursor pasa detrás.
              const after = ed.state.doc.textBetween(range.to, Math.min(range.to + 1, ed.state.doc.content.size), "\n", "\n");
              const suffix = mentionSuffix(after);
              const chain = ed.chain().focus().insertContentAt(range, suffix ? [{ type: "mention", attrs: { id: opt.id, label: opt.label } }, { type: "text", text: suffix }] : [{ type: "mention", attrs: { id: opt.id, label: opt.label } }]);
              (suffix ? chain : chain.command(({ tr }) => {
                tr.setSelection(TextSelection.create(tr.doc, Math.min(range.from + 2, tr.doc.content.size)));
                return true;
              })).run();
            } else {
              ed.chain().focus().deleteRange(range).run();
              mentionData.current.onCommand?.(opt.id);
            }
          },
          render: () => {
            const sync = (p: { editor: Editor; items: Option[]; clientRect?: (() => DOMRect | null) | null; command: (o: Option) => void }, keepActive: boolean) => {
              const active = keepActive ? Math.min(popupRef.current?.popup.active ?? 0, Math.max(p.items.length - 1, 0)) : 0;
              const next: Popup = { items: p.items, active };
              popupRef.current = { popup: next, run: (o) => p.command(o), rect: () => p.clientRect?.() ?? null };
              setPopup(p.items.length && p.editor.view.hasFocus() ? next : null);
            };
            return {
              onStart: (p) => sync(p as never, false),
              onUpdate: (p) => sync(p as never, true),
              onKeyDown: ({ event }) => {
                const cur = popupRef.current;
                if (!cur || !cur.popup.items.length) return false;
                const { items, active } = cur.popup;
                const move = (next: number) => {
                  cur.popup = { ...cur.popup, active: next };
                  setPopup(cur.popup);
                };
                if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                  event.preventDefault();
                  move((active + (event.key === "ArrowDown" ? 1 : items.length - 1)) % items.length);
                  return true;
                }
                if ((event.key === "Enter" || event.key === "Tab") && !event.metaKey && !event.ctrlKey && !event.isComposing) {
                  event.preventDefault();
                  event.stopPropagation();
                  cur.run(items[active]!);
                  return true;
                }
                if (event.key === "Escape") {
                  // Solo cierra la lista: no debe llegar al onCancel del contenedor.
                  event.stopPropagation();
                  return true;
                }
                return false;
              },
              onExit: () => {
                popupRef.current = null;
                setPopup(null);
              },
            };
          },
        },
      }),
    ],
    content: value,
    contentType: "markdown",
    editorProps: {
      handleClick: (view, _pos, event) => clickPastLineEnd(view, event),
      // Un espacio escrito justo detrás del que va tras una mención sobra («@Ana  para»): no se escribe.
      handleTextInput: (view, from, to, text) => {
        if (text !== " " || from !== to) return false;
        const $at = view.state.doc.resolve(from);
        const before = $at.nodeBefore;
        if (!before?.isText || before.text !== " ") return false;
        return view.state.doc.resolve(from - 1).nodeBefore?.type.name === "mention";
      },
      attributes: {
        ...(id ? { id } : {}),
        class: "prose-md min-h-32 px-3 py-2 text-sm outline-none",
        role: "textbox",
        "aria-multiline": "true",
        // Un <label for> no nombra a un elemento editable: su texto (o, sin él, el de ayuda del campo) va en aria-label.
        ...(fieldName(id) ?? placeholder ? { "aria-label": fieldName(id) ?? placeholder } : {}),
      },
      // Tablas pegadas (Word, Google Docs, Excel, una web): cada una entra como tabla Markdown; el resto del HTML, igual que siempre.
      // Si la conversión falla (un HTML que no se esperaba), se pega el original: un error aquí perdería el pegado.
      transformPastedHTML: (html) => {
        try {
          return replaceHtmlTables(html);
        } catch (err) {
          console.error("[paste] tablas", err);
          return html;
        }
      },
      handleDOMEvents: {
        // Solo archivos (una captura, «Copiar imagen»): no hay texto que pegar aquí; los adjunta el diálogo (ui/pasteFiles).
        // Sin esto ProseMirror movía el foco a una caja oculta y volvía a procesar el mismo pegado 50 ms después.
        paste: (_view, event) => {
          const data = event.clipboardData;
          if (!data || !pastedFiles(event).length || /\S/.test(data.getData("text/plain")) || htmlHasText(data.getData("text/html"))) return false;
          event.preventDefault();
          return true;
        },
      },
      // Texto plano con aspecto de Markdown: se interpreta como Markdown. El HTML que solo envuelve el texto
      // (div/span/br que añaden los teclados y navegadores móviles) cuenta como texto plano.
      handlePaste: (_view, event) => {
        const data = event.clipboardData;
        if (!data) return false;
        // Copiado con «Copiar descripción» de Pizarro: se pega el Markdown original (conserva menciones y subrayado).
        const own = data.getData("text/html").includes(COPY_MARKER) ? data.getData("text/plain") : "";
        if (own) {
          try {
            if (editorRef.current?.chain().focus().insertContent(own, { contentType: "markdown" }).run()) {
              event.preventDefault();
              return true;
            }
          } catch {
            // Markdown que el editor no admite: se pega el HTML con el comportamiento normal.
          }
        }
        const text = markdownFromPaste(data.getData("text/plain"), data.getData("text/html"));
        if (!text) return false;
        try {
          if (editorRef.current?.chain().focus().insertContent(text, { contentType: "markdown" }).run()) {
            event.preventDefault();
            return true;
          }
        } catch {
          // Markdown que el editor no admite: entra con el pegado normal (texto) en vez de perderse.
        }
        return false;
      },
    },
    // La lista de «@» se esconde al irse a otra cosa y vuelve con el foco (los botones de la lista no lo quitan).
    onBlur: () => setPopup(null),
    onFocus: () => setPopup(popupRef.current?.popup.items.length ? popupRef.current.popup : null),
    onUpdate: ({ editor: ed }) => {
      if (handlers.current.onEdit) return handlers.current.onEdit(ed);
      const md = normalizeEditorMarkdown(ed.getMarkdown());
      lastEmitted.current = md;
      handlers.current.onChange(md);
    },
  });

  useEffect(() => {
    editorRef.current = editor;
    if (editor) handlers.current.onReady?.(editor);
    return editor ? registerDragEditor(editor) : undefined;
  }, [editor]);

  // Antes de pintar: quien cambia `value` y enfoca el editor en la misma pasada (el campo provisional) ya lo encuentra
  // con el texto nuevo, y el cursor al final no se mueve después.
  useLayoutEffect(() => {
    if (editor && value !== lastEmitted.current) {
      lastEmitted.current = value;
      editor.commands.setContent(value, { contentType: "markdown", emitUpdate: false });
    }
  }, [editor, value]);

  const active = useEditorState({
    editor,
    selector: ({ editor: ed }) => ({
      bold: ed?.isActive("bold") ?? false,
      italic: ed?.isActive("italic") ?? false,
      underline: ed?.isActive("underline") ?? false,
      strike: ed?.isActive("strike") ?? false,
      h2: ed?.isActive("heading", { level: 2 }) ?? false,
      h3: ed?.isActive("heading", { level: 3 }) ?? false,
      p: (ed?.isActive("paragraph") && !ed.isActive("bulletList") && !ed.isActive("orderedList")) ?? false,
      ul: ed?.isActive("bulletList") ?? false,
      ol: ed?.isActive("orderedList") ?? false,
      quote: ed?.isActive("blockquote") ?? false,
      code: ed?.isActive("code") ?? false,
      codeBlock: ed?.isActive("codeBlock") ?? false,
      link: ed?.isActive("link") ?? false,
      inList: (ed?.isActive("listItem") || ed?.isActive("taskItem")) ?? false,
    }),
  });

  const openLink = () => {
    if (!editor) return;
    setLinkUrl((editor.getAttributes("link").href as string | undefined) ?? "");
  };
  const applyLink = () => {
    if (!editor || linkUrl === null) return;
    const raw = linkUrl.trim();
    // Misma lista blanca de direcciones que el render: lo que no pasa se descarta en vez de guardarse inservible.
    const href = raw ? safeMarkdownUrl(/^[a-z][a-z0-9+.-]*:/i.test(raw) || raw.startsWith("/") || raw.startsWith("#") ? raw : `https://${raw}`) : "";
    if (!href) editor.chain().focus().unsetLink().run();
    // Sin texto seleccionado (y fuera de un enlace) se inserta la propia dirección como texto del enlace.
    else if (editor.state.selection.empty && !editor.isActive("link")) editor.chain().focus().insertContent({ type: "text", text: href, marks: [{ type: "link", attrs: { href } }] }).run();
    else editor.chain().focus().extendMarkRange("link").setLink({ href }).run();
    setLinkUrl(null);
  };

  const items: FormatItems = editor
    ? [
        { title: "Negrita (Ctrl+B)", icon: Bold, pressed: active?.bold, run: () => editor.chain().focus().toggleBold().run() },
        { title: "Cursiva (Ctrl+I)", icon: Italic, pressed: active?.italic, run: () => editor.chain().focus().toggleItalic().run() },
        { title: "Subrayado (Ctrl+U)", icon: Underline, pressed: active?.underline, run: () => editor.chain().focus().toggleUnderline().run() },
        { title: "Tachado", icon: Strikethrough, pressed: active?.strike, run: () => editor.chain().focus().toggleStrike().run() },
        null,
        { title: "Título", icon: Heading2, pressed: active?.h2, run: () => editor.chain().focus().toggleHeading({ level: 2 }).run() },
        { title: "Subtítulo", icon: Heading3, pressed: active?.h3, run: () => editor.chain().focus().toggleHeading({ level: 3 }).run() },
        { title: "Texto normal", icon: Pilcrow, pressed: active?.p, run: () => editor.chain().focus().setParagraph().run() },
        null,
        { title: "Lista", icon: List, pressed: active?.ul, run: () => editor.chain().focus().toggleBulletList().run() },
        { title: "Lista numerada", icon: ListOrdered, pressed: active?.ol, run: () => editor.chain().focus().toggleOrderedList().run() },
        // Tab y Mayús+Tab hacen lo mismo dentro de una lista; fuera de ella los botones no hacen nada.
        { title: "Aumentar sangría (Tab)", icon: IndentIncrease, run: () => indent(editor, 1) },
        { title: "Reducir sangría (Mayús+Tab)", icon: IndentDecrease, run: () => indent(editor, -1) },
        null,
        { title: "Cita", icon: Quote, pressed: active?.quote, run: () => editor.chain().focus().toggleBlockquote().run() },
        { title: "Código", icon: Code, pressed: active?.code, run: () => editor.chain().focus().toggleCode().run() },
        { title: "Bloque de código", icon: Code2, pressed: active?.codeBlock, run: () => editor.chain().focus().toggleCodeBlock().run() },
        { title: "Línea horizontal", icon: Minus, run: () => editor.chain().focus().setHorizontalRule().run() },
        { title: "Enlace (Ctrl+K)", icon: Link2, pressed: active?.link, run: openLink },
      ]
    : [];

  return (
    <div
      ref={rootRef}
      className={cn(
        FORMAT_BOX_CLASS,
        "text-slate-900 dark:text-slate-100",
        className,
      )}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing) return;
        // Alt+F10: lleva el foco a la barra de formato (sus botones se saltan con Tab).
        if (e.key === "F10" && e.altKey) {
          e.preventDefault();
          e.currentTarget.querySelector<HTMLElement>("[role=toolbar] button")?.focus();
          return;
        }
        if ((e.key === "k" || e.key === "K") && (e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey) {
          e.preventDefault();
          openLink();
          return;
        }
        if (e.key === "Escape" && linkUrl !== null) {
          // Cierra solo la barra del enlace: no debe llegar al onCancel del contenedor.
          e.preventDefault();
          e.stopPropagation();
          setLinkUrl(null);
          editorRef.current?.commands.focus();
          return;
        }
        if (e.key === "Escape" && handlers.current.onCancel) {
          e.preventDefault();
          handlers.current.onCancel();
        } else if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && handlers.current.onSubmit) {
          e.preventDefault();
          handlers.current.onSubmit();
        }
      }}
    >
      <FormatToolbar
        items={items}
        onLeave={() => editorRef.current?.commands.focus()}
        className={FORMAT_BAR_CLASS}
        trailing={<DictationButton variant="toolbar" tabIndex={-1} within={() => rootRef.current} onText={(s) => insertIntoEditor(editorRef.current, s)} />}
      />
      {linkUrl !== null && (
        <div className="flex items-center gap-1 border-b border-slate-200 p-1 dark:border-slate-800">
          <input
            className="input h-7 min-w-0 flex-1 py-0 text-xs"
            type="url"
            value={linkUrl}
            onChange={(e) => setLinkUrl(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                e.preventDefault();
                e.stopPropagation();
                applyLink();
              }
            }}
            placeholder="https://"
            aria-label={t("Dirección del enlace")}
            autoFocus
          />
          <button type="button" className="btn-icon h-7 w-7" onClick={applyLink} title={t("Aplicar enlace")} aria-label={t("Aplicar enlace")}><Check size={15} /></button>
          {active?.link && (
            <button type="button" className="btn-icon h-7 w-7" onClick={() => { editor?.chain().focus().extendMarkRange("link").unsetLink().run(); setLinkUrl(null); }} title={t("Quitar enlace")} aria-label={t("Quitar enlace")}><Unlink size={15} /></button>
          )}
          <button type="button" className="btn-icon h-7 w-7" onClick={() => { setLinkUrl(null); editor?.commands.focus(); }} title={t("Cancelar")} aria-label={t("Cancelar")}><X size={15} /></button>
        </div>
      )}
      <EditorContent editor={editor} />
      {popup && listStyle && typeof document !== "undefined" &&
        createPortal(
          <ul
            ref={listRef}
            role="listbox"
            // Debajo del cursor o, si no cabe, encima (suggestionsStyle).
            style={listStyle}
            data-dictation-keep className="z-[100] w-72 overflow-y-auto rounded-lg border border-slate-200 bg-white p-1 text-sm text-slate-900 shadow-xl dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          >
            {popup.items.map((o, i) => (
              <li key={`${o.kind}-${o.id}`} ref={i === popup.active ? scrollActiveOption : undefined} role="option" aria-selected={i === popup.active}>
                <button
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    popupRef.current?.run(o);
                  }}
                  // onMouseMove y no onMouseEnter: al desplazar la lista con ↑↓, el navegador lanza mouseenter en la
                  // opción que queda bajo el puntero quieto y la activa saltaría hacia atrás.
                  onMouseMove={() => {
                    if (i === popup.active) return;
                    if (popupRef.current) popupRef.current.popup = { ...popupRef.current.popup, active: i };
                    setPopup((p) => (p ? { ...p, active: i } : p));
                  }}
                  className={cn(
                    "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left",
                    i === popup.active ? "bg-brand-50 dark:bg-brand-500/15" : "hover:bg-slate-50 dark:hover:bg-slate-800",
                  )}
                >
                  {o.kind === "user" ? (
                    <Avatar id={o.id} name={o.label} />
                  ) : (
                    <GoogleFileIcon kind={o.id} size={20} />
                  )}
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{o.kind === "command" ? t(o.label) : o.label}</span>
                    {o.kind === "command" && <span className="block truncate text-xs text-slate-500">{t(o.hint)}</span>}
                  </span>
                </button>
              </li>
            ))}
            <li className="flex items-center gap-1 px-2 pt-1 pb-0.5 text-[11px] text-slate-500">
              <AtSign size={11} /> {t("↑↓ para elegir · Enter para insertar")}
            </li>
          </ul>,
          document.body,
        )}
    </div>
  );
}
