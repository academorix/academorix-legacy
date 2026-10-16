import { scrubBreadcrumb, scrubErrorEvent } from "@academorix/analytics";
import { isReportableError } from "@academorix/api/http";
import * as Sentry from "@sentry/react";

import { APP_ENV, APP_VERSION } from "./config";

/*
 * Error reporting (backlog 1.3), the console twin of the mobile rules
 * (docs/adr/0008-sentry-mobile-errors.md, docs/adr/0012-error-tracking-web.md).
 * `VITE_SENTRY_DSN` is public configuration (a DSN only lets a client send events), set per
 * build environment; without it nothing is initialised and `reportError` logs in development only.
 *
 * No personal data: no user, no IP, no cookies, no headers or body, no query strings and no ids
 * in a route (`scrubErrorEvent`, the same redaction product analytics uses), no replay, no
 * tracing (HTTP spans name full request URLs), and navigation is the only breadcrumb.
 */

const DSN = (import.meta.env.VITE_SENTRY_DSN as string | undefined) ?? "";

/** Whether this build reports to Sentry. */
export const errorReportingConfigured = DSN.length > 0 && DSN !== "__unset__";

/** Browser noise that is not an app fault. */
const IGNORED_ERRORS = [
  "ResizeObserver loop limit exceeded",
  "ResizeObserver loop completed with undelivered notifications.",
];
/** Scripts that are not ours (extensions injected into the page). */
const DENIED_URLS = [/^chrome-extension:\/\//i, /^moz-extension:\/\//i, /^safari-extension:\/\//i];

/** Call once, first thing in `main.tsx`. */
export function initErrorReporting(): void {
  if (!errorReportingConfigured) return;
  Sentry.init({
    dsn: DSN,
    environment: APP_ENV,
    release: APP_VERSION,
    sendDefaultPii: false,
    // No tracing: HTTP spans carry full request URLs (ath_ / per_ ids, queries).
    tracesSampleRate: 0,
    ignoreErrors: IGNORED_ERRORS,
    denyUrls: DENIED_URLS,
    beforeSend: scrubErrorEvent,
    beforeBreadcrumb: scrubBreadcrumb,
    initialScope: { tags: { surface: "console" } },
  });
}

/**
 * `createRoot` options that send React 19's render errors to Sentry (caught by a boundary,
 * uncaught, recoverable). Empty without a DSN, so React keeps its defaults.
 */
export function reactRootErrorHandlers(): {
  onCaughtError?: ReturnType<typeof Sentry.reactErrorHandler>;
  onUncaughtError?: ReturnType<typeof Sentry.reactErrorHandler>;
  onRecoverableError?: ReturnType<typeof Sentry.reactErrorHandler>;
} {
  if (!errorReportingConfigured) return {};
  return {
    onCaughtError: Sentry.reactErrorHandler(),
    onUncaughtError: Sentry.reactErrorHandler(),
    onRecoverableError: Sentry.reactErrorHandler(),
  };
}

/** Report a handled error with a short, value-free context (`area`, codes). */
export function reportError(error: unknown, context: Record<string, string> = {}): void {
  if (!errorReportingConfigured) {
    if (import.meta.env.DEV) console.warn("[error]", error, context);
    return;
  }
  Sentry.withScope((scope) => {
    for (const [k, v] of Object.entries(context)) scope.setTag(k, v);
    Sentry.captureException(error);
  });
}

/**
 * For the query and mutation caches' `onError`: report a failed request only when it is a fault
 * (a server error or a bug), never an answer the member can act on (see `isReportableError`).
 */
export function reportRequestError(error: unknown): void {
  if (isReportableError(error)) reportError(error, { area: "request" });
}
