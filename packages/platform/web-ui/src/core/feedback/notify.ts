import { notify as sharedNotify, type NotifyAction, type NotifyUndo } from "@academorix/ui/web";
import type { ReactNode } from "react";

import {
  classifyError,
  failureSentence,
  isSecondFactorRequired,
  runningJobOf,
  type ErrorCategory,
} from "./errors";
import { openJobs } from "./events";
import { feedbackTimes, toastTimeout, type ToastKind } from "./feedback-rules";
import { promptSecurityFor } from "./security-prompt";

/*
 * The console's one toast helper (spec 051 D11, plan §82). The look and the promise flow are the
 * shared `notify` of `@academorix/ui/web` (ui.md "Feedback"). The durations come from the console's
 * feedback rules (`feedback-rules.ts`, ui.md 5g.8): success / info 4 s, warning 6 s, an action 8 s,
 * danger stays until dismissed; Ops can set the times and the member's "Keep messages on screen
 * longer" doubles them (`FeedbackSettingsSync`), and the result reaches the shared notify as its
 * `timeout`. This file adds one way to report a failed request, `notify.apiError(err)`, worded like
 * ErrorState.
 *
 * Toast copy for API errors needs the catalog outside React: `NotifyBridge` (mounted once in
 * app/providers.tsx) hands `notify` the current translator.
 */

interface NotifyBase {
  description?: ReactNode;
  /** Override the policy (ms; 0 = until dismissed). Use sparingly. */
  timeout?: number;
}

/** A failed request's options: an error toast may carry one action ("Reload", "Open it"), never Undo. */
export type NotifyErrorOptions = NotifyBase & { action?: NotifyAction };

/**
 * One button at most: an `action` ("Reload", "View"), or an `undo` whose accessible name (`label`) is
 * REQUIRED by type and says what it undoes ("Undo cell change"; ui.md "Feedback", ACA-2470). The button's
 * face is the shared "Undo" word; there is no default name.
 */
export type NotifyOptions = NotifyBase &
  ({ action?: NotifyAction; undo?: never } | { undo: NotifyUndo; action?: never });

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

/** The options with the rule's timeout in force (a caller's own `timeout` wins, then keep-longer). */
const timed = (kind: ToastKind, o?: NotifyOptions): NotifyOptions => ({
  ...o,
  timeout: toastTimeout(kind, { timeout: o?.timeout, hasAction: Boolean(o?.action ?? o?.undo) }),
});

/*
 * In-app navigation for toast actions (outside React). `NotifyNavigateBridge`, mounted inside the
 * router, hands over react-router's navigate; before it mounts, a full page load is the fallback.
 */
let navigateTo: (path: string) => void = (path) => window.location.assign(path);

export function setNotifyNavigator(fn: (path: string) => void): void {
  navigateTo = fn;
}

/** Go to a console path from a toast action. */
export const goTo = (path: string): void => navigateTo(path);

/**
 * What a product adds to `notify.apiError`: the sentence for a refusal only it knows (the
 * console's money refusals), and the one action beside that sentence. Registered once by the app
 * (`setApiErrorExtension`); an app that registers nothing gets the category's sentences only.
 */
export interface ApiErrorExtension {
  sentence?: (e: unknown) => string | null;
  action?: (e: unknown) => NotifyAction | undefined;
}

let extension: ApiErrorExtension = {};

export function setApiErrorExtension(next: ApiErrorExtension): void {
  extension = next;
}

/**
 * One sentence for a failed request: the product's own copy for its refusal, then its stable
 * code's catalogue text, the server's, or the category's.
 */
function sentence(e: unknown, category: ErrorCategory): string {
  return extension.sentence?.(e) ?? failureSentence(e, category, translate);
}

export const notify = {
  success: (message: ReactNode, o?: NotifyOptions) =>
    sharedNotify.success(message, timed("success", o)),
  info: (message: ReactNode, o?: NotifyOptions) => sharedNotify.info(message, timed("info", o)),
  warning: (message: ReactNode, o?: NotifyOptions) =>
    sharedNotify.warning(message, timed("warning", o)),
  danger: (message: ReactNode, o?: NotifyOptions) =>
    sharedNotify.danger(message, timed("danger", o)),
  /**
   * A failed request: the catalogue's text for its stable code (`error.code.<code>`), else the
   * server's words (validation / permission), else the category's sentence.
   */
  apiError: (e: unknown, o?: NotifyErrorOptions) => {
    // Row 20.7: a money moment refused for want of a second factor opens the enrolment prompt.
    if (promptSecurityFor(e))
      return sharedNotify.info(
        translate(
          "console.error.secondFactor.title",
          "Protect your account before payments and exports",
        ),
        timed("info"),
      );
    const category = classifyError(e);
    const message = sentence(e, category);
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
      extension.action?.(e) ??
      (category === "conflict"
        ? {
            label: translate("console.error.reload", "Reload"),
            onPress: () => window.location.reload(),
          }
        : undefined);
    return sharedNotify.danger(message, timed("danger", { ...o, ...(action ? { action } : {}) }));
  },
  /**
   * The shared promise flow: the loading toast, then success for 4 s or a danger that stays. The
   * member's "Keep messages on screen longer" doubles the success time here too.
   */
  promise: (<T>(
    work: Promise<T> | (() => Promise<T>),
    words: Parameters<typeof sharedNotify.promise<T>>[1],
    o?: { scale?: number },
  ) =>
    sharedNotify.promise(work, words, {
      scale: feedbackTimes().keepLonger ? 2 : 1,
      ...o,
    })) as typeof sharedNotify.promise,
  close: (id: string) => sharedNotify.close(id),
  /** Every toast on screen, queued or showing (the check-in station clears them when it locks). */
  clearAll: () => sharedNotify.close(),
};

/** The sentence `notify.apiError` would show, for inline use (form-level errors). */
export function errorSentence(e: unknown): string {
  if (isSecondFactorRequired(e))
    return translate(
      "console.error.secondFactor.body",
      "Connecting Stripe, payouts and exports need a passkey or two-step verification on your account. Set one up, then try again.",
    );
  return sentence(e, classifyError(e));
}
