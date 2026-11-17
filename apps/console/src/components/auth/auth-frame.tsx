import { ACADEMORIX_LOCALES, type AcademorixLocale } from "@academorix/i18n/definitions";
import { readTenantTheme } from "@academorix/theming";
import { clsx } from "clsx";
import { useEffect, useState, type ReactNode } from "react";

import { BrandLogo } from "@/components/appearance/brand-logo";
import { PoweredBy as ThemePoweredBy } from "@/components/appearance/powered-by";
import { Wordmark } from "@/components/dashboard/wordmark";
import { useAuthAcademy, type AuthAcademy } from "@/lib/auth-branding";
import { useI18n } from "@/lib/i18n";
import { useTheme } from "@/lib/theme";
import { BRAND_RESET_EVENT } from "@/lib/theme-reset";

import { Carousel } from "./carousel";
import { SLIDES, type AuthContextKind } from "./slides";
import { TipLine } from "./tip-line";

/*
 * The Auth Frame (spec 044, Requirement 2) — every authentication screen of the console:
 *
 *   ≥ 1280 px   5/12 form column on the reading-start side, 7/12 Brand Panel (the carousel, or
 *               the academy when a Workspace Hint names one);
 *   1024–1279   half and half;
 *   < 1024 px   one column, the Tip Line above the form.
 *
 * The form content is a real column (≈ 440 px, wider for a dense step), centred both ways in its
 * half; the panel is an inset, lit stage (`.auth-stage` in styles.css) whose content width is
 * capped, so ultra-wide screens add air, not stretch.
 *
 * The brand programme field stays behind the form column on every width (2.4). With Academy
 * Context the academy's logo and name lead the form column and the Academorix wordmark gives way
 * to the Powered-by mark (2.6). Right-to-left needs no special case: the grid follows `dir`, so
 * the form column sits on the right in Arabic (2.5).
 *
 * The academy's theme on these pages is spec 043's: the bootstrap payload's `academy` (logo,
 * brand colour) is fed to the theme runtime, so buttons, focus rings and links wear the academy's
 * colour before anyone signs in. Once signed in, `<ThemeSync>` replaces it with the full theme.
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
  const { feed } = useTheme();
  // A brand reset (sign-out, expiry) must not strip a legitimate workspace brand: feed it again.
  const [resets, setResets] = useState(0);
  useEffect(() => {
    const on = () => setResets((n) => n + 1);
    window.addEventListener(BRAND_RESET_EVENT, on);
    return () => window.removeEventListener(BRAND_RESET_EVENT, on);
  }, []);
  useEffect(() => {
    if (!academy) return;
    feed({
      tenantInput: readTenantTheme({
        logo: academy.logo,
        primary: academy.brandColor,
      }),
    });
  }, [academy, feed, resets]);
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
          // 1024–1279: half and half; ≥ 1280: 5/12 form, 7/12 panel. A denser step leans the
          // split towards the form until there is room for both.
          wide
            ? "lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] xl:grid-cols-2 2xl:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]"
            : "lg:grid-cols-2 xl:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]",
        )}
        data-auth-frame={academy ? "academy" : context}
        id="main"
      >
        {/* Desktop app, macOS: the empty top edge drags the window (hidden everywhere else). */}
        <div aria-hidden className="titlebar-strip" data-tauri-drag-region />
        <div className="relative isolate flex min-h-dvh min-w-0 flex-col px-4 py-6 sm:px-8 lg:px-10 lg:py-8 xl:px-14">
          {/* Brand programme field behind the form column: a faint texture at the top corner. */}
          <div
            aria-hidden
            className="brand-pattern-programme-field pointer-events-none absolute inset-0 -z-10 opacity-40 [mask-image:radial-gradient(ellipse_80%_45%_at_0%_0%,black,transparent_75%)] rtl:[mask-image:radial-gradient(ellipse_80%_45%_at_100%_0%,black,transparent_75%)]"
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
            className={clsx(
              "mx-auto flex w-full min-w-0 flex-1 flex-col justify-center gap-6 py-10",
              wide ? "max-w-xl" : "max-w-[27.5rem]",
            )}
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
      className="sticky top-0 hidden h-dvh min-h-[40rem] min-w-0 self-start p-3 ps-0 lg:block"
      data-testid="auth-brand-panel"
    >
      {/* The stage: inset, rounded, lit; the aside is sticky so a long form scrolls past it. */}
      <div className="auth-stage flex h-full overflow-hidden rounded-surface text-foreground ring-1 ring-foreground/5">
        <div
          aria-hidden
          className="brand-pattern-slash-field pointer-events-none absolute inset-0 -z-10 opacity-50 [mask-image:radial-gradient(ellipse_60%_50%_at_88%_0%,black,transparent_80%)] rtl:[mask-image:radial-gradient(ellipse_60%_50%_at_12%_0%,black,transparent_80%)]"
        />
        <div className="relative mx-auto flex w-full max-w-[52rem] min-w-0 flex-col px-10 py-10 xl:px-16 xl:py-14">
          {academy ? (
            <AcademyPanel academy={academy} />
          ) : (
            <>
              <p className="mb-8 flex items-center gap-2.5 type-small font-semibold text-muted">
                <span aria-hidden className="block h-4 w-1.5 -skew-x-12 rounded-xs bg-accent" />
                {t("auth.panel.kicker")}
              </p>
              <Carousel context={context} held={held} slides={SLIDES[context]} />
            </>
          )}
        </div>
      </div>
    </aside>
  );
}

function AcademyLogo({ academy, size }: { academy: AuthAcademy; size: number }) {
  // Per-mode logo; a lone logo on a tile that contrasts with it, never a forced white (#16).
  return (
    <BrandLogo
      fallback={<AcademyInitial academy={academy} size={size} />}
      logo={academy.logo}
      size={size}
    />
  );
}

function AcademyInitial({ academy, size }: { academy: AuthAcademy; size: number }) {
  return (
    <span
      aria-hidden
      className="grid shrink-0 place-items-center rounded-surface bg-surface-secondary font-semibold text-surface-secondary-foreground"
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
      <span className="truncate type-body-lg font-semibold">{academy.name}</span>
    </div>
  );
}

/** Academy Context on the panel: logo, name and the academy's colour as an accent bar. */
function AcademyPanel({ academy }: { academy: AuthAcademy }) {
  const { t } = useI18n();
  return (
    <div
      className="flex h-full w-full flex-col justify-center gap-8"
      data-testid="auth-academy-context"
    >
      <div className="flex items-center gap-5">
        <span className="rounded-surface bg-surface p-2 shadow-2xl shadow-black/25">
          <AcademyLogo academy={academy} size={96} />
        </span>
        {academy.brandColor ? (
          <span
            aria-hidden
            className="block h-10 w-2.5 -skew-x-12 rounded-xs"
            style={{ background: academy.brandColor }}
          />
        ) : null}
      </div>
      <div className="max-w-[40rem] space-y-4">
        <h2 className="auth-hero text-[clamp(2.75rem,min(4.4vw,7.5vh),4.75rem)]">
          {t("auth.frame.academyWelcome", { name: academy.name })}
        </h2>
        <p className="max-w-[34rem] type-body-lg leading-relaxed text-muted xl:type-h3">
          {t("auth.frame.academyBody")}
        </p>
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
              "min-h-8 rounded-full px-2.5 type-caption sm:px-3 font-semibold transition-colors outline-none focus-visible:ring-2 focus-visible:ring-focus",
              active
                ? "bg-background text-foreground shadow-xs"
                : "text-muted hover:text-foreground",
            )}
            lang={l.code}
            type="button"
            onClick={() => setLocale(l.code as AcademorixLocale)}
          >
            {/* The short code on a phone keeps three languages inside 375 px; the name stays
                the accessible name either way. */}
            <span aria-hidden className="sm:hidden">
              {l.code.toUpperCase()}
            </span>
            <span className="max-sm:sr-only">{l.nativeLabel}</span>
          </button>
        );
      })}
    </div>
  );
}
