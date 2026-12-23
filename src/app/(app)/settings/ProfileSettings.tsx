"use client";

import { PasswordInput } from "@/components/ui/PasswordInput";
import { ArrowDownUp, Check, Link2, Monitor, Moon, Palette, PenLine, Sun, Languages } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  changePassword, createReleaseTemplate, deleteReleaseTemplate, disconnectGoogle, moveReleaseTemplate, updateCardStyle,
  updateAccent, updateEditorMode, updateProfileName, updateProjectOrder, updateReleaseTemplate, updateTheme, updateLocale,
} from "@/actions/profile";
import { cn } from "@/components/ui/cn";
import { InfoTip } from "@/components/ui/InfoTip";
import { useToast } from "@/components/ui/Toast";
import { useRadioGroup } from "@/components/ui/useRadioGroup";
import { preloadEnglish, useT } from "@/i18n/client";
import { ReleaseTemplateList } from "@/components/ReleaseTemplateList";
import { PlanTemplateLists } from "@/components/PlanTemplateLists";
import { DictationSection } from "./DictationSection";
import { DraftsSection } from "./DraftsSection";
import { ProfileTabs } from "./ProfileTabs";
import type { ProfileTab } from "./profile-tabs";
import type { CardStyleValue, EditorModeValue, TemplateOption } from "@/lib/types";
import { useActionTransition } from "@/components/useActionTransition";
import { useUnsavedChangesGuard } from "@/components/useUnsavedChangesGuard";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { actionThrowResult } from "@/lib/stale-action";
import { EmailSafe } from "@/components/ui/EmailSafe";
import { applyThemeColor } from "@/lib/theme-color";
import type { ProjectOrderValue } from "@/lib/project-order";

const USER_TEMPLATE_ACTIONS = { create: createReleaseTemplate, update: updateReleaseTemplate, move: moveReleaseTemplate, remove: deleteReleaseTemplate };

type ThemeValue = "SYSTEM" | "LIGHT" | "DARK";
type AccentValue = "BLUE" | "FOREST" | "SIENNA" | "MUSTARD" | "MONO" | "EVA";

// Muestra de cada tema: su color principal (brand-600) sobre su fondo (slate-200) de globals.css.
const ACCENTS: { value: AccentValue; label: string; swatch: string }[] = [
  { value: "BLUE", label: "Azul", swatch: "linear-gradient(135deg, #4f46e5 50%, #e2e8f0 50%)" },
  { value: "FOREST", label: "Verde bosque", swatch: "linear-gradient(135deg, #1f6b42 50%, #d2dccf 50%)" },
  { value: "SIENNA", label: "Siena", swatch: "linear-gradient(135deg, #a2491f 50%, #e6d7cb 50%)" },
  { value: "MUSTARD", label: "Mostaza", swatch: "linear-gradient(135deg, #9a7209 50%, #e5dec3 50%)" },
  { value: "MONO", label: "Blanco y negro", swatch: "linear-gradient(135deg, #111111 50%, #ffffff 50%)" },
  { value: "EVA", label: "Eva", swatch: "linear-gradient(135deg, #6b3fa0 50%, #a6e22e 50%)" },
];

interface Props {
  name: string;
  email: string;
  templates: { headers: TemplateOption[]; footers: TemplateOption[] };
  /** Cabeceras y pies del plan de trabajo para IA. */
  planTemplates: { headers: TemplateOption[]; footers: TemplateOption[] };
  cardStyle: CardStyleValue;
  editorMode: EditorModeValue;
  /** Orden de los proyectos en el selector y las listas. */
  projectOrder: ProjectOrderValue;
  clearDraftsOnLogout: boolean;
  theme: ThemeValue;
  accent: AccentValue;
  locale: "ES" | "EN";
  notifications: {
    emailAvailable: boolean;
  };
  google: { enabled: boolean; email: string | null; message: { ok: boolean; text: string } | null };
  /** Pestaña «Avisos»: la tarjeta «Avisos por email» y la de Telegram y WhatsApp (secciones del servidor). */
  notificationExtras?: React.ReactNode;
  tab: ProfileTab;
  /** `?tab=` pedido que no es ninguna pestaña (se abre «Cuenta» y se avisa). */
  unknownTab?: string;
  /** Pestaña «Cuenta»: cambio de email, verificación en dos pasos y sesiones (secciones del servidor). */
  accountExtra?: React.ReactNode;
  /** Pestaña «Cuenta», al final (tras Google): «Borrar mi cuenta». */
  accountEnd?: React.ReactNode;
  /** Pestaña «Preferencias»: proyectos en los que trabaja un administrador. */
  preferencesExtra?: React.ReactNode;
}

export function ProfileSettings(props: Props) {
  const t = useT();
  const router = useRouter();
  const toast = useToast();
  const [pending, start] = useActionTransition();
  const [name, setName] = useState(props.name);
  // Sin cambios, «Guardar» no haría nada: queda desactivado.
  const [savedName, setSavedName] = useState(props.name);
  const confirm = useConfirm();
  useUnsavedChangesGuard(name.trim() !== savedName, () => name.trim() !== savedName, () =>
    confirm({ title: t("Cambios sin guardar"), message: t("Has cambiado tu nombre y no lo has guardado. ¿Salir y descartar el cambio?"), confirmLabel: t("Descartar cambios"), cancelLabel: t("Seguir editando"), danger: true }));
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [repeat, setRepeat] = useState("");

  return (
    <div className="mx-auto max-w-3xl space-y-5 p-4 md:p-6">
      <h1 className="text-xl font-semibold">{t("Mi perfil")}</h1>

      <ProfileTabs active={props.tab} unknown={props.unknownTab} />

      {props.tab === "preferencias" && (
        <>
        <LanguageSection initial={props.locale} />
        <AppearanceSection initial={props.cardStyle} initialTheme={props.theme} initialAccent={props.accent} />
        <EditorModeSection initial={props.editorMode} />
        <ProjectOrderSection initial={props.projectOrder} />
        <DictationSection />
        <DraftsSection initial={props.clearDraftsOnLogout} />
        {props.preferencesExtra}
        </>
      )}

      {props.tab === "plantillas" && (
        <section className="card p-5">
          <h2 className="font-semibold">{t("Plantillas de release notes")}</h2>
          <p className="mt-0.5 flex items-center gap-1 text-sm text-slate-500">
            {t("Se insertan en el texto al generar una release; admiten Markdown.")}
            <InfoTip topic={t("Plantillas de release notes")}>{t("Puedes tener varias cabeceras y varios pies; en cada release eliges cuáles usar.")}</InfoTip>
          </p>
          <ReleaseTemplateList editorMode={props.editorMode} actions={USER_TEMPLATE_ACTIONS} kind="HEADER" title={t("Cabeceras")} initial={props.templates.headers} placeholder={t("Ej.: instrucciones de contexto para una IA.\n\n> Resume estos cambios para el equipo de negocio.")} />
          <ReleaseTemplateList editorMode={props.editorMode} actions={USER_TEMPLATE_ACTIONS} kind="FOOTER" title={t("Pies")} initial={props.templates.footers} placeholder={t("Ej.: checklist de validación.\n\n- [ ] Migraciones aplicadas\n- [ ] Prueba en producción")} />
        </section>
      )}

      {props.tab === "plantillas" && (
        <section className="card p-5" id="plan">
          <h2 className="font-semibold">{t("Plantillas del plan de trabajo para IA")}</h2>
          <p className="mt-0.5 flex items-center gap-1 text-sm text-slate-500">
            {t("Instrucciones para la IA al principio y al final del plan que genera una columna «Plan de trabajo para IA»; admiten Markdown.")}
            <InfoTip topic={t("Plantillas del plan de trabajo para IA")}>{t("Sin ninguna propia ni del proyecto, el plan usa las de serie, pensadas para Claude Code. Una nueva empieza con ese texto para que lo adaptes.")}</InfoTip>
          </p>
          <PlanTemplateLists editorMode={props.editorMode} actions={USER_TEMPLATE_ACTIONS} initial={props.planTemplates} />
        </section>
      )}

      {props.tab === "avisos" && props.notificationExtras}

      {props.tab === "cuenta" && (
        <>
        <section className="card p-5">
          <h2 className="font-semibold">{t("Perfil")}</h2>
          <form
            className="mt-4 space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              start(async () => {
                const res = await updateProfileName(name);
                toast(res.ok ? t("Perfil actualizado") : res.error, res.ok ? "success" : "error");
                if (res.ok) {
                  setSavedName(name.trim());
                  router.refresh();
                }
              });
            }}
          >
            <div>
              <div className="label">Email</div>
              <p className="text-sm"><EmailSafe text={props.email} /></p>
            </div>
            <div>
              <label className="label" htmlFor="pf-name">{t("Nombre visible")}</label>
              <input id="pf-name" className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} required />
            </div>
            <button className="btn-primary" disabled={pending || name.trim() === savedName}>{t("Guardar")}</button>
          </form>
        </section>

        <section className="card p-5">
          <h2 className="font-semibold">{t("Cambiar contraseña")}</h2>
          <p className="mt-0.5 text-sm text-slate-500">
            {props.notifications.emailAvailable
              ? t("Te enviaremos un enlace por email para confirmar el cambio; al confirmarlo se cerrará la sesión en todos los dispositivos.")
              : t("Se cerrará la sesión en el resto de dispositivos.")}
          </p>
          <form
            className="mt-4 space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              if (next !== repeat) return toast(t("Las contraseñas nuevas no coinciden."), "error");
              start(async () => {
                const res = await changePassword(current, next);
                toast(res.ok ? (res.data.pending ? t("Te hemos enviado un email: confirma el cambio con el enlace (caduca en 30 minutos).") : t("Contraseña actualizada")) : res.error, res.ok ? "success" : "error");
                if (res.ok) {
                  setCurrent("");
                  setNext("");
                  setRepeat("");
                }
              });
            }}
          >
            <input type="text" name="username" autoComplete="username" value={props.email} readOnly hidden />
            <div>
              <label className="label" htmlFor="pw-current">{t("Contraseña actual")}</label>
              <PasswordInput id="pw-current" className="input" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} required />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="label" htmlFor="pw-new">{t("Nueva contraseña (mín. 10)")}</label>
                <PasswordInput id="pw-new" className="input" autoComplete="new-password" minLength={10} value={next} onChange={(e) => setNext(e.target.value)} required />
              </div>
              <div>
                <label className="label" htmlFor="pw-repeat">{t("Repite la nueva")}</label>
                <PasswordInput id="pw-repeat" className="input" autoComplete="new-password" minLength={10} value={repeat} onChange={(e) => setRepeat(e.target.value)} required />
              </div>
            </div>
            <button className="btn-primary" disabled={pending || !current || !next || !repeat}>{t("Cambiar contraseña")}</button>
          </form>
        </section>

        {props.accountExtra}
        <GoogleSection google={props.google} />
        {props.accountEnd}
        </>
      )}
    </div>
  );
}

/** Idioma: los nombres de cada opción van en su propio idioma. */
const LOCALE_OPTIONS = [["ES", "Español"], ["EN", "English"]] as const;

function LanguageSection({ initial }: { initial: "ES" | "EN" }) {
  const t = useT();
  const toast = useToast();
  const [locale, setLocale] = useState(initial);
  const choose = async (value: "ES" | "EN") => {
    if (value === locale) return;
    const previous = locale;
    setLocale(value);
    // El diccionario de inglés se descarga aparte: ya en marcha mientras se guarda, el cambio de idioma es inmediato.
    if (value === "EN") preloadEnglish().catch(() => {}); // sin red se carga al aplicar el idioma
    const res = await updateLocale(value).catch((e) => actionThrowResult(e, t));
    if (!res.ok) {
      setLocale(previous);
      return toast(res.error, "error");
    }
  };
  const group = useRadioGroup(LOCALE_OPTIONS.length, LOCALE_OPTIONS.findIndex(([v]) => v === locale), (i) => choose(LOCALE_OPTIONS[i]![0]));
  return (
    <section className="card p-5">
      <h2 className="flex items-center gap-2 font-semibold"><Languages size={17} /> Idioma · Language</h2>
      <div className="mt-3 flex flex-wrap gap-2" {...group.groupProps} aria-label="Idioma · Language">
        {LOCALE_OPTIONS.map(([value, label], i) => (
          <button
            key={value}
            type="button"
            {...group.radioProps(i)}
            onClick={() => choose(value)}
            className="choice-card rounded-lg px-4 py-2 text-sm font-medium"
          >
            {label}
          </button>
        ))}
      </div>
    </section>
  );
}

function EditorModeSection({ initial }: { initial: EditorModeValue }) {
  const t = useT();
  const toast = useToast();
  const [mode, setMode] = useState(initial);
  const choose = async (value: EditorModeValue) => {
    const previous = mode;
    setMode(value);
    const res = await updateEditorMode(value).catch((e) => actionThrowResult(e, t));
    if (!res.ok) {
      setMode(previous);
      return toast(res.error, "error");
    }
  };
  return (
    <section className="card p-5">
      <h2 className="flex items-center gap-2 font-semibold"><PenLine size={17} /> {t("Edición de descripciones")}</h2>
      <p className="mt-0.5 text-sm text-slate-500">{t("Las descripciones se guardan siempre como Markdown; esto solo cambia cómo las escribes.")}</p>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        {([
          ["MARKDOWN", "Markdown", "Escribes los símbolos (**negrita**, - lista, # título). Al guardar se ve formateado."],
          ["WYSIWYG", "Con barra de formato", "Ves el resultado mientras escribes y aplicas negrita, listas o títulos con botones."],
        ] as const).map(([value, label, hint]) => (
          <button
            key={value}
            onClick={() => choose(value)}
            className="choice-card rounded-xl p-3 text-left"
            aria-pressed={mode === value}
          >
            <div className="text-sm font-medium">{t(label)}</div>
            <div className="mt-1 text-xs text-slate-500">{t(hint)}</div>
          </button>
        ))}
      </div>
    </section>
  );
}

/** Orden de los proyectos en el selector de la barra lateral y en las listas de proyectos. */
function ProjectOrderSection({ initial }: { initial: ProjectOrderValue }) {
  const t = useT();
  const toast = useToast();
  const [order, setOrder] = useState(initial);
  const choose = async (value: ProjectOrderValue) => {
    if (value === order) return;
    const previous = order;
    setOrder(value);
    const res = await updateProjectOrder(value).catch((e) => actionThrowResult(e, t));
    if (!res.ok) {
      setOrder(previous);
      return toast(res.error, "error");
    }
    // El selector de la barra lateral lo pinta el servidor: la acción revalida el layout y su respuesta ya lo trae en el
    // orden nuevo (sin router.refresh(), que volvería a pintar la página entera otra vez).
  };
  return (
    <section className="card p-5">
      <h2 className="flex items-center gap-2 font-semibold"><ArrowDownUp size={17} /> {t("Orden de los proyectos")}</h2>
      <p className="mt-0.5 text-sm text-slate-500">{t("En el selector de proyectos y en las listas de proyectos.")}</p>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        {([
          ["RECENT", "Usados recientemente", "Arriba el último que has abierto."],
          ["ALPHABETICAL", "Alfabético", "Por nombre, de la A a la Z."],
        ] as const).map(([value, label, hint]) => (
          <button
            key={value}
            type="button"
            onClick={() => void choose(value)}
            className="choice-card rounded-xl p-3 text-left"
            aria-pressed={order === value}
          >
            <div className="text-sm font-medium">{t(label)}</div>
            <div className="mt-1 text-xs text-slate-500">{t(hint)}</div>
          </button>
        ))}
      </div>
    </section>
  );
}

function GoogleSection({ google }: { google: Props["google"] }) {
  const t = useT();
  const router = useRouter();
  const toast = useToast();
  const [pending, start] = useActionTransition();
  return (
    <section id="google" className="card scroll-mt-4 p-5">
      <h2 className="flex items-center gap-2 font-semibold"><Link2 size={17} /> {t("Google Docs, Sheets y Slides")}</h2>
      <p className="mt-0.5 text-sm text-slate-500">
        {t("Conecta tu cuenta para crear documentos, hojas de cálculo y presentaciones desde las tarjetas con")} <code>@docs</code>, <code>@sheets</code> {t("y")} <code>@slides</code>.
        {" "}<InfoTip topic={t("Google Docs, Sheets y Slides")}>{t("Pizarro solo puede acceder a los archivos que crea él mismo (permiso")} <code>drive.file</code>).</InfoTip>
      </p>
      {google.message && (
        <p className={cn("mt-3 rounded-lg px-3 py-2 text-sm", google.message.ok ? "bg-emerald-50 text-emerald-800 dark:bg-emerald-500/10 dark:text-emerald-300" : "bg-red-50 text-red-700 dark:bg-red-500/10 dark:text-red-300")}>
          {google.message.text}
        </p>
      )}
      <div className="mt-4">
        {!google.enabled ? (
          <p className="text-sm text-slate-500">{t("Un administrador debe configurar el acceso con Google en Administración → Integraciones.")}</p>
        ) : google.email ? (
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-sm">{t("Conectada como")} <strong><EmailSafe text={google.email} /></strong></span>
            <button
              className="btn-secondary"
              disabled={pending}
              onClick={() =>
                start(async () => {
                  const res = await disconnectGoogle();
                  toast(res.ok ? t("Cuenta de Google desconectada") : res.error, res.ok ? "success" : "error");
                  if (res.ok) router.replace("/settings#google");
                  router.refresh();
                })
              }
            >
              {t("Desconectar")}
            </button>
          </div>
        ) : (
          <a href="/api/google/connect" className="btn-primary">{t("Conectar con Google")}</a>
        )}
      </div>
    </section>
  );
}

/** Aplica el tema al instante en <html>; el servidor lo vuelve a pintar tras revalidar. */
function applyTheme(value: ThemeValue) {
  const root = document.documentElement;
  if (value === "SYSTEM") root.removeAttribute("data-theme");
  else root.setAttribute("data-theme", value.toLowerCase());
  applyThemeColor(value === "SYSTEM" ? undefined : value === "DARK" ? "dark" : "light");
}

/** Aplica el acento al instante en <html> (BLUE = sin atributo). */
function applyAccent(value: AccentValue) {
  const root = document.documentElement;
  if (value === "BLUE") root.removeAttribute("data-accent");
  else root.setAttribute("data-accent", value.toLowerCase());
}

function AppearanceSection({ initial, initialTheme, initialAccent }: { initial: CardStyleValue; initialTheme: ThemeValue; initialAccent: AccentValue }) {
  const t = useT();
  const router = useRouter();
  const toast = useToast();
  const [style, setStyle] = useState(initial);
  const choose = async (value: CardStyleValue) => {
    setStyle(value);
    const res = await updateCardStyle(value).catch((e) => actionThrowResult(e, t));
    if (!res.ok) {
      setStyle(initial);
      return toast(res.error, "error");
    }
    router.refresh();
  };
  const [theme, setTheme] = useState(initialTheme);
  const chooseTheme = async (value: ThemeValue) => {
    const previous = theme;
    setTheme(value);
    applyTheme(value);
    const res = await updateTheme(value).catch((e) => actionThrowResult(e, t));
    if (!res.ok) {
      setTheme(previous);
      applyTheme(previous);
      return toast(res.error, "error");
    }
  };
  const [accent, setAccent] = useState(initialAccent);
  const chooseAccent = async (value: AccentValue) => {
    const previous = accent;
    setAccent(value);
    applyAccent(value);
    const res = await updateAccent(value).catch((e) => actionThrowResult(e, t));
    if (!res.ok) {
      setAccent(previous);
      applyAccent(previous);
      return toast(res.error, "error");
    }
  };
  const accentGroup = useRadioGroup(ACCENTS.length, ACCENTS.findIndex((a) => a.value === accent), (i) => chooseAccent(ACCENTS[i]!.value));
  // Color de las muestras de tarjeta: el del tema de color elegido (antes, siempre el índigo del tema por defecto).
  const sample = "var(--color-brand-500)";
  return (
    <section className="card p-5">
      <h2 className="flex items-center gap-2 font-semibold"><Palette size={17} /> {t("Apariencia")}</h2>
      <h3 className="mt-4 text-sm font-semibold">{t("Tema")}</h3>
      <p className="mt-0.5 text-sm text-slate-500">{t("«Sistema» sigue el modo claro u oscuro de tu dispositivo.")}</p>
      <div className="mt-3 grid gap-3 sm:grid-cols-3">
        {([
          ["SYSTEM", "Sistema", Monitor],
          ["LIGHT", "Claro", Sun],
          ["DARK", "Oscuro", Moon],
        ] as const).map(([value, label, Icon]) => (
          <button
            key={value}
            onClick={() => chooseTheme(value)}
            className="choice-card flex items-center gap-2 rounded-xl p-3 text-left text-sm"
            aria-pressed={theme === value}
          >
            <Icon size={16} /> {t(label)}
          </button>
        ))}
      </div>
      <h3 className="mt-6 text-sm font-semibold">{t("Tema de color")}</h3>
      <p className="mt-0.5 text-sm text-slate-500">{t("Colores de toda la app, en modo claro y oscuro.")}</p>
      <div {...accentGroup.groupProps} aria-label={t("Tema de color")} className="mt-3 flex flex-wrap gap-4">
        {ACCENTS.map(({ value, label, swatch }, i) => (
          <button
            key={value}
            type="button"
            {...accentGroup.radioProps(i)}
            onClick={() => chooseAccent(value)}
            className="group flex w-20 flex-col items-center gap-1.5 text-center text-xs focus-visible:outline-none"
          >
            <span
              className={cn(
                "flex h-9 w-9 items-center justify-center rounded-full group-focus-visible:outline-3 group-focus-visible:outline-offset-4 ring-offset-2 ring-offset-white dark:ring-offset-slate-900",
                value === "MONO" && "border border-slate-300 dark:border-slate-600",
                accent === value ? "ring-2 ring-slate-900 dark:ring-slate-100" : "ring-1 ring-transparent hover:ring-slate-300 dark:hover:ring-slate-600",
              )}
              style={{ background: swatch }}
            >
              {accent === value && <Check size={16} className="text-white drop-shadow-[0_0_2px_rgb(0_0_0/0.9)]" />}
            </span>
            <span className={accent === value ? "font-semibold" : "text-slate-600 dark:text-slate-400"}>{t(label)}</span>
          </button>
        ))}
      </div>
      <h3 className="mt-6 text-sm font-semibold">{t("Tarjetas")}</h3>
      <p className="mt-0.5 text-sm text-slate-500">{t("Cómo se muestra el color de cada tarjeta en el tablero.")}</p>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        {([
          ["STRIPE", "Franja a la izquierda"],
          ["FILLED", "Tarjeta entera del color"],
        ] as const).map(([value, label]) => (
          <button
            key={value}
            onClick={() => choose(value)}
            className="choice-card rounded-xl p-3 text-left"
            aria-pressed={style === value}
          >
            <div
              className="relative overflow-hidden rounded-lg border border-slate-200 bg-white p-2.5 pl-3 text-sm font-medium dark:border-slate-700 dark:bg-slate-900"
              style={value === "FILLED" ? { backgroundColor: `color-mix(in srgb, ${sample} 15%, transparent)`, borderColor: `color-mix(in srgb, ${sample} 40%, transparent)` } : undefined}
            >
              {value === "STRIPE" && <span className="absolute inset-y-0 left-0 w-1" style={{ backgroundColor: sample }} />}
              {t("Tarjeta de ejemplo")}
            </div>
            <div className="mt-2 text-sm">{t(label)}</div>
          </button>
        ))}
      </div>
    </section>
  );
}
