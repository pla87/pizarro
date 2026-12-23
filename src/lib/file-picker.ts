/**
 * Valor de `accept` para que «Archivo» abra directamente los archivos. En Chrome de Android un selector sin `accept`
 * pregunta antes con qué app (Cámara, Videocámara o Archivos); con el tipo genérico va a Archivos y deja elegir
 * cualquiera. Antes de la 131, y en otros navegadores, ese valor limitaría lo que se puede elegir: "" (sin tocar).
 */
export function filesOnlyAccept(userAgent: string): string {
  const chrome = /Android/i.test(userAgent) ? Number(/\bChrome\/(\d+)/.exec(userAgent)?.[1] ?? 0) : 0;
  return chrome >= 131 ? "application/octet-stream" : "";
}

/** `onClick` de un `<input type="file">` que admite cualquier archivo: se ejecuta antes de abrirse el selector. */
export function openFilesDirectly(e: { currentTarget: HTMLInputElement }): void {
  e.currentTarget.accept = filesOnlyAccept(navigator.userAgent);
}
