// Documentación del proyecto: detección del tipo, nombres, ficheros huérfanos y suma de cuota (sin base de datos).
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import {
  attachmentDownloadName, confirmDocumentKind, decodeDocumentText, detectDocumentKind, documentDownloadName, documentMime, isPreviewable, isUntypedImage, looksLikePdf, looksLikeText, sanitizeDocumentName,
} from "../src/lib/document-kind";
import { classifyHtmlLink, htmlLinkTarget, previousNamesAfter, resolveMarkdownUrl } from "../src/lib/html-doc-links";
import { cleanOrphanFiles, parseUploadName } from "../src/lib/orphan-files";
import { documentPath } from "../src/lib/uploads";
import { documentFailuresMessage, notInTextMessage } from "../src/components/docs/uploadDocuments";
import { isDefaultNoteName, NOTE_TITLE_MAX, noteAutoTitle } from "../src/lib/note-title";
import { esT } from "../src/i18n/shared";

test("detectDocumentKind: por extensión, sin distinguir mayúsculas", () => {
  assert.equal(detectDocumentKind("notas.txt", "text/plain"), "TEXT");
  assert.equal(detectDocumentKind("LEEME.MD", ""), "MARKDOWN");
  assert.equal(detectDocumentKind("guia.markdown", "text/plain"), "MARKDOWN");
  assert.equal(detectDocumentKind("Contrato.PDF", "application/octet-stream"), "PDF");
  assert.equal(detectDocumentKind("foto.JPEG", "image/jpeg"), "IMAGE");
  assert.equal(detectDocumentKind("datos.csv", "text/csv"), "TEXT");
  assert.equal(detectDocumentKind("hoja.xlsx", "application/vnd.ms-excel"), "OTHER");
  assert.equal(detectDocumentKind("paquete.zip", "application/zip"), "OTHER");
});

test("isUntypedImage: sin tipo (o con el genérico) y extensión de imagen; nunca SVG ni con otro tipo declarado", () => {
  for (const [name, mime] of [["foto.avif", ""], ["FOTO.WEBP", "application/octet-stream"], ["a.png", null], ["b.jpg", undefined], ["c.gif", " application/octet-stream; x=1"]] as const) {
    assert.equal(isUntypedImage(name, mime), true, `${name} ${mime}`);
  }
  for (const [name, mime] of [["logo.svg", ""], ["datos.bin", ""], ["sin-extension", ""], ["foto.avif", "text/plain"], ["foto.png", "image/png"], ["foto.heic", ""]] as const) {
    assert.equal(isUntypedImage(name, mime), false, `${name} ${mime}`);
  }
});

test("detectDocumentKind: el SVG nunca es imagen; el HTML es su propio tipo (vista aislada, nunca como página)", () => {
  assert.equal(detectDocumentKind("logo.svg", "image/svg+xml"), "OTHER");
  assert.equal(detectDocumentKind("sin-extension", "image/svg+xml"), "OTHER");
  assert.equal(detectDocumentKind("pagina.html", "text/html"), "HTML");
  assert.equal(detectDocumentKind("PAGINA.HTM", "text/plain"), "HTML");
  assert.equal(detectDocumentKind("sin-extension", "text/html; charset=utf-8"), "HTML");
  // La extensión manda: un «.svg» o un «.xhtml» declarado como HTML no pasa a serlo.
  assert.equal(detectDocumentKind("logo.svg", "text/html"), "OTHER");
  assert.equal(detectDocumentKind("pagina.xhtml", "text/html"), "OTHER");
  // Formatos del material de un curso: Word y PowerPoint se suben como ficheros para descargar.
  assert.equal(detectDocumentKind("tema.docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"), "OTHER");
  assert.equal(detectDocumentKind("clase.pptx", "application/vnd.openxmlformats-officedocument.presentationml.presentation"), "OTHER");
});

test("detectDocumentKind: sin extensión se usa el MIME; con extensión desconocida manda la extensión", () => {
  assert.equal(detectDocumentKind("captura", "image/png"), "IMAGE");
  assert.equal(detectDocumentKind("captura", "image/heic"), "OTHER");
  assert.equal(detectDocumentKind("informe", "application/pdf"), "PDF");
  assert.equal(detectDocumentKind("nota", "text/plain; charset=utf-8"), "TEXT");
  assert.equal(detectDocumentKind("nota", "text/markdown"), "MARKDOWN");
  assert.equal(detectDocumentKind("raro.exe", "text/plain"), "OTHER");
});

test("confirmDocumentKind: el contenido manda sobre la extensión", () => {
  const pdf = Buffer.from("%PDF-1.4\n...");
  assert.equal(confirmDocumentKind("PDF", pdf), "PDF");
  assert.equal(confirmDocumentKind("PDF", Buffer.from("<html><script>alert(1)</script></html>")), "OTHER");
  assert.equal(confirmDocumentKind("TEXT", Buffer.from("hola ñandú ✓")), "TEXT");
  assert.equal(confirmDocumentKind("MARKDOWN", Buffer.from("# Título")), "MARKDOWN");
  // Un binario con extensión .txt (bytes nulos o UTF-8 inválido) no se muestra como texto.
  assert.equal(confirmDocumentKind("TEXT", Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x00, 0x01])), "OTHER");
  assert.equal(confirmDocumentKind("MARKDOWN", Buffer.from([0x01, 0x02, 0xfa, 0x41, 0x05, 0x06])), "OTHER");
  // HTML: solo si es texto; un binario con extensión .html queda para descargar.
  assert.equal(confirmDocumentKind("HTML", Buffer.from("<!doctype html><p>Hola</p><script>alert(1)</script>")), "HTML");
  assert.equal(confirmDocumentKind("HTML", Buffer.from([0x00, 0x3c, 0x68])), "OTHER");
  assert.equal(confirmDocumentKind("OTHER", pdf), "OTHER");
  assert.equal(confirmDocumentKind("IMAGE", Buffer.from("x")), "IMAGE");
});

test("looksLikePdf / looksLikeText: casos límite", () => {
  assert.equal(looksLikePdf(Buffer.from("\n\n%PDF-1.7")), true);
  assert.equal(looksLikePdf(Buffer.from("PDF")), false);
  assert.equal(looksLikeText(Buffer.alloc(0)), true);
  // Un carácter multibyte cortado en el límite de la muestra (64 KB) sigue siendo texto válido.
  const big = Buffer.from("a".repeat(64 * 1024 - 1) + "ñ" + "b".repeat(10));
  assert.equal(looksLikeText(big), true);
});

test("sanitizeDocumentName: quita rutas, caracteres raros y puntos iniciales", () => {
  assert.equal(sanitizeDocumentName("informe final.pdf"), "informe final.pdf");
  // De una ruta absoluta (navegadores antiguos: «C:\fakepath\…») solo queda el nombre.
  assert.equal(sanitizeDocumentName("C:\\Users\\x\\nota.txt"), "nota.txt");
  assert.equal(sanitizeDocumentName("C:\\fakepath\\informe.pdf"), "informe.pdf");
  assert.equal(sanitizeDocumentName("/home/x/nota.md"), "nota.md");
  // Un nombre normal con «\» o «/» no pierde lo anterior: pasan a «_», como en los adjuntos.
  assert.equal(sanitizeDocumentName("Informe 1\\2 final.pdf"), "Informe 1_2 final.pdf");
  assert.equal(sanitizeDocumentName("Ventas Q1/Q2.xlsx"), "Ventas Q1_Q2.xlsx");
  assert.equal(sanitizeDocumentName("../../etc/passwd"), "etc_passwd");
  assert.equal(sanitizeDocumentName("../nuevo<x>.md"), "nuevo_x_.md");
  assert.equal(sanitizeDocumentName("a<b>c|d?.txt"), "a_b_c_d_.txt");
  assert.equal(sanitizeDocumentName(".hidden"), "hidden");
  assert.equal(sanitizeDocumentName("  ...  "), "documento");
  assert.equal(sanitizeDocumentName(""), "documento");
  assert.equal(sanitizeDocumentName(null), "documento");
  assert.equal(sanitizeDocumentName("ñandú café.md"), "ñandú café.md");
  assert.equal(sanitizeDocumentName("a\n\tb.txt"), "a b.txt");
  assert.equal(sanitizeDocumentName("informe (final), v2 & anexo+1 #3.pdf"), "informe (final), v2 & anexo+1 #3.pdf");
  assert.equal(sanitizeDocumentName("x".repeat(300) + ".pdf"), "x".repeat(116) + ".pdf");
  assert.equal(sanitizeDocumentName("x".repeat(300) + ".pdf").length <= 120, true);
});

test("documentMime / documentDownloadName / isPreviewable", () => {
  assert.equal(documentMime("TEXT", "text/html"), "text/plain");
  assert.equal(documentMime("MARKDOWN", "text/html"), "text/markdown");
  assert.equal(documentMime("HTML", "application/octet-stream"), "text/html");
  assert.equal(documentMime("PDF", "x/y"), "application/pdf");
  assert.equal(documentMime("IMAGE", "image/png"), "image/webp");
  assert.equal(documentMime("OTHER", "application/zip"), "application/zip");
  assert.equal(documentDownloadName("foto.png", "IMAGE"), "foto.webp");
  assert.equal(documentDownloadName("foto.png", "OTHER"), "foto.png");
  // Renombrado: sin perder lo que va tras un punto que no es extensión, y con la extensión del tipo si falta.
  assert.equal(documentDownloadName("Plano v1.2 final", "IMAGE"), "Plano v1.2 final.webp");
  assert.equal(documentDownloadName("Plano v1.2 final.JPEG", "IMAGE"), "Plano v1.2 final.webp");
  assert.equal(documentDownloadName("foto.webp", "IMAGE"), "foto.webp");
  assert.equal(attachmentDownloadName({ originalName: "Factura nº 3.450", isImage: true }), "Factura nº 3.450.webp");
  assert.equal(attachmentDownloadName({ originalName: "foto.jfif", isImage: true }), "foto.webp");
  assert.equal(attachmentDownloadName({ originalName: "Plano v1.2 final", isImage: false }), "Plano v1.2 final");
  assert.equal(documentDownloadName("Acta de noviembre", "PDF"), "Acta de noviembre.pdf");
  assert.equal(documentDownloadName("Acta 12.11", "PDF"), "Acta 12.11.pdf");
  assert.equal(documentDownloadName("acta.PDF", "PDF"), "acta.PDF");
  assert.equal(documentDownloadName("datos.csv", "TEXT"), "datos.csv");
  assert.equal(documentDownloadName("notas", "TEXT"), "notas.txt");
  assert.equal(documentDownloadName("guía.markdown", "MARKDOWN"), "guía.markdown");
  assert.equal(documentDownloadName("guía v2.0", "MARKDOWN"), "guía v2.0.md");
  assert.equal(documentDownloadName("página.htm", "HTML"), "página.htm");
  assert.equal(documentDownloadName("página.md", "HTML"), "página.md.html");
  assert.equal(documentDownloadName("archivo sin extensión", "OTHER"), "archivo sin extensión");
  assert.equal(isPreviewable("OTHER"), false);
  assert.equal(isPreviewable("PDF"), true);
  assert.equal(isPreviewable("HTML"), true);
});

test("documentPath: por id, dentro de documents/, nunca con el nombre del usuario", () => {
  assert.match(documentPath("abc123"), /[\\/]documents[\\/]abc123\.bin$/);
  assert.throws(() => documentPath("../evil"));
  assert.throws(() => documentPath("a/b"));
});

test("huérfanos: documents/ se limpia por separado y no se mezcla con los adjuntos", async () => {
  assert.deepEqual(parseUploadName("abc.bin", "documents"), { id: "abc" });
  assert.equal(parseUploadName("abc.webp", "documents"), null);
  assert.equal(parseUploadName("abc.thumb.webp", "documents"), null);
  const dir = await mkdtemp(path.join(tmpdir(), "pz-docs-"));
  try {
    await mkdir(path.join(dir, "documents"));
    const old = new Date(Date.now() - 3 * 24 * 3600 * 1000);
    for (const f of ["documents/vivo.bin", "documents/huerfano.bin", "huerfano2.bin"]) {
      await writeFile(path.join(dir, f), "x");
      await utimes(path.join(dir, f), old, old);
    }
    const report = await cleanOrphanFiles(dir, { attachments: new Set(), releaseAttachments: new Set(), documents: new Set(["vivo"]) });
    assert.equal(report.deleted, 2);
    // Un documento conocido (con fila en la base de datos) no se toca.
    await writeFile(path.join(dir, "documents", "vivo.bin"), "x");
    await utimes(path.join(dir, "documents", "vivo.bin"), old, old);
    const keep = await cleanOrphanFiles(dir, { attachments: new Set(), releaseAttachments: new Set(), documents: new Set(["vivo"]) });
    assert.equal(keep.deleted, 0);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("varios documentos sin subir: cuáles y por qué, agrupados por motivo", () => {
  const t = (key: string, vars?: Record<string, string | number>) => key.replace(/\{(\w+)\}/g, (_, k) => String(vars?.[k] ?? `{${k}}`));
  const quota = "Cuota de almacenamiento del proyecto superada (1,2 de 1 MB).";
  assert.equal(documentFailuresMessage(t, [], 2), null);
  // Un solo archivo en la tanda: solo su motivo (sin repetir el nombre que ya sale en «Subiendo «x»…»).
  assert.equal(documentFailuresMessage(t, [{ name: "a.pdf", error: quota }], 1), quota);
  assert.equal(
    documentFailuresMessage(t, [{ name: "a.pdf", error: quota }, { name: "b.pdf", error: quota }], 2),
    `2 archivos no se han subido a Documentación: «a.pdf», «b.pdf»: ${quota}`,
  );
  assert.equal(
    documentFailuresMessage(t, [{ name: "a.pdf", error: quota }, { name: "vacio.txt", error: "El archivo está vacío." }], 3),
    `2 archivos no se han subido a Documentación: «a.pdf»: ${quota} · «vacio.txt»: El archivo está vacío.`,
  );
  assert.equal(documentFailuresMessage(t, [{ name: "b.pdf", error: quota }], 2), `1 archivo no se ha subido a Documentación: «b.pdf»: ${quota}`);
  const many = Array.from({ length: 8 }, (_, i) => ({ name: `f${i}.pdf`, error: quota }));
  assert.match(documentFailuresMessage(t, many, 8)!, /^8 archivos .*«f4\.pdf» … \+3: Cuota/);
});

test("nota: lo soltado en el texto que no es una imagen sube a Documentación y se avisa de que no está en la nota", () => {
  const t = esT;
  assert.equal(notInTextMessage(t, []), null);
  assert.equal(notInTextMessage(t, ["acta.pdf"]), "«acta.pdf» se ha subido a Documentación, pero no está en el texto de la nota");
  assert.equal(notInTextMessage(t, ["a.pdf", "b.zip"]), "2 archivos se han subido a Documentación, pero no están en el texto de la nota: «a.pdf», «b.zip»");
});

test("looksLikeText: un texto largo en cualquier idioma, con la muestra cortada a mitad de un carácter", () => {
  for (const unit of ["漢字の文章。", "中文长文本，", "Привет ", "👩‍🚀🇪🇸", "Camión "]) {
    const long = unit.repeat(Math.ceil((70 * 1024) / Buffer.byteLength(unit)));
    // El relleno mueve el corte (64 KB) por todas las posiciones posibles dentro de un carácter.
    for (let pad = 0; pad < 12; pad++) assert.equal(confirmDocumentKind("MARKDOWN", Buffer.from("a".repeat(pad) + long)), "MARKDOWN", `${unit} ${pad}`);
  }
});

test("looksLikeText: Latin-1/Windows-1252 y UTF-16 con BOM son texto; un binario sin nulos tampoco", () => {
  assert.equal(confirmDocumentKind("HTML", Buffer.from("<p>Camión, niño, año</p>", "latin1")), "HTML");
  assert.equal(confirmDocumentKind("TEXT", Buffer.from("Precio: 5\x80 \x93cita\x94", "latin1")), "TEXT");
  assert.equal(confirmDocumentKind("HTML", Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from("<p>Camión</p>", "utf16le")])), "HTML");
  assert.equal(confirmDocumentKind("HTML", Buffer.concat([Buffer.from([0xfe, 0xff]), Buffer.from("<p>Camión</p>", "utf16le").swap16()])), "HTML");
  // UTF-16 con BOM pero lleno de controles: binario.
  assert.equal(confirmDocumentKind("TEXT", Buffer.from([0xff, 0xfe, 0x01, 0x00, 0x02, 0x00, 0x03, 0x00])), "OTHER");
  // Sin nulos pero con muchos controles (no es texto).
  assert.equal(confirmDocumentKind("TEXT", Buffer.from(Array.from({ length: 200 }, (_, i) => (i % 3 === 0 ? 0x01 : 0xe9)))), "OTHER");
  assert.equal(confirmDocumentKind("TEXT", Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x00, 0x01])), "OTHER");
});

test("looksLikeText: un binario que empieza por FF FE o FE FF no pasa por UTF-16 (caza de bugs 52)", () => {
  // Antes bastaba el BOM: casi cualquier binario con esos dos bytes delante se veía como texto (caracteres chinos).
  const noise = (n: number, seed: number) => Buffer.from(Array.from({ length: n }, (_, i) => (Math.imul(i + 1, 2654435761) ^ seed) >>> 13 & 0xff));
  let passed = 0;
  for (let k = 0; k < 200; k++) {
    if (looksLikeText(Buffer.concat([Buffer.from([0xff, 0xfe]), noise(400, k)]))) passed++;
    if (looksLikeText(Buffer.concat([Buffer.from([0xfe, 0xff]), noise(400, k + 999)]))) passed++;
  }
  assert.equal(passed, 0);
  // Un sustituto suelto: no es UTF-16 válido.
  assert.equal(looksLikeText(Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from("abc", "utf16le"), Buffer.from([0x00, 0xd8]), Buffer.from("def", "utf16le")])), false);
  // El texto de verdad sigue pasando: tildes, chino, emojis (pares sustitutos) y un par cortado justo en el límite de la muestra.
  assert.equal(looksLikeText(Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from("Camión 你好 😀\r\n", "utf16le")])), true);
  const longText = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from("x".repeat(32 * 1024 - 2) + "😀😀", "utf16le")]);
  assert.equal(longText.length > 64 * 1024, true);
  assert.equal(looksLikeText(longText), true);
});

test("UTF-8 con algún byte dañado: se lee como UTF-8, con el carácter roto en su sitio", () => {
  const good = "Año válido, camión y «comillas».\n".repeat(20);
  const cases = [
    { name: "byte suelto al final", buf: Buffer.concat([Buffer.from(good), Buffer.from([0xf1])]), text: `${good}\ufffd` },
    { name: "byte suelto en medio", buf: Buffer.concat([Buffer.from("Más "), Buffer.from([0xf1]), Buffer.from(" allá\n")]), text: "Más \ufffd allá\n" },
    { name: "cortado a mitad de una tilde", buf: Buffer.from("Más allá").subarray(0, -1), text: "Más all\ufffd" },
  ];
  for (const c of cases) {
    assert.equal(decodeDocumentText(c.buf), c.text, c.name);
    assert.equal(looksLikeText(c.buf), true, c.name);
  }
  // Muchos caracteres con bytes que en Windows-1252 no existen (Á, Í, ”): sigue siendo texto.
  assert.equal(looksLikeText(Buffer.concat([Buffer.from("ÁÍ”".repeat(50)), Buffer.from([0xf1])])), true);
  // Un texto latino con dos letras seguidas que por casualidad forman UTF-8 («Ã±») no pasa a UTF-8.
  assert.equal(decodeDocumentText(Buffer.from("Año: Ã± y cigüeña", "latin1")), "Año: Ã± y cigüeña");
});

test("decodeDocumentText: BOM, charset declarado, UTF-8 y Windows-1252", () => {
  const utf16le = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from("<p>Camión ñandú</p>", "utf16le")]);
  assert.equal(decodeDocumentText(utf16le, "HTML"), "<p>Camión ñandú</p>");
  assert.equal(decodeDocumentText(Buffer.concat([Buffer.from([0xfe, 0xff]), Buffer.from("Año", "utf16le").swap16()]), "TEXT"), "Año");
  assert.equal(decodeDocumentText(Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from("Año")]), "TEXT"), "Año");
  assert.equal(decodeDocumentText(Buffer.from("Año ✓ ñ"), "TEXT"), "Año ✓ ñ");
  // Sin declaración y no UTF-8: Windows-1252 (con comillas y euro).
  assert.equal(decodeDocumentText(Buffer.from("Año \x80 \x93x\x94", "latin1"), "TEXT"), "Año € \u201cx\u201d");
  assert.equal(decodeDocumentText(Buffer.from("Año \x80", "latin1"), "MARKDOWN"), "Año €");
  // Declarado en el HTML (meta charset y http-equiv), con o sin comillas y en mayúsculas.
  assert.equal(decodeDocumentText(Buffer.from('<meta charset="ISO-8859-1"><p>ñ\xe9</p>', "latin1"), "HTML"), '<meta charset="ISO-8859-1"><p>ñé</p>');
  assert.equal(decodeDocumentText(Buffer.from('<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=windows-1252"><p>\x93a\x94</p>', "latin1"), "HTML").endsWith("<p>\u201ca\u201d</p>"), true);
  assert.equal(decodeDocumentText(Buffer.from("<meta charset=iso-8859-15><p>\xa4</p>", "latin1"), "HTML").endsWith("<p>€</p>"), true);
  // Declarado UTF-8 pero el contenido no lo es: no se rompe, cae a Windows-1252.
  assert.equal(decodeDocumentText(Buffer.from('<meta charset="utf-8"><p>ñ</p>', "latin1"), "HTML").endsWith("<p>ñ</p>"), true);
  // UTF-16 declarado sin BOM, y codificaciones «replacement» o desconocidas: se ignoran (nunca lanza).
  assert.equal(decodeDocumentText(Buffer.from('<meta charset="utf-16"><p>ñ</p>', "latin1"), "HTML").endsWith("<p>ñ</p>"), true);
  // Otras etiquetas de UTF-16 («unicode», «ucs-2», las de Word): igual, como hace el navegador (antes salían caracteres chinos).
  assert.equal(decodeDocumentText(Buffer.from('<meta charset="unicode"><p>ñ</p>', "latin1"), "HTML").endsWith("<p>ñ</p>"), true);
  assert.equal(decodeDocumentText(Buffer.from('<meta http-equiv="Content-Type" content="text/html; charset=ucs-2"><p>ñ</p>'), "HTML").endsWith("<p>ñ</p>"), true);
  assert.equal(decodeDocumentText(Buffer.from('<meta charset="iso-2022-kr"><p>ñ</p>', "latin1"), "HTML").endsWith("<p>ñ</p>"), true);
  assert.equal(decodeDocumentText(Buffer.from('<meta charset="inventada"><p>ñ</p>', "latin1"), "HTML").endsWith("<p>ñ</p>"), true);
  // Alias de UTF-16 («unicode», «ucs-2», «csunicode», «unicodefffe»: así escribía Word el HTML «Unicode») sin BOM: como el
  // navegador, se tratan como UTF-8 (si no, un fichero ASCII salía entero en caracteres chinos). Y los alias de UTF-8
  // («unicode-1-1-utf-8») no impiden caer a Windows-1252 si el contenido no es UTF-8.
  for (const label of ["unicode", "ucs-2", "csunicode", "unicodefffe", "iso-10646-ucs-2"]) {
    assert.equal(decodeDocumentText(Buffer.from(`<meta http-equiv=Content-Type content="text/html; charset=${label}"><p>Año ✓</p>`), "HTML").endsWith("<p>Año ✓</p>"), true, label);
  }
  assert.equal(decodeDocumentText(Buffer.from('<meta charset="unicode-1-1-utf-8"><p>ñ</p>', "latin1"), "HTML").endsWith("<p>ñ</p>"), true);
  // UTF-8 de verdad con un meta Latin-1 / Windows-1252 / Latin-9 mal puesto: gana el contenido (antes salía «AÃ±o»).
  for (const label of ["iso-8859-1", "ISO-8859-1", "latin1", "windows-1252", "cp1252", "us-ascii", "iso-8859-15"]) {
    assert.equal(decodeDocumentText(Buffer.from(`<meta charset="${label}"><p>Año ✓ €</p>`), "HTML").endsWith("<p>Año ✓ €</p>"), true, label);
    assert.equal(decodeDocumentText(Buffer.from(`<meta http-equiv="Content-Type" content="text/html; charset=${label}"><p>ñ</p>`), "HTML").endsWith("<p>ñ</p>"), true, label);
  }
  // Si NO es UTF-8 válido, manda el meta, como siempre (una «ñ» Latin-1 suelta basta para que no lo sea).
  assert.equal(decodeDocumentText(Buffer.from('<meta charset="iso-8859-1"><p>Año Ã±</p>', "latin1"), "HTML").endsWith("<p>Año Ã±</p>"), true);
  assert.equal(decodeDocumentText(Buffer.concat([Buffer.from('<meta charset="iso-8859-15"><p>ñ '), Buffer.from([0xa4]), Buffer.from("</p>")]), "HTML").endsWith("<p>Ã± €</p>"), true);
  // Solo ASCII: no hay nada que decidir (el resultado es el mismo con cualquiera de las dos).
  assert.equal(decodeDocumentText(Buffer.from('<meta charset="windows-1252"><p>abc</p>'), "HTML"), '<meta charset="windows-1252"><p>abc</p>');
  // Las demás codificaciones declaradas se respetan aunque los bytes también fueran UTF-8 válido («Я»» en Windows-1251 es DF BB).
  assert.equal(decodeDocumentText(Buffer.concat([Buffer.from('<meta charset="windows-1251"><p>'), Buffer.from([0xdf, 0xbb]), Buffer.from("</p>")]), "HTML").endsWith("<p>Я»</p>"), true);
  // En texto y Markdown no se mira el meta.
  assert.equal(decodeDocumentText(Buffer.from("<meta charset=shift_jis>ñ", "latin1"), "TEXT"), "<meta charset=shift_jis>ñ");
  assert.equal(decodeDocumentText(new Uint8Array(0), "HTML"), "");
});

test("resolveMarkdownUrl: enlaces e imágenes de un .md a otros documentos, como en un HTML", () => {
  const docs = [{ id: "d1", name: "guía.md", kind: "MARKDOWN" }, { id: "d2", name: "otra guía.md", kind: "MARKDOWN" }, { id: "i1", name: "plano.png", kind: "IMAGE" }];
  const to = (url: string, kind: "href" | "src" = "href") => resolveMarkdownUrl(url, kind, { projectId: "p1", docs, selfId: "d1" });
  assert.equal(to("./otra%20gu%C3%ADa.md#Pasos"), "/p/p1/docs?doc=d2#Pasos");
  assert.equal(to("plano.png"), "/p/p1/docs?doc=i1");
  assert.equal(to("img/plano.png", "src"), "/api/documents/i1");
  // Una imagen solo puede ser una imagen; si no está, se queda como venía (sale «[imagen: …]»).
  assert.equal(to("otra guía.md", "src"), "otra guía.md");
  assert.equal(to("guía.md#fin"), "#fin");
  assert.equal(to("guía.md"), "#");
  assert.equal(to("no-está.md"), "#pz-missing");
  for (const same of ["#fin", "#u", "https://example.com/plano.png", "mailto:a@example.com", "/p/p1/docs?doc=d2", "/api/attachments/x"]) assert.equal(to(same), same);
});

test("un enlace con el nombre que tenía un documento antes de renombrarlo sigue llevando a él", () => {
  const docs = [{ id: "d1", name: "guía.md", kind: "MARKDOWN" }, { id: "d2", name: "Manual.md", kind: "MARKDOWN", previousNames: ["paso 2.md", "Paso2.md"] }, { id: "i1", name: "plano.png", kind: "IMAGE", previousNames: ["esquema.png"] }];
  const to = (url: string, kind: "href" | "src" = "href", selfId = "d1") => resolveMarkdownUrl(url, kind, { projectId: "p1", docs, selfId });
  assert.equal(to("paso%202.md#instalar"), "/p/p1/docs?doc=d2#instalar");
  assert.equal(to("./PASO2.md"), "/p/p1/docs?doc=d2");
  assert.equal(to("esquema.png", "src"), "/api/documents/i1");
  assert.equal(to("paso2.md#instalar", "href", "d2"), "#instalar");
  // Si otro documento se llama ahora así, el enlace es para ese, esté donde esté en la lista.
  assert.deepEqual(classifyHtmlLink("paso2.md", [...docs, { id: "d3", name: "paso2.md" }]), { type: "document", id: "d3", hash: "" });
});

test("previousNamesAfter: el último nombre primero, sin repetir ni guardar el que toma ahora", () => {
  assert.deepEqual(previousNamesAfter({ name: "b.md", previousNames: ["a.md"] }, "c.md"), ["b.md", "a.md"]);
  assert.deepEqual(previousNamesAfter({ name: "b.md", previousNames: ["a.md"] }, "A.md"), ["b.md"]);
  assert.deepEqual(previousNamesAfter({ name: "Acta.md", previousNames: [] }, "acta.md"), []);
  assert.equal(previousNamesAfter({ name: "x.md", previousNames: Array.from({ length: 20 }, (_, i) => `${i}.md`) }, "y.md").length, 20);
});

test("classifyHtmlLink: enlaces entre documentos de la misma Documentación", () => {
  const docs = [{ id: "d2", name: "Tema 2.html" }, { id: "d1", name: "tema1.html" }, { id: "d3", name: "TEMA1.HTML" }];
  assert.deepEqual(classifyHtmlLink("#apartado", docs), { type: "internal", hash: "#apartado" });
  assert.deepEqual(classifyHtmlLink("https://example.com/tema1.html", docs), { type: "external" });
  assert.deepEqual(classifyHtmlLink("//example.com/x.html", docs), { type: "external" });
  assert.deepEqual(classifyHtmlLink("mailto:a@example.com", docs), { type: "external" });
  assert.deepEqual(classifyHtmlLink("tema1.html", docs), { type: "document", id: "d1", hash: "" });
  assert.deepEqual(classifyHtmlLink("./tema1.html", docs), { type: "document", id: "d1", hash: "" });
  assert.deepEqual(classifyHtmlLink("../otra/Tema1.HTML?x=1", docs), { type: "document", id: "d1", hash: "" });
  assert.deepEqual(classifyHtmlLink("Tema%202.html#Secci%C3%B3n 3", docs), { type: "document", id: "d2", hash: "#Secci%C3%B3n%203" });
  assert.deepEqual(classifyHtmlLink("tema 2.html#a", docs), { type: "document", id: "d2", hash: "#a" });
  assert.deepEqual(classifyHtmlLink("tema1.html#", docs), { type: "document", id: "d1", hash: "" });
  assert.deepEqual(classifyHtmlLink("tema9.html", docs), { type: "missing" });
  // Sin ruta («», «?x»): el propio documento, como en el navegador (antes salía desactivado como «no está»).
  assert.deepEqual(classifyHtmlLink("", docs), { type: "internal", hash: "" });
  assert.deepEqual(classifyHtmlLink("?v=2#fin", docs), { type: "internal", hash: "#fin" });
  assert.deepEqual(classifyHtmlLink("carpeta/", docs), { type: "missing" });
  assert.deepEqual(classifyHtmlLink("tema1.html%", docs), { type: "missing" });
  // Sin documentos en el proyecto (o solo de otro): nada se resuelve.
  assert.deepEqual(classifyHtmlLink("tema1.html", []), { type: "missing" });
});

test("htmlLinkTarget: externos y otros documentos, siempre en otra pestaña (aunque el HTML diga _top o _self); internos, en el marco", () => {
  const docs = [{ id: "d1", name: "tema1.html" }];
  const target = (href: string) => htmlLinkTarget(classifyHtmlLink(href, docs, "d0"));
  assert.equal(target("https://example.com/"), "_blank");
  assert.equal(target("mailto:a@example.com"), "_blank");
  assert.equal(target("tema1.html"), "_blank");
  assert.equal(target("#apartado"), "_self");
  assert.equal(target("no-esta.html"), null);
});

test("classifyHtmlLink: el propio documento por su nombre y nombres arreglados al subir (caza de bugs 52)", () => {
  const docs = [{ id: "d1", name: "índice.html" }, { id: "d2", name: "a b.html" }, { id: "d3", name: "Informe_ 2026.html" }, { id: "d4", name: "lección.html" }];
  // El índice de un documento que se enlaza a sí mismo por su nombre: se queda en el marco (antes, otra pestaña por clic).
  assert.deepEqual(classifyHtmlLink("índice.html#tema-2", docs, "d1"), { type: "internal", hash: "#tema-2" });
  assert.deepEqual(classifyHtmlLink("./%C3%8Dndice.HTML", docs, "d1"), { type: "internal", hash: "" });
  // …pero desde otro documento sigue abriéndolo aparte.
  assert.deepEqual(classifyHtmlLink("índice.html#tema-2", docs, "d2"), { type: "document", id: "d1", hash: "#tema-2" });
  // Espacios seguidos (al subir quedan en uno), «:» (pasa a «_») y tildes descompuestas (NFD, nombres de macOS).
  assert.deepEqual(classifyHtmlLink("a%20%20b.html", docs), { type: "document", id: "d2", hash: "" });
  assert.deepEqual(classifyHtmlLink("Informe%3A%202026.html", docs), { type: "document", id: "d3", hash: "" });
  assert.deepEqual(classifyHtmlLink("lección.html".normalize("NFD"), docs), { type: "document", id: "d4", hash: "" });
  assert.deepEqual(classifyHtmlLink(encodeURIComponent("lección.html".normalize("NFD")), docs), { type: "document", id: "d4", hash: "" });
  assert.deepEqual(classifyHtmlLink("%20.html", docs), { type: "missing" });
});

// --- Título automático de las notas (v1.77) ---------------------------------------------------------------------------

test("título automático: la primera línea con texto, sin marcas de Markdown y recortada", () => {
  assert.equal(noteAutoTitle("# Acta semanal\n\nRepasamos la **Canción**."), "Acta semanal");
  assert.equal(noteAutoTitle("\n\n   \n**Reunión** con _ventas_ y ~~nadie~~\notra"), "Reunión con ventas y nadie");
  assert.equal(noteAutoTitle("- [ ] Llamar a @[Ana](user:abc123)"), "Llamar a @Ana");
  assert.equal(noteAutoTitle("1. Primer punto"), "Primer punto");
  assert.equal(noteAutoTitle("> Cita de [la web](https://example.com)"), "Cita de la web");
  assert.equal(noteAutoTitle("[Uno](https://a.example)[Dos](https://b.example)"), "UnoDos");
  assert.equal(noteAutoTitle("---\n\n![](/api/documents/x)\n\nTexto real"), "Texto real");
  assert.equal(noteAutoTitle("Informe 1/2: <b>bien</b>"), "Informe 1_2_ bien");
  assert.equal(noteAutoTitle(""), "");
  assert.equal(noteAutoTitle("   \n\n---\n"), "");
  const long = noteAutoTitle("palabra ".repeat(40));
  assert.ok([...long].length <= NOTE_TITLE_MAX && long.endsWith("…"), long);
  assert.ok(isDefaultNoteName("Nota sin título") && isDefaultNoteName("Untitled note") && !isDefaultNoteName("Acta"));
});
