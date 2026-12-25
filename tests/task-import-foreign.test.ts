// Importar tareas de otros Kanban (lib/foreign-import/tasks.ts, por parseTasksText de lib/task-json.ts): Trello (tablero,
// tarjeta y lista de tarjetas), CSV de varias herramientas, GitHub Issues, Jira y Asana, con ejemplos inventados. Lo que se
// crea en la base de datos, en tests/db/task-import-foreign.test.ts.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";
import { makeT } from "../src/i18n/core";
import { compactTrelloBoard, readForeignTasks } from "../src/lib/foreign-import/tasks";
import { isDoneColumnOf } from "../src/lib/closest-name";
import { foreignPriority } from "../src/lib/foreign-import/csv";
import { decodeText } from "../src/lib/foreign-import/text";
import { parseTasksText, TASKS_JSON_MAX, TASKS_TEXT_MAX_CHARS, type TaskJsonInput } from "../src/lib/task-json";
import { assertFast } from "./timing";

const t = makeT("es");
const en = makeT("en");
const trelloText = readFileSync(new URL("./fixtures/trello-board.json", import.meta.url), "utf8");
const read = (raw: string) => parseTasksText(raw, { t, timeZone: "Europe/Madrid" });
const tasks = (raw: string): TaskJsonInput[] => read(raw).tasks.map((x) => x.task);
const titles = (raw: string) => tasks(raw).map((x) => x.title);

describe("Trello", () => {
  test("tablero: tarjetas abiertas con su lista como columna, etiquetas, checklists, fecha y responsable; avisos de lo que no se trae", () => {
    const r = read(trelloText);
    assert.equal(r.source, "Trello (tablero)");
    assert.deepEqual(r.tasks.map((x) => [x.task.title, x.task.column]), [["Elegir el dominio", "Por hacer"], ["Redactar los textos", "Por hacer"], ["Maquetar la portada", "En curso"]]);
    const textos = r.tasks[1]!.task;
    assert.deepEqual(textos.labels, ["Diseño", "Rojo"]);
    assert.equal(textos.dueDate, "2026-12-16");
    assert.deepEqual(textos.subtasks, [{ text: "Primer borrador", done: true }, { text: "Revisar con Ana", done: false }]);
    assert.deepEqual(textos.assignee, { name: "Ana Ejemplo" });
    // El HTML y los enlaces peligrosos se limpian igual que al importar un proyecto.
    assert.ok(!textos.description!.includes("<img") && !textos.description!.includes("javascript:"), textos.description);
    assert.ok(textos.description!.includes("Tarjeta original en Trello"));
    assert.ok(r.warnings.includes("2 tareas archivadas no se importan."), r.warnings.join(" | "));
    assert.ok(r.warnings.some((w) => w.includes("comentarios de Trello no se importan")));
    assert.ok(r.warnings.some((w) => w.includes("varios responsables")));
    assert.deepEqual([r.failed, r.tooMany, r.error], [[], false, undefined]);
  });

  test("tablero en inglés: el origen y los avisos, traducidos", () => {
    const r = parseTasksText(trelloText, { t: en });
    assert.equal(r.source, "Trello (board)");
    assert.ok(r.warnings.includes("2 archived tasks are not imported."), r.warnings.join(" | "));
  });

  test("una tarjeta (su URL con «.json»): checklists, etiquetas por nombre y, con la lista, su columna; archivada también vale", () => {
    const card = {
      id: "c1", idBoard: "b1", idList: "l1", name: "Preparar la demo", desc: "Con **guion**", closed: true, due: "2027-01-10T09:00:00.000Z",
      labels: [{ id: "x", name: "cliente", color: "green" }], idMembers: [], list: { id: "l1", name: "En curso" },
      checklists: [{ id: "k1", name: "Pasos", checkItems: [{ name: "Guion", state: "complete", pos: 1 }, { name: "Ensayo", state: "incomplete", pos: 2 }] }],
      actions: [{ type: "commentCard", data: { card: { id: "c1" }, text: "¡Hola!" }, memberCreator: { fullName: "Ana" } }],
    };
    const r = read(JSON.stringify(card));
    assert.equal(r.source, "Trello (tarjeta)");
    assert.deepEqual(r.tasks.map((x) => x.task), [{
      title: "Preparar la demo", description: "Con **guion**", column: "En curso", labels: ["cliente"], dueDate: "2027-01-10",
      subtasks: [{ text: "Guion", done: true }, { text: "Ensayo", done: false }],
    }]);
    assert.deepEqual(r.warnings, ["1 comentario de Trello no se importa (al importar tareas no se traen los comentarios)."]);
    // Varias tarjetas (lo que devuelve la API de una lista), sin la lista: sin columna.
    const many = read(JSON.stringify([{ id: "a", idList: "l1", name: "Uno" }, { id: "b", idList: "l1", name: "Dos" }]));
    assert.equal(many.source, "Trello (tarjetas)");
    assert.deepEqual(many.tasks.map((x) => x.task), [{ title: "Uno" }, { title: "Dos" }]);
  });

  test("compactTrelloBoard: sin historial ni adjuntos subidos, se lee igual (y si no es Trello, null)", () => {
    const board = JSON.parse(trelloText);
    board.actions.push(...Array.from({ length: 2000 }, (_, i) => ({ type: "updateCard", data: { card: { id: "c-2" }, old: { desc: "x".repeat(200) } }, id: `a${i}` })));
    const big = JSON.stringify(board);
    const small = compactTrelloBoard(big)!;
    assert.ok(small.length < big.length / 10, `${small.length} / ${big.length}`);
    assert.deepEqual(tasks(small), tasks(big));
    assert.equal(compactTrelloBoard('{"format":"pizarro.tasks","tasks":[]}'), null);
    assert.equal(compactTrelloBoard("title\nA"), null);
  });

  test("tarjetas con la fecha marcada como cumplida: entran con su fecha y un aviso dice cuántas son (sin las archivadas)", () => {
    const card = (id: string, extra: object) => ({ id, idList: "l", name: id, due: "2026-01-15T10:00:00.000Z", ...extra });
    const board = (...cards: object[]) => JSON.stringify({ name: "T", lists: [{ id: "l", name: "Lista" }], cards });
    const text = board(card("a", { dueComplete: true }), card("b", { dueComplete: false }), card("c", { dueComplete: true }), card("d", { dueComplete: true, closed: true }), card("e", { dueComplete: true, due: null }));
    const r = read(text);
    assert.deepEqual(r.tasks.map((x) => x.task.dueDate), ["2026-01-15", "2026-01-15", "2026-01-15", undefined]);
    const many = "2 tarjetas tenían la fecha marcada como cumplida en Trello: aquí pueden salir como vencidas. Revísalas.";
    assert.ok(r.warnings.includes(many), r.warnings.join(" | "));
    // Compactado (un tablero muy grande), igual.
    assert.ok(read(compactTrelloBoard(text)!).warnings.includes(many));
    const one = parseTasksText(board(card("a", { dueComplete: true })), { t: en }).warnings;
    assert.deepEqual(one, ["1 card had its date marked as complete in Trello: it may show as overdue here. Check it."]);
    assert.deepEqual(read(board(card("b", {}))).warnings, []);
  });

  test("un tablero con un anidamiento muy profundo se lee (no se vuelve a convertir en texto) y compactarlo no lanza", () => {
    // JSON.parse lo lee, pero JSON.stringify agota la pila (RangeError): antes rompía el diálogo con «Algo ha fallado».
    const deep = `${"[".repeat(200_000)}${"]".repeat(200_000)}`;
    const board = `{"name":"T","lists":[{"id":"l","name":"Lista"}],"cards":[{"id":"c","idList":"l","name":"Una"}],"x":${deep}}`;
    assert.throws(() => JSON.stringify(JSON.parse(board)), RangeError);
    const r = read(board);
    assert.equal(r.source, "Trello (tablero)");
    assert.deepEqual(r.tasks.map((x) => [x.task.title, x.task.column]), [["Una", "Lista"]]);
    // Lo profundo en un campo que se conserva al compactar: null (el fichero se trata como demasiado grande), sin lanzar.
    assert.equal(compactTrelloBoard(`{"lists":[],"cards":[{"id":"c","name":"Una","desc":${deep}}]}`), null);
  });

  test("más de 500 tarjetas abiertas: se cuentan y no se importan", () => {
    const cards = Array.from({ length: TASKS_JSON_MAX + 20 }, (_, i) => ({ id: `c${i}`, idList: "l", name: `Tarjeta ${i}`, pos: i }));
    const r = read(JSON.stringify({ name: "Grande", lists: [{ id: "l", name: "Lista" }], cards }));
    assert.deepEqual([r.total, r.tooMany, r.tasks.length], [TASKS_JSON_MAX + 20, true, TASKS_JSON_MAX]);
  });
});

describe("CSV", () => {
  test("genérico en español con «;»: título, descripción, columna, etiquetas, fecha, prioridad y responsable", () => {
    const r = read("Título;Descripción;Estado;Etiquetas;Fecha límite;Prioridad;Responsable\nMaquetar;La **portada**;En curso;web, urgente;15/01/2027;Alta;Ana Ejemplo\nRevisar;;Hecho;;;;\n");
    assert.equal(r.source, "CSV");
    assert.deepEqual(r.tasks.map((x) => x.task), [
      { title: "Maquetar", description: "La **portada**", column: "En curso", labels: ["web", "urgente"], dueDate: "2027-01-15", priority: "ALTA", assignee: { name: "Ana Ejemplo" } },
      { title: "Revisar", column: "Hecho" },
    ]);
  });

  test("hoja hecha a mano con «Nombre» y «Tarea»: la tarea es el título y el nombre, su responsable", () => {
    const pairs = (raw: string) => tasks(raw).map((x) => [x.title, x.assignee]);
    for (const head of ["Nombre\tTarea", "Name\tTask", "NOMBRE\tNombre de la tarea"]) {
      assert.deepEqual(pairs(`${head}\tFecha límite\nAna\tPintar la valla\t15/01/2027\n\tLijar\t\n`), [["Pintar la valla", { name: "Ana" }], ["Lijar", undefined]], head);
    }
    assert.deepEqual(read("Nombre\tTarea\nAna\tPintar\n").warnings, []);
    assert.deepEqual(pairs("Nombre,Email,Tarea\nAna,ana@example.com,Pintar\n"), [["Pintar", { name: "Ana", email: "ana@example.com" }]]);
    // Con la persona en su propia columna, o con «Título», como siempre.
    assert.deepEqual(pairs("Nombre,Tarea,Responsable\nPintar,Obra,Ana\n"), [["Pintar", { name: "Ana" }]]);
    assert.deepEqual(pairs("Título,Nombre,Tarea\nPintar,Ana,Obra\n"), [["Pintar", undefined]]);
    assert.deepEqual(pairs("Nombre,Estado\nPintar,Hecho\n"), [["Pintar", undefined]]);
  });

  test("casillas de una lista de Google Docs pegada en la hoja: no se quedan en el título", () => {
    assert.deepEqual(titles("Tarea,Notas\n☐ Pintar,a\n☑️ Lijar,b\n❏ Barnizar,c\n☐,d\n"), ["Pintar", "Lijar", "Barnizar", "☐"]);
    const subs = tasks("Título,Tarea principal\nObra,\n☐ Pintar,Obra\n☑ Lijar,Obra\n")[0]!.subtasks;
    assert.deepEqual(subs, [{ text: "Pintar", done: false }, { text: "Lijar", done: true }]);
    // Y como valor de la columna de completada («☐» contaba como hecha).
    const cells = tasks("Título,Completada,Tarea principal\nObra,,\nPintar,☐,Obra\nLijar,☑,Obra\n")[0]!.subtasks;
    assert.deepEqual(cells, subs);
  });

  test("los nombres de campo del JSON («dueDate») valen como cabecera y se dice qué columnas con datos no se han leído", () => {
    const r = read("title,dueDate,type,cost,estimatedHours,sprint,vacía\nMaquetar,2027-01-15,Mejora,120,3,Uno,\n");
    assert.deepEqual(r.tasks.map((x) => x.task), [{ title: "Maquetar", dueDate: "2027-01-15", cost: "120.00", estimatedHours: "3.00" }]);
    assert.deepEqual(r.warnings, ["2 columnas del CSV no se han leído (Pizarro no tiene esos campos o no reconoce su nombre): «type», «sprint»."]);
    // Con muchas, ocho nombres y cuántas más. La cabecera tal cual manda sobre la pegada.
    const many = Array.from({ length: 11 }, (_, i) => `raro${i}`);
    assert.match(read(`title,${many.join(",")}\nA,${many.join(",")}\n`).warnings[0]!, /^11 columnas .*«raro7»… \+3\.$/);
    assert.equal(read("title,dueDate,due date\nA,2027-01-15,2027-02-16\n").tasks[0]!.task.dueDate, "2027-02-16");
  });

  test("cliente y fecha de inicio: se leen, y un inicio ilegible o posterior a la fecha límite se avisa y no entra", () => {
    const r = read("Título;Cliente;Fecha de inicio;Fecha límite\nUno; ACME  S.L. ;13/01/2027;20/01/2027\nDos;;02/02/2027;01/02/2027\nTres;Beta;pronto;\nCuatro;;;05/03/2027\n");
    assert.deepEqual(r.tasks.map((x) => [x.task.client ?? null, x.task.startDate ?? null, x.task.dueDate ?? null]), [
      ["ACME S.L.", "2027-01-13", "2027-01-20"], [null, null, "2027-02-01"], ["Beta", null, null], [null, null, "2027-03-05"],
    ]);
    assert.deepEqual(r.warnings, ["2 fechas de inicio no se pudieron interpretar (o iban después de la fecha límite) y se han ignorado."]);
    // ClickUp, en milisegundos y con el mismo día en texto al lado.
    const c = read("Task ID,Task Name,Task Content,Start Date,Start Date Text\na,Uno,texto,1798675200000,\"12/31/2026\"\n");
    assert.deepEqual([c.tasks[0]!.task.startDate, c.warnings], ["2026-12-31", []]);
  });

  test("horas de Jira (en segundos), ClickUp (en texto, con los milisegundos al lado) y Kanboard", () => {
    const hours = (text: string) => { const r = read(text); return [r.tasks.map((x) => [x.task.estimatedHours, x.task.actualHours]), r.warnings]; };
    assert.deepEqual(hours("Summary,Issue key,Original Estimate,Time Spent\nA,W-1,5400,900\nB,W-2,,\n"), [[["1.50", "0.25"], [undefined, undefined]], []]);
    assert.deepEqual(hours("Task ID,Task Name,Date Created,Time Estimated,Time Estimated Text,Time Spent,Time Spent Text\n1,A,,5400000,1h 30m,7200000,2h\n").at(0), [["1.50", "2.00"]]);
    assert.deepEqual(hours("Reference,Title,Swimlane,Time estimated,Time spent\n1,A,,3,1.5\n").at(0), [["3.00", "1.50"]]);
  });

  test("Jira: «Labels» repetidas se juntan, «Issue key» va como referencia, «Parent summary» hace subtareas y «No priority» no avisa", () => {
    const r = read(
      "Summary,Issue key,Issue Type,Status,Priority,Assignee,Due date,Labels,Labels,Parent summary,Description\n" +
        "Arreglar el login,WEB-1,Bug,In Progress,Highest,Ana Ejemplo,2027-02-01,auth,urgente,,Falla con SSO\n" +
        "Probar en móvil,WEB-2,Sub-task,To Do,No priority,,,,,Arreglar el login,\n",
    );
    assert.equal(r.source, "CSV de Jira");
    assert.deepEqual(r.tasks.map((x) => x.task), [{
      title: "Arreglar el login", description: "Falla con SSO\n\n_Referencia original: WEB-1_", column: "In Progress", labels: ["auth", "urgente"], dueDate: "2027-02-01",
      priority: "URGENTE", assignee: { name: "Ana Ejemplo" }, subtasks: [{ text: "Probar en móvil", done: false }],
    }]);
    // Lo que no tiene sitio en la tarea se dice por su nombre.
    assert.deepEqual(r.warnings, ["1 columna del CSV no se ha leído (Pizarro no tiene ese campo o no reconoce su nombre): «Issue Type»."]);
  });

  test("Jira: las resueltas («Resolution» rellena o «Status Category» Done) no se importan; sus subtareas resueltas, solo bajo una abierta", () => {
    const r = read(
      "Summary,Issue key,Issue Type,Status,Status Category,Resolution,Resolved,Parent summary\n" +
        "Abierta,WEB-1,Task,In Progress,In Progress,,,\n" +
        "Arreglada,WEB-2,Bug,Done,Done,Fixed,2026-10-01,\n" +
        "Descartada,WEB-3,Bug,Won't Do,To Do,Won't Do,2026-10-02,\n" +
        "Sin categoría,WEB-4,Task,Cerrada,Done,,,\n" +
        "Paso hecho,WEB-5,Sub-task,Done,Done,Done,2026-10-03,Abierta\n" +
        "Paso pendiente,WEB-6,Sub-task,To Do,To Do,,,Abierta\n" +
        "Paso de una arreglada,WEB-7,Sub-task,Done,Done,Done,2026-10-04,Arreglada\n" +
        "Paso pendiente de una arreglada,WEB-8,Sub-task,To Do,To Do,Unresolved,,Arreglada\n",
    );
    assert.equal(r.source, "CSV de Jira");
    assert.deepEqual(r.tasks.map((x) => [x.task.title, x.task.subtasks]), [
      ["Abierta", [{ text: "Paso hecho", done: true }, { text: "Paso pendiente", done: false }]],
      // Pendiente aunque su madre esté resuelta: entra como tarea (con la nota «Subtarea de»).
      ["Paso pendiente de una arreglada", undefined],
    ]);
    assert.deepEqual(r.warnings, ["4 incidencias resueltas no se importan.", "1 columna del CSV no se ha leído (Pizarro no tiene ese campo o no reconoce su nombre): «Issue Type»."]);
    // Fuera de Jira, una columna «Resolution» no cambia nada.
    assert.deepEqual(titles("Title,Resolution\nUna,Fixed\n"), ["Una"]);
  });

  test("Jira en español: «Clave de incidencia», «Id de la incidencia» o «Tipo de incidencia» lo reconocen; «Sin resolución» cuenta como abierta", () => {
    const r = read(
      "Resumen,Clave de incidencia,Id de la incidencia,Tipo de incidencia,Estado,Resolución\n" +
        "Abierta,WEB-1,10001,Tarea,En curso,Sin resolución\n" +
        "Sin texto,WEB-2,10002,Tarea,Por hacer,\n" +
        "Otra abierta,WEB-3,10003,Error,Por hacer,Unresolved\n" +
        "Arreglada,WEB-4,10004,Error,Listo,Corregida\n",
    );
    assert.equal(r.source, "CSV de Jira");
    assert.deepEqual(r.tasks.map((x) => x.task.title), ["Abierta", "Sin texto", "Otra abierta"]);
    // La clave va como referencia, como «Issue key».
    assert.match(r.tasks[0]!.task.description ?? "", /Referencia original: WEB-1/);
    assert.deepEqual(r.warnings, ["1 incidencia resuelta no se importa.", "1 columna del CSV no se ha leído (Pizarro no tiene ese campo o no reconoce su nombre): «Tipo de incidencia»."]);
    // Basta con una de las tres cabeceras.
    for (const head of ["Clave de incidencia", "Id de la incidencia", "Tipo de incidencia"]) {
      const one = read(`Resumen,${head},Resolución\nUna,X-1,\nOtra,X-2,Hecha\n`);
      assert.equal(one.source, "CSV de Jira", head);
      assert.deepEqual(one.tasks.map((x) => x.task.title), ["Una"], head);
    }
  });

  test("CSV de Jira y de Asana: un solo orden día/mes para las fechas del archivo, con el idioma de quien importa como desempate", () => {
    const jira = "Summary,Issue key,Status,Due date\nUno,WEB-1,To Do,03/04/2026\nDos,WEB-2,To Do,03/21/2026\n";
    for (const locale of ["es", "en"] as const) {
      const r = parseTasksText(jira, { t, locale });
      assert.equal(r.source, "CSV de Jira");
      assert.deepEqual(r.tasks.map((x) => x.task.dueDate), ["2026-03-04", "2026-03-21"], locale);
    }
    const asana = "Task ID,Name,Section/Column,Assignee Email,Due Date\n1,Uno,Backlog,,03/04/2026\n2,Dos,Backlog,,05/06/2026\n";
    assert.deepEqual(parseTasksText(asana, { t, locale: "en" }).tasks.map((x) => x.task.dueDate), ["2026-03-04", "2026-05-06"]);
    assert.deepEqual(parseTasksText(asana, { t, locale: "es" }).tasks.map((x) => x.task.dueDate), ["2026-04-03", "2026-06-05"]);
    const mixed = parseTasksText(asana.replace("05/06/2026", "25/06/2026").replace("03/04/2026", "06/25/2026"), { t: en, locale: "en" });
    assert.equal(mixed.source, "Asana CSV");
    assert.ok(mixed.dateWarning && mixed.warnings.includes(mixed.dateWarning));
  });

  test("Asana, ClickUp, Trello, Linear, GitHub Projects y Planner: cada uno con su nombre y sus columnas", () => {
    const asana = read("Task ID,Created At,Completed At,Name,Section/Column,Assignee,Assignee Email,Due Date,Tags,Notes,Parent task\n1,2026-11-01,,Diseñar,Por hacer,Ana,ana@example.com,2027-01-20,web,Notas,\n");
    assert.equal(asana.source, "CSV de Asana");
    assert.deepEqual(asana.tasks[0]!.task, { title: "Diseñar", description: "Notas\n\n_Referencia original: 1_", column: "Por hacer", labels: ["web"], dueDate: "2027-01-20", assignee: { name: "Ana", email: "ana@example.com" } });
    const clickup = read('Task ID,Task Name,Task Content,Status,Date Created,Due Date,Priority,Assignees,Tags\nabc,Llamar,Al cliente,in progress,2026-11-01,2027-01-05,urgent,"[Ana Ejemplo]","[ventas, cliente]"\n');
    assert.equal(clickup.source, "CSV de ClickUp");
    assert.deepEqual(clickup.tasks[0]!.task, { title: "Llamar", description: "Al cliente\n\n_Referencia original: abc_", column: "in progress", labels: ["ventas", "cliente"], dueDate: "2027-01-05", priority: "URGENTE", assignee: { name: "Ana Ejemplo" } });
    const trello = read('Card ID,Card Name,Card Description,Labels,Members,Due Date,List Name,Archived\nx1,Portada,Texto,"Urgente (red), Web (sky_dark)",Ana,,Por hacer,false\nx2,Vieja,,,,,Por hacer,true\n');
    assert.equal(trello.source, "CSV de Trello");
    assert.deepEqual(trello.tasks.map((x) => x.task), [{ title: "Portada", description: "Texto\n\n_Referencia original: x1_", column: "Por hacer", labels: ["Urgente", "Web"], assignee: { name: "Ana" } }]);
    assert.deepEqual(trello.warnings, ["1 tarea archivada no se importa."]);
    const linear = read("ID,Team,Title,Description,Status,Priority,Assignee,Labels,Cycle Name,Due Date\nENG-1,Eng,Migrar,,Backlog,No priority,,\"a, b\",,\n");
    assert.equal(linear.source, "CSV de Linear");
    assert.deepEqual(linear.tasks[0]!.task, { title: "Migrar", description: "_Referencia original: ENG-1_", column: "Backlog", labels: ["a", "b"] });
    assert.equal(read("Title,URL,Assignees,Status,Labels,Repository\nUno,https://github.com/example/web/issues/1,,Todo,,example/web\n").source, "CSV de GitHub Projects");
    const planner = read("Task ID,Task Name,Bucket Name,Priority,Assigned To,Due date,Description,Labels\np1,Pedir sala,Pendiente,Important,,20/01/2027,,\n");
    assert.equal(planner.source, "CSV de Microsoft Planner");
    assert.deepEqual(planner.tasks[0]!.task, { title: "Pedir sala", description: "_Referencia original: p1_", column: "Pendiente", priority: "ALTA", dueDate: "2027-01-20" });
  });

  test("Planner: las que su progreso da por completadas no se importan, también con la hoja en español", () => {
    const isDoneColumn = isDoneColumnOf([{ name: "Por hacer", isDone: false }, { name: "Hecho", isDone: true }]);
    const from = (raw: string) => { const r = parseTasksText(raw, { t, isDoneColumn }); return [r.source, r.tasks.map((x) => [x.task.title, x.task.column]), r.warnings]; };
    const kept = [["Lijar", "Obra"], ["Barnizar", "Obra"], ["Entregar", "Hecho"]];
    const english = "Task ID,Task Name,Bucket Name,Progress,Priority,Completed Date\n" +
      "a,Pintar,Obra,Completed,Medium,01/02/2026\nb,Lijar,Obra,Not started,Medium,\nc,Barnizar,Obra,In progress,Medium,\nd,Entregar,Hecho,Completed,Medium,\n";
    assert.deepEqual(from(english), ["CSV de Microsoft Planner", kept, ["1 tarea completada no se importa."]]);
    const spanish = "Id. de tarea;Nombre de la tarea;Nombre del depósito;Progreso;Prioridad\n" +
      "a;Pintar;Obra;Completado;Media\nb;Lijar;Obra;No iniciado;Media\nc;Barnizar;Obra;En curso;Media\nd;Entregar;Hecho;Completada;Media\n";
    assert.deepEqual(from(spanish), ["CSV de Microsoft Planner", kept, ["1 tarea completada no se importa."]]);
  });

  test("Asana y Linear: las que ya venían completadas no se importan (como en el JSON de Asana), salvo las de una columna que aquí cuenta como terminada", () => {
    const isDoneColumn = isDoneColumnOf([{ name: "Por hacer", isDone: false }, { name: "Hecho", isDone: true }]);
    const from = (raw: string) => { const r = parseTasksText(raw, { t, isDoneColumn }); return [r.source, r.tasks.map((x) => [x.task.title, x.task.column, x.task.subtasks?.map((s) => s.done)]), r.warnings]; };
    const asana = "Task ID,Completed At,Name,Section/Column,Parent task\n" +
      "1,,Diseñar,Por hacer,\n2,2026-11-02,Moodboard,,Diseñar\n3,2026-11-03,Vieja,Por hacer,\n4,2026-11-03,De la vieja,,Vieja\n5,2026-11-04,Entregada,hecho,\n";
    assert.deepEqual(from(asana), ["CSV de Asana", [["Diseñar", "Por hacer", [true]], ["Entregada", "hecho", undefined]], ["2 tareas completadas no se importan."]]);
    // Sin saber las columnas del proyecto, todas las completadas.
    assert.deepEqual(titles(asana), ["Diseñar"]);
    const linear = "ID,Team,Title,Status,Cycle Name,Created,Completed,Canceled\n" +
      "E-1,Eng,Migrar,Backlog,,2026-11-01,,\nE-2,Eng,Cerrada,Done,,2026-11-01,2026-11-05T10:00:00Z,\nE-3,Eng,Descartada,Canceled,,2026-11-01,,2026-11-06T10:00:00Z\nE-4,Eng,Publicada,Hecho,,2026-11-01,2026-11-05T10:00:00Z,\n";
    assert.deepEqual(from(linear).slice(0, 2), ["CSV de Linear", [["Migrar", "Backlog", undefined], ["Publicada", "Hecho", undefined]]]);
    assert.deepEqual((from(linear)[2] as string[]).filter((w) => w.includes("no se importa")), ["1 tarea completada no se importa.", "1 tarea cancelada no se importa."]);
    // Si estaban todas completadas (también en Jira), lo dice ese aviso y no un «no tiene filas».
    for (const raw of ["Name,Section/Column,Completed At\nUna,Por hacer,2026-11-02\n", "Summary,Issue key,Resolution\nUna,W-1,Done\n"]) {
      const r = read(raw);
      assert.deepEqual([r.error, r.tasks.length, r.warnings.length], [undefined, 0, 1], raw);
    }
    // Miles de completadas con su sección: no cuesta.
    const many = "Name,Section/Column,Completed At\n" + "Una,Por hacer,2026-11-02\n".repeat(5000);
    assertFast(1500, () => parseTasksText(many, { t, isDoneColumn }));
  });

  test("ClickUp: la prioridad en cifra va de 1 (urgente) a 4 (baja), no como la de Kanboard", () => {
    const rows = ["1", "2", "3", "4", "null", "High"].map((p, i) => `t${i},Tarea ${i},texto,${p}`).join("\n");
    const r = read(`Task ID,Task Name,Task Content,Priority\n${rows}\n`);
    assert.deepEqual(r.tasks.map((x) => x.task.priority ?? null), ["URGENTE", "ALTA", "MEDIA", "BAJA", null, "ALTA"]);
  });
  test("ClickUp: la fecha en milisegundos se entiende y, si no, vale «Due Date Text»", () => {
    const r = read(
      "Task ID,Task Name,Date Created,Due Date,Due Date Text\n" +
        "a,Uno,1796083200000,1798675200000,\"12/31/2026, 1:00:00 AM GMT+1\"\n" +
        "b,Dos,1796083200000,x9,2027-01-05\n" +
        "c,Tres,1796083200000,,\n",
    );
    assert.equal(r.source, "CSV de ClickUp");
    assert.deepEqual(r.tasks.map((x) => x.task.dueDate), ["2026-12-31", "2027-01-05", undefined]);
    assert.ok(!r.warnings.some((w) => /fecha|Due Date/.test(w)), r.warnings.join(" | "));
    assert.deepEqual(tasks("Task ID,Task Name,Date Created,Due Date Text\na,Uno,1,2027-01-05\n")[0]!.dueDate, "2027-01-05");
  });

  test("Todoist: secciones como columna, sangría como subtareas, prioridad 1 = la más alta, @etiquetas y notas que no se traen", () => {
    const r = read(
      "TYPE,CONTENT,DESCRIPTION,PRIORITY,INDENT,AUTHOR,RESPONSIBLE,DATE,DATE_LANG,TIMEZONE\n" +
        "section,Esta semana,,,,,,,,\n" +
        "task,Preparar la charla @trabajo,Diapositivas,1,1,Ana (1),Ana Ejemplo (1),2027-03-01,es,Europe/Madrid\n" +
        "task,Buscar fotos,,4,2,Ana (1),,,es,Europe/Madrid\n" +
        "note,Acuérdate del proyector,,,,Ana (1),,,,\n" +
        "task,Reservar la sala,,4,1,Ana (1),,,es,Europe/Madrid\n",
    );
    assert.equal(r.source, "CSV de Todoist");
    assert.deepEqual(r.tasks.map((x) => x.task), [
      { title: "Preparar la charla", description: "Diapositivas", column: "Esta semana", labels: ["trabajo"], dueDate: "2027-03-01", priority: "URGENTE", assignee: { name: "Ana Ejemplo" }, subtasks: [{ text: "Buscar fotos", done: false }] },
      { title: "Reservar la sala", column: "Esta semana" },
    ]);
    assert.deepEqual(r.warnings, ["1 comentario de Todoist no se importa."]);
  });

  test("separado por tabuladores (lo copiado de una hoja de cálculo) y con BOM", () => {
    assert.deepEqual(titles("﻿Name\tStatus\nUno\tHecho\nDos\tPor hacer"), ["Uno", "Dos"]);
  });

  test("CSV de Excel con la primera línea «sep=;»: se reconoce, con cualquier separador y con una sola columna", () => {
    for (const [line, sep] of [["sep=;", ";"], ["sep=,", ","], ["sep=\t", "\t"]] as const) {
      const r = read(`\uFEFF${line}\r\nTítulo${sep}Estado\r\nUna${sep}Hecho\r\nDos${sep}\r\n`);
      assert.deepEqual([r.source, r.error, r.tasks.map((x) => [x.task.title, x.task.column])], ["CSV", undefined, [["Una", "Hecho"], ["Dos", undefined]]], line);
    }
    assert.deepEqual(titles("sep=;\nTítulo\nhola\n"), ["hola"]);
    assert.equal(readForeignTasks("sep=;\nuno;dos\ntres;cuatro", { t }), null);
  });

  test("lo que no es un CSV con título sigue siendo JSON de Pizarro o nada; un CSV sin filas da un error", () => {
    for (const s of ["hola, sin JSON", "Aquí tienes:\n```json\n{\"title\":\"A\"}\n```", "uno,dos\ntres,cuatro"]) assert.equal(readForeignTasks(s, { t }), null, s);
    assert.deepEqual(titles('Aquí tienes:\n```json\n{"title":"A"}\n```'), ["A"]);
    const empty = read("Title,Status\n");
    assert.deepEqual([empty.source, empty.error, empty.tasks.length], ["CSV", "El CSV no tiene filas de tareas (solo cabecera o está vacío).", 0]);
    assert.equal(read("Title,Status\n,Hecho\n").error, "El CSV no tiene ninguna fila con título.");
  });

  test("topes: más de 500 filas se cuentan; más de 6000, error; un texto enorme sin saltos de línea no cuesta", () => {
    const rows = (n: number) => `title,status\n${Array.from({ length: n }, (_, i) => `T${i},A`).join("\n")}`;
    const r = read(rows(TASKS_JSON_MAX + 1));
    assert.deepEqual([r.total, r.tooMany, r.tasks.length], [TASKS_JSON_MAX + 1, true, TASKS_JSON_MAX]);
    assert.equal(read(rows(6001)).error, "El CSV tiene demasiadas filas.");
    assertFast(1500, () => read(`title,${"x".repeat(TASKS_TEXT_MAX_CHARS - 10)}`));
    assertFast(1500, () => read(`${"a,".repeat(TASKS_TEXT_MAX_CHARS / 2 - 10)}`));
    assertFast(3000, () => read(`title,description\n${`Tarea,${"ñ".repeat(800)}\n`.repeat(5000)}`));
  });

  test("decodeText de un archivo entero: un Windows-1252 con la «ñ» al final no la pierde (la cabecera sí puede ir cortada)", () => {
    const latin = new Uint8Array([0x50, 0x65, 0xf1, 0x0a]); // «Peñ\n» en Windows-1252
    assert.equal(decodeText(latin, true), "Peñ\n");
    assert.equal(decodeText(new TextEncoder().encode("Peña"), true), "Peña");
    // Solo la cabecera (cortada a mitad de una «ñ» en UTF-8): se queda con lo que se puede leer.
    assert.equal(decodeText(new Uint8Array([0x50, 0x65, 0x70, 0x61, 0xc3])), "Pepa");
  });

  test("subtareas de un CSV sin columna de completada: las hechas se saben por el estado; con ella, manda ella", () => {
    const subs = (text: string) => tasks(text).map((x) => x.subtasks);
    assert.deepEqual(subs("Title,Status,Parent task\nA,En curso,\nB,Hecho,A\nC,Por hacer,A\nD,,A\n"), [[{ text: "B", done: true }, { text: "C", done: false }, { text: "D", done: false }]]);
    assert.deepEqual(subs("Title,Status,Completed,Parent task\nA,En curso,,\nB,Hecho,no,A\nC,Por hacer,yes,A\nD,Hecho,,A\n"), [[{ text: "B", done: false }, { text: "C", done: true }, { text: "D", done: true }]]);
    // En el CSV de Jira en español, «Resolución: Sin resolver» no es una subtarea hecha.
    assert.deepEqual(subs("Resumen,Clave de incidencia,Estado,Resolución,Parent task\nA,WEB-1,En curso,Sin resolver,\nB,WEB-2,Por hacer,Sin resolver,A\nC,WEB-3,Cerrada,Corregida,A\n"), [[{ text: "B", done: false }, { text: "C", done: true }]]);
  });

  test("CSV: lo que dice que no está hecha («Incomplete», «En curso», «50 %»…) no cuenta como hecho; «-» y «N/A», lo que diga el estado", () => {
    const done = (value: string, status = "Por hacer") => tasks(`Title,Status,Completed,Parent task\nA,En curso,,\nB,${status},"${value}",A\n`)[0]!.subtasks![0]!.done;
    for (const v of ["incomplete", "Incompleta", "open", "Pendiente", "En curso", "In progress", "not completed", "No completada", "To do", "0", "50 %", "Sin empezar"]) assert.equal(done(v), false, v);
    for (const v of ["yes", "true", "1", "100%", "2026-11-02", "Done", "Fixed", "Won't fix", "Corregida"]) assert.equal(done(v), true, v);
    for (const v of ["-", "N/A", "n/a"]) assert.deepEqual([done(v), done(v, "Hecho")], [false, true], v);
  });

  test("foreignPriority: las del prototipo («constructor», «toString») no son prioridades", () => {
    assert.deepEqual(["constructor", "toString", "__proto__", "High", "p0"].map(foreignPriority), [null, null, null, "ALTA", "URGENTE"]);
  });

  test("prioridades: los mismos nombres en un CSV y en el JSON de Pizarro; las cifras y P0-P4, solo en el CSV", () => {
    const json = (priority: string) => tasks(JSON.stringify({ title: "A", priority }))[0]!.priority;
    const names: [string, string][] = [
      ["Más alta", "URGENTE"], ["Muy alta", "URGENTE"], ["highest", "URGENTE"], ["Crítico", "URGENTE"], ["Bloqueante", "URGENTE"], ["Very high", "URGENTE"], ["Important", "ALTA"], ["Importante", "ALTA"],
      ["Alta", "ALTA"], ["high", "ALTA"], ["Media", "MEDIA"], ["normal", "MEDIA"], ["Baja", "BAJA"], ["Más baja", "BAJA"], ["Muy baja", "BAJA"], ["lowest", "BAJA"], ["urgent", "URGENTE"],
    ];
    for (const [name, want] of names) assert.deepEqual([foreignPriority(name), json(name)], [want, want], name);
    for (const [name, want] of [["0", "BAJA"], ["3", "URGENTE"], ["P1", "ALTA"], ["P4", "BAJA"]] as const) assert.deepEqual([foreignPriority(name), json(name)], [want, undefined], name);
    for (const name of ["rarísima", "constructor", "toString"]) assert.deepEqual([foreignPriority(name), json(name)], [null, undefined], name);
  });
});

describe("GitHub Issues", () => {
  test("API: abiertas con etiquetas, responsable y enlace; cerradas y pull requests no", () => {
    const issues = [
      { number: 1, title: "Falla el login", body: "Pasos:\n1. Entrar", state: "open", html_url: "https://github.com/example/web/issues/1", labels: [{ name: "bug" }, { name: "auth" }], assignees: [{ login: "ana" }, { login: "luis" }], milestone: { title: "v2" } },
      { number: 2, title: "Ya arreglada", body: null, state: "closed", html_url: "https://github.com/example/web/issues/2", labels: [] },
      { number: 3, title: "Una PR", state: "open", html_url: "https://github.com/example/web/pull/3", pull_request: { url: "https://api.github.com/x" } },
    ];
    const r = read(JSON.stringify(issues));
    assert.equal(r.source, "GitHub Issues");
    assert.deepEqual(r.tasks.map((x) => x.task), [{ title: "Falla el login", description: "Pasos:\n1. Entrar", labels: ["bug", "auth"], assignee: { name: "ana" }, link: "https://github.com/example/web/issues/1" }]);
    assert.deepEqual(r.warnings, ["1 incidencia cerrada no se importa.", "1 pull request no se importa.", "1 tarea tenía varios responsables: solo se asigna el primero (si existe aquí)."]);
  });

  test("«gh issue list --json title,body,labels,state» y una sola («gh issue view --json»)", () => {
    const gh = [{ title: "Uno", body: "", labels: [{ name: "docs", color: "0075ca" }], state: "OPEN" }, { title: "Dos", body: "b", labels: [], state: "CLOSED" }];
    assert.deepEqual(tasks(JSON.stringify(gh)), [{ title: "Uno", labels: ["docs"] }]);
    assert.deepEqual(tasks(JSON.stringify({ title: "Sola", body: "x", state: "OPEN", url: "https://github.com/example/web/issues/9" })), [{ title: "Sola", description: "x", link: "https://github.com/example/web/issues/9" }]);
    // Sin estado ni URL de GitHub: es la lista de tareas de Pizarro de siempre.
    assert.equal(read(JSON.stringify([{ title: "A", body: "b" }])).source, undefined);
  });
});

describe("Jira", () => {
  const issue = {
    id: "10001", key: "WEB-7", self: "https://example.atlassian.net/rest/api/3/issue/10001",
    fields: {
      summary: "Migrar el servidor", duedate: "2027-04-01", labels: ["infra", "infra", "urgente"], status: { name: "In Progress" }, priority: { name: "High" },
      assignee: { displayName: "Ana Ejemplo", emailAddress: "ana@example.com" },
      description: { type: "doc", version: 1, content: [
        { type: "paragraph", content: [{ type: "text", text: "Mover a " }, { type: "text", text: "la nube", marks: [{ type: "strong" }] }] },
        { type: "bulletList", content: [{ type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "copia" }] }] }] },
      ] },
      subtasks: [{ key: "WEB-8", fields: { summary: "Copia", status: { name: "Done", statusCategory: { key: "done" } } } }, { key: "WEB-9", fields: { summary: "DNS", status: { name: "To Do", statusCategory: { key: "new" } } } }],
    },
  };
  test("una incidencia de la API REST (v3, descripción ADF) y una búsqueda («issues»)", () => {
    const one = read(JSON.stringify(issue));
    assert.equal(one.source, "Jira");
    assert.deepEqual(one.tasks[0]!.task, {
      title: "Migrar el servidor", description: "Mover a la nube\n\n- copia\n\n_Referencia original: WEB-7_", column: "In Progress", labels: ["infra", "urgente"], dueDate: "2027-04-01",
      priority: "ALTA", assignee: { name: "Ana Ejemplo", email: "ana@example.com" }, subtasks: [{ text: "Copia", done: true }, { text: "DNS", done: false }], link: "https://example.atlassian.net/browse/WEB-7",
    });
    const search = read(JSON.stringify({ startAt: 0, total: 2, issues: [issue, { key: "WEB-10", fields: { summary: "Otra", description: "Texto *wiki* de la v2" } }] }));
    assert.deepEqual(search.tasks.map((x) => [x.task.title, x.task.description]), [["Migrar el servidor", one.tasks[0]!.task.description], ["Otra", "Texto *wiki* de la v2\n\n_Referencia original: WEB-10_"]]);
  });
  test("descripción ADF: un bloque de código que lleva «```» dentro queda entero, con lo de detrás fuera", () => {
    const code = "uno\n```\ndos\n````";
    const [task] = tasks(JSON.stringify({ key: "X-1", fields: { summary: "S", description: { type: "doc", content: [{ type: "codeBlock", content: [{ type: "text", text: code }] }, { type: "paragraph", content: [{ type: "text", text: "Detrás" }] }] } } }));
    assert.ok(task!.description!.includes(`\`\`\`\`\`\n${code}\n\`\`\`\`\`\n\nDetrás`), task!.description);
  });

  test("descripción ADF: enlaces, tarjetas de enlace, casillas, títulos y listas numeradas o anidadas se conservan", () => {
    const text = (s: string, href?: string) => ({ type: "text", text: s, ...(href ? { marks: [{ type: "link", attrs: { href } }] } : {}) });
    const p = (...content: unknown[]) => ({ type: "paragraph", content });
    const li = (...content: unknown[]) => ({ type: "listItem", content });
    const describe_ = (...content: unknown[]) => tasks(JSON.stringify({ key: "X-1", fields: { summary: "S", description: { type: "doc", content } } }))[0]!.description!.replace(/\n\n_Referencia original: X-1_$/, "");
    assert.equal(describe_(p(text("Ver "), text("la guía ", "https://example.com/guia_(v2)"), text("y "), { type: "inlineCard", attrs: { url: "https://example.com/doc" } }, text("."))), "Ver [la guía](https://example.com/guia_%28v2%29) y https://example.com/doc.");
    assert.equal(describe_(p(text("https://example.com/a", "https://example.com/a"), text(" "), text("malo", "javascript:alert(1)"))), "https://example.com/a malo");
    assert.equal(describe_({ type: "heading", attrs: { level: 2 }, content: [text("Pasos")] }, p(text("Texto")), { type: "blockCard", attrs: { url: "https://example.com/t" } }), "## Pasos\n\nTexto\n\nhttps://example.com/t");
    assert.equal(
      describe_({ type: "bulletList", content: [li(p(text("Uno")), { type: "bulletList", content: [li(p(text("hijo")))] }), li(p(text("Dos")), p(text("más de dos")))] }),
      "- Uno\n  - hijo\n- Dos\n\n  más de dos",
    );
    assert.equal(describe_({ type: "orderedList", attrs: { order: 3 }, content: [li(p(text("Tres")), { type: "bulletList", content: [li(p(text("a")))] }), li(p(text("Cuatro")))] }), "3. Tres\n   - a\n4. Cuatro");
    const item = (state: string, s: string) => ({ type: "taskItem", attrs: { state }, content: [text(s)] });
    assert.equal(
      describe_({ type: "taskList", content: [item("DONE", "Llamar"), { type: "taskList", content: [item("TODO", "Buscar el número")] }, item("TODO", "Enviar")] }, p(text("Fin"))),
      "- [x] Llamar\n  - [ ] Buscar el número\n- [ ] Enviar\n\nFin",
    );
  });
  test("enlace a la incidencia de un Jira propio publicado bajo una ruta", () => {
    const link = (self: string) => tasks(JSON.stringify({ key: "AB-1", self, fields: { summary: "S" } }))[0]!.link;
    assert.equal(link("https://jira.example.com/jira/rest/api/2/issue/10001"), "https://jira.example.com/jira/browse/AB-1");
    assert.equal(link("https://example.atlassian.net/rest/api/3/issue/10001"), "https://example.atlassian.net/browse/AB-1");
    assert.equal(link("https://jira.example.com/otra/cosa"), "https://jira.example.com/browse/AB-1");
  });
  // Antes entraban como pendientes; ahora, como las cerradas de GitHub o las completadas de Asana, no se importan (con aviso).
  test("las incidencias resueltas (categoría de estado «done») no se importan, con aviso contado", () => {
    const done = (key: string) => ({ key, fields: { summary: `Hecha ${key}`, status: { name: "Done", statusCategory: { key: "done" } } } });
    const one = read(JSON.stringify({ issues: [issue, done("WEB-20")] }));
    assert.deepEqual(one.tasks.map((x) => x.task.title), ["Migrar el servidor"]);
    assert.deepEqual(one.warnings, ["1 incidencia resuelta no se importa."]);
    const two = read(JSON.stringify({ issues: [issue, done("WEB-20"), done("WEB-21")] }));
    assert.deepEqual(two.warnings, ["2 incidencias resueltas no se importan."]);
    assert.deepEqual(parseTasksText(JSON.stringify({ issues: [issue, done("WEB-20"), done("WEB-21")] }), { t: en, timeZone: "Europe/Madrid" }).warnings, ["2 resolved issues are not imported."]);
  });
  test("ADF muy anidado: se corta sin desbordar la pila", () => {
    // Escrito a mano: JSON.stringify de tantos niveles desborda la pila de la propia prueba (JSON.parse, no).
    const depth = 3000;
    const node = `${'{"type":"paragraph","content":['.repeat(depth)}{"type":"text","text":"fondo"}${"]}".repeat(depth)}`;
    const text = `{"key":"X-1","fields":{"summary":"Profunda","description":{"type":"doc","content":[${node}]}}}`;
    const r = assertFast(500, () => read(text));
    assert.deepEqual([r.tasks[0]!.task.title, r.tasks[0]!.task.description], ["Profunda", "_Referencia original: X-1_"]);
    // Listas dentro de listas con un texto enorme de muchas líneas: la sangría de cada nivel no lo multiplica.
    let list: unknown = { type: "text", text: "a\n".repeat(1_000_000) };
    for (let i = 0; i < 18; i++) list = { type: "orderedList", attrs: { order: 999_999_999 }, content: [{ type: "listItem", content: [list] }] };
    const long = JSON.stringify({ key: "X-1", fields: { summary: "Larga", description: { type: "doc", content: [list] } } });
    assert.equal(assertFast(1500, () => read(long)).tasks.length, 1);
  });
});

describe("Asana", () => {
  test("API: { data: [...] } con sección, etiquetas, fecha y enlace; las completadas no", () => {
    const r = read(JSON.stringify({ data: [
      { gid: "1", resource_type: "task", name: "Diseñar el logo", notes: "Tres propuestas", completed: false, due_on: "2027-05-02", tags: [{ gid: "t", name: "marca" }],
        memberships: [{ project: { gid: "p", name: "Web" }, section: { gid: "s", name: "En curso" } }], assignee: { gid: "u", name: "Ana Ejemplo" }, permalink_url: "https://app.asana.com/0/1/1" },
      { gid: "2", resource_type: "task", name: "Hecha", completed: true },
    ] }));
    assert.equal(r.source, "Asana");
    assert.deepEqual(r.tasks.map((x) => x.task), [{ title: "Diseñar el logo", description: "Tres propuestas", column: "En curso", labels: ["marca"], dueDate: "2027-05-02", assignee: { name: "Ana Ejemplo" }, link: "https://app.asana.com/0/1/1" }]);
    assert.deepEqual(r.warnings, ["1 tarea completada no se importa."]);
    assert.deepEqual(titles(JSON.stringify({ data: { gid: "3", name: "Una sola", html_notes: "<body>Con <b>HTML</b></body>" } })), ["Una sola"]);
    assert.equal(tasks(JSON.stringify({ data: { gid: "3", name: "Una sola", html_notes: "<body>Con <b>HTML</b></body>" } }))[0]!.description, "Con HTML");
  });
});

test("Asana: las subtareas y el email del responsable llegan; las tareas sin título (también en GitHub) se cuentan en un aviso", () => {
  const r = read(JSON.stringify({ data: [
    { gid: "1", name: "Lanzar", assignee: { name: "Ana Ejemplo", email: " Ana@Example.com " }, subtasks: [{ gid: "2", name: "Preparar", completed: true }, { gid: "3", name: "Avisar", completed: false }, { gid: "4", name: " " }] },
    { gid: "5", name: "  " }, { gid: "6", name: "Solo email", assignee: { gid: "u", email: "luis@example.com" } },
  ] }));
  assert.deepEqual(r.tasks.map((x) => x.task), [
    { title: "Lanzar", assignee: { name: "Ana Ejemplo", email: "ana@example.com" }, subtasks: [{ text: "Preparar", done: true }, { text: "Avisar", done: false }] },
    { title: "Solo email", assignee: { email: "luis@example.com" } },
  ]);
  assert.deepEqual(r.warnings, ["1 tarea no tenía título y se ha ignorado."]);
  const issue = (title: string) => ({ title, body: "x", state: "open" });
  assert.deepEqual(read(JSON.stringify([issue("Una"), issue(" "), issue("")])).warnings, ["2 incidencias no tenían título y se han ignorado."]);
});

describe("JSON de Pizarro", () => {
  test("lo propio no cambia: envoltorio, lista y objetos seguidos (sin origen)", () => {
    const own = read(JSON.stringify({ format: "pizarro.tasks", version: 1, tasks: [{ format: "pizarro.task", title: "A", column: "Hecho" }] }));
    assert.deepEqual([own.source, own.tasks.map((x) => x.task.title)], [undefined, ["A"]]);
    assert.deepEqual(titles('{"title":"Uno"}\n{"title":"Dos"}'), ["Uno", "Dos"]);
    assert.equal(read('[{"title":"Uno","name":"x"}]').source, undefined);
  });
});

describe("CSV de una sola columna", () => {
  test("con la cabecera de título reconocida, cada fila es una tarea (con o sin BOM)", () => {
    assert.deepEqual(titles("Título\nhola\nadiós\n"), ["hola", "adiós"]);
    assert.deepEqual(titles("\uFEFFtitle\nhola\n"), ["hola"]);
    assert.equal(read("nombre").error, undefined, "una palabra suelta es texto, no un CSV vacío");
  });
  test("sin cabecera de título, una lista de una columna no es un CSV (la tratan «Varias tareas» y el pegado normal); el JSON no cambia", () => {
    assert.equal(read("Cosas\nhola\nadiós\n").tasks.length, 0);
    assert.equal(read("Cosas\nhola\nadiós\n").error, undefined);
    assert.equal(read("Una frase suelta").error, undefined);
    assert.deepEqual(titles('{"title":"Uno"}'), ["Uno"]);
  });
});

test("subtareas de dos tareas que se llaman igual: cada una con la suya (Todoist y CSV con «Parent task»)", () => {
  const subs = (text: string) => read(text).tasks.map((x) => [x.task.title, (x.task.subtasks ?? []).map((s) => s.text)]);
  const todoist = "TYPE,CONTENT,DESCRIPTION,PRIORITY,INDENT,AUTHOR,RESPONSIBLE,DATE,DATE_LANG,TIMEZONE\n" +
    "section,Cliente A,,,,,,,,\ntask,Preparar reunión,,4,1,,,,es,\ntask,Reservar sala A,,4,2,,,,es,\n" +
    "section,Cliente B,,,,,,,,\ntask,Preparar reunión,,4,1,,,,es,\ntask,Reservar sala B,,4,2,,,,es,\n";
  const both = [["Preparar reunión", ["Reservar sala A"]], ["Preparar reunión", ["Reservar sala B"]]];
  assert.deepEqual(subs(todoist), both);
  assert.deepEqual(subs("Name,Parent task\nPreparar reunión,\nReservar sala A,Preparar reunión\nPreparar reunión,\nReservar sala B,Preparar reunión\n"), both);
});
