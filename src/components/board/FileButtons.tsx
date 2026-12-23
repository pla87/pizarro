"use client";

import { Camera, ImagePlus } from "lucide-react";
import { useT } from "@/i18n/client";
import { openFilesDirectly } from "@/lib/file-picker";
import { filesFrom } from "./upload";

/** «Archivo» y, en el móvil, «Cámara»: el mismo orden y los mismos nombres en «Nueva tarea» y en el detalle. */
export function FileButtons({ className, iconSize, onFiles }: { className: string; iconSize: number; onFiles: (files: File[]) => void }) {
  const t = useT();
  const label = `${className} cursor-pointer has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-focus`;
  const pick = (e: React.ChangeEvent<HTMLInputElement>) => {
    onFiles(filesFrom(e.target.files));
    e.target.value = "";
  };
  return (
    <>
      <label className={label}>
        <ImagePlus size={iconSize} /> {t("Archivo")}
        <input type="file" multiple className="sr-only" onClick={openFilesDirectly} onChange={pick} />
      </label>
      <label className={`${label} sm:hidden`}>
        <Camera size={iconSize} /> {t("Cámara")}
        <input type="file" accept="image/*" capture="environment" className="sr-only" onChange={pick} />
      </label>
    </>
  );
}
