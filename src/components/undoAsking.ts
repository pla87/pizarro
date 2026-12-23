import type { undoChecked } from "@/actions/undo";
import type { useConfirm } from "./ui/ConfirmDialog";

type Checked = Awaited<ReturnType<typeof undoChecked>>;
type Applied = NonNullable<Extract<Checked, { ok: true }>["data"]["applied"]>;

/**
 * Deshace o rehace y, si otra persona cambió después lo mismo, pregunta antes (el servidor no aplica nada hasta que se
 * acepta): lo usan ↶ ↷, los avisos con «Deshacer» y el calendario. `call` recibe el id de la entrada confirmada. Devuelve
 * lo aplicado, el error, o null si se ha preferido no seguir.
 */
export async function undoAsking(
  call: (confirmEntryId?: string) => Promise<Checked>, confirm: ReturnType<typeof useConfirm>,
): Promise<{ ok: true; data: Applied } | Extract<Checked, { ok: false }> | null> {
  let res = await call();
  const conflict = res.ok ? res.data.conflict : undefined;
  if (conflict) {
    if (!(await confirm({ title: conflict.title, message: conflict.message, confirmLabel: conflict.confirmLabel, danger: conflict.danger }))) return null;
    res = await call(conflict.entryId);
  }
  if (!res.ok) return res;
  return res.data.applied ? { ok: true, data: res.data.applied } : null;
}
