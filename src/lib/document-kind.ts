// Documentación del proyecto: tipos de fichero y nombres. Funciones puras (sin dependencias de servidor).
import { cleanFileName } from "./file-name";

export type DocumentKindName = "TEXT" | "MARKDOWN" | "PDF" | "IMAGE" | "HTML" | "OTHER";

/** Máximo de documentos por proyecto. */
export const DOCUMENTS_MAX_PER_PROJECT = 200;
/** Días que un documento borrado se conserva en la papelera antes de purgarse (fila y fichero). */
export const DOCUMENT_TRASH_DAYS = 7;
/** Máximo de bytes de un texto/Markdown/HTML que el visor descarga para mostrarlo (más grande: solo descarga). */
export const DOCUMENT_PREVIEW_MAX_BYTES = 1024 * 1024;
/** Máximo de caracteres del texto de una nota escrita en la app (Documentación → «Nueva nota»). */
export const NOTE_MAX_CHARS = 200_000;
/** Letras a partir de las que el buscador de Documentación mira también el texto de las notas (con una, casi todo coincide). */
export const NOTE_SEARCH_MIN_CHARS = 2;
/** Bytes que ocupa el texto de una nota (lo que cuenta en la cuota, como el tamaño de un fichero). */
export const noteBytes = (text: string): number => new TextEncoder().encode(text).length;

const TEXT_EXT = new Set(["txt", "text", "log", "csv", "tsv", "json", "yml", "yaml", "ini", "cfg", "conf", "toml", "xml", "env"]);
const MARKDOWN_EXT = new Set(["md", "markdown"]);
// SVG queda fuera a propósito: puede llevar scripts, así que es un fichero «otro» (solo descarga).
const IMAGE_EXT = new Set(["png", "jpg", "jpeg", "webp", "gif", "avif"]);
// HTML: el servidor lo sirve siempre como texto plano (o como descarga); el visor lo pinta en un marco aislado, sin scripts
// ni red (ver HtmlPreview). Nunca como página del origen de la app.
const HTML_EXT = new Set(["html", "htm"]);

function extensionOf(name: string): string {
  const m = /\.([a-z0-9]{1,10})$/i.exec(name.trim());
  return m ? m[1]!.toLowerCase() : "";
}

/**
 * ¿Un fichero que llega sin tipo (vacío o el genérico application/octet-stream) pero con extensión de imagen? En Windows
 * el navegador saca el tipo del registro y una .avif (o una .webp en equipos antiguos) llega con `type` vacío. Entonces se
 * prueba como imagen (sharp en el servidor decide: si no la lee, queda como archivo). SVG nunca (no está en IMAGE_EXT).
 */
export function isUntypedImage(name: string, mime: string | null | undefined): boolean {
  const m = (mime ?? "").split(";")[0]!.trim().toLowerCase();
  return (m === "" || m === "application/octet-stream") && IMAGE_EXT.has(extensionOf(name));
}

/**
 * Tipo que *declara* el fichero (por extensión y, sin extensión, por el MIME del navegador).
 * El servidor lo confirma después con el contenido (confirmDocumentKind): esto solo es la primera impresión.
 */
export function detectDocumentKind(name: string, mime: string | null | undefined): DocumentKindName {
  const ext = extensionOf(name);
  const m = (mime ?? "").split(";")[0]!.trim().toLowerCase();
  if (ext === "pdf") return "PDF";
  if (MARKDOWN_EXT.has(ext)) return "MARKDOWN";
  if (IMAGE_EXT.has(ext)) return "IMAGE";
  if (TEXT_EXT.has(ext)) return "TEXT";
  if (HTML_EXT.has(ext)) return "HTML";
  if (ext) return "OTHER";
  if (m === "application/pdf") return "PDF";
  if (m === "text/markdown" || m === "text/x-markdown") return "MARKDOWN";
  if (m === "text/plain" || m === "text/csv" || m === "application/json") return "TEXT";
  if (m === "text/html") return "HTML";
  if (/^image\/(png|jpeg|webp|gif|avif)$/.test(m)) return "IMAGE";
  return "OTHER";
}

/** ¿Empieza como un PDF? (la cabecera «%PDF-» debe estar en el primer KB). */
export function looksLikePdf(buf: Uint8Array): boolean {
  const head = Buffer.from(buf.subarray(0, 1024)).toString("latin1");
  return head.includes("%PDF-");
}

/** BOM de UTF-16 (LE: FF FE, BE: FE FF), UTF-8 (EF BB BF) o ninguno. */
function bomOf(buf: Uint8Array): "utf-16le" | "utf-16be" | "utf-8" | null {
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) return "utf-16le";
  if (buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff) return "utf-16be";
  if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) return "utf-8";
  return null;
}

/** `cut`: los bytes son el principio de algo más largo; un carácter a medias al final no es un fallo. */
function validUtf8(b: Uint8Array, cut = false): boolean {
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(b, { stream: cut });
    return true;
  } catch {
    return false;
  }
}

/**
 * ¿Es UTF-8 con algún byte dañado (un registro cortado, un carácter de otra codificación pegado en medio)? Sí, si trae más
 * caracteres de varios bytes bien formados que bytes que no encajan: en un texto latino de una sola codificación de 8 bits es
 * al revés (cada tilde es un byte suelto, y dos seguidos que formen UTF-8 casi no se dan). Un carácter a medias al final no
 * cuenta como dañado.
 */
export function damagedUtf8(b: Uint8Array): boolean {
  let good = 0, bad = 0;
  for (let i = 0; i < b.length; i++) {
    const c = b[i]!;
    if (c < 0x80) continue;
    const more = c >= 0xc2 && c <= 0xdf ? 1 : c >= 0xe0 && c <= 0xef ? 2 : c >= 0xf0 && c <= 0xf4 ? 3 : 0;
    let n = 0;
    while (n < more && i + n + 1 < b.length && (b[i + n + 1]! & 0xc0) === 0x80) n++;
    if (more && n === more) good++;
    else if (!more || i + n + 1 < b.length) bad++;
    i += n;
  }
  return good > bad;
}

/** Texto sin caracteres de control raros (salvo tabulador, saltos de línea y de página). */
function plainText(s: string): boolean {
  return !/[\u0000-\u0008\u000b\u000e-\u001f\u007f]/.test(s);
}

/**
 * ¿Es texto? Vale UTF-8 válido, UTF-16 con BOM (los bytes nulos son normales ahí) y, si no es UTF-8, el texto de una sola
 * codificación de 8 bits (Latin-1 / Windows-1252): sin bytes nulos y con muy pocos controles (un binario con extensión
 * .txt no lo pasa).
 */
export function looksLikeText(buf: Uint8Array): boolean {
  const sample = buf.subarray(0, 64 * 1024);
  const bom = bomOf(sample);
  if (bom === "utf-16le" || bom === "utf-16be") {
    // La muestra se corta en un par de bytes (y, si el fichero sigue, sin dejar medio par sustituto al final). Debe ser
    // UTF-16 válido (un binario que empieza por FF FE casi nunca lo es: tiene sustitutos sueltos) y sin controles.
    let end = sample.length - (sample.length % 2);
    if (buf.length > end && end >= 2) {
      const last = bom === "utf-16le" ? sample[end - 2]! | (sample[end - 1]! << 8) : (sample[end - 2]! << 8) | sample[end - 1]!;
      if (last >= 0xd800 && last <= 0xdbff) end -= 2;
    }
    let text: string;
    try {
      text = new TextDecoder(bom, { fatal: true }).decode(sample.subarray(0, end));
    } catch {
      return false;
    }
    // Y, como en Windows-1252, casi sin caracteres de uso privado ni «no caracteres» (en un binario abundan).
    const odd = text.match(/[\ue000-\uf8ff\ufdd0-\ufdef\ufffe\uffff]/g)?.length ?? 0;
    return plainText(text) && odd * 100 <= text.length;
  }
  if (sample.includes(0)) return false;
  if (validUtf8(sample, buf.length > sample.length)) return true;
  // UTF-8 con algún byte dañado: los controles, como abajo, sin contar los bytes que son parte de un carácter.
  if (damagedUtf8(sample)) return (new TextDecoder("utf-8").decode(sample).match(/[\u0000-\u0008\u000b\u000e-\u001f\u007f]/g)?.length ?? 0) * 100 <= sample.length;
  // Windows-1252: los controles (y los 5 bytes sin asignar: 81, 8D, 8F, 90, 9D) no pueden pasar del 1 %.
  let odd = 0;
  for (const b of sample) {
    if ((b < 0x20 && b !== 9 && b !== 10 && b !== 12 && b !== 13) || b === 0x7f || b === 0x81 || b === 0x8d || b === 0x8f || b === 0x90 || b === 0x9d) odd++;
  }
  return odd * 100 <= sample.length;
}

/** Codificación declarada en `<meta charset>` o `<meta http-equiv="content-type">` en el primer KB (o null). */
function declaredCharset(buf: Uint8Array): string | null {
  const head = new TextDecoder("windows-1252").decode(buf.subarray(0, 1024));
  const m = /<meta\s[^>]*?charset\s*=\s*["']?\s*([a-z0-9_.:-]+)/i.exec(head);
  return m ? m[1]!.toLowerCase() : null;
}

/** ¿Hay algún byte fuera de ASCII? */
function hasNonAscii(b: Uint8Array): boolean {
  for (let i = 0; i < b.length; i++) if (b[i]! >= 0x80) return true;
  return false;
}

/** Codificaciones de 8 bits latinas cuya etiqueta se ignora si el contenido es UTF-8 válido (ver decodeDocumentText). */
const LATIN_8BIT = new Set(["windows-1252", "iso-8859-15"]);

/**
 * Texto de un documento de Documentación para mostrarlo (el fichero guardado no se toca; la descarga lo entrega tal cual).
 * Orden: BOM (UTF-8, UTF-16 LE/BE); en HTML, la codificación declarada en los primeros bytes (menos UTF-16, que sin BOM no
 * puede ser, y las que el navegador no conoce); UTF-8 si es válido o si solo tiene algún byte dañado (sale «�» en su sitio,
 * en vez de todas las tildes rotas); y si no, Windows-1252 (que incluye Latin-1). Nunca lanza. El saneado del HTML se aplica después, sobre el texto ya decodificado.
 *
 * Excepción al orden: un HTML que declara Latin-1, Windows-1252 o Latin-9 pero cuyo contenido es UTF-8 válido con algún
 * byte fuera de ASCII se lee como UTF-8. Es casi siempre un `<meta>` mal puesto (una plantilla antigua guardada en UTF-8):
 * en un texto latino de verdad, cada letra acentuada tendría que ir seguida justo de los símbolos que forman una secuencia
 * UTF-8 («Ã±», «â€œ»), y basta una «ñ» suelta para que deje de ser UTF-8 válido. Si no es UTF-8 válido, manda el `<meta>`.
 * Con las demás codificaciones (cirílico, japonés…) la coincidencia es menos improbable y se respeta siempre la etiqueta.
 */
export function decodeDocumentText(buf: Uint8Array, kind: DocumentKindName = "TEXT"): string {
  const bom = bomOf(buf);
  if (bom) return new TextDecoder(bom).decode(buf).replace(/^\ufeff/, "");
  if (kind === "HTML") {
    const label = declaredCharset(buf);
    if (label) {
      try {
        // Se mira la codificación a la que lleva la etiqueta, no su nombre: «unicode», «ucs-2» o «csunicode» son UTF-16
        // (que sin BOM no puede ser: el navegador lo toma como UTF-8) y «unicode-1-1-utf-8» es UTF-8 (lo decide el paso
        // siguiente, que cae a Windows-1252 si no es válido).
        const dec = new TextDecoder(label);
        const mislabelled = LATIN_8BIT.has(dec.encoding) && hasNonAscii(buf) && validUtf8(buf);
        if (!mislabelled && dec.encoding !== "replacement" && dec.encoding !== "utf-8" && !dec.encoding.startsWith("utf-16")) return dec.decode(buf);
      } catch { /* etiqueta desconocida: se sigue */ }
    }
  }
  if (validUtf8(buf) || damagedUtf8(buf)) return new TextDecoder("utf-8").decode(buf);
  return new TextDecoder("windows-1252").decode(buf);
}

/**
 * Tipo definitivo tras mirar el contenido: un PDF sin cabecera de PDF o un «texto» (o HTML) binario pasan a OTHER
 * (se sirven como octet-stream, sin vista previa). Las imágenes las confirma sharp en la subida.
 */
export function confirmDocumentKind(declared: DocumentKindName, content: Uint8Array): DocumentKindName {
  if (declared === "PDF") return looksLikePdf(content) ? "PDF" : "OTHER";
  if (declared === "TEXT" || declared === "MARKDOWN" || declared === "HTML") return looksLikeText(content) ? declared : "OTHER";
  return declared;
}

/** Ruta absoluta (la que algún navegador antiguo manda como nombre: «C:\fakepath\nota.txt», «\\servidor\…», «/home/…»). */
const ABSOLUTE_PATH = /^(?:[A-Za-z]:[\\/]|\\\\|\/)/;

/**
 * Nombre apto para guardar y mostrar: sin punto inicial, sin los caracteres que no admite un nombre de archivo ni
 * controles (ver cleanFileName: paréntesis, comas, &, +, #… se conservan; «\» y «/» pasan a «_», como en los adjuntos)
 * y con 120 caracteres como mucho, recortando el nombre y no la extensión (de ella depende el tipo de documento). Solo
 * de una ruta absoluta se toma el último tramo: un nombre normal con «\» («Informe 1\2») no pierde lo anterior.
 * Si no queda nada («   », «...»), `fallback` («documento»; renombrar pasa "" para avisar en vez de ponerlo).
 */
export function sanitizeDocumentName(raw: string | null | undefined, fallback = "documento"): string {
  const text = (raw ?? "").trim();
  // Los «../» o «./» del principio (ruta relativa) se quitan; el resto de barras pasan a «_».
  const base = ABSOLUTE_PATH.test(text) ? (text.split(/[\\/]/).pop() ?? "") : text.replace(/^(?:\.{1,2}[\\/])+/, "");
  return cleanFileName(base, "").replace(/^[.\s]+/, "") || fallback;
}

/** MIME guardado según el tipo confirmado (OTHER: el que declaró el cliente, ya normalizado). */
export function documentMime(kind: DocumentKindName, clientMime: string): string {
  switch (kind) {
    case "TEXT": return "text/plain";
    case "MARKDOWN": return "text/markdown";
    case "HTML": return "text/html";
    case "PDF": return "application/pdf";
    case "IMAGE": return "image/webp";
    default: return clientMime;
  }
}

/** Extensiones de imagen que se quitan del nombre al descargar como WebP (las admitidas y otras habituales). */
const IMAGE_NAME_EXT = new Set([...IMAGE_EXT, "jfif", "jpe", "bmp", "tif", "tiff", "heic", "heif"]);

/** Extensiones de cada tipo (`add`: la que se pone si el nombre no trae ninguna de `known`). */
const KIND_EXT: Partial<Record<DocumentKindName, { add: string; known: ReadonlySet<string> }>> = {
  TEXT: { add: "txt", known: TEXT_EXT },
  MARKDOWN: { add: "md", known: MARKDOWN_EXT },
  HTML: { add: "html", known: HTML_EXT },
  PDF: { add: "pdf", known: new Set(["pdf"]) },
};

/**
 * Nombre de descarga. Las imágenes se guardan como WebP: se quita solo una extensión de imagen (no lo que va tras un
 * punto cualquiera: «Plano v1.2 final» → «Plano v1.2 final.webp») y se pone «.webp». Los demás tipos que se pueden ver
 * llevan su extensión si el nombre no trae una suya (un documento renombrado sin ella: «Acta» → «Acta.pdf»; sin ella,
 * en Windows no se abre con doble clic). OTHER, tal cual.
 */
export function documentDownloadName(name: string, kind: DocumentKindName): string {
  const base = name.trim();
  if (kind === "IMAGE") return (IMAGE_NAME_EXT.has(extensionOf(base)) ? base.replace(/\.[^.]+$/, "") : base) + ".webp";
  const ext = KIND_EXT[kind];
  return ext && !ext.known.has(extensionOf(base)) ? `${base}.${ext.add}` : name;
}

/** Nombre de descarga de un adjunto de una tarea: las imágenes se guardan como WebP; lo demás, tal cual. */
export const attachmentDownloadName = (a: { originalName: string; isImage: boolean }): string => (a.isImage ? documentDownloadName(a.originalName, "IMAGE") : a.originalName);

/** ¿Se puede ver en el visor? (el resto: solo descarga). */
export const isPreviewable = (kind: DocumentKindName): boolean => kind !== "OTHER";
