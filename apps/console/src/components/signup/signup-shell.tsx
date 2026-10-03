import { ACADEMORIX_LOCALES, type AcademorixLocale } from "@academorix/i18n/definitions";
import { Check } from "@gravity-ui/icons";
import { clsx } from "clsx";
import type { ReactNode } from "react";

import { Wordmark } from "@/components/dashboard/wordmark";
import { useI18n } from "@/lib/i18n";

/*
 * The sign-up page's frame — the same look as /sign-in (brand programme field behind a
 * narrow column, the wordmark, a card per step) — plus the language switch and the 1–4
 * step progress. The password-reset pages (/forgot-password, /reset-password) use it too.
 */

export type SignupStepId = "account" | "verify" | "academy" | "done";
export const SIGNUP_STEPS: readonly SignupStepId[] = ["account", "verify", "academy", "done"];

export function SignupShell({
  children,
  wide,
  docTitle,
}: {
  children: ReactNode;
  wide?: boolean;
  /** The document title; defaults to sign-up's (the password-reset pages pass their own). */
  docTitle?: string;
}) {
  const { t } = useI18n();
  return (
    <>
      <title>{docTitle ?? t("console.signup.docTitle")}</title>
      <main
        className="relative isolate grid min-h-dvh place-items-center bg-background px-4 py-10"
        id="main"
      >
        {/* Brand programme field (low contrast, decorative), as on /sign-in. */}
        <div
          aria-hidden
          className="brand-pattern-programme-field brand-pattern-sides pointer-events-none absolute inset-0 -z-10 opacity-70"
        />
        <div className={clsx("w-full min-w-0 space-y-6", wide ? "max-w-xl" : "max-w-md")}>
          <div className="flex items-center justify-between gap-3">
            <Wordmark className="h-7 text-[28px]" />
            <LanguageSwitch />
          </div>
          {children}
        </div>
      </main>
    </>
  );
}

/** English ⇄ العربية (the console's own locale; sets lang + dir on <html>). */
function LanguageSwitch() {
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

/** "Step 2 of 4" + the four named steps; the current one is `aria-current="step"`. */
export function SignupProgress({ current }: { current: SignupStepId }) {
  const { t } = useI18n();
  const index = SIGNUP_STEPS.indexOf(current);
  return (
    <nav aria-label={t("console.signup.progress")} className="space-y-2">
      <p className="type-caption text-muted tabular-nums">
        {t("console.signup.stepOf", { step: index + 1, total: SIGNUP_STEPS.length })}
      </p>
      <ol className="grid grid-cols-4 gap-1.5">
        {SIGNUP_STEPS.map((id, i) => {
          const done = i < index;
          const now = i === index;
          return (
            <li key={id} aria-current={now ? "step" : undefined} className="min-w-0">
              <span
                aria-hidden
                className={clsx(
                  "block h-1 rounded-full",
                  done || now ? "bg-accent" : "bg-surface-secondary",
                )}
              />
              <span
                className={clsx(
                  "type-caption mt-1.5 flex items-center gap-1 truncate",
                  now ? "font-semibold text-foreground" : "text-muted",
                )}
              >
                {done ? <Check aria-hidden className="size-3 shrink-0" /> : null}
                <span className="truncate">{t(`console.signup.step.${id}`)}</span>
                {done ? <span className="sr-only">{t("console.signup.stepDone")}</span> : null}
              </span>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
