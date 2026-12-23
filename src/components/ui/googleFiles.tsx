"use client";

import { FileSpreadsheet, FileText, Presentation } from "lucide-react";
import type { GoogleFileKind } from "@/lib/google-files";
import { cn } from "./cn";

/** Icono de cada tipo de archivo de Google, con el color de su aplicación. */
export function GoogleFileIcon({ kind, size, className }: { kind: GoogleFileKind; size: number; className?: string }) {
  if (kind === "GOOGLE_SHEET") return <FileSpreadsheet size={size} className={cn("text-emerald-600", className)} />;
  if (kind === "GOOGLE_SLIDES") return <Presentation size={size} className={cn("text-amber-500", className)} />;
  return <FileText size={size} className={cn("text-sky-600", className)} />;
}
