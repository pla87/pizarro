// Lector de pantalla y teclado: guardas sobre los componentes, sin navegador (lo que se ve y se oye de verdad, en e2e/).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (file: string) => readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8");

test("borrar un entregable o una etiqueta en Ajustes lo dice (antes la fila desaparecía sin ningún aviso)", () => {
  const src = read("app/(app)/p/[projectId]/settings/ProjectSettings.tsx");
  // Lo que se ejecuta después de la llamada que borra, hasta que acaba su onClick.
  const after = (call: string) => src.slice(src.indexOf(call)).split("\n          }}")[0]!.slice(0, 700);
  assert.match(after("await deleteLabel("), /toast\(t\("Etiqueta borrada"\)\)/);
  assert.match(after("await deleteDeliverable("), /toast\(t\("Entregable borrado"\)\)/);
});

test("detalle de la tarea: la X no entra en el reparto de los botones de la cabecera (a 320 px bajaba a otra línea)", () => {
  const src = read("components/board/TaskDialog.tsx");
  const header = src.slice(src.indexOf("header={\n"), src.indexOf("<div ref={rootRef}"));
  // La fila de fuera no se parte; se parte la de dentro, con el título y los botones, que se cierra antes de la X.
  assert.match(header, /^header=\{\s*<div className="relative flex items-start /);
  assert.match(header, /flex-wrap[\s\S]*<TaskJsonButtons [^\n]*\n {10}<\/div>[\s\S]*aria-label=\{t\("Cerrar"\)\}/);
});

test("Documentación: al fijar un documento el foco va con su fila, y vuelve a ella al cerrar el visor", () => {
  const src = read("app/(app)/p/[projectId]/docs/DocsManager.tsx");
  const toggle = src.slice(src.indexOf("async function togglePin("), src.indexOf("function uploadFiles("));
  // Antes de pedir la lista nueva, que es cuando la fila cambia de sitio.
  assert.match(toggle, /focusWhenGone\(more\(\), more\);\s*safeRefresh\(\);/);
  assert.match(src, /onClose=\{\(\) => \{[^}]*?focusWhenGone\(document\.activeElement, \(\) => document\.querySelector<HTMLElement>\(`\[data-doc-open=/);
  // El botón del visor no se apaga mientras guarda: apagado pierde el foco.
  assert.doesNotMatch(src, /onClick=\{[^}]*onPin\} disabled=/);
});

test("«Importar» apagado dice por qué, a la vista y unido al botón (nuevo proyecto e «Importar tareas»)", () => {
  const panel = read("components/ImportProjectPanel.tsx");
  assert.match(panel, /\{!file && <p id="import-missing"[^>]*>\{t\("Para importar, elige antes un archivo\."\)\}/);
  assert.match(panel, /disabled=\{!file \|\| busy\} aria-describedby=\{!file \? "import-missing" : undefined\}/);
  const dialog = read("components/board/ImportTasksDialog.tsx");
  assert.match(dialog, /aria-describedby=\{missing \? `\$\{uid\}-missing` : undefined\} data-import-submit/);
  assert.match(dialog, /<p id=\{`\$\{uid\}-missing`\}[^>]*role="status"[^>]*>\{missing\}<\/p>/);
});
