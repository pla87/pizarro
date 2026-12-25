// Enlaces entre los HTML y los Markdown de una misma Documentación. Funciones puras (también las usa el visor, en el navegador).
import { sanitizeDocumentName } from "./document-kind";
import { MISSING_DOC_HREF } from "./safe-url";

type HtmlLink =
  | { type: "internal"; hash: string } // «#apartado» (o el propio documento, «este.html#x»): se desplaza dentro de él
  | { type: "external" } // con esquema (https://…, mailto:…) o «//host»: como hasta ahora, en otra pestaña
  | { type: "document"; id: string; hash: string } // otro documento de la MISMA Documentación
  | { type: "missing" }; // enlace relativo a un fichero que no está en la Documentación

/**
 * Último tramo de una ruta relativa (sin «?consulta» ni «#hash»), decodificado, en minúsculas y arreglado como se arregla
 * el nombre de un documento al subirlo (sanitizeDocumentName: forma NFC, espacios seguidos en uno, «:» o «?» a «_»…): así
 * «a%20%20b.html» encuentra «a b.html» y un nombre escrito con tildes descompuestas (NFD, el de macOS) encuentra el suyo.
 * null si no hay nombre.
 */
function linkFileName(path: string): string | null {
  const last = path.split(/[\\/]/).pop() ?? "";
  if (!last || last === "." || last === "..") return null;
  let decoded = last;
  try {
    decoded = decodeURIComponent(last);
  } catch { /* «%» suelto: se compara tal cual */ }
  if (!decoded.trim()) return null;
  return sanitizeDocumentName(decoded).toLowerCase();
}

/** Lo que hace falta de un documento para encontrarlo por su nombre, el de ahora o uno de los que tuvo. */
interface NamedDoc { id: string; name: string; previousNames?: readonly string[] }

const nameKey = (name: string) => name.trim().toLowerCase();

/** Cuántos nombres anteriores se guardan de un documento. */
const PREVIOUS_NAMES_MAX = 20;

/** Los nombres anteriores de un documento que pasa a llamarse `next`: el último primero, sin repetir y sin el que toma ahora. */
export function previousNamesAfter(doc: { name: string; previousNames: readonly string[] }, next: string): string[] {
  const seen = new Set([nameKey(next)]);
  return [doc.name, ...doc.previousNames].filter((n) => !seen.has(nameKey(n)) && seen.add(nameKey(n))).slice(0, PREVIOUS_NAMES_MAX);
}

/**
 * Qué hacer con el `href` de un enlace de un documento HTML. `docs` son SOLO los documentos (no borrados) del proyecto que
 * se está viendo: un documento de otro proyecto nunca puede salir de aquí, aunque tenga el mismo nombre. Si hay varios con
 * el mismo nombre gana el primero de la lista (la más reciente). Si ninguno se llama así, vale el que se llamó así antes de
 * renombrarlo (el enlace dejaba de funcionar). `selfId`: el documento que se está viendo.
 */
export function classifyHtmlLink(href: string, docs: readonly NamedDoc[], selfId?: string): HtmlLink {
  const value = href.trim();
  if (value.startsWith("#")) return { type: "internal", hash: value };
  if (/^[a-z][a-z0-9+.-]*:/i.test(value) || value.startsWith("//") || value.startsWith("\\\\")) return { type: "external" };
  const hashAt = value.indexOf("#");
  const hash = hashAt >= 0 ? value.slice(hashAt) : "";
  const path = (hashAt >= 0 ? value.slice(0, hashAt) : value).split("?")[0]!;
  // Sin ruta («», «?x=1», «?x#y»): es el propio documento, como en el navegador.
  if (!path) return { type: "internal", hash };
  const wanted = linkFileName(path);
  if (!wanted) return { type: "missing" };
  const found = docs.find((d) => nameKey(d.name) === wanted) ?? docs.find((d) => d.previousNames?.some((n) => nameKey(n) === wanted));
  if (!found) return { type: "missing" };
  // El propio documento por su nombre (el índice de «guia.html» con «guia.html#tema»): se queda en el marco, sin otra pestaña.
  if (found.id === selfId) return { type: "internal", hash };
  // El apartado se normaliza (decodificado y vuelto a codificar) y se acota; nada del enlace original viaja tal cual.
  let fragment = hash.slice(1);
  try {
    fragment = decodeURIComponent(fragment);
  } catch { /* se deja como está */ }
  return { type: "document", id: found.id, hash: fragment && fragment.length <= 200 ? `#${encodeURIComponent(fragment)}` : "" };
}

/**
 * Dónde se abre cada enlace en el visor: los internos, en el propio marco; los demás (otro documento o una dirección externa),
 * en otra pestaña, digan lo que digan en su `target`. Un externo con `_self` o `_top` no se abría: el marco no puede navegar
 * a la página de arriba ni cargar otra web (la CSP de la app lo bloquea). Un enlace sin destino (`missing`) no lleva `target`.
 */
export function htmlLinkTarget(link: HtmlLink): "_blank" | "_self" | null {
  return link.type === "internal" ? "_self" : link.type === "missing" ? null : "_blank";
}

/**
 * Dirección de un enlace o de una imagen de un Markdown de la Documentación, con las mismas reglas que un HTML: otro
 * documento, el visor de la app (y una imagen, su fichero); el propio documento, su «#apartado»; un archivo que no está,
 * MISSING_DOC_HREF. Lo externo y lo que es una ruta de la app («/p/…») se queda como está.
 */
export function resolveMarkdownUrl(url: string, kind: "href" | "src", ctx: { projectId: string; docs: readonly (NamedDoc & { kind: string })[]; selfId: string }): string {
  if (url.startsWith("#")) return url;
  const link = classifyHtmlLink(url, kind === "src" ? ctx.docs.filter((d) => d.kind === "IMAGE") : ctx.docs, ctx.selfId);
  if (link.type === "document") return kind === "src" ? `/api/documents/${link.id}` : `/p/${encodeURIComponent(ctx.projectId)}/docs?doc=${encodeURIComponent(link.id)}${link.hash}`;
  if (kind === "src" || link.type === "external" || (link.type === "missing" && url.startsWith("/"))) return url;
  return link.type === "internal" ? link.hash || "#" : MISSING_DOC_HREF;
}
