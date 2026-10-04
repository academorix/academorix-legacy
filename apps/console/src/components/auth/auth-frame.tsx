import { ACADEMORIX_LOCALES, type AcademorixLocale } from "@academorix/i18n/definitions";
import { clsx } from "clsx";
import { useState, type ReactNode } from "react";

import { PoweredBy as ThemePoweredBy } from "@/components/appearance/powered-by";
import { Wordmark } from "@/components/dashboard/wordmark";
import { useAuthAcademy, type AuthAcademy } from "@/lib/auth-branding";
import { useI18n } from "@/lib/i18n";

import { Carousel } from "./carousel";
import { SLIDES, type AuthContextKind } from "./slides";
import { TipLine } from "./tip-line";

/*
 * The Auth Frame (spec 044, Requirement 2) — every authentication screen of the console:
 *
 *   ≥ 1024 px   two columns: the form column (≤ 480 px) on the reading-start side, the Brand Panel
 *               filling the rest (the carousel, or the academy when a Workspace Hint names one);
 *   < 1024 px   one column, the Tip Line above the form.
 *
 * The brand programme field stays behind the form column on every width (2.4). With Academy
 * Context the academy's logo and name lead the form column and the Academorix wordmark gives way
 * to the Powered-by mark (2.6). Right-to-left needs no special case: the grid follows `dir`, so
 * the form column sits on the right in Arabic (2.5).
 *
 * The academy's theme on these pages is spec 043's — INTEGRATION(043): wrap the frame in the
 * theming package's provider fed from `academy.theme` (the bootstrap payload, spec 042) once both
 * exist; until then only the logo, the name and an accent bar carry the academy's colour.
 */

export type AuthFrameContext = AuthContextKind | "recovery";

export function AuthFrame({
  context,
  docTitle,
  wide,
  children,
}: {
  /** Which slides the panel shows: sign-in tips (also recovery) or the sign-up offers. */
  context: AuthFrameContext;
  docTitle: string;
  /** A denser step (sign-up's academy step) gets a wider form column. */
  wide?: boolean;
  children: ReactNode;
}) {
  const academy = useAuthAcademy();
  const slides = SLIDES[context === "signup" ? "signup" : "signin"];
  const [interacted, setInteracted] = useState(false);
  // Focus inside the form holds the carousel (it resumes when focus leaves the form).
  const [formFocused, setFormFocused] = useState(false);
  const touch = () => {
    if (!interacted) setInteracted(true);
  };

  return (
    <>
      <title>{docTitle}</title>
      <main
        className={clsx(
          "min-h-dvh bg-background lg:grid",
          wide
            ? "lg:grid-cols-[minmax(0,36rem)_minmax(0,1fr)]"
            : "lg:grid-cols-[minmax(0,30rem)_minmax(0,1fr)]",
        )}
        data-auth-frame={academy ? "academy" : context}
        id="main"
      >
        <div className="relative isolate flex min-h-dvh min-w-0 flex-col px-4 py-6 sm:px-8 lg:py-10">
          {/* Brand programme field behind the form column (low contrast, decorative). */}
          <div
            aria-hidden
            className="brand-pattern-programme-field brand-pattern-sides pointer-events-none absolute inset-0 -z-10 opacity-70"
            data-testid="auth-pattern"
          />
          <header className="flex items-center justify-between gap-3">
            {academy ? (
              <AcademyHeading academy={academy} />
            ) : (
              <Wordmark className="h-7 text-[28px]" />
            )}
            <LanguageSwitch />
          </header>
          <div
            className="mx-auto flex w-full min-w-0 max-w-md flex-1 flex-col justify-center gap-6 py-8"
            // The Tip Line stops on the first interaction with the form (3.7).
            onBlur={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setFormFocused(false);
            }}
            onFocus={() => setFormFocused(true)}
            onKeyDownCapture={touch}
            onPointerDownCapture={touch}
          >
            {academy ? null : (
              <div className="lg:hidden" data-testid="auth-tip-line">
                <TipLine slides={slides} stopped={interacted} />
              </div>
            )}
            {children}
          </div>
          {/* Spec 043, 4.1: without Academy Context the last academy's stored theme decides
              whether the themed "Powered by" mark shows (it renders nothing for the baseline). */}
          {academy ? <PoweredBy /> : <ThemePoweredBy className="self-center" signedOut />}
        </div>
        <BrandPanel
          academy={academy}
          context={context === "signup" ? "signup" : "signin"}
          held={formFocused}
        />
      </main>
    </>
  );
}

/** The desktop column beside the form: the carousel, or the academy (3.3). */
function BrandPanel({
  academy,
  context,
  held,
}: {
  academy: AuthAcademy | null;
  context: AuthContextKind;
  held: boolean;
}) {
  const { t } = useI18n();
  return (
    <aside
      aria-label={t("auth.frame.panel")}
      className="relative isolate hidden min-w-0 overflow-hidden bg-background text-foreground lg:flex lg:items-center lg:justify-center lg:p-12 xl:p-16"
      data-testid="auth-brand-panel"
      // The night stage: an inverted surface whatever the page's theme (brand kit: no glass).
      data-theme="dark"
    >
      <div
        aria-hidden
        className="brand-pattern-lanes pointer-events-none absolute inset-0 -z-10 opacity-40"
      />
      {academy ? (
        <AcademyPanel academy={academy} />
      ) : (
        <Carousel context={context} held={held} slides={SLIDES[context]} />
      )}
    </aside>
  );
}

function AcademyLogo({ academy, size }: { academy: AuthAcademy; size: number }) {
  return academy.logoUrl ? (
    <img
      alt=""
      className="shrink-0 rounded-md bg-white object-contain"
      height={size}
      src={academy.logoUrl}
      style={{ width: size, height: size }}
      width={size}
    />
  ) : (
    <span
      aria-hidden
      className="grid shrink-0 place-items-center rounded-md bg-surface-secondary font-semibold text-surface-secondary-foreground"
      style={{ width: size, height: size, fontSize: size * 0.42 }}
    >
      {academy.name.trim().charAt(0).toUpperCase()}
    </span>
  );
}

function AcademyHeading({ academy }: { academy: AuthAcademy }) {
  return (
    <div className="flex min-w-0 items-center gap-3">
      <AcademyLogo academy={academy} size={36} />
      <span className="truncate text-lg font-semibold">{academy.name}</span>
    </div>
  );
}

/** Academy Context on the panel: logo, name and the academy's colour as an accent bar. */
function AcademyPanel({ academy }: { academy: AuthAcademy }) {
  const { t } = useI18n();
  return (
    <div
      className="flex w-full max-w-md flex-col items-start gap-6"
      data-testid="auth-academy-context"
    >
      <AcademyLogo academy={academy} size={88} />
      {academy.brandColor ? (
        <span
          aria-hidden
          className="block h-1.5 w-16 rounded-full"
          style={{ background: academy.brandColor }}
        />
      ) : null}
      <div className="space-y-2">
        <h2 className="type-title text-[40px] leading-[1.05] italic">
          {t("auth.frame.academyWelcome", { name: academy.name })}
        </h2>
        <p className="text-base text-muted">{t("auth.frame.academyBody")}</p>
      </div>
    </div>
  );
}

/** "Powered by Academorix" — replaces the wordmark under Academy Context (2.6). */
function PoweredBy() {
  const { t } = useI18n();
  return (
    <p
      className="type-caption flex items-center justify-center gap-1.5 text-muted"
      data-testid="auth-powered-by"
    >
      {t("auth.frame.poweredBy")}
      <Wordmark className="h-3.5 text-[14px]" />
    </p>
  );
}

/** English ⇄ العربية (the console's own locale; sets lang + dir on <html>). */
export function LanguageSwitch() {
  const { t, locale, setLocale } = useI18n();
  const languages = ACADEMORIX_LOCALES.list({ includeQa: false });
  return (
    <div
      aria-label={t("console.shell.language")}
      className="flex shrink-0 items-center gap-1 rounded-full bg-surface-secondary p-0.5"
      role="group"
    >
      {languages.map((l) => {
        const active = locale === l.code;
        return (
          <button
            key={l.code}
            aria-pressed={active}
            className={clsx(
              "min-h-8 rounded-full px-3 text-xs font-semibold transition-colors outline-none focus-visible:ring-2 focus-visible:ring-focus",
              active
                ? "bg-background text-foreground shadow-xs"
                : "text-muted hover:text-foreground",
            )}
            lang={l.code}
            type="button"
            onClick={() => setLocale(l.code as AcademorixLocale)}
          >
            {l.nativeLabel}
          </button>
        );
      })}
    </div>
  );
}
