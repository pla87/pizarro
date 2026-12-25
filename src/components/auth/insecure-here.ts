/**
 * Página abierta por http en una instalación con APP_URL en https: el navegador descarta la cookie de sesión (lleva
 * `Secure`) y, con la contraseña buena, se volvía al formulario sin decir nada. En localhost sí la guarda (contexto seguro).
 */
export function insecureHere(where: { protocol: string }, secureContext: boolean): boolean {
  return where.protocol === "http:" && !secureContext;
}
