"use client";

import { useT } from "@/i18n/client";
import type { T } from "@/i18n/core";
import { Modal } from "../ui/Modal";
import { shortcutLabel } from "./shortcuts";

/** Atajos en notación Windows/Linux; la columna de Mac se deriva (Ctrl→⌘, Alt→⌥, Shift→⇧). */
const GROUPS: { title: string; items: { keys: string; label: string }[] }[] = [
  {
    title: "Tablero",
    items: [
      { keys: "Alt+N", label: "Nueva tarea (con una tarea abierta, otra al lado)" },
      { keys: "Alt+Shift+N", label: "Varias tareas" },
      { keys: "/", label: "Filtrar tarjetas" },
      { keys: "Alt+P", label: "Cambiar de proyecto" },
      { keys: "Alt+R", label: "Generar release" },
      { keys: "Alt+Z", label: "Deshacer en el tablero (también con una tarea abierta)" },
      { keys: "Ctrl+Z", label: "Deshacer (en una tarea abierta, solo sus cambios)" },
      { keys: "Alt+Shift+Z", label: "Rehacer en el tablero (también con una tarea abierta)" },
      { keys: "Ctrl+Shift+Z", label: "Rehacer (en una tarea abierta, solo sus cambios; también Ctrl+Y)" },
      { keys: "Ctrl+V", label: "Pegar una captura como nueva tarea, o tareas en JSON para importarlas" },
      { keys: "Alt+← →", label: "Mover la columna (con el foco en su nombre)" },
      { keys: "?", label: "Ver los atajos" },
    ],
  },
  {
    title: "Tarjeta enfocada",
    items: [
      { keys: "Enter", label: "Abrir la tarjeta" },
      { keys: "Alt+M", label: "Asignármela o quitármela" },
      { keys: "Alt+←", label: "Mover a la columna anterior" },
      { keys: "Alt+→", label: "Mover a la columna siguiente" },
      { keys: "Alt+↑", label: "Subir la tarjeta dentro de su columna" },
      { keys: "Alt+↓", label: "Bajar la tarjeta dentro de su columna" },
      { keys: "Espacio", label: "Seleccionar o deseleccionar la tarjeta" },
      { keys: "Shift+↑ ↓", label: "Ampliar la selección a la tarjeta de arriba o de abajo (al volver atrás, se reduce)" },
      { keys: "Shift+clic", label: "Seleccionar desde la última marcada hasta esa tarjeta de la columna" },
      { keys: "Alt+← → ↑ ↓", label: "Con el foco en una de varias seleccionadas: moverlas todas juntas" },
      { keys: "Alt+D", label: "Fecha límite de la tarjeta" },
      { keys: "F2", label: "Renombrar la tarjeta" },
      { keys: "Alt+Shift+D", label: "Duplicar la tarjeta" },
    ],
  },
  {
    title: "Tarea abierta",
    items: [
      { keys: "Alt+S", label: "Guardar y cerrar (en una tarea nueva, crearla)" },
      { keys: "Alt+A", label: "Archivar la tarea" },
      { keys: "Ctrl+Enter", label: "Crear la tarea, guardar la descripción o enviar el comentario" },
      { keys: "Ctrl+V", label: "Adjuntar la imagen o los archivos del portapapeles" },
      { keys: "Ctrl+C", label: "Copiar la tarea como JSON (sin texto seleccionado)" },
      { keys: "Ctrl+V", label: "Pegar una tarea en JSON sobre esta (fuera de un campo de texto)" },
      { keys: "Alt+F10", label: "Ir a la barra de formato de la descripción (flechas para moverse, Esc para volver)" },
      { keys: "Ctrl+B", label: "Negrita (editor con barra)" },
      { keys: "Ctrl+I", label: "Cursiva (editor con barra)" },
      { keys: "Ctrl+U", label: "Subrayado (editor con barra)" },
      { keys: "↑ ↓ Enter", label: "Elegir persona o comando en la lista de «@» (también Tab)" },
      { keys: "Enter / F2", label: "Editar la subtarea con el foco" },
      { keys: "Enter", label: "Añadir la subtarea o guardar la que editas" },
      { keys: "Ctrl+Enter", label: "Guardar el comentario que editas" },
      { keys: "Esc", label: "Cancelar la edición del comentario" },
      { keys: "← →", label: "Imagen anterior o siguiente (a pantalla completa)" },
      { keys: "Esc", label: "Cerrar" },
    ],
  },
  {
    title: "Calendario",
    items: [
      { keys: "Alt+← → ↑ ↓", label: "Mover la tarea con el foco un día o una semana" },
      { keys: "Alt+Shift+← →", label: "En una tarea de varios días: cambiar solo su fecha límite" },
      { keys: "Ctrl+Z", label: "Deshacer el último cambio de fecha" },
    ],
  },
];

export function ShortcutsHelp({ onClose }: { onClose: () => void }) {
  const t = useT();
  return (
    <Modal open onClose={onClose} title={t("Atajos de teclado")} size="md">
      <div className="space-y-5">
        {GROUPS.map((g) => (
          <section key={g.title}>
            <div className="mb-1 grid grid-cols-[1fr_7rem_5rem] items-center gap-x-3 text-xs font-medium text-slate-500">
              <h3>{t(g.title)}</h3>
              <span>Windows / Linux</span>
              <span>Mac</span>
            </div>
            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {g.items.map((it) => (
                <li key={it.keys + it.label} className="grid grid-cols-[1fr_7rem_5rem] items-center gap-x-3 py-1.5 text-sm">
                  <span>{t(it.label)}</span>
                  <Keys>{keysText(it.keys, false, t)}</Keys>
                  <Keys>{keysText(it.keys, true, t)}</Keys>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </Modal>
  );
}

/** Tecla tal como se enseña; «Espacio» y «clic» son lo único con nombre y se traducen («Space», «click»). */
function keysText(keys: string, mac: boolean, t: T): string {
  return shortcutLabel(keys, mac).replace("Espacio", t("Espacio")).replace("clic", t("clic"));
}

function Keys({ children }: { children: string }) {
  return (
    <kbd className="w-fit rounded border border-slate-300 bg-slate-50 px-1.5 py-0.5 font-sans text-xs text-slate-700 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200">
      {children}
    </kbd>
  );
}
