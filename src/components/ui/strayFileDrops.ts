/**
 * En toda la aplicación: los archivos soltados donde nadie los recoge no los abre el navegador (se salía de Pizarro) y
 * `onStray` dice dónde se pueden soltar. Las tarjetas, los diálogos con zona de soltado, el editor y los campos de archivo los
 * gestionan ellos (`free`: no hay abierto ningún diálogo con zona de soltado, ver cardsAcceptFiles). Devuelve cómo quitarlo.
 */
export function installStrayFileDrops(free: () => boolean, onStray: () => void): () => void {
  // Una imagen de la propia página también se arrastra como archivo: soltarla sin querer no da aviso.
  let own = false;
  const start = () => {
    own = true;
  };
  const end = () => {
    own = false;
  };
  const stray = (e: DragEvent) => !e.defaultPrevented && free() && Array.from(e.dataTransfer?.types ?? []).includes("Files") && !(e.target instanceof Element && e.target.closest("input[type=file]:enabled"));
  const over = (e: DragEvent) => {
    if (!stray(e)) return;
    e.preventDefault();
    // Con «none» el navegador no diría que se ha soltado, y no se podría avisar.
    if (e.dataTransfer) e.dataTransfer.dropEffect = own ? "none" : "copy";
  };
  const drop = (e: DragEvent) => {
    if (!stray(e)) return;
    e.preventDefault();
    if (!own) onStray();
  };
  document.addEventListener("dragstart", start);
  document.addEventListener("dragend", end);
  document.addEventListener("dragover", over);
  document.addEventListener("drop", drop);
  return () => {
    document.removeEventListener("dragstart", start);
    document.removeEventListener("dragend", end);
    document.removeEventListener("dragover", over);
    document.removeEventListener("drop", drop);
  };
}
