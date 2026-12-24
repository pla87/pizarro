import { undoEntry } from "@/actions/undo";
import { assignedNoticeText } from "@/lib/column-assign-core";
import type { useConfirm } from "../ui/ConfirmDialog";
import { undoneText } from "../undo-text";
import { undoAsking } from "../undoAsking";
import type { T } from "@/i18n/shared";

/** Lo que el servidor puso a las tarjetas que entraron en una columna «Asignación a persona» (AssignedPatch). */
type Assigned = { id: string; assigneeId: string; dueDate: string | null };

interface NoticeContext {
  users: readonly { id: string; name: string }[];
  today: string;
  locale: string;
  t: T;
  toast: (message: string, kind?: "success" | "error" | "undo", action?: { label: string; onClick: () => void }) => void;
  confirm: ReturnType<typeof useConfirm>;
  track: <R>(p: Promise<R>) => Promise<R>;
  refresh: () => void;
}

/**
 * Tras mover tarjetas a una columna «Asignación a persona» (arrastrar, Alt+flechas, «Mover a…»): «Asignada a Ana · vence el
 * 27 nov», con «Deshacer» (`undoId`: la entrada del movimiento, que devuelve también el responsable y la fecha de antes).
 * Así no pasa inadvertido que la tarjeta ha cambiado de manos. `moved`: cuántas tarjetas se movieron (por defecto, las
 * asignadas; ver assignedNoticeText). Devuelve si ha avisado (si no, quien llama da su aviso).
 */
export function showAssignedNotice(assigned: readonly Assigned[], undoId: string | undefined, ctx: NoticeContext, moved = assigned.length): boolean {
  const message = assignedNoticeText(assigned, moved, ctx);
  if (message === null) return false;
  const { t } = ctx;
  const undo = undoId
    ? {
        label: t("Deshacer"),
        onClick: () => void undoAsking((entryId) => ctx.track(undoEntry(undoId, !!entryId)), ctx.confirm).then((res) => {
          if (!res) return;
          if (!res.ok) return ctx.toast(res.error, "error");
          ctx.toast(undoneText(t, res.data), "undo");
          ctx.refresh();
        }),
      }
    : undefined;
  ctx.toast(message, "undo", undo);
  return true;
}
