import { toast } from "@heroui/react";
import type { ReactNode } from "react";

import { classifyError, failureSentence, isSecondFactorRequired, runningJobOf } from "./errors";
import { openJobs } from "./events";
import { promptSecurityFor } from "./security-prompt";

/*
 * The console's one toast helper (spec 051 D11, plan §82), over HeroUI's toast queue.
 * Fixed durations — success / info 4 s, warning 6 s, danger stays until dismissed — and one
 * way to report a failed request: `notify.apiError(err)`, worded like ErrorState.
 *
 * Toast copy for API errors needs the catalog outside React: `NotifyBridge` (mounted once in
 * app/providers.tsx) hands `notify` the current translator.
 */

const DURATION = { success: 4000, info: 4000, warning: 6000, danger: 0 } as const;

export interface NotifyOptions {
  description?: ReactNode;
  /** One action button ("Undo", "Reload", "View"). */
  action?: { label: string; onPress: () => void };
  /** Override the policy (ms; 0 = until dismissed). Use sparingly. */
  timeout?: number;
}

type Translate = (
  key: string,
  fallback: string,
  values?: Record<string, string | number>,
) => string;
let translate: Translate = (_key, fallback) => fallback;

/** UI text from plain (non-React) code: the catalog entry in the current language, else `fallback`. */
export const uiText: Translate = (key, fallback, values) => translate(key, fallback, values);

/** Called by NotifyBridge whenever the language changes. */
export function setNotifyTranslator(t: Translate): void {
  translate = t;
}

const options = (kind: keyof typeof DURATION, o?: NotifyOptions) => ({
  description: o?.description,
  timeout: o?.timeout ?? DURATION[kind],
  actionProps: o?.action
    ? { children: o.action.label, onPress: o.action.onPress, variant: "secondary" as const }
    : undefined,
});

/** One sentence for a failed request: its stable code's catalogue text, the server's, or the category's. */
const sentence = (e: unknown) => failureSentence(e, classifyError(e), translate);

export const notify = {
  success: (message: ReactNode, o?: NotifyOptions) => toast.success(message, options("success", o)),
  info: (message: ReactNode, o?: NotifyOptions) => toast.info(message, options("info", o)),
  warning: (message: ReactNode, o?: NotifyOptions) => toast.warning(message, options("warning", o)),
  danger: (message: ReactNode, o?: NotifyOptions) => toast.danger(message, options("danger", o)),
  /**
   * A failed request: the catalogue's text for its stable code (`error.code.<code>`), else the
   * server's words (validation / permission), else the category's sentence.
   */
  apiError: (e: unknown, o?: NotifyOptions) => {
    // Row 20.7: a money moment refused for want of a second factor opens the enrolment prompt.
    if (promptSecurityFor(e))
      return toast.info(
        translate(
          "console.error.secondFactor.title",
          "Protect your account before payments and exports",
        ),
        options("info"),
      );
    const category = classifyError(e);
    const message = sentence(e);
    // V3: the same work (or the scope) is busy with one of the person's own jobs: open it.
    const running = runningJobOf(e);
    const action =
      o?.action ??
      (running?.jobId
        ? {
            label: translate("console.jobs.openRunning", "Open it"),
            onPress: () => openJobs(running.jobId),
          }
        : undefined) ??
      (category === "conflict"
        ? {
            label: translate("console.error.reload", "Reload"),
            onPress: () => window.location.reload(),
          }
        : undefined);
    return toast.danger(message, options("danger", { ...o, ...(action ? { action } : {}) }));
  },
  close: (id: string) => toast.close(id),
  /** Every toast on screen, queued or showing (the check-in station clears them when it locks). */
  clearAll: () => toast.clear(),
};

/** The sentence `notify.apiError` would show, for inline use (form-level errors). */
export function errorSentence(e: unknown): string {
  if (isSecondFactorRequired(e))
    return translate(
      "console.error.secondFactor.body",
      "Connecting Stripe, payouts and exports need a passkey or two-step verification on your account. Set one up, then try again.",
    );
  return sentence(e);
}
