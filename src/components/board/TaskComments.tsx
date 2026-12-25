"use client";

import { ChevronUp, Loader2, Pencil, Reply, Send, X } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { addComment, deleteComment, editComment, getOlderComments, getRecentComments } from "@/actions/tasks";
import { useIntlLocale, useT } from "@/i18n/client";
import { isOffline, subscribeConnection } from "@/lib/connection";
import { formatDate } from "@/lib/format";
import { mentionsToPlain } from "@/lib/mentions";
import type { CommentInfo, TaskDetail, TaskLinkInfo, UserOption } from "@/lib/types";
import { Avatar } from "../ui/Avatar";
import { Markdown } from "../ui/Markdown";
import { MentionTextarea, type MentionCommand } from "../ui/MentionTextarea";
import { useConfirm } from "../ui/ConfirmDialog";
import { useToast } from "../ui/Toast";
import { useBoard } from "./context";
import { commentDraftKey, purgeExpiredCommentDrafts, readCommentDraft, readCommentEditDraft, saveCommentDraft, saveCommentEditDraft, storedRetryKeys, type CommentDraft, type CommentEditDraft } from "./drafts";
import { REMOTE_CHANGE_EVENT, touchesComments, type RemoteChange } from "./remoteChange";
import { actionThrowResult } from "@/lib/stale-action";
import { isBefore, mergeComments } from "./comment-list";
import { useTypedText } from "./typedText";
import { applyFirstPage } from "@/lib/comment-refresh";
import { textHash } from "@/lib/text-version";
import { CopyMine, NOTICE_BOX, VersionChoiceNotice } from "../ui/EditConflictNotice";
import { focusIsLost, focusWhenGone } from "../ui/keep-focus";
import { cutText } from "@/lib/graphemes";

/** Igual que en el servidor (tasks.ts): el texto guardado, con las menciones completas. */
const MAX_COMMENT = 10_000;
/** Espera tras un aviso del canal en vivo antes de pedir los comentarios (se agrupan los seguidos). */
const LIVE_DELAY_MS = 250;

type ReplyTarget = NonNullable<CommentDraft["replyTo"]>;
const replyTargetOf = (c: CommentInfo): ReplyTarget => ({ id: c.id, authorName: c.authorName, body: c.body });

/** Caja de comentario a la vista de cada tarea: le llega el texto ya enviado, para vaciarse. */
type OpenBox = (sentBody: string) => void;
const openBoxes = new Map<string, OpenBox>();

// Una vez por carga de la página: fuera los borradores de comentario caducados de cualquier tarea.
let purged = false;

/** Comentarios de la tarea, con respuestas (un solo nivel: las respuestas salen sangradas bajo su comentario). */
export function Comments({ taskId, detail, setDetail, users, onGoogle, editDirtyRef }: {
  taskId: string;
  detail: TaskDetail | null;
  setDetail: React.Dispatch<React.SetStateAction<TaskDetail | null>>;
  users: UserOption[];
  onGoogle: (kind: MentionCommand) => Promise<TaskLinkInfo | null>;
  /** ¿Hay un comentario en edición con cambios sin guardar? (cerrar el detalle con él pide confirmación). */
  editDirtyRef?: React.MutableRefObject<(() => boolean) | null>;
}) {
  const t = useT();
  const locale = useIntlLocale();
  const board = useBoard();
  const toast = useToast();
  const confirm = useConfirm();
  const me = board.currentUserId;
  const offline = useSyncExternalStore(subscribeConnection, isOffline, () => false);
  // Borrador local (por usuario y tarea): lo escrito y no enviado vuelve al abrir otra vez la tarea.
  const [initialDraft] = useState(() => {
    if (!purged) {
      purged = true;
      purgeExpiredCommentDrafts();
    }
    return readCommentDraft(me, taskId);
  });
  const [text, setTextState] = useState(initialDraft?.text ?? "");
  const [replyTo, setReplyToState] = useState<ReplyTarget | null>(initialDraft?.replyTo ?? null);
  const [sending, setSending] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  // El comentario en edición, también con borrador: al volver, el editor sale abierto con lo escrito.
  const [editing, setEditingState] = useState<CommentEditDraft | null>(() => readCommentEditDraft(me, taskId));
  const setEditing = (next: CommentEditDraft | null) => {
    setEditingState(next);
    const saved = comments.find((c) => c.id === next?.id)?.body;
    saveCommentEditDraft(me, taskId, next && next.text.trim() !== saved ? next : null);
  };
  /** Abierto aquí con «Editar» (no recuperado de un borrador): solo entonces el editor se lleva el foco. */
  const [openedHere, setOpenedHere] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const comments = detail?.comments ?? [];
  // Edición con cambios: el texto escrito difiere del guardado (sin contar espacios al principio o al final, como al guardar).
  const editDirtyLatest = useRef<() => boolean>(() => false);
  const edited = editing ? comments.find((c) => c.id === editing.id && !c.deleted) : undefined;
  const editTyped = !!editing && textHash(editing.text) !== editing.base;
  // El comentario de lo escrito no está en la lista: es de los de «Ver anteriores», o se ha borrado.
  const editedLost = !detail || !editTyped || edited ? null : detail.olderComments > 0 && comments[0] && isBefore(editing, comments[0]) ? "older" : "deleted";
  // Al cargar, un borrador igual a lo guardado (se guardó desde otra pestaña) ya no hace falta.
  const [checked, setChecked] = useState(false);
  if (detail && !checked) {
    setChecked(true);
    if (edited && editing?.text.trim() === edited.body) setEditingState(null);
  }
  // Editor abierto sin haber escrito nada: si el comentario cambia, enseña el texto nuevo (con cambios propios, se elige).
  if (editing && edited && !editTyped && editing.text !== edited.body) {
    setEditingState({ ...editing, text: edited.body, base: textHash(edited.body) });
  }
  useEffect(() => {
    editDirtyLatest.current = () => !!editing && (edited ? editing.text.trim() !== edited.body : editedLost === "deleted");
  });
  useEffect(() => {
    if (!editDirtyRef) return;
    editDirtyRef.current = () => editDirtyLatest.current();
    return () => {
      editDirtyRef.current = null;
    };
  }, [editDirtyRef]);
  useTypedText(() => [mentionsToPlain(text), editing && editDirtyLatest.current() && mentionsToPlain(editing.text)]);
  const older = detail?.olderComments ?? 0;
  // Respuestas por comentario raíz. Una respuesta cuyo comentario aún no se ha cargado sale suelta, con un aviso.
  const ids = new Set(comments.map((c) => c.id));
  const roots = comments.filter((c) => !c.parentId || !ids.has(c.parentId));
  const repliesOf = (id: string) => comments.filter((c) => c.parentId === id);

  // Clave de reintento: el mismo envío (mismo texto y respuesta) tras un fallo de red lleva la misma clave, también al volver a
  // abrir la tarea o recargar con el borrador.
  const [retry] = useState(() => storedRetryKeys(commentDraftKey(me, taskId)));
  // Cada cambio se guarda al momento: recargar o cerrar el detalle justo después no lo pierde.
  const draftRef = useRef<CommentDraft>({ text, replyTo });
  const persist = (next: CommentDraft) => {
    draftRef.current = next;
    saveCommentDraft(me, taskId, next);
    if (!next.text.trim()) retry.done();
  };
  const setText = (v: string | ((prev: string) => string)) => {
    const value = typeof v === "function" ? v(draftRef.current.text) : v;
    persist({ ...draftRef.current, text: value });
    setTextState(value);
  };
  const setReplyTo = (c: ReplyTarget | null) => {
    persist({ ...draftRef.current, replyTo: c });
    setReplyToState(c);
  };

  // --- Al día con los demás: el canal en vivo avisa de comentarios nuevos, editados o borrados en esta tarea. ---
  const detailRef = useRef(detail);
  useLayoutEffect(() => {
    detailRef.current = detail;
  }, [detail]);
  // Cuenta los cambios propios en curso o recién hechos: un refresco que empezó antes no pisa lo que ya se ve.
  const localChanges = useRef(0);
  // Comentarios propios enviados que aún no han llegado en una lista del servidor: no sirven para saber si la primera
  // página enlaza con lo que ya se ve (otra persona pudo comentar justo antes; ver applyFirstPage).
  const unlisted = useRef(new Set<string>());
  // Pide un refresco (lo usa también «Enviar»).
  const requestRefresh = useRef<(delay: number) => void>(() => {});
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let alive = true;
    // Solo la primera página, la que trae el detalle al abrirse: lo nuevo siempre cae en ella. Lo cargado con «Ver
    // anteriores» no se relee (con cada aviso se pedían todos los cargados, hasta 1000); un comentario antiguo editado o
    // borrado por otra persona se ve al volver a abrir la tarea.
    const refresh = async () => {
      if (!detailRef.current) return;
      const unlistedNow = new Set(unlisted.current);
      const stamp = localChanges.current;
      const res = await getRecentComments(taskId).catch(() => null);
      if (!alive || !res?.ok) return;
      if (stamp !== localChanges.current) {
        // Mientras tanto se cambió algo aquí: se vuelve a pedir con lo de ahora.
        clearTimeout(timer);
        timer = setTimeout(refresh, LIVE_DELAY_MS);
        return;
      }
      // Lo enviado aquí antes de pedir ya está en la lista (o lo borró otra persona): desde ahora vale como cursor.
      unlisted.current.clear();
      setDetail((cur) => {
        if (!cur) return cur;
        // Lo anterior a la página (cargado con «Ver anteriores») se conserva; desde ella manda el servidor.
        const next = applyFirstPage(cur, res.data, (id) => !unlistedNow.has(id));
        return { ...cur, ...next, commentCount: res.data.commentCount };
      });
      board.patchTask(taskId, () => ({ commentCount: res.data.commentCount }));
    };
    requestRefresh.current = (delay) => {
      clearTimeout(timer);
      timer = setTimeout(() => void refresh(), delay);
    };
    const onChange = (e: Event) => {
      if (!touchesComments((e as CustomEvent<RemoteChange>).detail, taskId)) return;
      requestRefresh.current(LIVE_DELAY_MS);
    };
    window.addEventListener(REMOTE_CHANGE_EVENT, onChange);
    return () => {
      alive = false;
      clearTimeout(timer);
      requestRefresh.current = () => {};
      window.removeEventListener(REMOTE_CHANGE_EVENT, onChange);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [taskId]);
  /** Envuelve un cambio propio (enviar, editar, borrar) para que un refresco en vivo a medias no lo deshaga. */
  const local = async <T,>(p: Promise<T>): Promise<T> => {
    localChanges.current++;
    try {
      return await p;
    } finally {
      localChanges.current++;
    }
  };

  const loadOlder = async (button: HTMLElement) => {
    const first = comments[0];
    if (!first || loadingOlder) return;
    // Con todos cargados, el botón se va: el foco pasa al primero.
    const area = button.closest("section");
    focusWhenGone(button, () => area?.querySelector<HTMLElement>("[data-comment-id] button") ?? input.current);
    setLoadingOlder(true);
    const res = await board.track(getOlderComments(taskId, { createdAt: first.createdAt, id: first.id })).catch((e) => actionThrowResult(e, t));
    setLoadingOlder(false);
    if (!res.ok) return toast(res.error, "error");
    // Los que ya se tienen (p. ej. llegados en vivo) conservan su versión.
    setDetail((d) => (d ? { ...d, comments: mergeComments(res.data.comments, d.comments), olderComments: res.data.olderComments } : d));
  };

  /** Quita de la caja el texto que ya se ha enviado. */
  const takeSent = (body: string) => {
    // La caja sigue editable durante el envío: lo añadido mientras tanto detrás del texto enviado se conserva (sin el
    // enviado, para no duplicarlo al reenviar), y si se reescribió entero se deja tal cual.
    const current = draftRef.current.text.trimStart();
    if (!current.startsWith(body)) return;
    const rest = current.slice(body.length).trimStart();
    persist({ text: rest, replyTo: null });
    setTextState(rest);
    setReplyToState(null);
  };
  // Con la tarea cerrada y vuelta a abrir antes de la respuesta, la caja que se ve es otra: es ella la que se vacía.
  useEffect(() => {
    const box: OpenBox = (body) => {
      takeSent(body);
      requestRefresh.current(0);
    };
    openBoxes.set(taskId, box);
    return () => {
      if (openBoxes.get(taskId) === box) openBoxes.delete(taskId);
    };
  });
  const send = async () => {
    const body = text.trim();
    if (!body || sending) return;
    if (body.length > MAX_COMMENT) return toast(t("El comentario es demasiado largo."), "error");
    setSending(true);
    const byKeys = !!document.activeElement?.matches("button:focus-visible");
    // Al terminar se relee la primera página: así llegan también los comentarios que otras personas enviaron a la vez
    // (anteriores al nuestro) aunque su aviso en vivo se cruce con el envío.
    const key = retry.keyFor({ taskId, body, parent: replyTo?.id ?? null });
    const res = await local(board.track(addComment(taskId, body, replyTo?.id ?? null, key)).catch((e) => actionThrowResult(e, t)));
    setSending(false);
    // Si falla, el texto (y su borrador) se quedan para reintentar.
    if (!res.ok) return toast(res.error, "error");
    retry.done();
    (openBoxes.get(taskId) ?? takeSent)(body);
    // Reenviado tras perderse la respuesta, puede estar ya en la lista.
    const more = detailRef.current?.comments.some((c) => c.id === res.data.id) ? 0 : 1;
    if (more) unlisted.current.add(res.data.id);
    // Con el teclado, el botón se apaga al quedarse el campo vacío: el foco vuelve al campo. Con el dedo no (saldría el teclado).
    if (byKeys && focusIsLost()) input.current?.focus({ preventScroll: true });
    // En su sitio por fecha (no al final): puede haber comentarios de otras personas posteriores que ya llegaron.
    setDetail((d) => (d ? { ...d, comments: mergeComments(d.comments, [res.data]), commentCount: d.commentCount + more } : d));
    board.patchTask(taskId, (t) => ({ commentCount: t.commentCount + more }));
    requestRefresh.current(0);
  };

  /** «Editar»: con otro comentario a medio editar (también uno aún sin cargar), pregunta antes de descartarlo. */
  const openEdit = async (c: CommentInfo) => {
    if ((editDirtyLatest.current() || editedLost === "older") && !(await confirm({
      title: t("Cambios sin guardar"),
      message: t("Estás editando otro comentario y tiene cambios sin guardar. ¿Descartarlos y editar este?"),
      confirmLabel: t("Descartar cambios"),
      cancelLabel: t("Seguir editando"),
      danger: true,
    }))) return;
    setOpenedHere(true);
    setEditing({ id: c.id, createdAt: c.createdAt, text: c.body, base: textHash(c.body) });
  };

  const remove = async (c: CommentInfo, button: HTMLElement) => {
    if (!(await confirm({ title: t("Borrar comentario"), message: t("¿Borrar este comentario?"), confirmLabel: t("Borrar"), danger: true }))) return;
    // El foco, al comentario siguiente, al anterior o, si no queda ninguno, a la caja de escribir.
    const all = [...(button.closest("section")?.querySelectorAll<HTMLElement>("[data-comment-id]") ?? [])];
    const at = all.findIndex((el) => el.dataset.commentId === c.id);
    focusWhenGone(button, () => [...all.slice(at + 1), ...all.slice(0, Math.max(0, at)).reverse()].find((el) => el.isConnected)?.querySelector<HTMLElement>("button") ?? input.current);
    const res = await local(board.track(deleteComment(c.id)));
    if (!res.ok) return toast(res.error, "error");
    const { soft, removed } = res.data;
    setDetail((d) => {
      if (!d) return d;
      // Con respuestas, el comentario se queda como «Comentario borrado»; si no, desaparece (y su marcador, si era la última respuesta).
      if (soft) return { ...d, commentCount: Math.max(0, d.commentCount - 1), comments: d.comments.map((x) => (x.id === c.id ? { ...x, body: "", authorId: null, authorName: null, deleted: true } : x)) };
      const gone = new Set(removed);
      const unloaded = removed.filter((id) => id && !d.comments.some((x) => x.id === id)).length;
      return { ...d, commentCount: Math.max(0, d.commentCount - 1), olderComments: Math.max(0, d.olderComments - unloaded), comments: d.comments.filter((x) => !gone.has(x.id)) };
    });
    if (replyTo?.id === c.id) setReplyTo(null);
    if (editing?.id === c.id) setEditing(null);
    board.patchTask(taskId, (t) => ({ commentCount: Math.max(0, t.commentCount - 1) }));
  };

  /** Guarda la edición sobre el texto que se vio (`base`); devuelve `false` si el comentario había cambiado (sale el aviso). */
  const saveEdit = async (base = editing?.base): Promise<boolean | void> => {
    if (!editing || savingEdit) return;
    const original = comments.find((c) => c.id === editing.id);
    const body = editing.text.trim();
    if (!body) return toast(t("El comentario está vacío."), "error");
    if (body.length > MAX_COMMENT) return toast(t("El comentario es demasiado largo."), "error");
    if (original && body === original.body) return setEditing(null);
    setSavingEdit(true);
    const res = await local(board.track(editComment(editing.id, body, base)).catch((e) => actionThrowResult(e, t)));
    setSavingEdit(false);
    // Si falla, la edición sigue abierta con lo escrito.
    if (!res.ok) return toast(res.error, "error");
    const { stale, ...saved } = res.data;
    setDetail((d) => (d ? { ...d, comments: d.comments.map((x) => (x.id === saved.id ? saved : x)) } : d));
    if (stale) return false;
    setEditing(null);
  };

  // En pantallas táctiles responden en 40 px de alto (touch-target); la separación con lo de arriba y lo de abajo crece lo justo
  // para que esa zona no caiga sobre el texto que se edita ni sobre otro botón.
  const iconBtn = "touch-target text-slate-500 dark:text-slate-400 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 max-md:opacity-100 [@media(hover:none)]:opacity-100";

  const renderComment = (c: CommentInfo) =>
    c.deleted ? (
      <div key={c.id} className="flex gap-2">
        <span className="h-6 w-6 shrink-0" />
        <div className="min-w-0 flex-1">
          <time className="text-xs text-slate-500 dark:text-slate-400">{formatDate(c.createdAt, "dateTime", locale)}</time>
          <p className="mt-0.5 rounded-lg border border-dashed border-slate-200 px-3 py-2 text-sm italic text-slate-500 dark:border-slate-700">{t("Comentario borrado")}</p>
        </div>
      </div>
    ) : (
    <div key={c.id} className="group flex gap-2" data-comment-id={c.id}>
      {c.authorId ? <Avatar id={c.authorId} name={c.authorName ?? "?"} /> : <span className="h-6 w-6" />}
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline gap-x-2 text-xs pointer-coarse:pb-2.5">
          <span className="font-semibold">{c.authorName ?? t("Usuario eliminado")}</span>
          <time className="text-slate-500 dark:text-slate-400">{formatDate(c.createdAt, "dateTime", locale)}</time>
          {c.editedAt && (
            <span className="text-slate-500 dark:text-slate-400" title={t("Editado el {date}", { date: formatDate(c.editedAt, "dateTime", locale) })}>
              {t("(editado)")}
            </span>
          )}
          <span className="ml-auto flex flex-wrap items-center justify-end gap-3 pointer-coarse:gap-y-6">
            {c.authorId === me && editing?.id !== c.id && (
              // Con texto, como «Responder» y «Borrar»: solo con el lápiz pasaba desapercibido (sobre todo en el móvil).
              <button
                type="button"
                className={`${iconBtn} inline-flex items-center gap-0.5 hover:text-brand-600`}
                onClick={() => void openEdit(c)}
                aria-label={t("Editar comentario")}
                title={t("Editar comentario")}
              >
                <Pencil size={12} /> {t("Editar")}
              </button>
            )}
            <button
              className={`${iconBtn} inline-flex items-center gap-0.5 hover:text-brand-600`}
              onClick={() => {
                setReplyTo(replyTargetOf(c));
                requestAnimationFrame(() => input.current?.focus());
              }}
            >
              <Reply size={12} /> {t("Responder")}
            </button>
            {c.authorId === me && (
              <button className={`${iconBtn} hover:text-red-600`} onClick={(e) => void remove(c, e.currentTarget)}>
                {t("Borrar")}
              </button>
            )}
          </span>
        </div>
        {c.parentId && !ids.has(c.parentId) && <p className="mt-0.5 flex items-center gap-1 text-xs text-slate-500 dark:text-slate-400"><Reply size={11} /> {t("En respuesta a un comentario anterior")}</p>}
        {editing?.id === c.id ? (
          <CommentEditor
            value={editing.text}
            onChange={(v) => setEditing({ ...editing, text: v })}
            users={users}
            saving={savingEdit}
            autoFocus={openedHere}
            // Lo guardado ya no es lo que se veía al empezar (otra pestaña, deshacer): se elige.
            changedTo={editing.base !== textHash(c.body) && editing.text.trim() !== c.body ? c.body : null}
            onSave={saveEdit}
            onKeepMine={() => saveEdit(textHash(c.body))}
            onCancel={() => setEditing(null)}
          />
        ) : (
          <div className="mt-0.5 rounded-lg bg-slate-50 px-3 py-2 dark:bg-slate-800/60">
            <Markdown keepBreaks>{c.body}</Markdown>
          </div>
        )}
      </div>
    </div>
  );

  return (
    <section>
      <h3 className="mb-2 text-sm font-semibold">{t("Comentarios")} {(detail?.commentCount ?? 0) > 0 && <span className="font-normal text-slate-500">{detail?.commentCount}</span>}</h3>
      {older > 0 && (
        <button type="button" className="btn-ghost mb-2 w-full justify-center py-1.5 text-xs pointer-coarse:mb-3" onClick={(e) => void loadOlder(e.currentTarget)} aria-disabled={loadingOlder}>
          {loadingOlder ? <Loader2 size={13} className="animate-spin" /> : <ChevronUp size={13} />} {t("Ver anteriores")} ({older})
        </button>
      )}
      {editing && editedLost && (
        <div role="status" data-testid="comment-edit-lost" className={`mb-3 ${NOTICE_BOX}`}>
          <p className="font-medium">
            {editedLost === "older"
              ? t("Tienes a medio editar un comentario anterior: pulsa «Ver anteriores» para seguir.")
              : t("El comentario que estabas editando se ha borrado. Lo que habías escrito no se ha guardado:")}
          </p>
          {editedLost === "deleted" && <p className="max-h-40 overflow-auto whitespace-pre-wrap rounded bg-white p-2 text-slate-800 [overflow-wrap:anywhere] dark:bg-slate-900 dark:text-slate-100">{mentionsToPlain(editing.text)}</p>}
          <div className="flex flex-wrap gap-2">
            <CopyMine text={mentionsToPlain(editing.text)} />
            <button
              type="button"
              className="btn-secondary py-1"
              onClick={(e) => {
                focusWhenGone(e.currentTarget, () => input.current);
                setEditing(null);
              }}
            >
              {t("Descartar")}
            </button>
          </div>
        </div>
      )}
      <ul className="space-y-3">
        {roots.map((c) => {
          const replies = repliesOf(c.id);
          return (
            <li key={c.id}>
              {renderComment(c)}
              {replies.length > 0 && (
                <ul className="mt-2 ml-3 space-y-2 border-l-2 border-slate-200 pl-4 max-sm:ml-1 max-sm:pl-2 pointer-coarse:mt-3 pointer-coarse:space-y-3 dark:border-slate-700">
                  {replies.map((r) => <li key={r.id}>{renderComment(r)}</li>)}
                </ul>
              )}
            </li>
          );
        })}
      </ul>
      <div className="mt-3 space-y-2">
        {replyTo && (
          <div className="flex items-center gap-2 rounded-lg bg-brand-50 px-3 py-1.5 text-xs text-brand-700 dark:bg-brand-500/10 dark:text-brand-100">
            <Reply size={13} className="shrink-0" />
            <span className="min-w-0 flex-1 truncate">
              {t("Respondiendo a {name}", { name: replyTo.authorName ?? t("Usuario eliminado") })}: {cutText(mentionsToPlain(replyTo.body).replace(/\s+/g, " "), 80)}
            </span>
            <button type="button" className="shrink-0 hover:text-red-600" onClick={() => setReplyTo(null)} aria-label={t("Cancelar respuesta")}>
              <X size={14} />
            </button>
          </div>
        )}
        <MentionTextarea
          ref={input}
          pretty
          className="input field-sizing-content min-h-16"
          value={text}
          onValueChange={setText}
          users={users}
          disabled={!detail}
          // Sin el detalle (sin red al abrir la tarea) no se puede comentar: el campo lo dice en vez de parecer activo.
          placeholder={!detail && offline ? t("Sin conexión") : t("Comenta… (@persona, @docs, @sheets, @slides)")}
          onCommand={async (kind) => {
            const link = await onGoogle(kind);
            if (link) setText((v) => `${v.trimEnd()} [${link.title.replace(/[\[\]]/g, "")}](${link.url}) `.trimStart());
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && !e.nativeEvent.isComposing) {
              e.preventDefault();
              send();
            }
          }}
          maxLength={MAX_COMMENT}
          aria-label={t("Nuevo comentario")}
        />
        <div className="flex items-center gap-2">
          <span className="truncate text-xs text-slate-500 dark:text-slate-400 max-sm:hidden">{t("Ctrl+Enter para enviar")}</span>
          <button className="btn-primary ml-auto py-1.5" onClick={send} disabled={sending || !text.trim()}>
            {sending ? <Loader2 size={15} className="animate-spin" /> : <Send size={15} />} {replyTo ? t("Responder") : t("Comentar")}
          </button>
        </div>
      </div>
    </section>
  );
}

/**
 * Edición de un comentario propio en su sitio: Guardar (Ctrl/⌘+Enter) o Cancelar (Escape). `changedTo`: el texto guardado, si
 * ha cambiado desde que se empezó a escribir; entonces hay que elegir cuál se queda.
 */
function CommentEditor({ value, onChange, users, saving, autoFocus, changedTo, onSave, onKeepMine, onCancel }: {
  value: string;
  onChange: (value: string) => void;
  users: UserOption[];
  saving: boolean;
  autoFocus: boolean;
  changedTo: string | null;
  onSave: () => Promise<boolean | void>;
  onKeepMine: () => Promise<boolean | void>;
  onCancel: () => void;
}) {
  const t = useT();
  const ref = useRef<HTMLTextAreaElement>(null);
  const choice = useRef<HTMLDivElement>(null);
  // Al abrir, el cursor va al final del texto.
  useEffect(() => {
    const el = ref.current;
    if (!el || !autoFocus) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- solo al abrir
  }, []);
  /** Al cerrarse el editor (guardar, cancelar, elegir), el foco pasa al «Editar» de su comentario. */
  const backToComment = (from: HTMLElement) => {
    const comment = from.closest("[data-comment-id]");
    focusWhenGone(from, () => comment?.querySelector<HTMLElement>("button"));
  };
  // El aviso solo se lleva el foco si sale al guardar: llegado mientras se escribe, cortaría lo que se teclea.
  const save = async (from: HTMLElement) => {
    if (changedTo !== null) return choice.current?.focus();
    backToComment(from);
    if ((await onSave()) === false) requestAnimationFrame(() => choice.current?.focus());
  };
  return (
    <div className="mt-0.5 space-y-1.5">
      {changedTo !== null && (
        <VersionChoiceNotice
          ref={choice}
          message={t("Este comentario ha cambiado mientras lo editabas. Lo tuyo aún no se ha guardado.")}
          theirs={[{ text: mentionsToPlain(changedTo) }]}
          mine={mentionsToPlain(value)}
          busy={saving}
          onKeepMine={(e) => {
            backToComment(e.currentTarget);
            void onKeepMine();
          }}
          onUseTheirs={(e) => {
            backToComment(e.currentTarget);
            onCancel();
          }}
        />
      )}
      <MentionTextarea
        ref={ref}
        pretty
        className="input field-sizing-content min-h-16"
        value={value}
        onValueChange={onChange}
        users={users}
        maxLength={MAX_COMMENT}
        aria-label={t("Editar comentario")}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return;
          if (e.key === "Escape") {
            // Cancela la edición sin cerrar el detalle.
            e.preventDefault();
            e.stopPropagation();
            backToComment(e.currentTarget);
            onCancel();
          } else if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            void save(e.currentTarget);
          }
        }}
      />
      <div className="flex items-center justify-end gap-2">
        <span className="mr-auto truncate text-xs text-slate-500 dark:text-slate-400 max-sm:hidden">{t("Ctrl+Enter para guardar · Escape para cancelar")}</span>
        <button type="button" className="btn-ghost px-2.5 py-1 text-xs" onClick={(e) => { backToComment(e.currentTarget); onCancel(); }} disabled={saving}>
          {t("Cancelar")}
        </button>
        <button type="button" className="btn-primary px-2.5 py-1 text-xs" onClick={(e) => void save(e.currentTarget)} disabled={saving || !value.trim()}>
          {saving && <Loader2 size={13} className="animate-spin" />} {t("Guardar")}
        </button>
      </div>
    </div>
  );
}
