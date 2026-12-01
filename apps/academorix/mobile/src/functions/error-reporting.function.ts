import { scrubBreadcrumb } from "@academorix/analytics";
import type { PasskeyBreadcrumb } from "@academorix/identity";
import * as Sentry from "@sentry/react-native";
import * as Updates from "expo-updates";
import type { ComponentType } from "react";

import { APP_ENV } from "./config.function";

/*
 * Error reporting (TASKLIST M.10 / L.29, ADR apps/academorix/docs/src/internal/adr/0008-sentry-mobile-errors.md): Sentry for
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
    // Breadcrumbs from the console and network carry URLs and messages: keep navigation, and the
    // value-free passkey failure (ACA-2765: ceremony, error name, app), read back strictly.
    // ACA-2952 (gap G2): navigation too goes through the scrub, so a route that carries a token
    // (`join/<token>`, `s/<token>`, `magic-link?token=`, `support/enter?token=`) never leaves the phone.
    beforeBreadcrumb: keptBreadcrumb,
  });
  Sentry.getGlobalScope().setTag("expo-update-id", Updates.updateId ?? "embedded");
}

/** What `beforeBreadcrumb` keeps (pure; tested): navigation and passkey, scrubbed; nothing else. */
export function keptBreadcrumb<
  T extends { category?: string; message?: string; data?: Record<string, unknown> },
>(b: T): T | null {
  return b.category === "navigation" || b.category === "passkey" ? scrubBreadcrumb(b) : null;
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

/** Wrap the root component: native crash handlers + the error boundary. */
export const withErrorReporting = <P extends Record<string, unknown>>(C: ComponentType<P>) =>
  errorReportingConfigured ? Sentry.wrap(C) : C;

/** A failed passkey ceremony as one breadcrumb (ACA-2765): the three value-free facts only. */
export function addPasskeyBreadcrumb(crumb: PasskeyBreadcrumb): void {
  if (!errorReportingConfigured) return;
  Sentry.addBreadcrumb({ ...crumb, data: { ...crumb.data } });
}
