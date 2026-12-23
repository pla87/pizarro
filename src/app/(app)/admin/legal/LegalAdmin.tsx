"use client";

import { ExternalLink, Loader2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { saveLegalIdentity, saveLegalPage } from "@/actions/legal";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { useUnsavedChangesGuard } from "@/components/useUnsavedChangesGuard";
import { LazyMarkdown } from "@/components/ui/LazyMarkdown";
import { DescriptionField } from "@/components/ui/DescriptionField";
import { TooLongNotice } from "@/components/ui/DescriptionTools";
import { EditConflictNotice } from "@/components/ui/EditConflictNotice";
import { InfoTip } from "@/components/ui/InfoTip";
import { useToast } from "@/components/ui/Toast";
import { cn } from "@/components/ui/cn";
import { useIntlLocale, useT } from "@/i18n/client";
import { formatDate } from "@/lib/format";
import type { LegalSettings } from "@/lib/legal";
import { defaultLegalMarkdown, fillLegalPlaceholders, LEGAL_MAX, LEGAL_RESPONSIBLE_MAX, pickLegalText, type LegalKind } from "@/lib/legal-core";
import { isEditConflict } from "@/lib/edit-conflict-core";
import { actionThrowResult } from "@/lib/stale-action";
import type { EditorModeValue } from "@/lib/types";

const NO_USERS: never[] = [];
type Lang = "es" | "en";

/** «Textos legales»: responsable, contacto y texto propio (español e inglés) de /privacy y /terms. */
export function LegalAdmin({ settings, editorMode }: { settings: LegalSettings; editorMode: EditorModeValue }) {
  const t = useT();
  const toast = useToast();
  const [pending, start] = useTransition();
  const [savedId, setSavedId] = useState({ responsible: settings.responsible, email: settings.email });
  const [responsible, setResponsible] = useState(settings.responsible);
  const [email, setEmail] = useState(settings.email);
  // Versión de lo guardado al abrir (o al guardar aquí): si otra persona lo cambia entretanto, no se pisa.
  const [idVersion, setIdVersion] = useState(settings.versions.contact);
  const [idConflict, setIdConflict] = useState(false);
  const idDirty = responsible.trim() !== savedId.responsible || email.trim() !== savedId.email;
  // Cambios sin guardar en cualquiera de las tres partes: avisa antes de salir (enlace de la app, recargar, cerrar).
  const editorsDirty = useRef<Record<LegalKind, boolean>>({ privacy: false, terms: false });
  const confirm = useConfirm();
  useUnsavedChangesGuard(
    true,
    () => idDirty || editorsDirty.current.privacy || editorsDirty.current.terms,
    () => confirm({ title: t("Cambios sin guardar"), message: t("Hay cambios sin guardar en los textos legales. ¿Salir y descartarlos?"), confirmLabel: t("Descartar cambios"), cancelLabel: t("Seguir editando"), danger: true }).catch(() => false),
  );
  const onDirty = useCallback((kind: LegalKind, dirty: boolean) => {
    editorsDirty.current[kind] = dirty;
  }, []);

  const saveId = () =>
    start(async () => {
      const res = await saveLegalIdentity({ responsible, email, since: idVersion }).catch((e) => actionThrowResult(e, t));
      if (isEditConflict(res)) return setIdConflict(true);
      if (!res.ok) return toast(res.error, "error");
      setIdConflict(false);
      setIdVersion(res.data.version);
      setSavedId({ responsible: res.data.responsible, email: res.data.email });
      setResponsible(res.data.responsible);
      setEmail(res.data.email);
      toast(t("Guardado."), "success");
    });

  return (
    <div className="space-y-4">
      <p className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-700/60 dark:bg-amber-950/40 dark:text-amber-100" role="note" data-testid="legal-template-note">
        {t("Los textos por defecto son plantillas para el RGPD (España/UE): complétalos con los datos de tu organización y haz que los revise un profesional jurídico.")}
      </p>
      <p className="flex items-center gap-1 text-sm text-slate-500">
        {t("Las páginas públicas /privacy y /terms. Vacías, se usa el texto genérico.")}
        <InfoTip topic={t("Textos legales")}>{t("Son las que pide Google y las que enlaza la pantalla de acceso.")}</InfoTip>
      </p>

      <section className="card space-y-3 p-5">
        <h2 className="text-sm font-semibold">{t("Responsable y contacto")}</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block text-sm">
            <span className="font-medium">{t("Nombre del responsable")}</span>
            <input className="input mt-1 w-full" value={responsible} onChange={(e) => setResponsible(e.target.value)} maxLength={LEGAL_RESPONSIBLE_MAX} placeholder={t("Empresa Ejemplo, S.L.")} autoComplete="off" />
            <span className="mt-1 block text-xs text-slate-500">{t("Quien opera esta instalación. Sustituye a {responsable}.")}</span>
          </label>
          <label className="block text-sm">
            <span className="font-medium">{t("Email de contacto público (opcional)")}</span>
            <input className="input mt-1 w-full" type="email" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={200} placeholder={t("privacidad@example.com")} autoComplete="off" />
            <span className="mt-1 block text-xs text-slate-500">{t("Sustituye a {email}. Es el de Integraciones → Acceso con Google.")}</span>
          </label>
        </div>
        <p className="text-xs text-slate-500">{t("Sin valor, ambos se muestran como «el administrador de esta instalación».")}</p>
        {idConflict && <EditConflictNotice draft={[responsible, email].filter(Boolean).join("\n")} />}
        <button className="btn-primary w-fit py-1.5" onClick={saveId} disabled={pending || !idDirty}>
          {pending && <Loader2 size={15} className="animate-spin" />} {t("Guardar")}
        </button>
      </section>

      <LegalEditor kind="privacy" title={t("Privacidad")} href="/privacy" settings={settings} editorMode={editorMode} responsible={responsible} email={email} onDirty={onDirty} />
      <LegalEditor kind="terms" title={t("Condiciones")} href="/terms" settings={settings} editorMode={editorMode} responsible={responsible} email={email} onDirty={onDirty} />
    </div>
  );
}

function LegalEditor({ kind, title, href, settings, editorMode, responsible, email, onDirty }: { kind: LegalKind; title: string; href: string; settings: LegalSettings; editorMode: EditorModeValue; onDirty: (kind: LegalKind, dirty: boolean) => void; responsible: string; email: string }) {
  const t = useT();
  const locale = useIntlLocale();
  const toast = useToast();
  const confirm = useConfirm();
  const [pending, start] = useTransition();
  const [saved, setSaved] = useState(settings.texts[kind]);
  const [updatedAt, setUpdatedAt] = useState(settings.updatedAt[kind]);
  const [version, setVersion] = useState(settings.versions[kind]);
  const [conflict, setConflict] = useState(false);
  const [text, setText] = useState(settings.texts[kind]);
  const [lang, setLang] = useState<Lang>("es");
  const [preview, setPreview] = useState(false);
  const dirty = text.es !== saved.es || text.en !== saved.en;
  // El más largo de los dos idiomas: el que se pasa puede estar en la pestaña que no se ve.
  const longest = text.en.length > text.es.length ? text.en : text.es;
  useEffect(() => onDirty(kind, dirty), [onDirty, kind, dirty]);
  const set = (l: Lang, v: string) => setText((s) => ({ ...s, [l]: v }));

  // Cambiar todo el texto por otro: con uno propio sin guardar no hay vuelta atrás, así que se pregunta.
  const replaceWith = async (v: string) => {
    const own = text[lang].trim() && text[lang] !== saved[lang] && text[lang] !== defaultLegalMarkdown(kind, lang);
    if (own && !(await confirm({ title: t("Cambios sin guardar"), message: t("Se perderá el texto que has escrito y aún no has guardado. ¿Continuar?"), confirmLabel: t("Descartar cambios"), cancelLabel: t("Seguir editando"), danger: true }))) return;
    set(lang, v);
  };

  const picked = pickLegalText(text, lang);
  const previewMd = fillLegalPlaceholders(picked.source === "default" ? defaultLegalMarkdown(kind, lang) : picked.text, picked.locale, responsible, email);

  const save = () =>
    start(async () => {
      const res = await saveLegalPage({ kind, es: text.es, en: text.en, since: version }).catch((e) => actionThrowResult(e, t));
      if (isEditConflict(res)) return setConflict(true);
      if (!res.ok) return toast(res.error, "error");
      setConflict(false);
      setSaved(res.data.texts);
      setText(res.data.texts);
      setUpdatedAt(res.data.updatedAt);
      setVersion(res.data.version);
      toast(t("Guardado."), "success");
    });

  const tabs: [Lang, string][] = [["es", "Español"], ["en", "English"]];
  return (
    <section className="card space-y-3 p-5" data-testid={`legal-editor-${kind}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">{title}</h2>
        <a className="inline-flex items-center gap-1 text-sm text-brand-700 underline dark:text-brand-100" href={href} target="_blank" rel="noopener noreferrer">
          <ExternalLink size={14} /> {t("Ver página pública")}
        </a>
      </div>
      <div role="tablist" className="flex gap-1 border-b border-slate-200 dark:border-slate-800">
        {tabs.map(([l, label]) => (
          <button
            key={l}
            role="tab"
            aria-selected={lang === l}
            className={cn("-mb-px rounded-t-lg border-b-2 px-3 py-1.5 text-sm font-medium", lang === l ? "border-brand-600 text-brand-700 dark:text-brand-100" : "border-transparent text-slate-600 hover:text-slate-900 dark:text-slate-300")}
            onClick={() => setLang(l)}
          >
            {label}
            {text[l].trim() && <span className="ml-1 text-xs text-emerald-600" aria-label={t("Texto propio")}>●</span>}
          </button>
        ))}
      </div>
      <p className="text-xs text-slate-500">
        {lang === "es"
          ? t("Vacío = se usa el texto genérico en español. Puedes usar {responsable} y {email}.")
          : t("Vacío = el texto propio en español o, si no hay, el genérico en inglés. Puedes usar {responsable} y {email}.")}
      </p>
      {preview ? (
        <div className="rounded-lg border border-slate-200 p-4 text-sm dark:border-slate-800" data-testid={`legal-preview-${kind}`}>
          <LazyMarkdown>{previewMd}</LazyMarkdown>
        </div>
      ) : (
        <div key={lang}>
          <DescriptionField
            mode={editorMode}
            textareaClassName="input field-sizing-content min-h-64 font-mono text-[13px]"
            value={text[lang]}
            onValueChange={(v) => set(lang, v)}
            users={NO_USERS}
            placeholder={t("Texto en Markdown (opcional)")}
          />
        </div>
      )}
      {/* Lo que se copia: los dos idiomas, cada uno con su título, para no perder lo escrito en la pestaña que no se ve. */}
      {conflict && <EditConflictNotice draft={tabs.filter(([l]) => text[l].trim()).map(([l, label]) => `## ${label}\n\n${text[l]}`).join("\n\n")} />}
      <TooLongNotice value={longest} max={LEGAL_MAX} text={t("El texto es demasiado largo.")} />
      <div className="flex flex-wrap items-center gap-2">
        <button className="btn-primary py-1.5" onClick={save} disabled={pending || !dirty || longest.length > LEGAL_MAX}>
          {pending && <Loader2 size={15} className="animate-spin" />} {t("Guardar")}
        </button>
        <button className="btn-secondary py-1.5" onClick={() => setPreview((p) => !p)}>{preview ? t("Volver a editar") : t("Vista previa")}</button>
        <button className="btn-secondary py-1.5" onClick={() => void replaceWith(defaultLegalMarkdown(kind, lang))} disabled={preview || text[lang] === defaultLegalMarkdown(kind, lang)}>{t("Partir del texto por defecto")}</button>
        <button className="btn-secondary py-1.5" onClick={() => void replaceWith("")} disabled={!text[lang]}>{t("Restaurar texto por defecto")}</button>
        <span className="text-xs text-slate-400">{text[lang].length} / {LEGAL_MAX}</span>
      </div>
      {preview && picked.source === "custom-es-fallback" && <p className="text-xs text-amber-600">{t("Sin texto en inglés, los lectores en inglés verán el texto en español.")}</p>}
      <p className="text-xs text-slate-500">
        {updatedAt ? t("Última modificación: {fecha}", { fecha: formatDate(updatedAt, "dateTime", locale) }) : t("Usando el texto genérico.")}
        {dirty && ` ${t("Hay cambios sin guardar.")}`}
      </p>
    </section>
  );
}
