/**
 * Viñetas que ponen los programas al copiar una lista, para usar dentro de `[…]` en una expresión regular (el guion, primero):
 * Notas de Apple («⁃»), Word («•», «◦», «▪»), Google Docs («●», «○», «■»), WhatsApp y texto a mano («-», «*», «–»).
 */
export const BULLETS = "-*+•·‣⁃◦▪▫●○■□–—";
/**
 * Casilla dibujada (Google Docs, Notas), en una expresión regular: sin marcar («☐», y «❏» y las suyas, las de las listas con
 * casillas de viñeta) y marcada («☑», «☒»). La que sale como emoji («☑️») lleva detrás un carácter invisible, que también se quita.
 */
export const BOX = "[☐❏❐❑❒☑☒][\\ufe0e\\ufe0f]?";
/** ¿Está marcada la casilla con la que empieza el texto? null si no empieza por una. */
export const boxChecked = (text: string): boolean | null => {
  const m = /^\s*([☐❏❐❑❒☑☒])/.exec(text);
  return m ? m[1] === "☑" || m[1] === "☒" : null;
};

/** Carácter invisible que hace de texto de una casilla vacía al pintarla (`emptyBoxes`). */
export const BOX_FILLER = "\u200b";

/**
 * Casillas sin texto («- [ ]»: una lista preparada para rellenarla luego). Para Markdown solo es casilla si le sigue algo:
 * se veía «[ ]» y, al abrir el editor, la última se quedaba en texto y la de debajo perdía la suya. Aquí llevan detrás un
 * espacio (lo que necesita el editor) y `filler` (lo que necesitan las vistas: `BOX_FILLER`). El código, tal cual.
 */
export function emptyBoxes(markdown: string, filler = ""): string {
  let fence = "";
  return markdown.replace(/^[ \t>]*(`{3,}|~{3,})([^\n]*)$|^((?:[ \t]|>)*(?:[-*+]|\d{1,9}[.)])[ \t]+\[[ xX]\])[ \t]*$/gm, (line, ticks: string | undefined, info: string, box: string) => {
    if (ticks) {
      if (!fence) fence = ticks[0] === "`" && info.includes("`") ? "" : ticks;
      else if (ticks.startsWith(fence) && !info.trim()) fence = "";
      return line;
    }
    return fence ? line : `${box} ${filler}`;
  });
}
