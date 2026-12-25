"use client";

import { appTimeZone } from "@/lib/format";
import { ArrowLeft, Check, ClipboardCopy, Download, FileArchive, FileText, Loader2, Rocket } from "lucide-react";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { countReleasesOn, deployRelease, getReleaseTaskDetails } from "@/actions/releases";
import { attachmentFileMap, buildReleaseMarkdown, computeReleaseCodes, defaultReleaseTitle, evergreenDue, isoDate, RELEASE_CONTENT_MAX, RELEASE_MAX_ATTACHMENT_TASKS, RELEASE_MAX_TASKS, releaseFileName, releaseDownloadText, releasesUntilDue, releaseTooLong, releaseZipName, swapTemplateBlock } from "@/lib/release";
import type { BoardTask, TemplateOption } from "@/lib/types";
import { useIntlLocale, useLocale, useT } from "@/i18n/client";
import { downloadText } from "../ui/clipboard";
import { useConfirm } from "../ui/ConfirmDialog";
import { Modal } from "../ui/Modal";
import { useToast } from "../ui/Toast";
import { useBoard } from "./context";
import { mentionsToPlain } from "@/lib/mentions";
import { actionThrowResult } from "@/lib/stale-action";
import { mbNumber } from "@/lib/quota-message";
import { isNetworkError, loadWhenOnline, reportOffline } from "@/lib/connection";
import { useSafeRefresh } from "../useSafeRefresh";
import { downloadAttachmentsZip } from "./attachments-zip";
import { releaseDraftKey, useDraftAutosave, type ReleaseDraft } from "./drafts";
import { DraftTextEditor, TaskPickList, TemplatePickers, TemplateSourceNote, useDraftStep, useDraftText } from "./DraftText";

interface DeployResult {
  moved: { id: string; columnId: string; position: number }[];
  archived: string[];
  /** Siguientes apariciones de tareas recurrentes que se acaban de terminar. */
  spawned?: BoardTask[];
  /** Con las copias de adjuntos de la release el proyecto supera su cuota de almacenamiento. */
  storageWarning?: { usedMb: number; limitMb: number } | null;
}

interface Props {
  tasks: BoardTask[];
  preselected: string[];
  templates: { headers: TemplateOption[]; footers: TemplateOption[] };
  /** Los del proyecto: van después de los del usuario y no cuentan para la selección por defecto. */
  projectTemplates: { headers: TemplateOption[]; footers: TemplateOption[] };
  onClose: () => void;
  onDeployed: (result: DeployResult) => void;
  /** Tareas de la lista que el filtro o la búsqueda del tablero ocultan (la release es de la columna entera). */
  hiddenByFilter?: number;
  /** El texto que se quedó a medias (se recargó o se cerró la página): se abre en el paso 2. */
  saved?: ReleaseDraft;
}

export function ReleaseDialog({ tasks, preselected, templates, projectTemplates, onClose, onDeployed, hiddenByFilter = 0, saved }: Props) {
  const board = useBoard();
  const now = useMemo(() => new Date(), []);
  const toast = useToast();
  const safeRefresh = useSafeRefresh();
  const confirm = useConfirm();
  const t = useT();
  const uiLocale = useLocale();
  const intlLocale = useIntlLocale();
  const [step, setStep] = useState<"select" | "edit">(saved ? "edit" : "select");
  const [chosen, setChosen] = useState<Set<string>>(new Set(preselected));
  /** Si la persona ya marcó o desmarcó alguna tarea, la cadencia de las fijas no vuelve a tocar la selección. */
  const selectionTouched = useRef(!!saved);
  const [initialTasks] = useState(tasks);
  const [title, setTitle] = useState(() => saved?.title ?? defaultReleaseTitle(board.today, board.project.name, 0, intlLocale));
  /** Si el usuario ya tocó el título, no se sustituye por el ordinal del día. */
  const titleEdited = useRef(saved?.titleEdited ?? false);
  // Uno recuperado no coincide con esto («»): cuenta como cambiado, que es por lo que se guardó.
  const [generated, setGenerated] = useState("");
  // Texto del paso 2, con el editor de la preferencia de Mi perfil (barra de formato o Markdown): ver DraftText.tsx.
  const draft = useDraftText(board.editorMode, saved?.text);
  const { currentText, loadText, setTab } = draft;
  const inProduction = board.columns.find((c) => c.role === "IN_PRODUCTION");
  const [destination, setDestination] = useState<"IN_PRODUCTION" | "ARCHIVE">(!inProduction ? "ARCHIVE" : (saved?.destination ?? "IN_PRODUCTION"));
  const [busy, setBusy] = useState(false);
  const [loadingDetails, setLoadingDetails] = useState(false);
  const [zipping, setZipping] = useState(false);
  /** Tareas con adjuntos de la release generada, con su código (para el ZIP). */
  const [zipItems, setZipItems] = useState<{ taskId: string; code: string; count: number }[]>(saved?.zipItems ?? []);
  /** Nombre en el ZIP de cada adjunto (por su id): las imágenes de la descripción se descargan enlazadas a su fichero. */
  const [zipFiles, setZipFiles] = useState<ReadonlyMap<string, string>>(() => new Map(saved?.zipFiles));
  /** Número que tendrá la release (prefijo R32 de los códigos) y con cuál se generó el texto. */
  const [releaseNumber, setReleaseNumber] = useState<number | null>(null);
  /**
   * Sin el número no se genera: las notas saldrían sin «R{n}» mientras las tarjetas sí lo llevan al desplegar, y las
   * fijas a las que no les toca seguirían marcadas. Si la consulta falla se dice y se puede volver a pedir (`numberTry`).
   */
  const [numberFailed, setNumberFailed] = useState(false);
  const [numberTry, setNumberTry] = useState(0);
  /** Cuándo le toca a una tarea fija respecto a la release que se genera: «ahora», «en la siguiente», «dentro de 2»… */
  const dueHint = (n: number) => (n === 0 ? t("ahora") : n === 1 ? t("en la siguiente") : t("dentro de {n}", { n }));
  const [generatedNumber, setGeneratedNumber] = useState<number | null>(saved?.number ?? null);
  /** Código de cada tarea en el texto generado (el servidor comprueba que sean los que pondrá en las tarjetas). */
  const [codesSent, setCodesSent] = useState<{ taskId: string; code: string }[]>(saved?.codes ?? []);
  /**
   * Tareas del texto generado con la columna en la que estaban y su título: se despliegan esas (no la selección viva, de
   * la que desaparece una tarea que otra persona archiva o borra) y el servidor rechaza el despliegue si alguna ha
   * cambiado de columna, de título o de tipo entretanto.
   */
  const [generatedTasks, setGeneratedTasks] = useState<ReleaseDraft["tasks"]>(saved?.tasks ?? []);
  const selectedTasks = useMemo(() => tasks.filter((t) => chosen.has(t.id)), [tasks, chosen]);
  // Topes de la release (los mismos que el servidor): con más, «Generar» o «Marcar como desplegado» se desactivan con su
  // motivo (antes llegaba el error de zod en inglés).
  const tooMany = selectedTasks.length > RELEASE_MAX_TASKS;
  const [headerId, setHeaderId] = useState(saved?.headerId ?? templates.headers[0]?.id ?? "");
  const [footerId, setFooterId] = useState(saved?.footerId ?? templates.footers[0]?.id ?? "");
  /** Del usuario primero y luego los del proyecto: así se buscan por id. */
  const allTemplates = (which: "header" | "footer") =>
    which === "header" ? [...templates.headers, ...projectTemplates.headers] : [...templates.footers, ...projectTemplates.footers];
  const templateText = (list: TemplateOption[], id: string) => list.find((t) => t.id === id)?.content ?? "";

  /** Cambia la cabecera o el pie; en el paso 2 se sustituye en el texto ya editado. */
  const chooseTemplate = (which: "header" | "footer", id: string) => {
    const list = allTemplates(which);
    const prevId = which === "header" ? headerId : footerId;
    if (which === "header") setHeaderId(id);
    else setFooterId(id);
    if (step === "edit") {
      const swap = (text: string) => swapTemplateBlock(text, templateText(list, prevId), templateText(list, id), which === "header" ? "start" : "end");
      loadText(swap(currentText()));
      setGenerated(swap);
    }
  };

  const templatePickers = (
    <TemplatePickers own={templates} project={projectTemplates} headerId={headerId} footerId={footerId} onChange={chooseTemplate} idPrefix="rel" />
  );

  // Varias releases el mismo día: el título por defecto lleva el ordinal «(2)», «(3)»…
  useEffect(() => {
    // Mismo día que usa el servidor (zona horaria de la app) para contar las releases.
    const day = board.today;
    // Sin red se pide al volver la conexión (antes el fallo quedaba sin atender y el título no llevaba el ordinal).
    const failed = (error: string) => {
      setNumberFailed(true);
      toast(error, "error");
    };
    return loadWhenOnline(() => countReleasesOn({ projectId: board.project.id, dayIso: day }), (res) => {
      if (!res.ok) return failed(res.error);
      setNumberFailed(false);
      setReleaseNumber(res.data.nextNumber);
      // Tareas fijas con cadencia: solo vienen marcadas si a esta release le toca (se pueden marcar a mano).
      if (!selectionTouched.current) {
        const notDue = initialTasks.filter((x) => x.evergreen && !evergreenDue(res.data.nextNumber, x.evergreenEvery)).map((x) => x.id);
        if (notDue.length) setChosen((prev) => new Set([...prev].filter((id) => !notDue.includes(id))));
      }
      if (!titleEdited.current) setTitle(defaultReleaseTitle(day, board.project.name, res.data.today, intlLocale));
    }, (e) => failed(actionThrowResult(e, t).error));
  }, [board.project.id, board.project.name, board.today, initialTasks, intlLocale, numberTry, t, toast]);

  const retryNumber = () => {
    setNumberFailed(false);
    setNumberTry((n) => n + 1);
  };

  const generate = async () => {
    if (releaseNumber == null) return;
    // Descripción y adjuntos no viajan con el tablero: se piden al generar.
    setLoadingDetails(true);
    const failed = (e: unknown) => (isNetworkError(e) ? (reportOffline(), null) : actionThrowResult(e, t));
    // El número se vuelve a pedir: si otra persona ha desplegado con el diálogo abierto, el de antes ya no vale (y volver a
    // generar daba otra vez el mismo aviso hasta cerrar el diálogo).
    const [res, count] = await Promise.all([
      getReleaseTaskDetails({ projectId: board.project.id, taskIds: selectedTasks.map((t) => t.id) }).catch(failed),
      countReleasesOn({ projectId: board.project.id, dayIso: board.today }).catch(failed),
    ]);
    setLoadingDetails(false);
    // Sin red: el aviso fijo de «Sin conexión» lo explica; «Generar» sigue disponible para volver a probar.
    if (!res || !count) return;
    if (!res.ok) return toast(res.error, "error");
    if (!count.ok) return toast(count.error, "error");
    const number = count.data.nextNumber;
    if (number !== releaseNumber) {
      setReleaseNumber(number);
      if (!titleEdited.current) setTitle(defaultReleaseTitle(board.today, board.project.name, count.data.today, intlLocale));
    }
    const details = new Map(res.data.map((d) => [d.id, d]));
    const releaseTasks = selectedTasks.map((t) => ({
      id: t.id,
      title: mentionsToPlain(t.title),
      kindId: t.kindId,
      linkUrl: t.linkUrl,
      description: details.get(t.id)?.description ?? "",
      attachments: details.get(t.id)?.attachments ?? [],
    }));
    const md = buildReleaseMarkdown({
      header: templateText(allTemplates("header"), headerId),
      footer: templateText(allTemplates("footer"), footerId),
      kinds: board.kinds,
      tasks: releaseTasks,
      releaseNumber: number,
    }, t);
    // Antes de montar el editor: con cientos de tareas tarda varios segundos, y lo normal es volver a elegir menos.
    if (md.length > RELEASE_CONTENT_MAX && !(await confirm({ title: t("La release es demasiado larga"), message: releaseTooLong(t, md.length, intlLocale), confirmLabel: t("Abrir para recortarla"), cancelLabel: t("Elegir menos tareas") }))) return;
    setGeneratedTasks(selectedTasks.map((x) => ({ taskId: x.id, columnId: x.columnId, title: x.title, kindId: x.kindId, evergreen: x.evergreen })));
    const codes = computeReleaseCodes(board.kinds, releaseTasks, number);
    setCodesSent([...codes].map(([taskId, code]) => ({ taskId, code })));
    setZipItems(
      releaseTasks.filter((t) => t.attachments.length).map((t) => ({ taskId: t.id, code: codes.get(t.id)!, count: t.attachments.length })),
    );
    setZipFiles(new Map(releaseTasks.flatMap((x) => [...attachmentFileMap(codes.get(x.id)!, x.attachments)])));
    loadText(md);
    setGenerated(md);
    setGeneratedNumber(number);
    setTab("edit");
    setStep("edit");
  };

  // Borrador del texto retocado (como «Varias tareas»): si caduca la sesión, se recarga o se cierra la página, vuelve. Sin
  // retocar no se guarda (se genera otra vez); desplegarla o descartarla lo borra.
  const discardDraft = useDraftAutosave(releaseDraftKey(board.currentUserId, board.project.id), saved, () => {
    if (step !== "edit" || generatedNumber == null) return null;
    if (draft.closing()) return undefined;
    const text = currentText();
    if (text === generated || !text.trim()) return null;
    return {
      text, title, titleEdited: titleEdited.current, headerId, footerId, destination, number: generatedNumber,
      taskIds: initialTasks.map((x) => x.id), tasks: generatedTasks, codes: codesSent, zipItems, zipFiles: [...zipFiles],
    } satisfies ReleaseDraft;
  });
  const { copied, requestClose, back, copy } = useDraftStep({
    step, currentText, generated, onDiscard: discardDraft,
    onClose: () => {
      discardDraft();
      onClose();
    },
    message: t("Has cambiado el texto de la release. ¿Cerrar y descartar los cambios?"),
    onBack: () => setStep("select"),
  });

  const attachmentTotal = zipItems.reduce((n, i) => n + i.count, 0);
  const tooManyAttachments = zipItems.length > RELEASE_MAX_ATTACHMENT_TASKS;
  // Una release de cientos de tareas con descripciones largas puede pasar del tope del histórico: «Marcar como desplegado»
  // se apaga y dice por qué, con la cifra (copiar y descargar siguen). Antes solo fallaba al desplegar con «El contenido
  // es demasiado largo.». Con el editor con barra se cuenta un rato después de dejar de escribir (draft.length): recortar
  // el texto lo vuelve a encender; si se alarga y se pulsa antes del recuento, lo dice deploy().
  const contentLength = step === "edit" ? draft.length() : 0;
  const tooLong = contentLength > RELEASE_CONTENT_MAX ? releaseTooLong(t, contentLength, intlLocale) : null;
  /** El texto de .md y .txt: sin enlaces de Pizarro (que fuera no abren); sin ZIP posible, las imágenes salen como texto. */
  const downloadable = () => releaseDownloadText(currentText(), tooManyAttachments ? new Map() : zipFiles, t);

  const downloadAttachments = async () => {
    await downloadAttachmentsZip({
      setBusy: setZipping,
      projectId: board.project.id,
      items: zipItems.map(({ taskId, code }) => ({ taskId, code })),
      fileName: (part, total) => releaseZipName({ day: isoDate(now, appTimeZone()), number: generatedNumber, project: board.project.name }, part, total, uiLocale),
      t,
      toast,
    });
  };

  const deploy = async () => {
    // Un texto sin número (no debería poder generarse) no se despliega: los códigos de las tarjetas no coincidirían.
    if (generatedNumber == null) return toast(t("Vuelve a generar el texto: falta el número de la release."), "error");
    const length = currentText().length;
    if (length > RELEASE_CONTENT_MAX) return toast(releaseTooLong(t, length, intlLocale), "error");
    // Las fijas se quedan en su columna (releases.ts): no cuentan entre las que pasan.
    const fixed = generatedTasks.filter((x) => x.evergreen).length;
    const n = generatedTasks.length - fixed;
    const name = inProduction?.name ?? "";
    const stays = !fixed ? "" : ` ${fixed === 1 ? t("La tarea fija se queda en su columna.") : t("Las {n} tareas fijas se quedan en su columna.", { n: fixed })}`;
    const message = (n === 0 ? t("Se guardará la release.") : destination === "IN_PRODUCTION"
      ? n === 1 ? t("Se guardará la release y 1 tarjeta pasará a «{name}».", { name }) : t("Se guardará la release y {n} tarjetas pasarán a «{name}».", { n, name })
      : n === 1 ? t("Se guardará la release y 1 tarjeta pasará al archivo.") : t("Se guardará la release y {n} tarjetas pasarán al archivo.", { n })) + stays;
    if (!(await confirm({ title: t("Desplegar la release"), message, confirmLabel: t("Marcar como desplegado") }))) return;
    setBusy(true);
    const res = await board.track(
      deployRelease({
        projectId: board.project.id,
        title,
        content: currentText(),
        taskIds: generatedTasks.map((x) => x.taskId),
        columns: generatedTasks.map(({ taskId, columnId }) => ({ taskId, columnId })),
        titles: generatedTasks.map(({ taskId, title }) => ({ taskId, title })),
        kinds: generatedTasks.map(({ taskId, kindId }) => ({ taskId, kindId })),
        destination,
        attachments: zipItems.map(({ taskId, code }) => ({ taskId, code })),
        number: generatedNumber,
        codes: codesSent,
      }),
    ).catch((e) => actionThrowResult(e, t));
    setBusy(false);
    if (!res.ok) {
      // «Vuelve a generar»: con los tipos y las tareas de ahora (un tipo general renombrado no llega solo a los demás tableros).
      safeRefresh();
      return toast(res.error, "error");
    }
    discardDraft();
    toast(t("Release registrada como desplegada"));
    if (res.data.spawnNotice) toast(res.data.spawnNotice, "error");
    if (res.data.storageWarning) {
      toast(t("Con los adjuntos de esta release el proyecto supera su cuota de almacenamiento ({used} de {limit} MB). Libera espacio, por ejemplo borrando adjuntos de releases antiguas: {link}", { used: mbNumber(res.data.storageWarning.usedMb, uiLocale), limit: mbNumber(res.data.storageWarning.limitMb, uiLocale), link: `/p/${board.project.id}/settings?tab=adjuntos` }), "error");
    }
    onDeployed(res.data);
  };

  return (
    <Modal
      open
      onClose={requestClose}
      size="xl"
      title={
        // En móvil el paso se recorta con «…»; el icono y el nombre no se encogen (antes el icono desaparecía).
        <span className="flex min-w-0 items-center gap-2">
          <Rocket size={18} className="shrink-0 text-brand-600 dark:text-brand-300" /> <span className="shrink-0">{t("Generar release")}</span>
          <span className="min-w-0 truncate text-xs font-normal text-slate-500">· {step === "select" ? t("Paso 1 de 2: tareas") : t("Paso 2 de 2: revisar y exportar")}</span>
        </span>
      }
      footer={
        step === "select" ? (
          // Con `key`: el botón «Generar» no se queda en la página convertido en «.md», con el foco puesto.
          <Fragment key="select">
            {tooMany ? (
              <span className="mr-auto text-xs text-red-600 dark:text-red-400" role="alert">{t("Una release admite como mucho 500 tareas: quita alguna de la selección.")}</span>
            ) : numberFailed ? (
              <span className="mr-auto flex items-center gap-2 text-xs text-red-600 dark:text-red-400" role="alert">
                {t("No se ha podido saber el número de la release.")}
                <button type="button" className="btn-ghost text-xs" onClick={retryNumber}>{t("Reintentar")}</button>
              </span>
            ) : (
              <TemplateSourceNote projectId={board.project.id} projectTab="releases" />
            )}
            <button className="btn-secondary" onClick={() => void requestClose()}>{t("Cancelar")}</button>
            <button className="btn-primary" onClick={generate} disabled={selectedTasks.length === 0 || tooMany || loadingDetails || releaseNumber == null} data-release-number={releaseNumber != null ? "ready" : numberFailed ? "failed" : "loading"}>
              {(loadingDetails || (releaseNumber == null && !numberFailed)) && <Loader2 size={15} className="animate-spin" />} {selectedTasks.length === 1 ? t("Generar con 1 tarea") : t("Generar con {n} tareas", { n: selectedTasks.length })}
            </button>
          </Fragment>
        ) : (
          <Fragment key="edit">
            <button className="btn-ghost mr-auto" onClick={back}><ArrowLeft size={15} /> {t("Cambiar tareas")}</button>
            <button className="btn-secondary" onClick={copy}>
              {copied ? <Check size={15} /> : <ClipboardCopy size={15} />} {t("Copiar todo")}
            </button>
            <button className="btn-secondary" onClick={() => downloadText(downloadable(), releaseFileName({ day: isoDate(now, appTimeZone()), number: generatedNumber, project: board.project.name }, "md"), "text/markdown")}>
              <Download size={15} /> .md
            </button>
            <button className="btn-secondary" onClick={() => downloadText(downloadable(), releaseFileName({ day: isoDate(now, appTimeZone()), number: generatedNumber, project: board.project.name }, "txt"), "text/plain")}>
              <FileText size={15} /> .txt
            </button>
            {attachmentTotal > 0 && (
              <button className="btn-secondary" onClick={downloadAttachments} disabled={zipping || tooManyAttachments}>
                {zipping ? <Loader2 size={15} className="animate-spin" /> : <FileArchive size={15} />} {t("Descargar adjuntos ({n})", { n: attachmentTotal })}
              </button>
            )}
            <button className="btn-primary" onClick={deploy} disabled={busy || draft.empty() || tooManyAttachments || !!tooLong || (destination === "IN_PRODUCTION" && !inProduction)} title={tooLong ?? undefined} aria-describedby={tooLong ? "release-too-long" : undefined}>
              {busy ? <Loader2 size={15} className="animate-spin" /> : <Rocket size={15} />} {t("Marcar como desplegado")}
            </button>
          </Fragment>
        )
      }
    >
      {step === "select" ? (
        <div className="space-y-3">
          {/* Qué hace, como en «Generar plan de trabajo»: sobre todo, que desplegar cambia el título de las tareas. */}
          <p className="text-sm text-slate-600 dark:text-slate-400" data-release-intro>
            {t("Notas de versión por tipo. Al desplegarla, va al histórico y cada tarea (salvo las fijas) pasa a empezar por su código: «R{number}F1: …».", { number: releaseNumber ?? 1 })}
          </p>
          <div>
            <label className="label" htmlFor="rel-title">{t("Título de la release")}</label>
            <input id="rel-title" className="input" value={title} onChange={(e) => {
                titleEdited.current = true;
                setTitle(e.target.value);
              }} maxLength={200} />
          </div>
          {templatePickers}
          {hiddenByFilter > 0 && (
            // La release no sigue el filtro del tablero: se dice para que nadie despliegue sin querer lo que no veía.
            <p data-release-filter-note className="rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-amber-500/10 dark:text-amber-200">
              {hiddenByFilter === 1
                ? t("El filtro del tablero no se aplica aquí: la lista incluye 1 tarea que el filtro oculta.")
                : t("El filtro del tablero no se aplica aquí: la lista incluye {n} tareas que el filtro oculta.", { n: hiddenByFilter })}
            </p>
          )}
          <TaskPickList
            tasks={tasks}
            chosen={chosen}
            setChosen={setChosen}
            onTouch={() => { selectionTouched.current = true; }}
            badge={(task) => task.evergreen && (
              <span className="shrink-0 rounded bg-brand-100 px-1.5 py-0.5 text-[10px] font-medium text-brand-700 dark:bg-brand-500/20 dark:text-brand-300" title={t("Tarea fija en la release: se queda en su columna al desplegar")}>{t("fija")}{task.evergreenEvery === 2 ? ` · ${t("Cada dos")}` : task.evergreenEvery === 3 ? ` · ${t("Cada tres")}` : ""}{releaseNumber != null && task.evergreenEvery > 1 ? ` · ${dueHint(releasesUntilDue(releaseNumber, task.evergreenEvery))}` : ""}</span>
            )}
          />
        </div>
      ) : (
        <div className="flex h-full flex-col gap-3">
          {templatePickers}
          <TemplateSourceNote projectId={board.project.id} projectTab="releases" />
          <DraftTextEditor draft={draft} label={t("Contenido de la release")} idPrefix="release" dataAttr="data-release-editor" onEscape={() => void requestClose()} />
          <fieldset className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
            <legend className="sr-only">{t("Al marcar como desplegado")}</legend>
            {/* El rótulo visible repite el del grupo (legend): oculto para el lector de pantalla, que ya lo anuncia. */}
            <span className="text-xs font-medium text-slate-500" aria-hidden>{t("Al marcar como desplegado:")}</span>
            <label className="flex items-center gap-1.5">
              <input type="radio" name="dest" checked={destination === "IN_PRODUCTION"} onChange={() => setDestination("IN_PRODUCTION")} disabled={!inProduction} />
              {inProduction ? t("Mover a «{name}»", { name: inProduction.name }) : t("Mover a En producción (no hay columna con ese rol)")}
            </label>
            <label className="flex items-center gap-1.5">
              <input type="radio" name="dest" checked={destination === "ARCHIVE"} onChange={() => setDestination("ARCHIVE")} />
              {t("Archivar tarjetas")}
            </label>
          </fieldset>
          {tooLong && <p id="release-too-long" className="text-xs text-red-600 dark:text-red-400" role="alert">{tooLong}</p>}
          {tooManyAttachments && (
            <p className="text-xs text-red-600 dark:text-red-400" role="alert">{t("Una release admite como mucho 200 tareas con adjuntos: quita alguna de la selección.")}</p>
          )}
        </div>
      )}
    </Modal>
  );
}
