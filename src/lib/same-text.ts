// Buscar en la base un texto sin distinguir mayúsculas. Con `mode: "insensitive"`, Prisma usa el ILIKE de PostgreSQL, que
// no compara letra a letra: «%», «_» y «\\» tienen un significado propio. Los emails y los nombres pueden llevarlos, así que
// toda búsqueda por texto pasa por aquí. Sin «server-only»: lo usa también el script de reset-link.

/** El texto, para que ILIKE lo lea tal cual. */
export function likeLiteral(text: string): string {
  return text.replace(/[\\%_]/g, "\\$&");
}

/** Filtro de Prisma: el mismo texto, sin distinguir mayúsculas. */
export function sameText(text: string) {
  return { equals: likeLiteral(text), mode: "insensitive" as const };
}

/** ¿Es el mismo email? Sin distinguir mayúsculas ni los espacios de los extremos. */
export function sameEmail(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}
