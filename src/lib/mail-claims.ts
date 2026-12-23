import "server-only";
import { Prisma } from "@/generated/prisma/client";
import { db } from "./db";

/**
 * Reservas de los envíos periódicos (resumen diario e informe semanal) que aún no han empezado a enviarse. El día se
 * reserva en su fila antes de reunir los datos (dos procesos no mandan el mismo correo); si el proceso muere entonces, o la
 * base se corta y no se puede devolver, el correo se perdía hasta el día o la semana siguiente. Mientras tanto queda aquí
 * (AppState) qué había antes, y una pasada posterior la devuelve. Al ir a enviar se borra: lo enviado no se repite.
 */
type ClaimKind = "digest" | "report";
const PREFIX = "mailClaim:";
const keyOf = (kind: ClaimKind, id: string) => `${PREFIX}${kind}:${id}`;
/** Reunir los datos y dibujar el PDF no tarda tanto: una reserva más vieja es de un proceso que ya no está. */
const ABANDONED_MS = 30 * 60_000;

type Tx = Prisma.TransactionClient;
const move = (tx: Tx, kind: ClaimKind, id: string, from: Date | null, to: Date | null) =>
  kind === "digest"
    ? tx.user.updateMany({ where: { id, lastDigestAt: from }, data: { lastDigestAt: to } })
    : tx.reportSchedule.updateMany({ where: { projectId: id, lastSentAt: from }, data: { lastSentAt: to } });

/** Reserva el envío de `now` si nadie se adelantó. */
export async function claimMail(kind: ClaimKind, id: string, previous: Date | null, now: Date): Promise<boolean> {
  return db.$transaction(async (tx) => {
    if ((await move(tx, kind, id, previous, now)).count !== 1) return false;
    const value = JSON.stringify({ previous: previous?.toISOString() ?? null, at: now.toISOString() });
    await tx.appState.upsert({ where: { key: keyOf(kind, id) }, create: { key: keyOf(kind, id), value }, update: { value } });
    return true;
  });
}

/** Se va a enviar, o no hay que repetirlo (sin novedades, rechazado): la reserva queda como el último envío. */
export const keepClaim = async (kind: ClaimKind, id: string): Promise<void> => void (await db.appState.deleteMany({ where: { key: keyOf(kind, id) } }));

/** Devuelve la reserva para que salga en otra pasada. Si no se puede (la base no contesta), la devuelve `recoverClaims`. */
export async function returnClaim(kind: ClaimKind, id: string, previous: Date | null, now: Date): Promise<void> {
  await db.$transaction(async (tx) => {
    await move(tx, kind, id, now, previous);
    await tx.appState.deleteMany({ where: { key: keyOf(kind, id) } });
  }).catch((err) => console.error("[mail] no se pudo devolver la reserva de un envío; se devolverá en otra pasada", err));
}

/** Devuelve las reservas abandonadas (al empezar cada pasada). */
export async function recoverClaims(kind: ClaimKind, now: Date): Promise<number> {
  const rows = await db.appState.findMany({ where: { key: { startsWith: `${PREFIX}${kind}:` } }, select: { key: true, value: true } });
  let recovered = 0;
  for (const row of rows) {
    const { previous, at } = JSON.parse(row.value) as { previous: string | null; at: string };
    const age = now.getTime() - Date.parse(at);
    // Más de una hora en el futuro: el reloj estaba adelantado al reservarla.
    if (age < ABANDONED_MS && age > -60 * 60_000) continue;
    await db.$transaction(async (tx) => {
      const { count } = await tx.appState.deleteMany({ where: { key: row.key, value: row.value } });
      if (count) recovered += (await move(tx, kind, row.key.slice(PREFIX.length + kind.length + 1), new Date(at), previous ? new Date(previous) : null)).count;
    });
  }
  return recovered;
}
