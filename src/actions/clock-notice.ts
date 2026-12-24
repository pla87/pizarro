"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { runAction } from "@/lib/action";
import { describeAction } from "@/lib/action-context";
import { dismissClockJumps } from "@/lib/clock-watch";
import { requireAdmin } from "@/lib/session";

/** Quita del aviso los saltos del reloj del servidor que se estaban viendo (`seen`), para todos los administradores. */
export async function dismissClockNotice(seen: { from: string; to: string }[]) {
  return runAction({ name: "clockNotice.dismiss", args: [seen] }, async () => {
    await requireAdmin();
    await dismissClockJumps(z.array(z.object({ from: z.string().max(40), to: z.string().max(40) })).max(10).parse(seen));
    describeAction("Quitó el aviso del reloj del servidor");
    revalidatePath("/admin", "layout");
  });
}
