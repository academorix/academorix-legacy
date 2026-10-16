import { scrubBreadcrumb, scrubErrorEvent } from "@academorix/analytics";
import * as Sentry from "@sentry/browser";

/*
 * Landing error reporting (backlog 1.3, docs/adr/0017-error-tracking-web.md): browser errors only,
 * the twin of the console and the mobile app. `NEXT_PUBLIC_SENTRY_DSN` is public configuration (a
 * DSN only lets a client send events), inlined at build time per environment; without it nothing
 * is initialised and `reportError` logs in development only.
 *
 * No personal data and no storage: no user, no IP, no cookies, headers, body or query strings, no
 * ids in a route (`scrubErrorEvent`, the redaction product analytics uses), no replay, no tracing,
 * no session tracking (it would need browser storage, so the consent banner would have to gate it)
 * and navigation is the only breadcrumb. What is sent is a stack trace with a normalised route.
 */

const DSN = process.env.NEXT_PUBLIC_SENTRY_DSN ?? "";

/** The environment name sent with every event (`NEXT_PUBLIC_APP_ENV`, set by the deploy). */
export const APP_ENV: string =
  process.env.NEXT_PUBLIC_APP_ENV ||
  (process.env.NODE_ENV === "production" ? "production" : "development");

/** Whether this build reports to Sentry. */
export const errorReportingConfigured = DSN.length > 0 && DSN !== "__unset__";

/** Browser noise that is not a site fault. */
const IGNORED_ERRORS = [
  "ResizeObserver loop limit exceeded",
  "ResizeObserver loop completed with undelivered notifications.",
];
/** Scripts that are not ours (extensions injected into the page). */
const DENIED_URLS = [/^chrome-extension:\/\//i, /^moz-extension:\/\//i, /^safari-extension:\/\//i];
/** Default integrations that read browser storage or the visitor's locale and zone. */
const DROPPED_INTEGRATIONS = new Set(["BrowserSession", "CultureContext"]);

let started = false;

/** Call once, first thing in the browser (`instrumentation-client.ts`). */
export function initErrorReporting(): void {
  if (started || !errorReportingConfigured) return;
  started = true;
  Sentry.init({
    dsn: DSN,
    environment: APP_ENV,
    ...(process.env.NEXT_PUBLIC_APP_VERSION
      ? { release: process.env.NEXT_PUBLIC_APP_VERSION }
      : {}),
    sendDefaultPii: false,
    tracesSampleRate: 0,
    ignoreErrors: IGNORED_ERRORS,
    denyUrls: DENIED_URLS,
    integrations: (defaults) => defaults.filter((i) => !DROPPED_INTEGRATIONS.has(i.name)),
    beforeSend: scrubErrorEvent,
    beforeBreadcrumb: scrubBreadcrumb,
    initialScope: { tags: { surface: "landing" } },
  });
}

/** Report a handled error with a short, value-free context (`area`, codes). */
export function reportError(error: unknown, context: Record<string, string> = {}): void {
  if (!errorReportingConfigured) {
    if (process.env.NODE_ENV !== "production") console.warn("[error]", error, context);
    return;
  }
  initErrorReporting();
  Sentry.withScope((scope) => {
    for (const [k, v] of Object.entries(context)) scope.setTag(k, v);
    Sentry.captureException(error);
  });
}
