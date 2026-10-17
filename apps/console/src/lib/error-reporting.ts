import * as Sentry from "@sentry/react";
import type { ErrorEvent } from "@sentry/react";

import { APP_ENV, APP_VERSION } from "./config";

/*
 * Error reporting (backlog 1.3), mirror of the mobile rules (docs/adr/0008-sentry-mobile-errors.md).
 * `VITE_SENTRY_DSN` is public configuration (a DSN only lets a client send events), set per build
 * environment; without it nothing is initialised. No personal data: no user, no IP, no cookies,
 * no query strings (they carry ids), no replay, and no console / network breadcrumbs.
 */

const DSN = (import.meta.env.VITE_SENTRY_DSN as string | undefined) ?? "";

/** Whether this build reports to Sentry. */
export const errorReportingConfigured = DSN.length > 0;

const stripQuery = (url: string) => url.split(/[?#]/)[0] ?? url;

/** Drop everything that can identify a person from an event. Exported for the unit test. */
export function scrubEvent<T extends ErrorEvent>(event: T): T {
  delete event.user;
  if (event.request) {
    delete event.request.cookies;
    delete event.request.headers;
    delete event.request.data;
    delete event.request.query_string;
    if (event.request.url) event.request.url = stripQuery(event.request.url);
  }
  return event;
}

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
    beforeSend: scrubEvent,
    beforeBreadcrumb: (b) => (b.category === "navigation" ? { ...b, data: undefined } : null),
    // Desktop shell (Tauri `withGlobalTauri`, 3D.10) vs browser; inline so this stays import-free.
    initialScope: { tags: { platform: "__TAURI__" in globalThis ? "desktop" : "web" } },
  });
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
