// Importar desde otros Kanban: lector del JSON de Trello, lector del CSV genérico (separadores, comillas, BOM, cabeceras de
// Asana, GitHub Projects, Wekan…), detección de formato y saneado de textos. Las pruebas con base de datos están en tests/db/foreign-import.test.ts.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test, describe } from "node:test";
import { makeT } from "../src/i18n/core";
import { detectDelimiter, MAX_CSV_FIELDS, mapHeaders, parseCsv } from "../src/lib/foreign-import/csv";
import { assertBoardLimits, decodeText, foreignMaxBytes, parseForeign, sniffFormat } from "../src/lib/foreign-import/parse";
import { cleanMarkdown, cleanName, cleanTitle, instantDay, isDoneName, parseDay, stripHtml } from "../src/lib/foreign-import/text";
import { assertCsvHeader, parseCsvBoard, readForeignTasks } from "../src/lib/foreign-import/tasks";
import { parseTrello } from "../src/lib/foreign-import/trello";
import { assertFast } from "./timing";

const t = makeT("es");
const trelloText = readFileSync(new URL("./fixtures/trello-board.json", import.meta.url), "utf8");
const bytes = (s: string) => new TextEncoder().encode(s);
const csv = (text: string, fileName = "tareas") => parseCsvBoard(text, { t, fileName });

describe("Trello JSON", () => {
  const board = parseTrello(trelloText, { t, timeZone: "Europe/Madrid" });
  const task = (title: string) => board.tasks.find((x) => x.title === title)!;

  test("nombre y descripción del tablero; las listas abiertas son las columnas, en el orden de pos", () => {
    assert.equal(board.name, "Lanzamiento web");
    assert.deepEqual(board.columns, ["Por hacer", "En curso", "Hecho"]);
    assert.match(board.description, /^Tablero del \*\*lanzamiento\*\* de la web\./);
    assert.doesNotMatch(board.description, /<script|alert/);
  });

  test("las tarjetas quedan por columna y por posición; la que no tiene título se ignora", () => {
    assert.deepEqual(board.tasks.map((x) => x.title), ["Elegir el dominio", "Redactar los textos", "Maquetar la portada", "Contratar el hosting", "Chat en vivo"]);
    assert.equal(task("Redactar los textos").column, 0);
    assert.equal(task("Maquetar la portada").column, 1);
  });

  test("archivadas: closed y las de una lista archivada (que cae en la primera columna, con nota)", () => {
    assert.equal(task("Contratar el hosting").archived, true);
    const old = task("Chat en vivo");
    assert.equal(old.archived, true);
    assert.equal(old.column, null);
    assert.match(old.description, /Lista de Trello archivada: Ideas descartadas\./);
    assert.equal(task("Elegir el dominio").archived, false);
  });

  test("fecha límite: el instante UTC pasa al día de la zona horaria", () => {
    assert.equal(task("Redactar los textos").due, "2026-12-16"); // 23:30Z ya es el 16 en Madrid
    assert.equal(task("Maquetar la portada").due, "2026-11-30");
    assert.equal(task("Elegir el dominio").due, null);
    assert.equal(parseTrello(trelloText, { t }).tasks.find((x) => x.title === "Redactar los textos")!.due, "2026-12-15");
  });

  test("etiquetas con su color aproximado a la paleta; sin nombre, el del color", () => {
    assert.deepEqual(task("Redactar los textos").labels, [{ name: "Diseño", color: "#a855f7" }, { name: "Rojo", color: "#ef4444" }]);
    assert.deepEqual(task("Maquetar la portada").labels, [{ name: "Frontend", color: "#0ea5e9" }, { name: "Listo", color: "#166534" }]);
  });

  test("checklists → subtareas con su estado, ordenadas por pos; con varias listas, con su nombre delante", () => {
    assert.deepEqual(task("Redactar los textos").subtasks, [{ title: "Primer borrador", done: true }, { title: "Revisar con Ana", done: false }]);
    assert.deepEqual(task("Maquetar la portada").subtasks, [{ title: "Diseño: Cabecera", done: true }, { title: "Código: Responsive", done: false }]);
  });

  test("comentarios: del más antiguo al más nuevo, con el autor original y la fecha citados", () => {
    const comments = task("Redactar los textos").comments;
    assert.equal(comments.length, 2);
    assert.equal(comments[0]!.body, "**Ana Ejemplo comentó en Trello el 2026-10-30:**\n\nEmpiezo hoy.");
    assert.equal(comments[1]!.body, "**Luis Muestra comentó en Trello el 2026-11-02:**\n\nMejor lo vemos el lunes.");
    assert.equal(comments[0]!.createdAt?.toISOString(), "2026-10-30T18:00:00.000Z");
  });

  test("adjuntos: solo los enlaces, en la descripción; los subidos a Trello no se descargan y se avisa", () => {
    const d = task("Redactar los textos").description;
    assert.match(d, /\*\*Adjuntos de Trello\*\*\n- \[Guía de estilo\]\(https:\/\/example\.com\/guia-%28v2%29\.pdf\)/);
    assert.doesNotMatch(d, /logo\.png/);
    assert.match(d, /Tarjeta original en Trello: https:\/\/trello\.example\.com\/c\/abc123/);
    assert.ok(board.warnings.includes("1 archivo adjunto subido a Trello no se ha importado (solo se importan los enlaces)."), board.warnings.join(" | "));
  });

  test("descripción: Markdown conservado, HTML en bruto y enlaces javascript: fuera, y las menciones falsas desactivadas", () => {
    const d = task("Redactar los textos").description;
    assert.match(d, /^Textos de la \*\*portada\*\* y del pie\.\n\n- Portada\n- Pie/);
    assert.doesNotMatch(d, /<img|onerror|javascript:/);
    assert.match(d, /pulsa y @/);
    assert.doesNotMatch(d, /pulsa\)/);
    assert.doesNotMatch(d, /@ ?\[Falso\]\(user:/);
    assert.match(d, /@Falso/); // solo el nombre, sin su código
  });

  test("miembros: nombres como responsables posibles (sin email)", () => {
    assert.deepEqual(task("Redactar los textos").assignees, [{ email: null, name: "Ana Ejemplo" }, { email: null, name: "Luis Muestra" }]);
  });

  test("JSON inválido o que no es de Trello da un error claro", () => {
    assert.throws(() => parseTrello("{no json", { t }), /no es un JSON válido/);
    assert.throws(() => parseTrello('{"a":1}', { t }), /exportación de un tablero de Trello/);
    assert.throws(() => parseTrello("[]", { t }), /exportación de un tablero de Trello/);
  });

  test("sin nombre de tablero, el del archivo", () => {
    assert.equal(parseTrello('{"lists":[],"cards":[]}', { t, fileName: "mi-tablero" }).name, "mi-tablero");
  });
});

describe("CSV: lectura RFC 4180", () => {
  test("separador autodetectado: coma, punto y coma y tabulador (las comillas no cuentan)", () => {
    assert.equal(detectDelimiter("a,b,c\n1,2,3"), ",");
    assert.equal(detectDelimiter("a;b;c\n1;2;3"), ";");
    assert.equal(detectDelimiter("a\tb\tc\n1\t2\t3"), "\t");
    assert.equal(detectDelimiter('"a,b,c";d\n1;2'), ";");
    assert.equal(detectDelimiter("solo"), ",");
  });

  test("primera línea «sep=;» de Excel: dice el separador y no cuenta como fila (ni descoloca la línea de un error)", () => {
    const rows = [["título", "estado"], ["Una, con coma", "Hecho"]];
    for (const [sep, line] of [[";", "sep=;"], [";", "SEP=;"], [";", '"sep=;"'], ["\t", "sep=\t"], ["\t", "sep=\\t"], ["|", "sep=|"], [";", "\uFEFFsep=;"]] as const) {
      for (const eol of ["\r\n", "\n"]) assert.deepEqual(parseCsv(`${line}${eol}título${sep}estado${eol}Una, con coma${sep}Hecho${eol}`), rows, JSON.stringify(line + eol));
    }
    assert.deepEqual(parseCsv('sep=,\ntítulo,estado\n"a;b;c;d",Hecho'), [["título", "estado"], ["a;b;c;d", "Hecho"]]);
    // Una cabecera que solo se parece no se quita.
    assert.deepEqual(parseCsv("sep=a\n1"), [["sep=a"], ["1"]]);
    assert.deepEqual(parseCsv("sep=;b\n1;2"), [["sep=", "b"], ["1", "2"]]);
    assert.throws(() => parseCsv('sep=;\ntítulo;estado\n"sin cerrar;x', undefined, 100, (line) => `línea ${line}`), /línea 3/);
    assertCsvHeader("sep=;\r\ntítulo;estado\r\n");
    assert.deepEqual(csv("sep=;\ntítulo;estado\nUna, con coma;Hecho\n").tasks.map((x) => x.title), ["Una, con coma"]);
  });

  test("comillas, comillas dobles, separadores y saltos de línea dentro de un campo, CRLF y BOM", () => {
    const rows = parseCsv('﻿título,descripción\r\n"Una, con coma","Dice ""hola""\r\ny adiós"\r\nSimple,\r\n');
    assert.deepEqual(rows, [["título", "descripción"], ["Una, con coma", 'Dice "hola"\r\ny adiós'], ["Simple", ""]]);
  });

  test("punto y coma con comas dentro; líneas vacías ignoradas; última fila sin salto de línea", () => {
    assert.deepEqual(parseCsv("a;b\n\n1,5;x\n\n2;y"), [["a", "b"], ["1,5", "x"], ["2", "y"]]);
  });

  test("campo entre comillas vacío en una fila de una sola columna se conserva; una comilla en mitad de un campo es literal", () => {
    assert.deepEqual(parseCsv('a\n""\n5" pulgadas'), [["a"], [""], ['5" pulgadas']]);
  });

  test("lectura por tramos: la misma salida que el lector carácter a carácter en casos raros y en entradas al azar", () => {
    // Copia del lector anterior (campo a campo, carácter a carácter), como referencia de la salida.
    const charByChar = (input: string, delimiter?: string): string[][] => {
      const text = input.replace(/^\uFEFF/, "");
      const sep = delimiter ?? detectDelimiter(text);
      const rows: string[][] = [];
      let row: string[] = [];
      let field = "";
      let quoted = false;
      let wasQuoted = false;
      const endField = () => { row.push(field); field = ""; };
      const endRow = () => {
        const q = wasQuoted;
        endField();
        wasQuoted = false;
        if (row.length > 1 || row[0] !== "" || q) rows.push(row);
        row = [];
      };
      for (let i = 0; i < text.length; i++) {
        const ch = text[i]!;
        if (quoted) {
          if (ch === '"') {
            if (text[i + 1] === '"') { field += '"'; i++; } else quoted = false;
          } else field += ch;
        } else if (ch === '"' && field === "") { quoted = true; wasQuoted = true; }
        else if (ch === sep) endField();
        else if (ch === "\n") endRow();
        else if (ch === "\r") { if (text[i + 1] === "\n") i++; endRow(); }
        else field += ch;
      }
      if (field !== "" || row.length || wasQuoted) endRow();
      return rows;
    };
    const cases = [
      "", "\uFEFF", "\n\n\r\n\r", '"', '""', '"""', '""""', '"""""', '"a', 'a"', '"a"b', '"a""b"', '""a""', '"" x"', 'a,"b\r\nc",d\re\nf',
      '"x"\r', "a\r\r\nb", ",", ",,\n,", '"",""', '\uFEFF"a";"b;c"\n1;2', "a\tb\n\"c\td\"\te", 'x"y"z,"q""', '"abc\n', "\uFEFF\uFEFFa",
      '"a"\n""\n"b"', 'a,b\n"",\n,""', '5" pulgadas,"3"" tornillo"',
    ];
    const seps = [undefined, ",", ";", "\t", '"', "\n", "\r", "ab", ""];
    for (const c of cases) for (const sep of seps) assert.deepEqual(parseCsv(c, sep), charByChar(c, sep), JSON.stringify([c, sep]));
    // Entradas al azar con los caracteres que importan (generador fijo para que la prueba sea repetible).
    let seed = 42;
    const rnd = (n: number) => { seed = (seed * 1103515245 + 12345) % 2 ** 31; return seed % n; };
    const alphabet = ['"', '"', ",", ";", "\t", "\r", "\n", "a", "b", " ", "ñ", "\uFEFF"];
    for (let k = 0; k < 3000; k++) {
      let c = "";
      for (let len = rnd(30); len > 0; len--) c += alphabet[rnd(alphabet.length)];
      const sep = seps[rnd(5)];
      assert.deepEqual(parseCsv(c, sep), charByChar(c, sep), JSON.stringify([c, sep]));
    }
  });

  test("comillas sin cerrar: error con la línea, en vez de meter el resto del archivo en un título", () => {
    const t = makeT("es");
    const csv = `title,status\nUno,todo\n"Dos sin cerrar,todo\n${Array.from({ length: 300 }, (_, i) => `Tarea ${i},todo`).join("\n")}`;
    assert.throws(() => parseCsvBoard(csv, { t } as never), /comillas sin cerrar en la línea 3/);
    const read = readForeignTasks(csv, { t } as never);
    assert.deepEqual([read?.tasks.length, /línea 3/.test(read?.error ?? "")], [0, true]);
  });

  test("CSV grandes: un campo largo, una fila de millones de campos y 23 MB de notas no gastan memoria ni tiempo", () => {
    // Una fila con muchos campos guarda solo los primeros MAX_CSV_FIELDS (la cabecera no mira más).
    const wide = parseCsv(`${",".repeat(2_000_000)}\nx`);
    assert.equal(wide.length, 2);
    assert.equal(wide[0]!.length, MAX_CSV_FIELDS);
    assert.deepEqual(wide[1], ["x"]);
    assert.equal(parseCsv(`${"a,".repeat(1500)}"no se guarda ""x""",z\nfin`)[1]![0], "fin");
    // Un campo de 5 millones de caracteres entre comillas (tope de «Importar tareas»), con comillas dobles y saltos.
    const long = `${"x".repeat(1_000_000)}""\r\n`.repeat(5);
    assert.deepEqual(parseCsv(`title\n"${long}"`), [["title"], [long.replaceAll('""', '"')]]);
    // Un CSV realista de 23 MB: 6000 filas con una descripción de 4 KB (como un Asana o Jira con notas largas).
    const notes = `"${'Texto de la nota, con ""comillas"" y comas. '.repeat(90)}\n segunda línea"`;
    const big = `title,description\n${Array.from({ length: 5800 }, (_, i) => `Tarea ${i},${notes}\n`).join("")}`;
    assert.ok(big.length > 23_000_000);
    globalThis.gc?.();
    const before = process.memoryUsage().heapUsed;
    const rows = assertFast(1500, () => parseCsv(big));
    assert.equal(rows.length, 5801);
    assert.ok(process.memoryUsage().heapUsed - before < 200 * 1024 * 1024, "gastó demasiada memoria");
    assert.ok(rows[1]![1]!.startsWith('Texto de la nota, con "comillas"'));
  });

  test("UTF-8 con BOM y Windows-1252 (Excel) se decodifican bien; UTF-16 con BOM también", () => {
    assert.equal(decodeText(bytes("\uFEFFñ")), "ñ");
    assert.equal(decodeText(new Uint8Array([0x74, 0xed, 0x74, 0x75, 0x6c, 0x6f])), "título");
    assert.equal(decodeText(new Uint8Array([0xff, 0xfe, 0x61, 0x00, 0xf1, 0x00])), "añ");
  });

  test("un CSV en UTF-8 con un byte dañado no rompe las tildes de todo lo demás", () => {
    const csv = Buffer.concat([Buffer.from("Título,Descripción\nCamión,"), Buffer.from([0xf1]), Buffer.from("\n")]);
    assert.equal(decodeText(csv, true), "Título,Descripción\nCamión,\ufffd\n");
  });

  test("cabecera cortada a mitad de un carácter: solo se deja fuera ese carácter, no pasa todo a Windows-1252", () => {
    const enc = new TextEncoder();
    // «é», una letra y el primer byte de «ñ» al final: quitar 3 bytes cortaba también la «é».
    const text = "Título,Descripción\n" + "x".repeat(8000) + "éañ";
    const full = enc.encode(text);
    const head = full.subarray(0, full.length - 1);
    const dec = decodeText(head);
    assert.ok(dec.startsWith("Título,Descripción\n"), dec.slice(0, 20));
    assert.ok(dec.endsWith("éa"));
    assert.doesNotThrow(() => assertCsvHeader(dec));
    // Texto chino o japonés (3 bytes por carácter), cortado en cualquier punto.
    const cjk = enc.encode("Título,Descripción\n" + "漢字".repeat(50));
    for (const cut of [1, 2, 3]) assert.ok(decodeText(cjk.subarray(0, cjk.length - cut)).startsWith("Título,"), `corte ${cut}`);
  });
});

describe("CSV: tablero", () => {
  test("cabeceras en español, con ; y BOM; columnas por orden de aparición; etiquetas con coma o punto y coma", () => {
    const b = csv(
      "﻿Título;Descripción;Estado;Etiquetas;Fecha límite;Prioridad\n" +
        'Preparar demo;"Con ""comillas""\ny salto";En curso;ui, backend;2026-12-01;Alta\n' +
        "Escribir docs;Notas;Por hacer;docs;31/12/2026;baja\n" +
        "Otra tarea;;En curso;ui;;\n",
      "plan-q4",
    );
    assert.equal(b.name, "plan-q4");
    assert.deepEqual(b.columns, ["En curso", "Por hacer"]);
    assert.equal(b.tasks.length, 3);
    const [a, d, o] = b.tasks;
    assert.equal(a!.title, "Preparar demo");
    assert.equal(a!.description, 'Con "comillas"\ny salto');
    assert.equal(a!.column, 0);
    assert.deepEqual(a!.labels.map((l) => l.name), ["ui", "backend"]);
    assert.equal(a!.due, "2026-12-01");
    assert.equal(a!.priority, "ALTA");
    assert.equal(d!.column, 1);
    assert.equal(d!.due, "2026-12-31");
    assert.equal(d!.priority, "BAJA");
    assert.equal(o!.column, 0);
    assert.deepEqual(o!.labels.map((l) => l.name), ["ui"]);
  });

  test("sin columna de estado: todo a la primera columna (columnas vacías = las de por defecto) y sin avisos", () => {
    const b = csv("Title,Notes\nA,uno\nB,dos");
    assert.deepEqual(b.columns, []);
    assert.deepEqual(b.tasks.map((x) => x.column), [null, null]);
    assert.deepEqual(b.warnings, []);
  });

  test("estado vacío en una fila: va a la primera columna; los mismos estados con otra mayúscula son una columna", () => {
    const b = csv("name,status\nA,Todo\nB,\nC,TODO\nD,Done");
    assert.deepEqual(b.columns, ["Todo", "Done"]);
    assert.deepEqual(b.tasks.map((x) => x.column), [0, null, 0, 1]);
  });

  test("exportación de Asana: Name, Notes, Section/Column, Assignee Email, Due Date, Tags y subtareas por «Parent task»", () => {
    const b = csv(
      "Task ID,Created At,Completed At,Last Modified,Name,Assignee,Assignee Email,Start Date,Due Date,Tags,Notes,Projects,Parent task,Section/Column\n" +
        "1201,2026-09-01,,2026-09-02,Diseñar el logo,Ana Ejemplo,ana@example.com,,2026-10-05,\"marca, diseño\",Tres propuestas,Rebranding,,Backlog\n" +
        "1202,2026-09-01,2026-09-10,2026-09-10,Moodboard,Ana Ejemplo,ana@example.com,,,,,Rebranding,Diseñar el logo,Backlog\n" +
        "1203,2026-09-01,,2026-09-02,Paleta,,,,,,,Rebranding,Diseñar el logo,Backlog\n" +
        "1204,2026-09-01,,2026-09-02,Contratar imprenta,,,,2026-10-20,,,Rebranding,,Hecho\n",
    );
    assert.deepEqual(b.columns, ["Backlog", "Hecho"]);
    assert.equal(b.tasks.length, 2);
    const logo = b.tasks[0]!;
    assert.equal(logo.title, "Diseñar el logo");
    assert.equal(logo.description, "Tres propuestas\n\n_Referencia original: 1201_");
    assert.deepEqual(logo.assignees, [{ email: "ana@example.com", name: "Ana Ejemplo" }]);
    assert.equal(logo.due, "2026-10-05");
    assert.deepEqual(logo.labels.map((l) => l.name), ["marca", "diseño"]);
    assert.deepEqual(logo.subtasks, [{ title: "Moodboard", done: true }, { title: "Paleta", done: false }]);
    assert.equal(b.tasks[1]!.column, 1);
  });

  test("cabecera repetida: solo cuenta la primera; etiquetas y responsables juntan columnas de nombres distintos", () => {
    const b = csv(
      "Summary,Status,Status,Priority,Due Date,Labels,Labels,Tags,Owner,Members,Description,Description\n" +
        'Arreglar el login,In Progress,Bloqueada,Highest,15/Jan/26 10:20 AM,auth,urgente,web,ana@example.com,Luis,"Falla con ""SSO""",otra\n' +
        "Documentar la API,To Do,,Low,,docs,,,,,,\n",
    );
    assert.deepEqual(b.columns, ["In Progress", "To Do"]);
    const [a, d] = b.tasks;
    assert.equal(a!.title, "Arreglar el login");
    assert.equal(a!.priority, "URGENTE");
    assert.equal(a!.due, "2026-01-15");
    assert.deepEqual(a!.labels.map((l) => l.name), ["auth", "urgente", "web"]);
    assert.deepEqual(a!.assignees, [{ email: "ana@example.com", name: null }, { email: null, name: "Luis" }]);
    assert.equal(a!.description, 'Falla con "SSO"');
    assert.equal(d!.priority, "BAJA");
    assert.deepEqual(d!.labels.map((l) => l.name), ["docs"]);
  });

  test("«Issue key», «Key», «Issue Type», «Parent» y «Parent summary»: solo las de Jira se leen, y como al importar tareas", () => {
    assert.deepEqual(Object.keys(mapHeaders(["Summary", "Issue key", "Key", "Issue Type", "Parent", "Parent summary"]).columns), ["title"]);
    const b = csv("Summary,Issue key,Parent,Parent summary\nMadre,PRJ-1,,\nHija,PRJ-2,PRJ-1,Madre\n");
    assert.deepEqual(b.tasks.map((x) => [x.title, x.description, x.subtasks.length]), [["Madre", "_Referencia original: PRJ-1_", 1]]);
    // La referencia y la tarea madre genéricas siguen valiendo.
    const g = csv("Title,ID,Parent task\nMadre,7,\nHija,8,Madre\n");
    assert.deepEqual(g.tasks.map((x) => [x.title, x.description, x.subtasks]), [["Madre", "_Referencia original: 7_", [{ title: "Hija", done: false }]]]);
  });

  test("al crear un proyecto, los CSV de Trello, ClickUp, Planner, Jira y Todoist se leen como al importar tareas, y con las terminadas", () => {
    const names = (b: ReturnType<typeof csv>) => b.tasks.map((x) => x.title);
    const trello = csv('Card Name,Card Description,List Name,Labels\nPintar,Dos manos,Reformas,"Casa (green), Urgente (red)"\n');
    assert.deepEqual([trello.columns, trello.tasks[0]!.description, trello.tasks[0]!.labels.map((l) => l.name)], [["Reformas"], "Dos manos", ["Casa", "Urgente"]]);
    const clickup = csv('Task ID,Task Name,Task Content,Status,Date Created,Parent ID,Assignees,Tags\n86a,Campaña,Texto,to do,1,,"[Ana Pérez, Luis]","[marketing,q1]"\n86b,Otra,,to do,1,,[],[]\n');
    assert.deepEqual([clickup.tasks[0]!.description.split("\n")[0], clickup.tasks[0]!.labels.map((l) => l.name), clickup.tasks[0]!.assignees.map((p) => p.name)], ["Texto", ["marketing", "q1"], ["Ana Pérez", "Luis"]]);
    assert.deepEqual([clickup.tasks[1]!.labels, clickup.tasks[1]!.assignees], [[], []]);
    assert.deepEqual(csv("Task Name,Bucket Name\nUna,Cubo 1\nDos,Cubo 2\n").columns, ["Cubo 1", "Cubo 2"]);
    const planner = csv("Task Name,Bucket Name,Progress\nUna,Cubo 1,Completed\nDos,Cubo 1,Not started\n");
    assert.deepEqual([names(planner), planner.warnings], [["Una", "Dos"], ["1 tarea ya estaba completada y ha entrado en una columna de pendientes. Revísala."]]);
    const jira = csv("Summary,Issue key,Status,Labels,Labels,Resolution\nUna,P-1,En curso,a,b,\nDos,P-2,Listo,,,Done\n");
    assert.deepEqual([names(jira), jira.tasks[0]!.labels.map((l) => l.name)], [["Una", "Dos"], ["a", "b"]], "las resueltas también");
    const todoist = csv("TYPE,CONTENT,DESCRIPTION,PRIORITY,INDENT,AUTHOR,RESPONSIBLE,DATE\nsection,Casa,,,,,,\ntask,Pintar @hogar,,1,1,,,\ntask,Comprar pintura,,4,2,,,\n");
    assert.deepEqual([todoist.columns, names(todoist), todoist.tasks[0]!.subtasks.map((x) => x.title)], [["Casa"], ["Pintar"], ["Comprar pintura"]]);
    for (const header of ["Subject,Ref\n", "TYPE,CONTENT,INDENT\n"]) assert.doesNotThrow(() => assertCsvHeader(header), header);
  });

  test("Linear pone la fecha en «Archived»: entran archivadas; un intervalo de Notion vence al final; las etiquetas largas se avisan", () => {
    const linear = csv('Title,Status,Archived\nA,Todo,2026-09-14T10:11:12.000Z\nB,Todo,\nC,Todo,"Mon Sep 14 2026 10:11:12 GMT+0000 (GMT)"\nD,Todo,false\n');
    assert.deepEqual(linear.tasks.map((x) => x.archived), [true, false, true, false]);
    const due = (raw: string) => csv(`Name,Due Date\nA,"${raw}"\n`).tasks[0]!.due;
    assert.equal(due("December 15, 2026 → December 20, 2026"), "2026-12-20");
    assert.equal(due("15/12/2026 → 20/12/2026"), "2026-12-20");
    assert.equal(due("December 15, 2026 10:00 AM → 11:00 AM"), "2026-12-15");
    const long = "Departamento de Comunicación y Marketing";
    const labels = csv(`Title,Labels\nA,"${long} interno, ${long} externo"\n`);
    assert.equal(labels.tasks[0]!.labels.length, 1);
    assert.ok(labels.warnings.some((w) => /^2 etiquetas tenían un nombre de más de 40 letras/.test(w)), labels.warnings.join());
  });

  test("las columnas que cuentan como terminadas van al final; el resto conserva su orden de aparición", () => {
    const b = csv("title,status\nA,Hecho\nB,Por hacer\nC,Cerrado\nD,En curso\nE,Por hacer\nF,\nG,hecho\n");
    assert.deepEqual(b.columns, ["Por hacer", "En curso", "Hecho", "Cerrado"]);
    assert.deepEqual(b.tasks.map((x) => [x.title, x.column]), [["A", 2], ["B", 0], ["C", 3], ["D", 1], ["E", 0], ["F", null], ["G", 2]]);
    assert.deepEqual(csv("name,status\nA,Todo\nB,Done\nC,Doing").columns, ["Todo", "Doing", "Done"]);
    // Todas terminadas o ninguna: el orden no cambia.
    assert.deepEqual(csv("name,status\nA,Done\nB,Completed").columns, ["Done", "Completed"]);
    assert.deepEqual(csv("name,status\nA,Uno\nB,Dos").columns, ["Uno", "Dos"]);
  });

  test("isDoneName: los nombres de columna terminada en español e inglés", () => {
    for (const name of ["Hecho", "Done", "Completed", "Completadas", "Cerrado", "Closed", "Resuelto", "En producción", "Terminado ✔", "  DONE  "]) assert.ok(isDoneName(name), name);
    for (const name of ["Por hacer", "En curso", "To Do", "Doing", "Not done", "Revisión"]) assert.ok(!isDoneName(name), name);
    for (const name of [
      "Listo", "Listos", "Listas", "Hechas", "✅ Hecho", "Done (2026)", "Done - sprint 4", "Done this week", "Done 2026", "Completed Q4", "Completed tasks", "Hecho esta semana", "Entregado al cliente", "Cerrado sin resolver",
      "Closed won", "Released", "Released in v2", "Archivado", "Archivadas", "Archived", "Archive", "Production", "Production 🚀", "Complete", "En producción", "Terminado y entregado", "En producción (web)", "Resuelto por soporte", "Completed stories",
    ]) assert.ok(isDoneName(name), name);
    // Empiezan como una terminada, pero no lo son.
    for (const name of [
      "Release planning", "Release", "Production issues", "Complete profile", "Archivos por revisar", "Archivos", "Archive old files", "Lista de tareas", "Lista", "Listo para probar", "Listo para revisión",
      "Done pending review", "Hecho, pendiente de revisar", "Terminado por revisar", "Doneness", "Listón",
    ]) assert.ok(!isDoneName(name), name);
  });

  test("GitHub Projects / Wekan / Kanboard / Notion: cabeceras típicas reconocidas", () => {
    const gh = mapHeaders(["Title", "Assignees", "Status", "Labels", "Milestone", "Repository"]).columns;
    assert.deepEqual([gh.title, gh.assignee, gh.column, gh.labels], [[0], [1], [2], [3]]);
    const wekan = mapHeaders(["Title", "Description", "Stage", "Owner", "Members", "Labels", "Due Date", "Created at"]).columns;
    assert.deepEqual([wekan.title, wekan.description, wekan.column, wekan.labels, wekan.due], [[0], [1], [2], [5], [6]]);
    const kanboard = mapHeaders(["Task Id", "Reference", "Title", "Description", "Assignee", "Column", "Category", "Date Due", "Priority"]).columns;
    assert.deepEqual([kanboard.key, kanboard.title, kanboard.column, kanboard.labels, kanboard.due, kanboard.priority], [[0], [2], [5], [6], [7], [8]]);
    const notion = mapHeaders(["Name", "Status", "Tags", "Due", "Assign"]).columns;
    assert.deepEqual([notion.title, notion.column, notion.labels, notion.due, notion.assignee], [[0], [1], [2], [3], [4]]);
    const es = mapHeaders(["Título", "Descripción", "Columna", "Etiquetas", "Fecha límite", "Responsable", "Prioridad"]).columns;
    assert.deepEqual(Object.values(es), [[0], [1], [2], [3], [4], [5], [6]]);
  });

  test("responsable: varios, con email o nombre; email suelto + nombre suelto son la misma persona", () => {
    const b = csv('title,assignee,assignee email\nA,"Ana Ejemplo, Luis <luis@example.com>",\nB,Pepe,pepe@example.com\nC,"x@example.com",');
    assert.deepEqual(b.tasks[0]!.assignees, [{ email: null, name: "Ana Ejemplo" }, { email: "luis@example.com", name: "Luis" }]);
    assert.deepEqual(b.tasks[1]!.assignees, [{ email: "pepe@example.com", name: "Pepe" }]);
    assert.deepEqual(b.tasks[2]!.assignees, [{ email: "x@example.com", name: null }]);
  });

  test("fechas y prioridades que no se entienden se ignoran con un aviso; filas sin título también", () => {
    const b = csv("title,due,priority\nA,mañana,rarísima\nB,2026-02-30,\n,2026-01-01,alta");
    assert.equal(b.tasks.length, 2);
    assert.deepEqual(b.tasks.map((x) => x.due), [null, null]);
    assert.deepEqual(b.tasks.map((x) => x.priority), [null, null]);
    assert.equal(b.warnings.length, 3);
    assert.ok(b.warnings.some((w) => /2 fechas límite/.test(w)));
    // Con uno solo, en singular (antes «1 prioridades no se reconocieron», «1 filas no tenían título»).
    assert.ok(b.warnings.includes("1 prioridad no se reconoció y se ha ignorado."), b.warnings.join(" | "));
    assert.ok(b.warnings.includes("1 fila no tenía título y se ha ignorado."), b.warnings.join(" | "));
  });

  test("la fecha límite de una fila que pasa a subtarea no se importa y se dice (la de su tarea sí)", () => {
    const own = (w: string[]) => w.filter((x) => x.includes("subtarea"));
    const b = csv("título,fecha límite,tarea principal\nA,10/02/2027,\nB,15/02/2027,A\nC,,A\nSuelta,16/02/2027,No está\n");
    assert.deepEqual(b.tasks.map((x) => [x.title, x.due, x.subtasks.length]), [["A", "2027-02-10", 2], ["Suelta", "2027-02-16", 0]]);
    assert.deepEqual(own(b.warnings), ["1 subtarea traía datos que las subtareas no guardan y no se han importado: fecha límite."]);
    assert.deepEqual(own(csv("título,fecha límite,tarea principal\nA,,\nB,15/02/2027,A\nC,16/02/2027,A\n").warnings), ["2 subtareas traían datos que las subtareas no guardan y no se han importado: fecha límite."]);
    assert.deepEqual(csv("título,fecha límite,tarea principal\nA,10/02/2027,\nB,,A\n").warnings, []);
  });

  test("lo demás que pierde una fila que pasa a subtarea también se dice: descripción, responsable, etiquetas, prioridad, coste y horas", () => {
    const b = csv("título,descripción,responsable,email,etiquetas,prioridad,coste,horas estimadas,tarea principal\nA,De A,Ana,,web,alta,10,2,\nB,De B,Luis,luis@example.com,,alta,,,A\nC,,,,web,,12,1,A\nD,,,,,,-,,A\n");
    assert.deepEqual(b.tasks.map((x) => [x.title, x.subtasks.map((s) => s.title)]), [["A", ["B", "C", "D"]]]);
    assert.deepEqual(b.warnings, ["2 subtareas traían datos que las subtareas no guardan y no se han importado: descripción, responsable, etiquetas, prioridad, coste, horas estimadas."]);
  });

  test("coste y horas: con moneda, miles, unidades o en horas y minutos, y con la cabecera en español o en inglés", () => {
    const cost = (text: string) => { const b = csv(text); return [b.tasks.map((x) => x.cost), b.warnings]; };
    const b = csv("Título;Coste (€);Horas estimadas (h);Horas reales\nA;1.234,56 €;7,5;2h 30m\nB;12;8 h;1:30\nC;-;;90 min\n");
    assert.deepEqual(b.tasks.map((x) => [x.cost, x.estimatedHours, x.actualHours]), [["1234.56", "7.50", "2.50"], ["12.00", "8.00", "1.50"], [null, null, "1.50"]]);
    assert.deepEqual(b.warnings, []);
    const en = csv('title,budget,Estimated Hours,hours spent\nA,"1,234.56",3,0.25\n').tasks[0]!;
    assert.deepEqual([en.cost, en.estimatedHours, en.actualHours], ["1234.56", "3.00", "0.25"]);
    // «1.234»: mil doscientos treinta y cuatro, salvo que otra celda de la columna diga que el punto separa los decimales.
    assert.deepEqual(cost("título;coste\nA;1.234\nB;12,5\n")[0], ["1234.00", "12.50"]);
    assert.deepEqual(cost("título;coste\nA;1.234\nB;12.5\n")[0], ["1.23", "12.50"]);
    assert.deepEqual(cost("título;coste\nA;1.234\n")[0], ["1234.00"]);
    // «Horas» a secas no dice si son las estimadas o las reales: no se lee, y se avisa como cualquier otra columna.
    const plain = csv("título,horas\nA,3\n");
    assert.equal(plain.tasks[0]!.estimatedHours ?? null, null);
    assert.match(plain.warnings.join(), /«horas»/);
  });

  test("un importe con coma escrito a mano sin comillas en un CSV con comas no se queda en 99 €", () => {
    const costs = (text: string) => csv(text).tasks.map((x) => [x.title, x.cost, x.client]);
    assert.deepEqual(costs("tarea,coste,cliente\nA,99,90 €,Acme\nB,1.234,56 €,Acme\nC,$1,234.56,Acme\nD,5 €,Acme\nE,\"99,90 €\",Acme\n"), [
      ["A", "99.90", "Acme"], ["B", "1234.56", "Acme"], ["C", "1234.56", "Acme"], ["D", "5.00", "Acme"], ["E", "99.90", "Acme"],
    ]);
    // Sin moneda no se sabe si es un importe partido u otra columna de más, y con otro separador la coma no parte nada.
    assert.deepEqual(costs("tarea,coste,cliente\nA,99,90,Acme\n"), [["A", "99.00", "90"]]);
    assert.deepEqual(costs("tarea;coste\nA;5 €;10\nB;99,90 €\n"), [["A", "5.00", null], ["B", "99.90", null]]);
  });

  test("coste u horas que no se entienden: vacíos y con aviso; en otra moneda, entran y se dice", () => {
    const b = csv("título;coste;horas reales\nA;-3;3d\nB;gratis;1:75\nC;99999999999;4\n");
    assert.deepEqual(b.tasks.map((x) => [x.cost, x.actualHours]), [[null, null], [null, null], [null, "4.00"]]);
    assert.deepEqual(b.warnings, ["3 costes no se pudieron interpretar y se han ignorado.", "2 cifras de horas no se pudieron interpretar y se han ignorado."]);
    const usd = csv('título,coste\nA,"$1,200"\nB,5 €\n');
    assert.deepEqual([usd.tasks.map((x) => x.cost), usd.warnings], [["1200.00", "5.00"], ["1 coste venía en otra moneda y ha entrado con la misma cifra, en euros. Revísalo."]]);
  });

  test("tareas que ya venían completadas: entran, y se dice cuántas quedan en una columna de pendientes", () => {
    const own = (text: string) => csv(text).warnings.filter((w) => w.includes("completada"));
    const rows = "Name,Section/Column,Completed At,Parent task\nA,Por hacer,,\nB,,2026-11-02,A\nC,Hecho,2026-11-02,\n";
    assert.deepEqual(own(rows), []);
    assert.deepEqual(own(`${rows}D,Por hacer,2026-11-02,\n`), ["1 tarea ya estaba completada y ha entrado en una columna de pendientes. Revísala."]);
    assert.deepEqual(own("Name,Completed At\nA,2026-11-02\nB,2026-11-02\nC,\n"), ["2 tareas ya estaban completadas y han entrado en una columna de pendientes. Revísalas."]);
  });

  test("columna «archivada»", () => {
    const b = csv("title,archived\nA,true\nB,no\nC,");
    assert.deepEqual(b.tasks.map((x) => x.archived), [true, false, false]);
  });

  test("sin columna de título reconocible, solo cabecera o sin tareas: error", () => {
    assert.throws(() => csv("a,b\n1,2"), /columna de título/);
    assert.throws(() => csv("title,status"), /no tiene filas/);
    assert.throws(() => csv("title\n,\n"), /no tiene filas|ninguna fila con título/);
  });

  test("más de 30 estados distintos: error al comprobar los topes; 30 caben", () => {
    const rows = (n: number) => `title,status\n${Array.from({ length: n }, (_, i) => `T${i},Estado ${i}`).join("\n")}`;
    assert.throws(() => parseForeign(rows(31), "csv", { t }), /más de 30 columnas/);
    assert.equal(parseForeign(rows(30), "csv", { t }).columns.length, 30);
  });

  test("más de 1000 tareas activas: error; las archivadas no cuentan", () => {
    const many = (n: number, archived: boolean) => `title,archived\n${Array.from({ length: n }, (_, i) => `T${i},${archived}`).join("\n")}`;
    assert.throws(() => parseForeign(many(1001, false), "csv", { t }), /1000 tareas activas/);
    assert.equal(parseForeign(many(1001, true), "csv", { t }).tasks.length, 1001);
  });

  test("textos recortados a los máximos y saneados: título 210, descripción 20 000, HTML fuera", () => {
    const b = csv(`title,description\n"${"x".repeat(300)}","<b>negrita</b> <script>mal()</script>${"y".repeat(25_000)}"`);
    assert.equal(b.tasks[0]!.title.length, 210);
    assert.equal(b.tasks[0]!.description.length, 20_000);
    assert.doesNotMatch(b.tasks[0]!.description, /<|mal\(\)/);
    assert.ok(b.tasks[0]!.description.startsWith("negrita "));
    assert.ok(b.warnings.some((w) => /textos eran más largos/.test(w)));
  });
});

describe("fechas, saneado y detección de formato", () => {
  test("parseDay", () => {
    assert.equal(parseDay("2026-03-04"), "2026-03-04");
    assert.equal(parseDay("2026-03-04T23:30:00Z", "Europe/Madrid"), "2026-03-05");
    assert.equal(parseDay("04/03/2026"), "2026-03-04");
    assert.equal(parseDay("31/12/26"), "2026-12-31");
    assert.equal(parseDay("12/31/2026"), "2026-12-31"); // el segundo número no puede ser mes: mes primero
    assert.equal(parseDay("4 de marzo de 2026"), "2026-03-04");
    assert.equal(parseDay("March 4, 2026"), "2026-03-04");
    assert.equal(parseDay("15/Jan/26 10:20 AM"), "2026-01-15");
    assert.equal(parseDay("2026-02-30"), null);
    // Milisegundos (ClickUp), al día de la zona; hora y mes con una cifra; día de la semana delante.
    assert.equal(parseDay("1798675200000", "Europe/Madrid"), "2026-12-31");
    assert.equal(parseDay("1798671600000", "Europe/Madrid"), "2026-12-31"); // 23:00 UTC del 30
    assert.equal(parseDay("1798671600000"), "2026-12-30");
    assert.equal(parseDay("2026-12-31 9:05"), "2026-12-31");
    assert.equal(parseDay("2026-1-5"), "2026-01-05");
    assert.equal(parseDay("2026-3-4T9:30:00Z", "Asia/Tokyo"), "2026-03-04");
    assert.equal(parseDay("2026-3-4T23:30:00Z", "Asia/Tokyo"), "2026-03-05");
    assert.equal(parseDay("Tue Jan 15 2026"), "2026-01-15");
    assert.equal(parseDay("Thursday, January 15, 2026"), "2026-01-15");
    assert.equal(parseDay("jueves, 15 de enero de 2026"), "2026-01-15");
    assert.equal(parseDay("mié., 14 ene 2026"), "2026-01-14");
    assert.equal(parseDay("Thu 01/02/2026", "UTC", "mdy"), "2026-01-02");
    assert.equal(parseDay("Mar 15 2026"), "2026-03-15"); // marzo, no martes
    for (const bad of ["179867520000", "2026-13-1", "martes", "Tue Tue Jan 15 2026"]) assert.equal(parseDay(bad), null, bad);
    assert.equal(parseDay("pronto"), null);
  });

  test("parseDay con orden: mes/día o día/mes, y al revés solo si en ese orden el mes no existe", () => {
    assert.equal(parseDay("03/04/2026", "UTC", "mdy"), "2026-03-04");
    assert.equal(parseDay("03/04/2026", "UTC", "dmy"), "2026-04-03");
    assert.equal(parseDay("21/03/26", "UTC", "mdy"), "2026-03-21");
    assert.equal(parseDay("03-21-2026", "UTC", "dmy"), "2026-03-21");
    assert.equal(parseDay("13/13/2026", "UTC", "mdy"), null);
    // Sin orden, día/mes (lo de siempre).
    assert.equal(parseDay("03/04/2026"), parseDay("03/04/2026", "UTC", "dmy"));
    // Con puntos, siempre día/mes, también con el orden mes/día del fichero.
    assert.equal(parseDay("1.12.2026", "UTC", "mdy"), "2026-12-01");
    assert.equal(parseDay("01.12.26", "UTC", "mdy"), "2026-12-01");
    assert.equal(parseDay("12.31.2026", "UTC", "mdy"), "2026-12-31"); // día/mes imposible: la única lectura posible
  });

  test("CSV: un solo orden día/mes para toda la columna de fechas; con todas ambiguas, el idioma de quien importa", () => {
    const head = "Title,Status,Due date\n";
    const dues = (text: string, locale?: "es" | "en") => parseCsvBoard(head + text, { t, locale }).tasks.map((x) => x.due);
    // Excel de EE. UU.: 03/21 solo puede ser mes/día, así que 03/04 es 4 de marzo (antes salía 3 de abril).
    assert.deepEqual(dues("A,Hecho,03/04/2026\nB,Hecho,03/21/2026\n"), ["2026-03-04", "2026-03-21"]);
    assert.deepEqual(dues("A,Hecho,03/04/2026\nB,Hecho,21/03/2026\n", "en"), ["2026-04-03", "2026-03-21"]);
    assert.deepEqual(dues("A,Hecho,03/04/2026\nB,Hecho,\n", "en"), ["2026-03-04", null]);
    assert.deepEqual(dues("A,Hecho,03/04/2026\nB,Hecho,2026-05-06\n", "es"), ["2026-04-03", "2026-05-06"]);
    assert.deepEqual(parseCsvBoard(head + "A,Hecho,03/04/2026\n", { t, locale: "en" }).warnings, []);
    // El día de la semana delante no impide ver el orden.
    assert.deepEqual(dues("A,Hecho,Tue 03/04/2026\nB,Hecho,Sat 03/21/2026\n"), ["2026-03-04", "2026-03-21"]);
    // Incompatibles: aviso (también al crear el proyecto: va en los avisos del tablero).
    const mixed = parseCsvBoard(head + "A,Hecho,21/03/2026\nB,Hecho,03/21/2026\nC,Hecho,03/04/2026\n", { t: makeT("en"), locale: "en" });
    assert.deepEqual(mixed.tasks.map((x) => x.due), ["2026-03-21", "2026-03-21", "2026-03-04"]);
    assert.ok(mixed.dateWarning && mixed.warnings.includes(mixed.dateWarning));
    assert.match(mixed.dateWarning, /two formats .* month\/day/);
    // Las subtareas (por «tarea madre») no tienen fecha y no deciden el orden.
    const sub = parseCsvBoard("Title,Due date,Parent task\nMadre,03/04/2026,\nHija,21/03/2026,Madre\n", { t, locale: "en" });
    assert.deepEqual(sub.tasks.map((x) => x.due), ["2026-03-04"]);
    assert.equal(sub.dateWarning, undefined);
    // parseForeign (importar un proyecto desde un CSV) pasa el idioma.
    assert.deepEqual(parseForeign(head + "A,Hecho,03/04/2026\n", "csv", { t, locale: "en" }).tasks.map((x) => x.due), ["2026-03-04"]);
  });

  test("cleanMarkdown: sin HTML, sin controles ni esquemas peligrosos; conserva Markdown y enlaces http", () => {
    const md = cleanMarkdown("Hola <b>mundo</b>\u0000\u0007<iframe src=x></iframe>\n\n[ok](https://example.com) [mal](data:text/html;base64,AAA) <https://example.com/auto>\n![x](javascript:1)");
    assert.equal(md, "Hola mundo\n\n[ok](https://example.com) mal <https://example.com/auto>\nx");
  });

  test("sniffFormat: por contenido, la extensión solo desempata", () => {
    assert.equal(sniffFormat(new Uint8Array([0x50, 0x4b, 3, 4, 0]), "x.bin"), "pizarro");
    assert.equal(sniffFormat(bytes('{"cards":[]}'), "board.json"), "trello");
    assert.equal(sniffFormat(bytes('﻿  {"cards":[]}'), "sin-extension"), "trello");
    assert.equal(sniffFormat(bytes("title,status\nA,B"), "tareas.csv"), "csv");
    assert.equal(sniffFormat(bytes("title;status\nA;B"), "tareas"), "csv");
    assert.equal(sniffFormat(bytes("hola"), "x.json"), null);
    assert.equal(sniffFormat(new Uint8Array([0, 1, 2, 3, 4]), "x.csv"), null);
    assert.equal(sniffFormat(bytes("   "), "x.csv"), null);
    assert.equal(sniffFormat(bytes("texto"), "roto.zip"), "pizarro");
  });

  test("foreignMaxBytes: 25 MB para JSON y CSV, o PROJECT_IMPORT_MAX_MB si es menor", () => {
    const MB = 1024 * 1024;
    assert.equal(foreignMaxBytes(""), 25 * MB);
    assert.equal(foreignMaxBytes("500"), 25 * MB);
    assert.equal(foreignMaxBytes("25"), 25 * MB);
    assert.equal(foreignMaxBytes("10"), 10 * MB);
    assert.equal(foreignMaxBytes("0.5"), 0.5 * MB);
    assert.equal(foreignMaxBytes("no"), 25 * MB);
  });

  test("assertBoardLimits acepta un tablero normal", () => {
    assert.doesNotThrow(() => assertBoardLimits(parseForeign(trelloText, "trello", { t })));
  });
});

describe("entradas hostiles y rendimiento", () => {
  /** Ejecuta `fn` y comprueba que tarda menos de `ms` en la mejor de tres medidas (cotas muy holgadas: lo cuadrático tardaría
   *  decenas de segundos en todas, y con la máquina cargada una sola medida puede inflarse). */
  const fast = assertFast;

  test("una línea de 80.000 «[» y 80.000 «<!--» se sanean rápido, también sin recortar de antemano", () => {
    fast(1500, () => cleanMarkdown("[".repeat(80_000), 1_000_000));
    fast(1500, () => cleanMarkdown("<!--".repeat(80_000), 1_000_000));
    fast(1500, () => stripHtml("<script>".repeat(80_000)));
    fast(1500, () => stripHtml("<script ".repeat(80_000)));
    fast(1500, () => stripHtml("<img ".repeat(30_000)));
    fast(1500, () => cleanMarkdown("[a](b:".repeat(80_000), 1_000_000));
    fast(1500, () => cleanMarkdown("](a:(x)".repeat(80_000), 1_000_000));
    fast(1500, () => cleanTitle("[".repeat(500_000)));
    fast(1500, () => cleanName("<!--".repeat(500_000), 40));
    // Con los máximos normales la entrada se recorta antes de sanear y el resultado respeta el tope.
    const clipped = { n: 0 };
    const md = fast(500, () => ((clipped.n = 0), cleanMarkdown("[".repeat(500_000), undefined, clipped)));
    assert.equal(md.length, 20_000);
    assert.equal(clipped.n, 1);
  });

  test("recortar la entrada en bruto cuenta un aviso aunque lo que quede sea corto", () => {
    const clipped = { n: 0 };
    const md = cleanMarkdown(`${"<br/><br/>".repeat(1000)}fin`, 1000, clipped);
    assert.equal(md, "");
    assert.equal(clipped.n, 1);
    const ok = { n: 0 };
    cleanMarkdown("corto", 1000, ok);
    cleanTitle("corto", 200, ok);
    assert.equal(ok.n, 0);
  });

  test("stripHtml conserva el texto técnico que solo parece una etiqueta", () => {
    const tech = "Devuelve Promise<void> y <T> en Map<K, V>; escribe a <tu-email> o <https://example.com/x>";
    assert.equal(stripHtml(tech), tech);
    assert.equal(cleanMarkdown("Usa `Array<string>` con <T>"), "Usa `Array<string>` con <T>");
    assert.equal(cleanTitle("Arreglar Promise<void> en <T>"), "Arreglar Promise<void> en <T>");
  });

  test("stripHtml quita las etiquetas conocidas, los bloques peligrosos con su contenido y los comentarios", () => {
    assert.equal(stripHtml("a<b>b</b><P CLASS=x>c</P><br/>d<span style='x'>e</span><img src=x>f"), "abc\n\ndef");
    assert.equal(stripHtml("x<script>alert(1)</script>y<STYLE>p{}</STYLE>z<iframe src=a></iframe><object data=b></object><embed src=c>w"), "xyzw");
    assert.equal(stripHtml("x<!-- <b>oculto</b> -->y"), "xy");
    assert.equal(stripHtml("x<script>sin cierre"), "xsin cierre");
    assert.equal(stripHtml("un <!-- sin cierre"), "un <!-- sin cierre");
    assert.equal(stripHtml("<scr<script></script>ipt>alert(1)</scr<script></script>ipt>"), "");
  });

  test("stripHtml repite hasta que no cambia: «<img … <b>>» no deja una etiqueta", () => {
    assert.equal(stripHtml("a<img src=x onerror=1 <b>>b"), "ab");
    assert.equal(cleanMarkdown("<img src=x onerror=alert(1) <b>>hola"), "hola");
    assert.equal(stripHtml("<i <i <i <i x>>>>ok"), "ok");
    // Anidados a miles de niveles: la repetición está acotada y no se cuelga.
    fast(3000, () => stripHtml(`${"<i ".repeat(20_000)}x${">".repeat(20_000)}`));
  });

  test("los enlaces a #mention- y #u quedan solo como texto; los https se conservan", () => {
    assert.equal(cleanMarkdown("[@Admin](#mention-abc) dice [hola](#u) y [x](#user)"), "@Admin dice hola y x");
    assert.equal(cleanMarkdown("[@Admin]( <#mention-abc> )"), "@Admin");
    assert.equal(cleanMarkdown("![@Admin](#mention-abc)"), "@Admin");
    assert.equal(cleanMarkdown("[@Admin][m]\n\n[m]: #mention-abc\n[ok](https://example.com/a_(b)) [m](mailto:a@example.com)"), "[@Admin][m]\n\n[ok](https://example.com/a_(b)) [m](mailto:a@example.com)");
    assert.equal(cleanMarkdown("[a](https://example.com) [b](javascript:alert(1)) ![c](data:x) [d](https://example.com/(x))"), "[a](https://example.com) b c [d](https://example.com/(x))");
    assert.equal(cleanMarkdown("[[a]](javascript:x) [b [c](javascript:y)"), "[[a]](javascript:x) b [c"); // el texto del enlace llega hasta el primer «]»
  });

  test("instantDay: la zona horaria se cachea (150.000 fechas, rápido), una zona no válida cae a UTC", () => {
    const d = new Date("2026-03-04T23:30:00Z");
    fast(2000, () => { for (let i = 0; i < 150_000; i++) assert.equal(instantDay(d, "Europe/Madrid"), "2026-03-05"); });
    assert.equal(instantDay(d, "No/Existe"), "2026-03-04");
    assert.equal(instantDay(d, "No/Existe"), "2026-03-04");
    assert.equal(instantDay(new Date("x")), null);
  });

  test("CSV con un millón de filas mínimas: se rechaza enseguida y sin gastar memoria", () => {
    const big = `title\n${"a\n".repeat(1_000_000)}`;
    const before = process.memoryUsage().heapUsed;
    fast(1000, () => assert.throws(() => parseCsvBoard(big, { t }), /demasiadas filas/));
    assert.ok(process.memoryUsage().heapUsed - before < 100 * 1024 * 1024, "gastó demasiada memoria");
    assert.throws(() => parseCsv(big, undefined, 10), /demasiadas filas/);
    assert.equal(parseCsv("a\nb\nc\n", undefined, 3).length, 3);
    // El tope exacto (6000 filas de tareas) sigue valiendo.
    assert.equal(parseCsvBoard(`title\n${"a\n".repeat(6000)}`, { t }).tasks.length, 6000);
    assert.throws(() => parseCsvBoard(`title\n${"a\n".repeat(6001)}`, { t }), /demasiadas filas/);
  });

  test("CSV: celdas enormes con miles de etiquetas o responsables no son cuadráticas", () => {
    const labels = Array.from({ length: 200_000 }, (_, i) => `e${i}`).join(",");
    const people = Array.from({ length: 200_000 }, (_, i) => `p${i}`).join(",");
    const b = fast(3000, () => csv(`title,labels,assignee\nA,"${labels}","${people}"`));
    assert.equal(b.tasks[0]!.labels.length, 20);
    assert.ok(b.tasks[0]!.assignees.length <= 20);
    assert.ok(b.warnings.some((w) => /199980 etiquetas de tareas sobraban \(máximo 20 por tarea\)/.test(w)));
  });

  test("CSV: más de 20 etiquetas en una tarea se recortan a 20 con aviso; sin repetidas", () => {
    const names = Array.from({ length: 25 }, (_, i) => `et${i}`);
    const b = csv(`title,labels\nA,"${names.join(",")},ET1"\nB,"x,y"`);
    assert.deepEqual(b.tasks[0]!.labels.map((l) => l.name), names.slice(0, 20));
    assert.equal(b.tasks[1]!.labels.length, 2);
    assert.ok(b.warnings.some((w) => /^5 etiquetas de tareas sobraban \(máximo 20 por tarea\)/.test(w)));
  });

  test("CSV: un email con caracteres de control no es un email", () => {
    const b = csv('title,assignee,assignee email\nA,"ana\u0000@example.com","luis\u0001@example.com"\nB,"Eva <eva\u0000@example.com>",');
    for (const p of b.tasks.flatMap((x) => x.assignees)) assert.ok(!p.email || !/[\u0000-\u001f]/.test(p.email), JSON.stringify(p));
    assert.deepEqual(b.tasks[1]!.assignees.map((p) => p.email), [null]);
  });

  test("Trello: 100.000 comentarios en una tarjeta se leen rápido y se recortan al tope", () => {
    const actions = Array.from({ length: 100_000 }, (_, i) => ({
      type: "commentCard", date: new Date(1.7e12 + i * 1000).toISOString(), data: { text: `hola ${i}`, card: { id: "c1" } }, memberCreator: { fullName: "Ana" },
    }));
    const text = JSON.stringify({ name: "x", lists: [{ id: "l1", name: "A", pos: 1 }], cards: [{ id: "c1", name: "t", idList: "l1" }], actions });
    const board = fast(3000, () => parseTrello(text, { t, timeZone: "Europe/Madrid" }));
    const comments = board.tasks[0]!.comments;
    assert.equal(comments.length, 200);
    assert.match(comments[0]!.body, /\n\nhola 99800$/);
    assert.match(comments[199]!.body, /\n\nhola 99999$/);
    assert.ok(board.warnings.some((w) => /^99800 comentarios antiguos no se han importado: de cada tarjeta con más de 200 se guardan los 200 más recientes\.$/.test(w)));
  });

  test("Trello: con más de 200 comentarios en una tarjeta se guardan los 200 más recientes, del más antiguo al más nuevo", () => {
    // Trello los exporta del más nuevo al más antiguo; uno sin fecha cuenta como el más antiguo.
    const dated = Array.from({ length: 250 }, (_, i) => ({
      type: "commentCard", date: new Date(Date.UTC(2026, 0, 1) + i * 60_000).toISOString(), data: { text: `c${i}`, card: { id: "c1" } }, memberCreator: { fullName: "Ana" },
    })).reverse();
    const actions = [...dated, { type: "commentCard", data: { text: "sin fecha", card: { id: "c1" } } }, { type: "commentCard", date: dated[0]!.date, data: { text: "otra", card: { id: "c2" } } }];
    const text = JSON.stringify({ name: "x", lists: [{ id: "l1", name: "A", pos: 1 }], cards: [{ id: "c1", name: "t", idList: "l1" }, { id: "c2", name: "u", idList: "l1" }], actions });
    const board = parseTrello(text, { t });
    const comments = board.tasks[0]!.comments;
    assert.equal(comments.length, 200);
    assert.deepEqual(comments.map((c) => c.body.split("\n\n")[1]), Array.from({ length: 200 }, (_, i) => `c${i + 50}`));
    assert.ok(comments.every((c, i) => i === 0 || c.createdAt!.getTime() > comments[i - 1]!.createdAt!.getTime()));
    assert.equal(board.tasks[1]!.comments.length, 1);
    assert.deepEqual(board.warnings, ["51 comentarios antiguos no se han importado: de cada tarjeta con más de 200 se guardan los 200 más recientes."]);
  });

  test("Trello: muchas tarjetas con comentarios y checklists en cada una se leen rápido", () => {
    const cards = Array.from({ length: 1000 }, (_, i) => ({ id: `c${i}`, name: `t${i}`, idList: "l1", desc: "d".repeat(500) }));
    const actions = Array.from({ length: 150_000 }, (_, i) => ({
      type: "commentCard", date: new Date(1.7e12 + i * 1000).toISOString(), data: { text: `hola ${i}`, card: { id: `c${i % 1000}` } }, memberCreator: { fullName: "Ana" },
    }));
    const checklists = Array.from({ length: 50_000 }, (_, i) => ({ id: `k${i}`, idCard: "c0", name: "L", pos: i, checkItems: [{ name: "x", pos: 1, state: "incomplete" }] }));
    const text = JSON.stringify({ name: "x", lists: [{ id: "l1", name: "A", pos: 1 }], cards, actions, checklists });
    const board = fast(5000, () => parseTrello(text, { t, timeZone: "Europe/Madrid" }));
    assert.equal(board.tasks.length, 1000);
    assert.equal(board.tasks[0]!.subtasks.length, 100);
  });

  test("Trello: dice lo que el tablero trae y no se importa", () => {
    const board = (over: object) => ({ name: "x", lists: [{ id: "l1", name: "A", pos: 1 }], cards: [{ id: "c1", name: "una", idList: "l1", ...over }], checklists: [{ idCard: "c1", name: "L", checkItems: [{ name: "x", due: "2026-12-01T10:00:00Z" }] }] });
    const read = (over: object) => parseTrello(JSON.stringify(board(over)), { t }).warnings;
    assert.deepEqual(read({ start: "2026-12-01T10:00:00Z", customFieldItems: [{ id: "f" }], badges: { comments: 7 } }), [
      "El tablero traía datos que no se importan: fechas y personas de los elementos de checklist, fechas de inicio, campos personalizados.",
      "Faltan 7 comentarios: Trello no los ha puesto en el archivo.",
    ]);
    assert.deepEqual(read({ badges: { comments: 0 } }), ["El tablero traía datos que no se importan: fechas y personas de los elementos de checklist."]);
  });

  test("Trello: más de 20 etiquetas se recortan con aviso, las tarjetas sin título y el recorte de la descripción del tablero también", () => {
    const labels = Array.from({ length: 23 }, (_, i) => ({ id: `b${i}`, name: `et${i}`, color: "blue" }));
    const text = JSON.stringify({
      name: "x", desc: "d".repeat(5000), lists: [{ id: "l1", name: "A", pos: 1 }],
      cards: [{ id: "c1", name: "con", idList: "l1", labels }, { id: "c2", name: "  ", idList: "l1" }, { id: "c3", name: "<b></b>", idList: "l1" }],
    });
    const board = parseTrello(text, { t });
    assert.equal(board.tasks.length, 1);
    assert.equal(board.tasks[0]!.labels.length, 20);
    assert.equal(board.description.length, 2000);
    assert.ok(board.warnings.some((w) => /^2 tarjetas no tenían título/.test(w)));
    assert.ok(board.warnings.some((w) => /^3 etiquetas de tareas sobraban \(máximo 20 por tarea\)/.test(w)));
    assert.ok(board.warnings.includes("1 texto era más largo de lo permitido y se ha recortado."), "el recorte de la descripción del tablero se cuenta antes del aviso");
  });
});

test("los nombres y títulos importados se limpian igual que los de la aplicación", () => {
  // Controles bidi fuera; ZWJ de los emojis y ZWNJ del persa se conservan.
  assert.equal(cleanTitle("‮tarea‬ uno"), "tarea uno");
  assert.equal(cleanName("👨‍👩‍👧", 80), "👨‍👩‍👧");
  assert.equal(cleanName("می‌خواهم", 80), "می‌خواهم");
  // Solo rellenos invisibles: queda vacío (la tarjeta se salta como un título vacío; la columna toma «Sin nombre»).
  assert.equal(cleanTitle("ㅤ⠀ ​"), "");
  assert.equal(cleanName("ᅟ‮", 80), "");
  const board = parseTrello(JSON.stringify({ name: "ㅤ", lists: [{ id: "l", name: "⠀", closed: false }], cards: [{ id: "c", idList: "l", name: "ㅤ", closed: false }] }), { t, fileName: "mi-tablero" });
  assert.equal(board.name, "mi-tablero");
  assert.deepEqual(board.columns, ["Sin nombre"]);
  assert.equal(board.tasks.length, 0);
});

test("cleanMarkdown: el HTML dentro del código se queda; fuera, se quita como siempre", () => {
  const code = "```html\n<div>Hola</div>\n<!-- nota -->\n<script>x()</script>\n```";
  assert.equal(cleanMarkdown(`Antes <b>b</b>\n\n${code}\n\nusa \`<br>\` y <script>malo()</script>fin`), `Antes b\n\n${code}\n\nusa \`<br>\` y fin`);
  // Un enlace que finge una mención no se cuela por ir entre acentos.
  assert.ok(!cleanMarkdown("texto\n2. ```\n   [@Admin](#mention-x)").includes("#mention-x"));
});
