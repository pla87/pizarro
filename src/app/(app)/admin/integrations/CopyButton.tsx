"use client";

import { Check, Copy } from "lucide-react";
import { useState } from "react";
import { copyText } from "@/components/ui/clipboard";
import { useToast } from "@/components/ui/Toast";
import { useT } from "@/i18n/client";

/** Botón «Copiar» de un valor de Integraciones (direcciones, dominio, plantillas de WhatsApp). `label`: qué se copia. */
export function CopyButton({ label, value }: { label: string; value: string }) {
  const t = useT();
  const toast = useToast();
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    if (!(await copyText(value))) return toast(t("No se pudo copiar. Selecciónala y cópiala a mano."), "error");
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  return (
    <button type="button" className="btn-secondary px-2 py-1 text-xs" onClick={copy} aria-label={t("Copiar") + " " + label}>
      {copied ? <Check size={13} /> : <Copy size={13} />} {copied ? t("Copiada") : t("Copiar")}
    </button>
  );
}
