import { scrubBreadcrumb, scrubErrorEvent } from "@academorix/analytics";
import { isReportableError } from "@academorix/api/http";

import { APP_ENV, APP_VERSION } from "./config";

/*
 * Error reporting (backlog 1.3), the console twin of the mobile rules
 * (docs/adr/0008-sentry-mobile-errors.md). `VITE_SENTRY_DSN` is public configuration (a DSN only
 * lets a client send events), set per build environment; without it nothing is initialised and
 * `reportError` logs in development only.
 *
 * No personal data: no user, no IP, no cookies, no headers or body, no query strings and no ids
 * in a route (`scrubErrorEvent`, the same redaction product analytics uses), no replay, no
 * tracing (HTTP spans name full request URLs), and navigation is the only breadcrumb.
 *
 * The SDK is not in the first load (owner decision 2026-10-18, bundle split): it is imported after
 * the first paint. Errors thrown before then are held in a small queue and sent once it loads.
 */

const DSN = (import.meta.env.VITE_SENTRY_DSN as string | undefined) ?? "";

/** Whether this build reports to Sentry. */
export const errorReportingConfigured = DSN.length > 0;

/** Browser noise that is not an app fault. */
const IGNORED_ERRORS = [
  "ResizeObserver loop limit exceeded",
  "ResizeObserver loop completed with undelivered notifications.",
];
/** Scripts that are not ours (extensions injected into the page). */
const DENIED_URLS = [/^chrome-extension:\/\//i, /^moz-extension:\/\//i, /^safari-extension:\/\//i];

type SentryModule = typeof import("./sentry-sdk");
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
            sendDefaultPii: false,
            // No tracing: HTTP spans carry full request URLs (ath_ / per_ ids, queries).
            tracesSampleRate: 0,
            ignoreErrors: IGNORED_ERRORS,
            denyUrls: DENIED_URLS,
            beforeSend: scrubErrorEvent,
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
  void startErrorReporting(DSN, window, () => import("./sentry-sdk"), afterFirstPaint);
}

/**
 * `createRoot` options that send React 19's render errors to Sentry (caught by a boundary,
 * uncaught, recoverable). Empty without a DSN, so React keeps its defaults.
 */
export function reactRootErrorHandlers(): {
  onCaughtError?: (error: unknown) => void;
  onUncaughtError?: (error: unknown) => void;
  onRecoverableError?: (error: unknown) => void;
} {
  if (!errorReportingConfigured) return {};
  // Through reportError (not Sentry.reactErrorHandler) so the SDK stays out of the first load.
  return {
    onCaughtError: (error) => reportError(error, { area: "render" }),
    onUncaughtError: (error) => {
      if (import.meta.env.DEV) console.error(error);
      reportError(error, { area: "render" });
    },
    onRecoverableError: (error) => reportError(error, { area: "render_recovered" }),
  };
}

/** Report a handled error with a short, value-free context (`area`, codes). */
export function reportError(error: unknown, context: Record<string, string> = {}): void {
  if (sentry) return capture(sentry, { error, context });
  if (early) return queue({ error, context });
  if (import.meta.env.DEV) console.warn("[error]", error, context);
}

/**
 * For the query and mutation caches' `onError`: report a failed request only when it is a fault
 * (a server error or a bug), never an answer the member can act on (see `isReportableError`).
 */
export function reportRequestError(error: unknown): void {
  if (isReportableError(error)) reportError(error, { area: "request" });
}
