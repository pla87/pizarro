// Cola en memoria por nombre (una sola instancia, como presence.ts): lo que lee un ajuste, lo compara y lo guarda va de
// uno en uno. Dos administradores que guardan a la vez: el segundo ve lo que ha dejado el primero (y su aviso, si lo hay).
const tails = new Map<string, Promise<unknown>>();

export async function inTurn<T>(name: string, fn: () => Promise<T>): Promise<T> {
  const before = tails.get(name) ?? Promise.resolve();
  const mine = before.then(fn, fn);
  const tail = mine.catch(() => {});
  tails.set(name, tail);
  try {
    return await mine;
  } finally {
    if (tails.get(name) === tail) tails.delete(name);
  }
}
