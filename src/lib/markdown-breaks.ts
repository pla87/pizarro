/** Un nodo del árbol de remark (mdast), lo justo para recorrerlo. */
interface MdNode {
  type: string;
  value?: string;
  children?: MdNode[];
}

/**
 * Saltos de línea tal como se escribieron: en Markdown, una línea debajo de otra sigue el mismo renglón. En un comentario,
 * escrito a mano con Intro en una caja de texto, cinco líneas de un pedido se veían como una frase seguida.
 * Complemento de remark: parte cada texto por sus saltos y pone un `break` (<br>) entre medias. El código no pasa por aquí
 * (no es un nodo de texto).
 */
export function remarkKeepBreaks() {
  const visit = (node: MdNode): void => {
    if (!node.children) return;
    node.children = node.children.flatMap((child) => {
      if (child.type !== "text" || !child.value?.includes("\n")) {
        visit(child);
        return [child];
      }
      return child.value.split("\n").flatMap((value, i): MdNode[] => [...(i ? [{ type: "break" }] : []), ...(value ? [{ type: "text", value }] : [])]);
    });
  };
  return (tree: MdNode) => visit(tree);
}
