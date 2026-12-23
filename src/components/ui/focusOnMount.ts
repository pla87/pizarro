/** `ref` de un mensaje que sustituye a un formulario: recibe el foco al aparecer, y así el lector de pantalla lo lee. */
export const focusOnMount = (el: HTMLElement | null) => el?.focus();
