import { toast } from "@heroui/react";
import type { ReactNode } from "react";

import {
  classifyError,
  entityMissing,
  failureSentence,
  isSecondFactorRequired,
  moneyErrorCode,
  runningJobOf,
  type ErrorCategory,
} from "./errors";
import { openJobs } from "./events";
import { toastTimeout, type ToastKind } from "./feedback-rules";
import { promptSecurityFor } from "./security-prompt";

/*
 * The console's one toast helper (spec 051 D11, plan §82), over HeroUI's toast queue.
 * Durations from the feedback rules (`feedback-rules.ts`, ui.md 5g.8): success / info 4 s,
 * warning 6 s, a toast with an action 8 s, danger stays until dismissed; Ops can set the times and
 * the member's "Keep messages on screen longer" doubles them (`FeedbackSettingsSync`). One way to
 * report a failed request: `notify.apiError(err)`, worded like ErrorState.
 *
 * Toast copy for API errors needs the catalog outside React: `NotifyBridge` (mounted once in
 * app/providers.tsx) hands `notify` the current translator.
 */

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

const options = (kind: ToastKind, o?: NotifyOptions) => ({
  description: o?.description,
  timeout: toastTimeout(kind, { timeout: o?.timeout, hasAction: Boolean(o?.action) }),
  actionProps: o?.action
    ? { children: o.action.label, onPress: o.action.onPress, variant: "secondary" as const }
    : undefined,
});

const MONEY_FALLBACK: Record<string, string> = {
  refund_destination_exceeds_paid:
    "That refund is more than was paid that way on this invoice. Refund the rest to wallet credit, or choose the way it was paid.",
  connect_account_already_linked:
    "That Stripe account is already connected to another academy. Use a separate Stripe account for each academy.",
  connect_country_unavailable:
    "Card payments aren't available in your country yet. You can still record cash and bank transfer payments.",
  invoicing_entity_incomplete:
    "Invoices can't be issued yet: your business details still need {missing}. Add them in Settings, Invoicing.",
  instalments_unavailable:
    "Instalment plans aren't available yet. Record part payments on the invoice instead.",
  payment_settled_order:
    "This payment settled an order that has already moved on, so it can't be reversed. Refund the order instead.",
  payment_already_refunded:
    "Part of this payment was already refunded, so it can't be reversed. Refund or credit the rest instead.",
  payment_unconfirmed:
    "We couldn't confirm the payment with the card provider yet. Check the invoice in a minute before trying again.",
};
const MISSING_FALLBACK = {
  legalName: "a legal name",
  address: "an address",
  taxNumber: "a valid tax number",
} as const;
const camelCode = (s: string) => s.replace(/_([a-z])/g, (_m, c: string) => c.toUpperCase());

/** The plain sentence for a money refusal with a stable code (null for any other error). */
export function moneyErrorSentence(e: unknown): string | null {
  const code = moneyErrorCode(e);
  if (!code) return null;
  const missing = entityMissing(e)
    .map((m) => translate(`console.money.missing.${m}`, MISSING_FALLBACK[m]))
    .join(translate("console.money.missing.and", " and "));
  return translate(`console.money.error.${camelCode(code)}`, MONEY_FALLBACK[code]!, {
    missing: missing || translate("console.money.missing.details", "a few details"),
  });
}

/** Where the business details are completed (Settings, Invoicing, business entities). */
export const ENTITY_SETTINGS_PATH = "/settings/invoicing";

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
 * One sentence for a failed request: a money refusal's own copy, then its stable code's catalogue
 * text, the server's, or the category's.
 */
function sentence(e: unknown, category: ErrorCategory): string {
  return moneyErrorSentence(e) ?? failureSentence(e, category, translate);
}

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
      (moneyErrorCode(e) === "invoicing_entity_incomplete"
        ? {
            label: translate("console.money.error.completeEntity", "Complete business details"),
            onPress: () => goTo(ENTITY_SETTINGS_PATH),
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
  return sentence(e, classifyError(e));
}
