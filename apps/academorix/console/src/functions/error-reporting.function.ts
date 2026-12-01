import { scrubBreadcrumb, scrubErrorEvent } from "@academorix/analytics";
import { isReportableError } from "@academorix/api/http";
import type { PasskeyBreadcrumb } from "@academorix/identity";
import type { ErrorEvent } from "@sentry/react";

import { APP_ENV, APP_VERSION } from "./config.function";
// Type only: the SDK itself is still loaded on demand (import() below), never in the first load.
import type * as SentrySdk from "./sentry-sdk.function";

/*
 * Error reporting (backlog 1.3), mirror of the mobile rules (apps/academorix/docs/src/internal/adr/0008-sentry-mobile-errors.md).
 * `VITE_SENTRY_DSN` is public configuration (a DSN only lets a client send events), set per build
 * environment; without it nothing is initialised. No personal data: no user, no IP, no cookies,
 * no query strings, no ids, emails, dates or long numbers in a URL, route or message (the same
 * redaction product analytics uses), no replay, and navigation is the only breadcrumb.
 *
 * The SDK is not in the first load (owner decision 2026-10-18, bundle split): it is imported after
 * the first paint. Errors thrown before then are held in a small queue and sent once it loads.
 */

// Vite gives the build its env object; under node:test there is none (no DSN, not DEV).
const env: Record<string, unknown> = (import.meta as { env?: Record<string, unknown> }).env ?? {};
const DSN = (env.VITE_SENTRY_DSN as string | undefined) ?? "";

/** Whether this build reports to Sentry. */
export const errorReportingConfigured = DSN.length > 0;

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
  return scrubErrorEvent(event);
}

type SentryModule = typeof SentrySdk;
type Pending = { error: unknown; context: Record<string, string> };

/** Errors seen before the SDK loaded; capped so a crash loop can't grow it. */
export const EARLY_QUEUE_MAX = 20;
let early: Pending[] | null = null;
let sentry: SentryModule | null = null;

function capture(s: SentryModule, { error, context }: Pending) {
  s.withScope((scope) => {
    for (const [k, v] of Object.entries(context)) scope.setTag(k, v);
    s.captureException(error);
  });
}

/** After the first paint: two frames, then idle (the shell has rendered by then). */
function afterFirstPaint(run: () => void) {
  const idle = globalThis.requestIdleCallback ?? ((cb: () => void) => setTimeout(cb, 1));
  requestAnimationFrame(() => requestAnimationFrame(() => idle(run)));
}

/**
 * Start reporting with `dsn`: queue early errors from `target`, load the SDK when `schedule`
 * fires, init it and flush the queue. Exported (with its seams) for the unit test.
 */
export function startErrorReporting(
  dsn: string,
  target: Pick<EventTarget, "addEventListener" | "removeEventListener">,
  load: () => Promise<SentryModule>,
  schedule: (run: () => void) => void,
): Promise<void> {
  early = [];
  sentry = null;
  const onError = (e: Event) =>
    queue({ error: (e as unknown as { error?: unknown }).error ?? e, context: {} });
  const onRejection = (e: Event) =>
    queue({ error: (e as unknown as { reason?: unknown }).reason, context: {} });
  target.addEventListener("error", onError);
  target.addEventListener("unhandledrejection", onRejection);
  return new Promise((resolve) =>
    schedule(() => {
      load()
        .then((s) => {
          s.init({
            dsn,
            environment: APP_ENV,
            release: APP_VERSION,
            dataCollection: NO_DATA_COLLECTION,
            // No tracing: HTTP spans carry full request URLs (ath_ / per_ ids, queries).
            tracesSampleRate: 0,
            beforeSend: scrubEvent,
            beforeBreadcrumb: scrubBreadcrumb,
            // Desktop shell (Tauri `withGlobalTauri`, 3D.10) vs browser; inline so this stays import-free.
            initialScope: { tags: { platform: "__TAURI__" in globalThis ? "desktop" : "web" } },
          });
          // The SDK installs its own global handlers in init(); ours are no longer needed.
          target.removeEventListener("error", onError);
          target.removeEventListener("unhandledrejection", onRejection);
          sentry = s;
          const held = early ?? [];
          early = null;
          for (const p of held) capture(s, p);
        })
        // A failed chunk load (offline, deploy in flight) must never break the app.
        .catch(() => undefined)
        .finally(resolve);
    }),
  );
}

function queue(p: Pending) {
  if (early && early.length < EARLY_QUEUE_MAX) early.push(p);
}

/** Call once, first thing in `main.tsx`. */
export function initErrorReporting(): void {
  if (!errorReportingConfigured) return;
  void startErrorReporting(DSN, window, () => import("./sentry-sdk.function"), afterFirstPaint);
}

/** Report a handled error with a short, value-free context (`area`, codes). */
export function reportError(error: unknown, context: Record<string, string> = {}): void {
  if (sentry) return capture(sentry, { error, context });
  if (early) return queue({ error, context });
  if (env.DEV) console.warn("[error]", error, context);
}

/**
 * A failed passkey ceremony as one breadcrumb (ACA-2765): the three value-free facts only (the
 * ceremony, the error name, the app); `scrubBreadcrumb` reads them back strictly. Before the SDK
 * has loaded there is nothing to attach it to, so it is dropped (the server's report still lands).
 */
export function addPasskeyBreadcrumb(crumb: PasskeyBreadcrumb): void {
  sentry?.addBreadcrumb({ ...crumb, data: { ...crumb.data } });
}

/**
 * For the query and mutation caches' `onError`: report a failed request only when it is a fault
 * (a server error or a bug), never an answer the member can act on (see `isReportableError`).
 */
export function reportRequestError(error: unknown): void {
  if (isReportableError(error)) reportError(error, { area: "request" });
}
