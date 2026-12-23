/**
 * Mayús+↓/↑ en una tarjeta enfocada: amplía la selección a la tarjeta siguiente/anterior de su columna y le pasa el foco,
 * como en una lista de escritorio. El rango sale de la tarjeta donde se empezó (el ancla): al alejarse de ella se van
 * marcando las tarjetas; al volver hacia ella, la que se deja se desmarca, pero solo si la marcó este rango (lo que ya
 * estaba seleccionado antes se respeta). El ancla no se desmarca nunca. Reglas puras (tests/group-drag.test.ts, «extendRange»); el
 * estado del rango lo guarda Board.tsx entre pulsaciones.
 */
export interface SelectionRange {
  /** Tarjeta donde empezó el rango. */
  anchor: string;
  /** Tarjeta con el foco (el extremo que se mueve). */
  focus: string;
  /** Las que ha marcado este rango (las únicas que puede desmarcar al volver). */
  added: ReadonlySet<string>;
  /**
   * Tarjeta que tenía el foco en el último paso mientras el foco va de camino a `focus` (Board.tsx lo pone si no pudo
   * enfocarla al momento). Una pulsación que llegue desde ella antes de que el foco cambie (tecla mantenida, CPU lenta)
   * sigue el rango desde `focus`: si no, empezaba otro y la pulsación se perdía.
   */
  leaving?: string;
}

export interface RangeStep {
  range: SelectionRange;
  select: string[];
  deselect: string[];
  /** Tarjeta que recibe el foco (la de partida si no hay más en esa dirección). */
  focus: string;
}

/**
 * Un paso de Mayús+flecha desde `from` en `list` (las tarjetas que se ven en su columna, en orden). El rango anterior
 * sigue si la tarjeta de partida es su extremo y sigue seleccionada; si no (se ha movido el foco a mano, se ha vaciado la
 * selección…), empieza otro con `from` de ancla, y `from` se marca si no lo estaba. `null` si `from` no está en la lista.
 */
export function extendRange(list: readonly string[], prev: SelectionRange | null, start: string, dir: -1 | 1, selected: ReadonlySet<string>): RangeStep | null {
  const from = prev?.leaving !== undefined && prev.leaving === start ? prev.focus : start;
  const i = list.indexOf(from);
  if (i < 0) return null;
  const select: string[] = [];
  const deselect: string[] = [];
  let range: SelectionRange;
  if (prev && prev.focus === from && selected.has(from) && list.includes(prev.anchor)) range = prev;
  else {
    range = { anchor: from, focus: from, added: new Set(selected.has(from) ? [] : [from]) };
    if (!selected.has(from)) select.push(from);
  }
  const next = list[i + dir];
  if (next === undefined) return { range, select, deselect, focus: from };
  const added = new Set(range.added);
  const a = list.indexOf(range.anchor);
  // Hacia fuera del ancla (o desde ella): se marca la siguiente. Hacia el ancla: se desmarca la que se deja.
  if (i === a || Math.sign(i - a) === dir) {
    if (!selected.has(next)) {
      select.push(next);
      added.add(next);
    }
  } else {
    if (added.has(from)) {
      deselect.push(from);
      added.delete(from);
    }
    // Dentro del rango ya debería estarlo; si se desmarcó a mano, se vuelve a marcar.
    if (!selected.has(next)) {
      select.push(next);
      added.add(next);
    }
  }
  return { range: { anchor: range.anchor, focus: next, added }, select, deselect, focus: next };
}

/**
 * Mayús+clic en `to`: selecciona de la tarjeta de partida (la última marcada con la casilla o Espacio, o el ancla del rango
 * en curso) hasta ella. Otro Mayús+clic cambia el extremo del mismo rango: las que quedan fuera se desmarcan, pero solo si
 * las había marcado él. Sin partida en esta lista (nada marcado, u otra columna), marca `to` y pasa a ser la de partida.
 */
export function rangeTo(list: readonly string[], prev: SelectionRange | null, to: string, selected: ReadonlySet<string>): RangeStep | null {
  const i = list.indexOf(to);
  if (i < 0) return null;
  const a = prev && selected.has(prev.anchor) ? list.indexOf(prev.anchor) : -1;
  if (!prev || a < 0) return { range: { anchor: to, focus: to, added: new Set(selected.has(to) ? [] : [to]) }, select: selected.has(to) ? [] : [to], deselect: [], focus: to };
  const inside = new Set(list.slice(Math.min(a, i), Math.max(a, i) + 1));
  const select = [...inside].filter((id) => !selected.has(id));
  const deselect = [...prev.added].filter((id) => !inside.has(id) && selected.has(id));
  const added = new Set([...prev.added].filter((id) => inside.has(id)).concat(select));
  return { range: { anchor: prev.anchor, focus: to, added }, select, deselect, focus: to };
}
