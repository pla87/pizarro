// Menciones @[Nombre](user:ID) dentro de los textos exportados: el id se cambia por la ref de persona del archivo
// al exportar y por el id del usuario emparejado (o por texto plano) al importar.
import { mentionRegex } from "../mentions";

export function mapMentions(text: string, fn: (name: string, id: string) => string): string {
  return text.replace(mentionRegex(), (_m, name: string, id: string) => fn(name, id));
}
