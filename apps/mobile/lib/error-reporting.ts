import { scrubBreadcrumb, scrubErrorEvent } from "@academorix/analytics";
import { isReportableError } from "@academorix/api/http";
import * as Sentry from "@sentry/react-native";
import * as Updates from "expo-updates";
import type { ComponentType } from "react";

import { APP_ENV } from "./config";

/*
 * Error reporting (TASKLIST M.10 / L.29, ADR docs/adr/0008-sentry-mobile-errors.md): Sentry for
 * crashes and handled errors. `EXPO_PUBLIC_SENTRY_DSN` is public configuration (a DSN only lets
 * a client send events), set per EAS environment; without it nothing is initialised and
 * `reportError` only logs in development.
 *
 * No personal data leaves the phone: no user, no IP (`sendDefaultPii: false`), no screenshots,
 * no view hierarchy, no session replay — the audience includes children. Events carry the app
 * environment and the update id only; callers pass token names or codes, never values.
 */

const DSN = process.env.EXPO_PUBLIC_SENTRY_DSN ?? "";

/** Whether this build reports to Sentry. */
export const errorReportingConfigured = DSN.length > 0;

if (errorReportingConfigured) {
  Sentry.init({
    dsn: DSN,
    environment: APP_ENV,
    sendDefaultPii: false,
    attachScreenshot: false,
    attachViewHierarchy: false,
    enableAutoSessionTracking: true,
    // No performance tracing: HTTP spans carry full request URLs (ath_ / per_ ids, queries).
    tracesSampleRate: 0,
    // Breadcrumbs from the console and network carry URLs and messages: keep navigation only,
    // with ids taken out of the routes. Events lose user, request data and any email, person id,
    // date or long number in a message (`scrubErrorEvent`, the redaction analytics uses).
    beforeBreadcrumb: scrubBreadcrumb,
    beforeSend: scrubErrorEvent,
  });
  Sentry.getGlobalScope().setTag("expo-update-id", Updates.updateId ?? "embedded");
}

/** Report a handled error with a short, value-free context (`area`, token names, codes). */
export function reportError(error: unknown, context: Record<string, string> = {}): void {
  if (!errorReportingConfigured) {
    if (__DEV__) console.warn("[error]", error, context);
    return;
  }
  Sentry.withScope((scope) => {
    for (const [k, v] of Object.entries(context)) scope.setTag(k, v);
    Sentry.captureException(error);
  });
}

/**
 * For the query and mutation caches' `onError` (`lib/query.ts`): report a failed request only
 * when it is a fault (a server error or a bug), never an answer the member can act on.
 */
export function reportRequestError(error: unknown): void {
  if (isReportableError(error)) reportError(error, { area: "request" });
}

/** Wrap the root component: native crash handlers + the error boundary. */
export const withErrorReporting = <P extends Record<string, unknown>>(C: ComponentType<P>) =>
  errorReportingConfigured ? Sentry.wrap(C) : C;
