// JSON.parse para lo que sube o pega una persona (hasta 5 MB). JSON.parse lee sin quejarse un texto de dos millones de listas
// una dentro de otra, o con un millón de objetos vacíos, y deja parado al servidor (o la pestaña) más de un segundo y con
// 300 MB ocupados. Antes de leerlo se cuentan, en una sola pasada, los objetos y listas que trae.

/** Objetos y listas: 5 MB de un tablero de verdad son menos de la mitad. */
const MAX_NODES = 250_000;

function tooMuch(s: string): boolean {
  let nodes = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c === 34) {
      // Hasta el cierre de la cadena: el primer `"` con un número par de barras delante.
      for (;;) {
        i = s.indexOf('"', i + 1);
        if (i < 0) return false; // sin cerrar: JSON.parse ya da el error
        let bars = 0;
        while (s.charCodeAt(i - 1 - bars) === 92) bars++;
        if (bars % 2 === 0) break;
      }
    } else if (c === 123 || c === 91) {
      if (++nodes > MAX_NODES) return true;
    }
  }
  return false;
}

/** Como JSON.parse (lanza si no es JSON), y también lanza con un texto demasiado cargado para leerlo. */
export function parseJson(s: string): unknown {
  if (tooMuch(s)) throw new SyntaxError("JSON demasiado cargado");
  return JSON.parse(s);
}
