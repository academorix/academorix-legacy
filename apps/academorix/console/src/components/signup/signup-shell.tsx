import { Check } from "@gravity-ui/icons";
import { clsx } from "clsx";
import type { ReactNode } from "react";

import { AuthFrame, type AuthFrameContext } from "@/components/auth/auth-frame";
import { useI18n } from "@/components/i18n/i18n";

/*
 * The sign-up page's frame: the Auth Frame (spec 044 — two columns on desktop with the offer
 * carousel, one column with the Tip Line on narrow screens, the language switch, the brand
 * programme field) plus the 1–4 step progress. The password-reset pages use it too, with the
 * sign-in tips (`context="recovery"`).
 */

export type SignupStepId = "account" | "verify" | "academy" | "done";
export const SIGNUP_STEPS: readonly SignupStepId[] = ["account", "verify", "academy", "done"];

export function SignupShell({
  children,
  wide,
  docTitle,
  context = "signup",
}: {
  children: ReactNode;
  wide?: boolean;
  /** The document title; defaults to sign-up's (the password-reset pages pass their own). */
  docTitle?: string;
  context?: AuthFrameContext;
}) {
  const { t } = useI18n();
  return (
    <AuthFrame context={context} docTitle={docTitle ?? t("console.signup.docTitle")} wide={wide}>
      {children}
    </AuthFrame>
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
                  "block h-1 rounded-control",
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
