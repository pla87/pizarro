// ¿Está libre el puerto? Se mira antes de las tareas de arranque: con otro Pizarro ya en marcha, el segundo `npm start`
// cambiaba el código de /setup (el de la primera terminal dejaba de valer) y luego fallaba con un error técnico.
import { createServer } from "node:net";

/** null si se puede abrir; si no, el código del error («EADDRINUSE», «EACCES»…). */
export function portProblem(port, host) {
  return new Promise((resolve) => {
    const probe = createServer();
    probe.once("error", (err) => resolve(err.code ?? "ERROR"));
    probe.listen({ port, ...(host ? { host } : {}) }, () => probe.close(() => resolve(null)));
  });
}

/** Qué decir en la terminal. */
export function portProblemText(code, port) {
  if (code === "EADDRINUSE") return `El puerto ${port} ya está en uso: puede que Pizarro ya esté en marcha en otra terminal (ábrelo en el navegador). Para arrancar otro, cambia PORT en .env.`;
  if (code === "EACCES") return `No hay permiso para abrir el puerto ${port} (los menores de 1024 suelen pedir administrador). Cambia PORT en .env.`;
  return `No se puede abrir el puerto ${port} (${code}). Revisa PORT y HOSTNAME en .env.`;
}
