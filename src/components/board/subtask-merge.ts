import type { SubtaskInfo } from "@/lib/types";

// Reglas puras del refresco en vivo de las subtareas del detalle (liveSubtasks.ts).

export const sameSubtasks = (a: readonly SubtaskInfo[], b: readonly SubtaskInfo[]): boolean =>
  a.length === b.length && a.every((s, i) => s.id === b[i]!.id && s.title === b[i]!.title && s.done === b[i]!.done && s.position === b[i]!.position);

/**
 * La lista del servidor (`fresh`) sobre la que se ve (`shown`): manda la del servidor, salvo en la que se está renombrando
 * (`editingId`). Esa conserva el título sobre el que se escribe (con el nuevo debajo, salir del campo sin tocar nada
 * guardaría el anterior y desharía el cambio de la otra persona) y, si la han borrado, sigue en su sitio hasta terminar:
 * al guardarla se dice que ya no existe y se puede copiar lo escrito.
 */
export function mergeSubtasks(shown: readonly SubtaskInfo[], fresh: readonly SubtaskInfo[], editingId: string | null): SubtaskInfo[] {
  const editing = editingId ? shown.find((s) => s.id === editingId) : undefined;
  if (!editing) return [...fresh];
  if (fresh.some((s) => s.id === editing.id)) return fresh.map((s) => (s.id === editing.id ? { ...s, title: editing.title } : s));
  const at = fresh.findIndex((s) => s.position > editing.position);
  return at < 0 ? [...fresh, editing] : [...fresh.slice(0, at), editing, ...fresh.slice(at)];
}

/**
 * Cómo estaban las subtareas al abrir el detalle (`base`), con los cambios ajenos que acaban de llegar (de `shown` a
 * `next`): así lo que queda distinto es solo lo hecho aquí («Cerrar sin guardar» no pregunta por lo de otra persona).
 */
export function rebaseSubtasks(base: readonly SubtaskInfo[], shown: readonly SubtaskInfo[], next: readonly SubtaskInfo[]): SubtaskInfo[] {
  const before = new Map(shown.map((s) => [s.id, s]));
  const opened = new Map(base.map((s) => [s.id, s]));
  const arrived = new Set(next.map((s) => s.id));
  const out: SubtaskInfo[] = [];
  for (const s of next) {
    const was = before.get(s.id);
    const then = opened.get(s.id);
    if (!was) out.push(s);
    // Sin `then`, se creó aquí: sigue sin contar entre las que había.
    else if (then) out.push({ id: s.id, title: s.title !== was.title ? s.title : then.title, done: s.done !== was.done ? s.done : then.done, position: s.position !== was.position ? s.position : then.position });
  }
  // Las borradas aquí siguen entre las que había al abrir.
  for (const s of base) if (!before.has(s.id) && !arrived.has(s.id)) out.push(s);
  return out;
}
