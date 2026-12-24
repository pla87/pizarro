"use server";

import { revalidatePath } from "next/cache";
import { runAction } from "@/lib/action";
import { describeAction } from "@/lib/action-context";
import { dismissClockJumps } from "@/lib/clock-watch";
import { requireAdmin } from "@/lib/session";

/** Quita el aviso de que el reloj del servidor ha dado un salto, para todos los administradores. */
export async function dismissClockNotice() {
  return runAction({ name: "clockNotice.dismiss" }, async () => {
    await requireAdmin();
    await dismissClockJumps();
    describeAction("Quitó el aviso del reloj del servidor");
    revalidatePath("/admin", "layout");
  });
}
