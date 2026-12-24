// Clave de reintento para las acciones que crean algo (tarea, comentario): una por intento de envío. Si la petición
// llega al servidor y la conexión se corta antes de la respuesta, reenviar el mismo contenido lleva la misma clave y
// el servidor no crea otra fila. Si cambia el contenido, o tras un éxito, la clave es nueva.

/** uuid v4; `crypto.randomUUID` solo existe en contextos seguros (https o localhost). */
export function newRetryKey(): string {
  const c = globalThis.crypto;
  if (typeof c?.randomUUID === "function") return c.randomUUID();
  const b = c.getRandomValues(new Uint8Array(16));
  b[6] = (b[6]! & 0x0f) | 0x40;
  b[8] = (b[8]! & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export type RetryKeys = {
  /** La clave del envío con este contenido: la misma mientras `content` no cambie y no se haya llamado a `done`. */
  keyFor: (content: unknown) => string;
  /** El envío acabó bien: el siguiente lleva clave nueva. */
  done: () => void;
};

export function retryKeys(): RetryKeys {
  let current: { sig: string; key: string } | null = null;
  return {
    keyFor(content) {
      const sig = JSON.stringify(content);
      if (!current || current.sig !== sig) current = { sig, key: newRetryKey() };
      return current.key;
    },
    done() {
      current = null;
    },
  };
}
