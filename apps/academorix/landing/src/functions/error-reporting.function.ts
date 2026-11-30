import * as Sentry from "@sentry/react";
import type { ErrorEvent } from "@sentry/react";

import { maskPrivatePath, maskPrivateUrl } from "./recognition/private-path.function";

/*
 * Browser error reporting for the landing site (backlog 1.3), same rules as the console and the
 * app (apps/academorix/docs/src/internal/adr/0008-sentry-mobile-errors.md). `NEXT_PUBLIC_SENTRY_DSN` is public configuration
 * (a DSN only lets a client send events), inlined per build; without it nothing is initialised.
 * No personal data: no user, IP, cookies, headers, bodies or query strings, no replay, no tracing,
 * and navigation breadcrumbs without their URLs.
 * shortcut: client-side only, server / Worker errors stay in Cloudflare's logs; add
 * @sentry/cloudflare if those need alerting.
 */

const DSN = process.env.NEXT_PUBLIC_SENTRY_DSN ?? "";

/** Whether this build reports to Sentry. */
export const errorReportingConfigured = DSN.length > 0;

/** The address without its query, hash or the credential in it (a certificate number, a QR token). */
const stripQuery = (url: string) => maskPrivateUrl(url);

/**
 * Every browser data option of Sentry 11 off (it replaced `sendDefaultPii` with `dataCollection`, whose defaults
 * collect user info, cookies, headers, bodies and query strings). ADR 0008; pinned by the unit test.
 */
export const NO_DATA_COLLECTION = {
  userInfo: false,
  cookies: false,
  httpHeaders: false,
  httpBodies: [],
  urlQueryParams: false,
};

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
  // The transaction name is the route; mask it too in case it was taken from the address.
  if (event.transaction) event.transaction = maskPrivatePath(event.transaction);
  return event;
}

let started = false;

/** Call once on the client (the root `Providers`). Server renders are a no-op. */
export function initErrorReporting(): void {
  if (started || !errorReportingConfigured || typeof window === "undefined") return;
  started = true;
  Sentry.init({
    dsn: DSN,
    environment: process.env.NEXT_PUBLIC_APP_ENV ?? "development",
    // Release tag (a version or commit) set per build; unset, Sentry groups by environment only.
    release: process.env.NEXT_PUBLIC_APP_VERSION || undefined,
    dataCollection: NO_DATA_COLLECTION,
    // No tracing: spans carry full request URLs.
    tracesSampleRate: 0,
    beforeSend: scrubEvent,
    beforeBreadcrumb: (b) => (b.category === "navigation" ? { ...b, data: undefined } : null),
  });
}

/** Report a handled error with a short, value-free context (`area`, codes). */
export function reportError(error: unknown, context: Record<string, string> = {}): void {
  if (!errorReportingConfigured) {
    if (process.env.NODE_ENV === "development") console.warn("[error]", error, context);
    return;
  }
  Sentry.withScope((scope) => {
    for (const [k, v] of Object.entries(context)) scope.setTag(k, v);
    Sentry.captureException(error);
  });
}
