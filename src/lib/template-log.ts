import type { TemplateKindValue } from "@/lib/constants";
import type { Label } from "@/lib/undo-label";

const KIND_LOG: Record<TemplateKindValue, string> = {
  HEADER: "cabecera de release",
  FOOTER: "pie de release",
  PLAN_HEADER: "cabecera del plan para IA",
  PLAN_FOOTER: "pie del plan para IA",
};

/** Tipo de plantilla para los mensajes de Logs (plantilla anidada: se traduce al leerla). */
export function templateKindLog(kind: TemplateKindValue): Label {
  return { k: KIND_LOG[kind] };
}
