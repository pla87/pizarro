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
