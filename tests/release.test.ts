import assert from "node:assert/strict";
import { test } from "node:test";
import {
  attachmentFileNames,
  buildReleaseMarkdown,
  computeReleaseCodes,
  escapeInlineMarkdown,
  defaultReleaseTitle,
  evergreenDue,
  attachmentFileMap,
  releaseDownloadText,
  releasesUntilDue,
  nextEvergreenEvery,
  formatReleaseLine,
  isoDate,
  releaseFileName,
  releaseTooLong,
  releaseZipName,
  RELEASE_CODE_RE,
  RELEASE_CONTENT_MAX,
  splitReleaseCode,
  swapTemplateBlock,
  titleWithReleaseCode,
  zonedDayRange,
} from "../src/lib/release";
import { MAX_RELEASE_CONTENT, MAX_TITLE } from "../src/lib/constants";
import { makeT } from "../src/i18n/core";
import { Marked } from "marked";

const kinds = [
  { id: "k1", name: "Funcionalidad" },
  { id: "k2", name: "Corrección" },
  { id: "k3", name: "Infraestructura" },
];

test("una sección por tipo, en el orden de los tipos, con cabecera y pie", () => {
  const md = buildReleaseMarkdown({
    header: "CABECERA",
    footer: "PIE",
    kinds,
    tasks: [
      { id: "t1", title: "Fix 1", kindId: "k2" },
      { id: "t2", title: "Feat 1", kindId: "k1", linkUrl: "https://example.com/pr/1" },
      { id: "t3", title: "Infra 1", kindId: "k3" },
      { id: "t4", title: "Feat 2", kindId: "k1" },
    ],
  });
  const lines = md.trim().split("\n");
  // Orden: cabecera, secciones, pie (sin título).
  assert.equal(lines[0], "CABECERA");
  assert.ok(!/^## /m.test(md));
  assert.equal(lines.at(-1), "PIE");
  const idx = (s: string) => lines.indexOf(s);
  assert.ok(idx("### Funcionalidad") < idx("### Corrección") && idx("### Corrección") < idx("### Infraestructura"));
  assert.ok(idx("- **F1** · Feat 1 ([enlace](<https://example.com/pr/1>))") < idx("- **F2** · Feat 2"));
});

test("omite secciones vacías y plantillas vacías; tipos desconocidos van a «Otros»", () => {
  assert.equal(
    buildReleaseMarkdown({ header: "  ", footer: "", kinds, tasks: [{ id: "a", title: "Solo fix", kindId: "k2" }] }),
    "### Corrección\n- **C1** · Solo fix\n",
  );
  assert.match(buildReleaseMarkdown({ header: "", footer: "", kinds, tasks: [{ id: "a", title: "x", kindId: "borrado" }] }), /### Otros\n- \*\*O1\*\* · x/);
});

test("escapa corchetes y normaliza espacios del título", () => {
  assert.equal(formatReleaseLine({ title: "Arreglo [x]\n  en  modal" }), "- Arreglo \\[x\\] en modal");
});

/** Texto que se lee al renderizar el Markdown (como el histórico, Documentación o GitHub): sin etiquetas ni entidades. */
const rendered = (md: string) => new Marked({ gfm: true }).parse(md, { async: false }).replace(/<[^>]+>/g, "")
  .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, "\"").replace(/&#39;/g, "'").replace(/&amp;/g, "&").trim();

test("el título de la tarea se lee en la release igual que en la tarjeta: <Etiqueta>, __x__, *x*, `x`, # y entidades no dan formato", () => {
  const titles = [
    "Arreglar el <Select> del formulario de alta",
    "Renombrar __init__ y *args en el módulo",
    "rv8 B <script>alert(1)</script>",
    "Usar `npm ci` con ~x~ y _cursiva_ en C# [beta] \\ fin",
    "AT&T y &copy; tal cual",
    "Ir -> volver => <- ok 🚀",
    "- empieza con guion",
    "1. empieza con número",
    "> parece una cita",
    "# parece un título",
    "Revisar el issue #",
    "snake_case, x < 3 y C# sin cambios",
  ];
  for (const title of titles) {
    const line = formatReleaseLine({ title }, "R2C1");
    assert.equal(rendered(line), `R2C1 · ${title}`, line);
    // Sin código, el título va justo detrás de la viñeta: tampoco se vuelve una lista, una cita o un título.
    assert.equal(rendered(formatReleaseLine({ title })), title, title);
  }
  assert.equal(formatReleaseLine({ title: "Arreglar el <Select>" }, "R2C1"), "- **R2C1** · Arreglar el \\<Select>");
  assert.equal(escapeInlineMarkdown("Renombrar __init__ y *args"), "Renombrar \\_\\_init\\_\\_ y \\*args");
  // Lo que no da formato se queda sin barras (el texto plano de Copiar todo y del .txt se sigue leyendo bien).
  assert.equal(escapeInlineMarkdown("Ir -> volver, x < 3, C# y snake_case"), "Ir -> volver, x < 3, C# y snake_case");
  assert.equal(escapeInlineMarkdown("Revisar el issue #"), "Revisar el issue \\#");
});

test("el encabezado de un tipo propio con signos de Markdown sale tal cual", () => {
  const md = buildReleaseMarkdown({
    header: "", footer: "", releaseNumber: 1, kinds: [{ id: "k", name: "Mejora <rara> *ya*" }, { id: "n", name: "Bug C#" }] as never,
    tasks: [{ id: "a", title: "Uno", kindId: "k", linkUrl: null, description: "", attachments: [] }, { id: "b", title: "Dos", kindId: "n", linkUrl: null, description: "", attachments: [] }] as never,
  });
  assert.match(md, /^### Mejora \\<rara> \\\*ya\\\*$/m);
  assert.match(md, /^### Bug C#$/m);
});

test("el título escapado no toca direcciones, emails, menciones ni emojis", () => {
  const title = "Ver https://example.com/a_b_c*d?x=<b> y a_b@example.com con @[Ana](user:u1) 🎉";
  const line = formatReleaseLine({ title });
  assert.ok(line.includes("<https://example.com/a_b_c*d?x=>\\<b>"), line);
  assert.ok(line.includes(" a_b@example.com ") && line.includes("@Ana 🎉"), line);
  const html = new Marked({ gfm: true }).parse(line, { async: false });
  assert.match(html, /href="https:\/\/example\.com\/a_b_c\*d\?x="/);
  assert.match(html, /href="mailto:a_b@example\.com"/);
  assert.equal(rendered(line), "Ver https://example.com/a_b_c*d?x=<b> y a_b@example.com con @Ana 🎉");
});

test("cambiar de cabecera o pie en un texto ya editado", () => {
  const text = "CAB A\n\nnota mía\n\nPIE A\n";
  assert.equal(swapTemplateBlock(text, "CAB A", "CAB B", "start"), "CAB B\n\nnota mía\n\nPIE A\n");
  assert.equal(swapTemplateBlock(text, "PIE A", "PIE B", "end"), "CAB A\n\nnota mía\n\nPIE B\n");
  // Quitar la cabecera no deja líneas en blanco al principio.
  assert.equal(swapTemplateBlock(text, "CAB A", "", "start"), "nota mía\n\nPIE A\n");
  assert.equal(swapTemplateBlock(text, "PIE A", "", "end"), "CAB A\n\nnota mía\n");
  // Si no hay cabecera previa (o el usuario la editó), la nueva va al principio del texto.
  assert.equal(swapTemplateBlock("### Fun\n- x\n", "", "CAB B", "start"), "CAB B\n\n### Fun\n- x\n");
  assert.equal(swapTemplateBlock("\n\n### Fun\n", "CAB A", "CAB B", "start"), "CAB B\n\n### Fun\n");
  assert.equal(swapTemplateBlock("", "", "CAB B", "start"), "CAB B\n");
  assert.equal(swapTemplateBlock("### Fun\n", "", "PIE B", "end"), "### Fun\n\nPIE B\n");
});

test("título por defecto con ordinal si ya hay releases ese día", () => {
  assert.equal(defaultReleaseTitle("2026-10-18", "Proyecto"), "Release 18 oct 2026 · Proyecto");
  assert.equal(defaultReleaseTitle("2026-10-18", "Proyecto", 0), "Release 18 oct 2026 · Proyecto");
  assert.equal(defaultReleaseTitle("2026-10-18", "Proyecto", 1), "Release 18 oct 2026 (2) · Proyecto");
  assert.equal(defaultReleaseTitle("2026-10-18", "Proyecto", 2), "Release 18 oct 2026 (3) · Proyecto");
  // En el idioma de la persona, con el mismo formato de fecha que el resto de la app (formatDay).
  assert.equal(defaultReleaseTitle("2026-10-18", "Project", 0, "en-US"), "Release Oct 18, 2026 · Project");
  assert.equal(defaultReleaseTitle("2026-01-05", "Proyecto", 1, "es-ES"), "Release 5 ene 2026 (2) · Proyecto");
});

test("rango del día local en una zona horaria", () => {
  // Madrid en octubre: CEST (UTC+2).
  const r = zonedDayRange("2026-10-18", "Europe/Madrid");
  assert.equal(r.start.toISOString(), "2026-10-17T22:00:00.000Z");
  assert.equal(r.end.toISOString(), "2026-10-18T22:00:00.000Z");
  // Día del cambio a horario de invierno: dura 25 h.
  const dst = zonedDayRange("2026-10-25", "Europe/Madrid");
  assert.equal(dst.start.toISOString(), "2026-10-24T22:00:00.000Z");
  assert.equal(dst.end.toISOString(), "2026-10-25T23:00:00.000Z");
});

test("nombre del ZIP de adjuntos: el mismo desde el diálogo y desde el histórico", () => {
  // Antes el diálogo daba «release-2026-11-11-adjuntos.zip» y el histórico «Release_2026-11-11_Proyecto_de_ejemplo-adjuntos.zip».
  assert.equal(releaseZipName({ day: "2026-11-11", number: 12, project: "Proyecto de ejemplo" }), "release-2026-11-11-R12-Proyecto_de_ejemplo-adjuntos.zip");
  assert.equal(releaseZipName({ day: "2026-11-11", number: 12, project: "Proyecto de ejemplo" }, 2, 3), "release-2026-11-11-R12-Proyecto_de_ejemplo-adjuntos-2de3.zip");
  assert.equal(releaseZipName({ day: "2026-11-11", number: 3, project: "Web · Año 2" }, 1, 1), "release-2026-11-11-R3-Web_Año_2-adjuntos.zip");
  // Sin número o sin proyecto (o un nombre sin letras), se omiten.
  assert.equal(releaseZipName({ day: "2026-11-11" }), "release-2026-11-11-adjuntos.zip");
  assert.equal(releaseZipName({ day: "2026-11-11", number: null, project: "///" }, 1, 3), "release-2026-11-11-adjuntos-1de3.zip");
  // Un nombre muy largo se recorta.
  assert.ok(releaseZipName({ day: "2026-11-11", number: 1, project: "x".repeat(300) }).length < 110);
});

test("nombre del ZIP de adjuntos en el idioma de quien lo descarga", () => {
  assert.equal(releaseZipName({ day: "2026-11-11", number: 12, project: "Web" }), "release-2026-11-11-R12-Web-adjuntos.zip");
  assert.equal(releaseZipName({ day: "2026-11-11", number: 12, project: "Web" }, 2, 3, "es"), "release-2026-11-11-R12-Web-adjuntos-2de3.zip");
  assert.equal(releaseZipName({ day: "2026-11-11", number: 12, project: "Web" }, 1, 1, "en"), "release-2026-11-11-R12-Web-attachments.zip");
  assert.equal(releaseZipName({ day: "2026-11-11" }, 2, 3, "en"), "release-2026-11-11-attachments-2of3.zip");
});

test("release notes en el idioma de quien la genera: «Otros», «Adjuntos», «enlace» y sin tareas", () => {
  const en = (s: string) => ({ Otros: "Others", Adjuntos: "Attachments", enlace: "link", "Sin tareas seleccionadas.": "No tasks selected." })[s] ?? s;
  const md = buildReleaseMarkdown({
    header: "",
    footer: "",
    kinds: [{ id: "k1", name: "Feature", codeName: "Funcionalidad" }],
    tasks: [
      { id: "a", title: "Uno", kindId: "k1", linkUrl: "https://example.com/1", attachments: [{ originalName: "foto.png" }] },
      { id: "b", title: "Dos", kindId: "borrado" },
    ],
  }, en);
  assert.match(md, /### Feature\n- \*\*F1\*\* · Uno \(\[link\]\(<https:\/\/example\.com\/1>\)\)\n\n {2}Attachments: F1_foto\.webp/);
  // La sección se traduce, pero el código sigue saliendo del nombre de serie («Otros» → O1).
  assert.match(md, /### Others\n- \*\*O1\*\* · Dos/);
  assert.doesNotMatch(md, /Adjuntos|enlace|Otros/);
  assert.equal(buildReleaseMarkdown({ header: "", footer: "", kinds, tasks: [] }, en), "_No tasks selected._\n");
  // Sin traductor, en español (como hasta ahora).
  assert.equal(buildReleaseMarkdown({ header: "", footer: "", kinds, tasks: [] }), "_Sin tareas seleccionadas._\n");
});

test("códigos con el nombre guardado del tipo, no con el traducido (iguales para todo el equipo)", () => {
  // Tipos de serie vistos en inglés (localizeGeneralKind deja el nombre guardado en codeName) y en español.
  const asEn = [{ id: "kind_funcionalidad", name: "Feature", codeName: "Funcionalidad" }, { id: "kind_correccion", name: "Bug fix", codeName: "Corrección" }, { id: "kd", name: "Diseño" }];
  const asEs = [{ id: "kind_funcionalidad", name: "Funcionalidad" }, { id: "kind_correccion", name: "Corrección" }, { id: "kd", name: "Diseño" }];
  const tasks = [{ id: "a", kindId: "kind_correccion" }, { id: "b", kindId: "kind_funcionalidad" }, { id: "c", kindId: "kd" }];
  const es = computeReleaseCodes(asEs, tasks, 4);
  assert.deepEqual([...es.values()], ["R4C1", "R4F1", "R4D1"]);
  assert.deepEqual([...computeReleaseCodes(asEn, tasks, 4).values()], [...es.values()]);
});

test("cabecera y pie de release con entidades guardadas por el editor (&lt; …) salen con los caracteres reales", () => {
  const md = buildReleaseMarkdown({ header: "Versión &lt;2.0&gt; &amp; notas", footer: "  Equipo &quot;QA&quot; -&gt; listo ", kinds, tasks: [{ id: "a", title: "x", kindId: "k1" }] });
  assert.ok(md.startsWith('Versión <2.0> & notas\n\n'), md);
  assert.ok(md.endsWith('Equipo "QA" -> listo\n'), md);
  // Cambiar de cabecera en el texto ya generado encuentra la anterior aunque la plantilla lleve entidades.
  assert.equal(swapTemplateBlock(md, "Versión &lt;2.0&gt; &amp; notas", "Otra &lt;cabecera&gt;", "start").split("\n")[0], "Otra <cabecera>");
});

test("códigos: prefijo por tipo, colisiones y numeración por tipo", () => {
  const ks = [
    { id: "a", name: "Funcionalidad" },
    { id: "b", name: "Corrección" },
    { id: "c", name: "Diseño" },
    { id: "d", name: "Documentación" },
    { id: "e", name: "Docker" },
    { id: "f", name: "Ámbito" },
  ];
  const tasks = [
    { id: "1", kindId: "d" },
    { id: "2", kindId: "a" },
    { id: "3", kindId: "a" },
    { id: "4", kindId: "c" },
    { id: "5", kindId: "e" },
    { id: "6", kindId: "f" },
    { id: "7", kindId: "desconocido" },
    { id: "8", kindId: "b" },
  ];
  const codes = computeReleaseCodes(ks, tasks);
  assert.deepEqual(Object.fromEntries(codes), {
    "1": "DO1", "2": "F1", "3": "F2", "4": "D1", "5": "DOC1", "6": "A1", "7": "O1", "8": "C1",
  });
  // «Otros» también evita colisiones con un tipo que empiece por O.
  const withO = computeReleaseCodes([{ id: "o", name: "Optimización" }], [{ id: "1", kindId: "o" }, { id: "2", kindId: "x" }]);
  assert.deepEqual([...withO.values()], ["O1", "OT1"]);
});

test("códigos: muchos tipos con el mismo nombre nunca comparten prefijo", () => {
  const ks = Array.from({ length: 40 }, (_, i) => ({ id: `k${i}`, name: "Tarea" }));
  const codes = computeReleaseCodes(ks, ks.map((k) => ({ id: k.id, kindId: k.id })));
  const prefixes = [...codes.values()].map((c) => c.replace(/\d+$/, ""));
  assert.equal(new Set(prefixes).size, 40);
  assert.ok(prefixes.every((p) => /^[A-Z]{1,4}$/.test(p)));
});

test("descripción sangrada con menciones y adjuntos renombrados", () => {
  const md = buildReleaseMarkdown({
    header: "",
    footer: "",
    kinds,
    tasks: [
      {
        id: "t1",
        title: "Feat",
        kindId: "k1",
        description: "Hola @[Ana](user:abc1)  \r\n\r\n\n\n- punto   \n\n",
        attachments: [{ originalName: "captura.png" }, { originalName: "captura.jpg" }, { originalName: "Vista Árbol (1).PNG" }],
      },
      { id: "t2", title: "Sin nada", kindId: "k1", description: "  \n ", attachments: [] },
    ],
  });
  assert.equal(
    md,
    "### Funcionalidad\n- **F1** · Feat\n\n  Hola @Ana\n\n  - punto\n\n  Adjuntos: F1_captura.webp, F1_captura-2.webp, F1_Vista_Árbol__1_.webp\n- **F2** · Sin nada\n",
  );
});

test("nombres de adjuntos: extensión .webp, saneado y duplicados", () => {
  assert.deepEqual(attachmentFileNames("F1", [{ originalName: "a b/c.png" }, { originalName: "a b/c.jpeg" }, { originalName: "a_b_c" }, { originalName: "A_B_C.gif" }]), [
    "F1_a_b_c.webp",
    "F1_a_b_c-2.webp",
    "F1_a_b_c-3.webp",
    "F1_A_B_C-4.webp",
  ]);
  assert.deepEqual(attachmentFileNames("C2", [{ originalName: "informe.final.tar.png" }]), ["C2_informe.final.tar.webp"]);
  // Un punto en el nombre no es una extensión.
  assert.deepEqual(attachmentFileNames("F1", [{ originalName: "Plano v1.2 final" }, { originalName: "Factura nº 3.450" }, { originalName: "foto.JFIF" }]), ["F1_Plano_v1.2_final.webp", "F1_Factura_nº_3.450.webp", "F1_foto.webp"]);
});

test("nombres de adjuntos: los no imagen conservan su extensión", () => {
  assert.deepEqual(
    attachmentFileNames("F1", [
      { originalName: "informe final.PDF", isImage: false },
      { originalName: "informe final.pdf", isImage: false },
      { originalName: "informe final.png" },
      { originalName: "LEEME", isImage: false },
    ]),
    ["F1_informe_final.PDF", "F1_informe_final-2.pdf", "F1_informe_final.webp", "F1_LEEME"],
  );
});

test("nombre del .md y el .txt: fecha, número de la release y proyecto, como el ZIP de sus adjuntos", () => {
  // Antes era siempre «release-AAAA-MM-DD.md»: la segunda y la tercera release del día se llamaban igual.
  assert.equal(releaseFileName({ day: isoDate(new Date(2026, 0, 5, 23, 30)), number: 2, project: "Web" }, "md"), "release-2026-01-05-R2-Web.md");
  assert.equal(releaseFileName({ day: "2026-12-31", number: 3, project: "Proyecto de ejemplo" }, "txt"), "release-2026-12-31-R3-Proyecto_de_ejemplo.txt");
  // Mismas piezas que el ZIP (sin el sufijo de adjuntos).
  const opts = { day: "2026-11-11", number: 12, project: "Web · Año 2" };
  assert.equal(releaseFileName(opts, "md").replace(/\.md$/, ""), releaseZipName(opts).replace(/-adjuntos\.zip$/, ""));
  // Sin número (aún no generada) o sin proyecto, se omiten.
  assert.equal(releaseFileName({ day: "2026-11-11" }, "md"), "release-2026-11-11.md");
  assert.equal(releaseFileName({ day: "2026-11-11", number: null, project: "///" }, "txt"), "release-2026-11-11.txt");
});

test("evergreenDue: cadencia de las tareas fijas", () => {
  assert.deepEqual([1, 2, 3, 4, 5, 6].map((n) => evergreenDue(n, 1)), [true, true, true, true, true, true]);
  assert.deepEqual([1, 2, 3, 4, 5, 6].map((n) => evergreenDue(n, 2)), [false, true, false, true, false, true]);
  assert.deepEqual([1, 2, 3, 4, 5, 6].map((n) => evergreenDue(n, 3)), [false, false, true, false, false, true]);
});

test("nextEvergreenEvery cicla 1 > 2 > 3 > 1", () => {
  assert.deepEqual([1, 2, 3].map(nextEvergreenEvery), [2, 3, 1]);
});

test("titleWithReleaseCode antepone el código (también si ya había otro) y respeta el máximo", () => {
  assert.equal(titleWithReleaseCode("Respuesta", "R3R1"), "R3R1: Respuesta");
  // Desplegada otra vez en una release posterior: el código nuevo se antepone, no sustituye al viejo.
  assert.equal(titleWithReleaseCode("R3R1: Respuesta", "R5F2"), "R5F2: R3R1: Respuesta");
  // Algo parecido pero sin «: » no es un código.
  assert.equal(titleWithReleaseCode("R3R1 Respuesta", "R5F2"), "R5F2: R3R1 Respuesta");
  // Se recorta el final del título original, no el código.
  const out = titleWithReleaseCode("x".repeat(300), "R12DI3", 210);
  assert.equal(out.length, 210);
  assert.ok(out.startsWith("R12DI3: xxx"));
  // Con un código previo, se recorta el final del original y el código anterior se conserva.
  const twice = titleWithReleaseCode(`R3F2: ${"x".repeat(300)}`, "R5F1");
  assert.equal(twice.length, MAX_TITLE);
  assert.ok(twice.startsWith("R5F1: R3F2: xxx"));
  // Una mención partida por el recorte se descarta entera.
  assert.equal(titleWithReleaseCode("ab @[Ana](user:abc123)", "R1F1", 12), "R1F1: ab");
});

test("releasesUntilDue: releases que faltan para que toque una tarea fija", () => {
  assert.deepEqual([1, 2, 3, 4, 5, 6].map((n) => releasesUntilDue(n, 1)), [0, 0, 0, 0, 0, 0]);
  assert.deepEqual([1, 2, 3, 4, 5, 6].map((n) => releasesUntilDue(n, 2)), [1, 0, 1, 0, 1, 0]);
  assert.deepEqual([1, 2, 3, 4, 5, 6].map((n) => releasesUntilDue(n, 3)), [2, 1, 0, 2, 1, 0]);
  // Coherente con evergreenDue.
  for (const every of [1, 2, 3]) for (let n = 1; n <= 9; n++) assert.equal(releasesUntilDue(n, every) === 0, evergreenDue(n, every));
});

test("nombres de adjuntos en el ZIP: «.» y «..» no quedan como rutas especiales", async () => {
  const { plainAttachmentFileNames } = await import("../src/lib/release");
  const names = plainAttachmentFileNames([
    { originalName: "..", isImage: false },
    { originalName: ".", isImage: false },
    { originalName: "...", isImage: false },
  ] as never);
  for (const n of names) assert.ok(!/^\.+$/.test(n) && !n.includes("/"), n);
  assert.equal(names[0], "adjunto");
});

test("nombres de adjuntos: como mucho ~200 bytes en UTF-8 (se descomprimen en cualquier sistema) y con el -2 de los repetidos", async () => {
  const { plainAttachmentFileNames } = await import("../src/lib/release");
  const { cleanFileName } = await import("../src/lib/file-name");
  // Un nombre de 120 caracteres chinos (lo máximo que guarda una subida) ocupaba 360 bytes: «File name too long».
  const long = cleanFileName("报".repeat(200) + ".png", "x");
  const emoji = cleanFileName("😀".repeat(200) + ".pdf", "x");
  const coded = attachmentFileNames("R12F3", [{ originalName: long, isImage: true }, { originalName: long, isImage: true }, { originalName: emoji, isImage: false }]);
  const plain = plainAttachmentFileNames([{ originalName: long, isImage: true }, { originalName: long, isImage: true }]);
  for (const n of [...coded, ...plain]) assert.ok(Buffer.byteLength(n) <= 200, `${n.length} caracteres, ${Buffer.byteLength(n)} bytes`);
  assert.ok(coded[0]!.startsWith("R12F3_报") && coded[0]!.endsWith(".webp"));
  assert.ok(coded[1]!.endsWith("-2.webp") && coded[1]!.slice(0, -7) === coded[0]!.slice(0, -5), coded[1]);
  // Sin partir ningún carácter (un emoji a medias no sobrevive a pasar por UTF-8).
  assert.ok(coded[2]!.endsWith(".pdf") && Buffer.from(coded[2]!).toString() === coded[2], coded[2]);
  assert.ok(plain[1]!.endsWith("-2.webp"));
  // Los nombres cortos, como siempre.
  assert.deepEqual(plainAttachmentFileNames([{ originalName: "captura.png", isImage: true }]), ["captura.webp"]);
});

test("nombres de adjuntos: los reservados de Windows (CON, NUL, LPT1…) llevan «_» delante", async () => {
  const { plainAttachmentFileNames } = await import("../src/lib/release");
  assert.deepEqual(
    plainAttachmentFileNames(["CON.txt", "nul", "Aux.tar.gz", "com1.pdf", "LPT9", "prn.png"].map((originalName) => ({ originalName, isImage: originalName.endsWith(".png") }))),
    ["_CON.txt", "_nul", "_Aux.tar.gz", "_com1.pdf", "_LPT9", "_prn.webp"],
  );
  // Solo el nombre exacto: «console», «com10» o «nul_1» no están reservados; con código delante, tampoco.
  assert.deepEqual(plainAttachmentFileNames(["console.txt", "com10.txt", "nul_1.txt"].map((originalName) => ({ originalName, isImage: false }))), ["console.txt", "com10.txt", "nul_1.txt"]);
  assert.deepEqual(attachmentFileNames("F1", [{ originalName: "CON.txt", isImage: false }]), ["F1_CON.txt"]);
  // También COM y LPT con los superíndices ¹ ² ³, que Windows trata como dígitos.
  assert.deepEqual(
    plainAttachmentFileNames(["COM¹.txt", "lpt²", "Com³.pdf", "LPT³.log"].map((originalName) => ({ originalName, isImage: false }))),
    ["_COM¹.txt", "_lpt²", "_Com³.pdf", "_LPT³.log"],
  );
});

test("nombres de adjuntos: sin puntos ni espacios al final (Windows los quita: «informe.» chocaba con «informe»)", async () => {
  const { plainAttachmentFileNames } = await import("../src/lib/release");
  const names = plainAttachmentFileNames(["informe.", "informe", "notas..", "notas", "..."].map((originalName) => ({ originalName, isImage: false })));
  assert.deepEqual(names, ["informe", "informe-2", "notas", "notas-2", "adjunto"]);
  for (const n of names) assert.ok(!/[. ]$/.test(n), n);
});

test("splitReleaseCode: el código del principio del título, para explicarlo en la tarjeta", () => {
  const code = titleWithReleaseCode("Respuesta", "R32FU12");
  assert.deepEqual(splitReleaseCode(code), { code: "R32FU12", release: 32, letters: "FU", order: 12, rest: ": Respuesta" });
  // Con dos códigos, el primero (el de la última release).
  assert.equal(splitReleaseCode("R5F1: R3F2: Respuesta")?.code, "R5F1");
  // Sin «: » detrás, o sin el formato R + número + letras + número, no es un código.
  for (const title of ["R3F1 sin dos puntos", "Revisar F1: algo", "R3: algo", "r3f1: algo", "F1: algo", ""]) assert.equal(splitReleaseCode(title), null, title);
});

test("códigos de release con el número que deja la importación (hasta 1.000.000, y la siguiente 1.000.001)", () => {
  // La importación admite releases hasta la 1.000.000 (releaseFloorFromImport, tests/db/project-export.test.ts): la
  // siguiente lleva 7 cifras. Antes `R\d{1,5}` en el despliegue y
  // en el ZIP rechazaba los códigos desde R100000 («Datos no válidos»).
  const next = 1_000_001;
  const codes = computeReleaseCodes(kinds, [{ id: "a", kindId: "k1" }, { id: "b", kindId: "k2" }], next);
  for (const code of codes.values()) assert.match(code, RELEASE_CODE_RE, code);
  for (const code of ["R100000F1", "R1000001FU12", "F1", "R1C500"]) assert.match(code, RELEASE_CODE_RE, code);
  for (const code of ["R10000000F1", "rF1", "R1F", "R1F12345", "R1F1/../x"]) assert.doesNotMatch(code, RELEASE_CODE_RE, code);
  assert.deepEqual(splitReleaseCode(titleWithReleaseCode("Respuesta", "R1000001F1")), { code: "R1000001F1", release: 1_000_001, letters: "F", order: 1, rest: ": Respuesta" });
});

test("release demasiado larga: el mismo tope que el servidor y un motivo con la cifra", () => {
  assert.equal(RELEASE_CONTENT_MAX, MAX_RELEASE_CONTENT);
  assert.equal(RELEASE_CONTENT_MAX, 200_000);
  assert.equal(releaseTooLong(makeT("es"), 230_500, "es-ES"), "La release tiene 230.500 caracteres y en el histórico caben como mucho 200.000: para desplegarla, recorta el texto o genera una con menos tareas. «Copiar todo» y las descargas .md y .txt siguen funcionando.");
  assert.match(releaseTooLong(makeT("en"), 230_500, "en-US"), /^The release has 230,500 characters and the history holds at most 200,000: to deploy it, shorten the text or generate one with fewer tasks\./);
});

test("descarga: las imágenes de la descripción, en su línea y con la ruta del ZIP (o en texto sin ZIP)", () => {
  const attachments = [{ id: "a1", originalName: "pegada.png" }, { id: "a2", originalName: "log.txt", isImage: false }];
  const files = attachmentFileMap("R3F1", attachments);
  assert.equal(files.get("a1"), "R3F1_pegada.webp");
  const md = [
    "- **R3F1** · Tarea",
    "",
    "  Mira la tabla.![pegada.png](/api/attachments/a1) y sigue",
    "  ![otra](https://pz.example.com/api/attachments/zz?x=1)",
    "  ![web](https://example.com/a.png)",
    "  ```",
    "  ![c](/api/attachments/a1)",
    "  ```",
  ].join("\n");
  assert.equal(releaseDownloadText(md, files), [
    "- **R3F1** · Tarea",
    "",
    "  Mira la tabla.",
    "",
    "  ![pegada.png](R3F1_pegada.webp)",
    "",
    "  y sigue",
    "  [imagen: otra]",
    "  ![web](https://example.com/a.png)",
    "  ```",
    "  ![c](/api/attachments/a1)",
    "  ```",
  ].join("\n"));
  // La línea «Adjuntos:» no repite las imágenes que la descripción ya enlaza al ZIP; sin otros adjuntos, no sale.
  const withList = (names: string) => ["- **R3F1** · Tarea", "", `  Adjuntos: ${names}`, "", "  ![p](/api/attachments/a1)", "", "- **R3F2** · Otra", "", "  Adjuntos: R3F2_x.webp"].join("\n");
  assert.equal(releaseDownloadText(withList("R3F1_pegada.webp"), files), ["- **R3F1** · Tarea", "", "  ![p](R3F1_pegada.webp)", "", "- **R3F2** · Otra", "", "  Adjuntos: R3F2_x.webp"].join("\n"));
  assert.ok(releaseDownloadText(withList("R3F1_pegada.webp, R3F1_log.txt"), files).includes("  Adjuntos: R3F1_log.txt\n"));
  assert.equal(releaseDownloadText(withList("R3F1_pegada.webp"), new Map()).includes("Adjuntos: R3F1_pegada.webp"), true, "sin ZIP no hay fichero que citar: se queda");
  // Orden de la v1.84: descripción y después «Adjuntos:»; sin la línea, tampoco su línea en blanco de antes.
  const descFirst = (names: string) => ["- **R3F1** · Tarea", "", "  ![p](/api/attachments/a1)", "", `  Adjuntos: ${names}`, "- **R3F2** · Otra", "", "  Adjuntos: R3F2_x.webp"].join("\n");
  assert.equal(releaseDownloadText(descFirst("R3F1_pegada.webp"), files), ["- **R3F1** · Tarea", "", "  ![p](R3F1_pegada.webp)", "- **R3F2** · Otra", "", "  Adjuntos: R3F2_x.webp"].join("\n"));
  assert.ok(releaseDownloadText(descFirst("R3F1_pegada.webp, R3F1_log.txt"), files).includes("  ![p](R3F1_pegada.webp)\n\n  Adjuntos: R3F1_log.txt\n"));
  // Sin ZIP: texto, nunca un enlace roto. En inglés, «image».
  assert.ok(releaseDownloadText("  ![pegada.png](/api/attachments/a1)", new Map()).startsWith("  [imagen: pegada.png]"));
  assert.equal(releaseDownloadText("![](/api/attachments/a1)", new Map(), (x) => (x === "imagen" ? "image" : x)), "[image]");
  // En una fila de tabla, una cita o un elemento de lista la imagen se queda en su línea, separada del texto anterior.
  const zip = new Map([["a1", "adjuntos/a.webp"]]);
  assert.equal(releaseDownloadText("| x | tabla.![a](/api/attachments/a1) |", zip), "| x | tabla. ![a](adjuntos/a.webp) |");
  assert.equal(releaseDownloadText("> cita ![a](/api/attachments/a1) fin", zip), "> cita ![a](adjuntos/a.webp) fin");
  assert.equal(releaseDownloadText("- punto ![](/api/attachments/b9)", zip), "- punto [imagen]");
  assert.equal(releaseDownloadText("  2) ![a](/api/attachments/a1)", zip), "  2) ![a](adjuntos/a.webp)");
});

test("la descripción va antes que los adjuntos y un bloque de código sin cerrar se cierra", () => {
  const md = buildReleaseMarkdown({
    header: "",
    footer: "",
    kinds: [{ id: "k1", name: "Funcionalidad" }],
    tasks: [
      { id: "t1", title: "Uno", kindId: "k1", description: "Texto\n\n```js\nconst a = 1;", attachments: [{ originalName: "log.txt", isImage: false }] },
      { id: "t2", title: "Dos", kindId: "k1", description: "- lista", attachments: [{ originalName: "a.png" }] },
    ],
  });
  assert.match(md, /- \*\*F1\*\* · Uno\n\n {2}Texto\n\n {2}```js\n {2}const a = 1;\n {2}```\n\n {2}Adjuntos: F1_log\.txt\n- \*\*F2\*\* · Dos\n\n {2}- lista\n\n {2}Adjuntos: F2_a\.webp\n/);  // Dentro de una lista, el cierre lleva la sangría de la apertura; «```js» no cierra un bloque (CommonMark).
  const nested = buildReleaseMarkdown({
    header: "",
    footer: "",
    kinds: [{ id: "k1", name: "Funcionalidad" }],
    tasks: [
      { id: "t1", title: "Uno", kindId: "k1", description: "- paso\n  ```\n  código", attachments: [{ originalName: "x.png" }] },
      { id: "t2", title: "Dos", kindId: "k1", description: "```js\ncode\n```js", attachments: [{ originalName: "y.png" }] },
    ],
  });
  assert.match(nested, /\n {4}código\n {4}```\n\n {2}Adjuntos: F1_x\.webp\n/);
  assert.match(nested, /\n {2}```js\n {2}code\n {2}```js\n {2}```\n\n {2}Adjuntos: F2_y\.webp\n/);
});

test("descarga: tras un bloque con «```js» (que no cierra) y su cierre automático, las imágenes siguientes se convierten", () => {
  const tasks = [
    { id: "t1", title: "Uno", kindId: "k1", description: "```\ncodigo\n```js" },
    { id: "t2", title: "Dos", kindId: "k1", description: "![plano](/api/attachments/a2)", attachments: [{ id: "a2", originalName: "plano.png" }] },
  ];
  const md = buildReleaseMarkdown({ header: "", footer: "", kinds: [{ id: "k1", name: "Funcionalidad" }], tasks, releaseNumber: 5 });
  const text = releaseDownloadText(md, attachmentFileMap("R5F2", tasks[1]!.attachments!));
  assert.match(text, /\n {2}!\[plano\]\(R5F2_plano\.webp\)/);
  assert.ok(!text.includes("/api/attachments/"), text);
});

test("cambiar de cabecera no toca esas mismas palabras dentro de una tarea", () => {
  const text = "Lo nuevo de marzo\n\n### Mejoras\n\n- **R3M1** · Cambios en el informe\n";
  assert.equal(swapTemplateBlock(text, "Cambios", "Para ACME", "start"), `Para ACME\n\n${text}`);
  assert.equal(swapTemplateBlock(text, "Cambios", "", "start"), text);
  assert.equal(swapTemplateBlock("- Cambios\n\nCambios\n", "Cambios", "Otra", "end"), "- Cambios\n\nOtra\n");
});

test("la línea «Adjuntos» se ve aunque la descripción deje abierto un comentario HTML, un <pre> o el código de una lista", () => {
  const md = (description: string) =>
    buildReleaseMarkdown({ header: "", footer: "PIE", kinds: [{ id: "k", name: "Mejora" }], releaseNumber: 3, tasks: [{ id: "t", title: "Una", kindId: "k", description, attachments: [{ originalName: "a.pdf", isImage: false, createdAt: "2026-01-01T00:00:00Z" }] }] } as never);
  assert.match(md("<!-- nota sin cerrar"), /^ {2}\\<!-- nota/m);
  assert.match(md("<pre>\ncódigo"), /^ {2}\\<pre>/m);
  // Uno que sí se cierra se queda como está.
  assert.match(md("<!-- nota -->\ntexto"), /^ {2}<!-- nota -->/m);
  assert.match(md("<!-- nota\nlarga -->"), /^ {2}<!-- nota$/m);
  // El «```» sin sangría no cierra el del punto de la lista: abre otro, y ese es el que hay que cerrar.
  assert.match(md("1. Ejecuta:\n   ```\n   npm i\n```"), /npm i\n {2}```\n {2}```\n\n {2}Adjuntos: /);
  // El del punto termina al salirse de la lista: no hay nada que cerrar.
  assert.match(md("- paso\n  ```\n  c\n\nun párrafo"), /un párrafo\n\n {2}Adjuntos: /);
});

test("descarga: una imagen que es un enlace se queda dentro de él", () => {
  const files = new Map([["img1", "R1_foto.webp"]]);
  assert.equal(releaseDownloadText("ver [![foto](/api/attachments/img1)](https://example.com) aquí", files), "ver [![foto](R1_foto.webp)](https://example.com) aquí");
  assert.equal(releaseDownloadText("[![foto](/api/attachments/otra)](https://example.com)", files), "[[imagen: foto]](https://example.com)");
});

test("un bloque de código cerrado con un tabulador delante no se traga la línea «Adjuntos»", () => {
  const attachments = [{ id: "a", originalName: "z.png", isImage: true }];
  const md = buildReleaseMarkdown({ header: "", footer: "", kinds, tasks: [{ id: "1", title: "Una", kindId: kinds[0]!.id, description: "```js\nconst a = 1;\n\t```", attachments }] });
  const { children } = md.split("\n").reduce((acc, l) => (/^ {2,5}`{3}/.test(l) ? { open: !acc.open, children: acc.children } : { open: acc.open, children: [...acc.children, { l, code: acc.open }] }), { open: false, children: [] as { l: string; code: boolean }[] });
  assert.deepEqual(children.filter((c) => c.l.includes("Adjuntos:")).map((c) => c.code), [false], md);
});
