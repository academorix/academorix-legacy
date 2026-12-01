/*
 * Where a fault that was caught is reported (apps/academorix/help/src/internal/adr/0008-sentry-mobile-errors.md). Oversight has
 * no crash reporting yet: `reportError` does nothing today and exists so the error boundaries
 * (`components/route-error.tsx`) already call the one place that will.
 *
 * Wiring Sentry later is one change here, as in the console (`apps/academorix/console/src/functions/error-reporting.function.ts`):
 *   - read the DSN from `config.reporterDsn` (`lib/config.ts`: `VITE_OVERSIGHT_SENTRY_DSN`, public
 *     configuration per build environment; without it nothing starts) and add the `cap-observability`
 *     capability and the DSN host to `connect-src` in `src/worker/headers.ts` (a new binding beside
 *     `OBJECT_STORE_ORIGIN`, `public/_headers` and the README's table follow);
 *   - `main.tsx` already sends the faults nobody caught here (`installGlobalErrorReporting`); the
 *     error boundaries send theirs (`components/route-error.tsx`); the build id (`buildId` in
 *     `lib/mode.ts`) is the release tag;
 *   - load the SDK after the first paint (never in the first load) and call
 *     `setErrorReporter((error, context) => ...)` with a function that tags the event with the
 *     context below and sends it;
 *   - keep ADR 0008's rules: no user, no IP, no cookies, no query strings, no ids or names in a
 *     route, tag or message; no replay; navigation is the only breadcrumb. An official's session
 *     and a record's content (a name, a case, a request) never reach the report. A `requestId` of
 *     an `ApiError` may be a tag: it is the server's id of the call, not a person's.
 */

/** Value-free tags only: where the fault was caught, never what the person was looking at. */
export interface ErrorContext {
  /** The kind of boundary that caught it. */
  area: "route" | "section" | "app";
  /** True when the failure was a lazy chunk that did not load (a new version is out). */
  staleChunk?: boolean;
}

export type ErrorReporter = (error: unknown, context: ErrorContext) => void;

let reporter: ErrorReporter = () => undefined;

/** Replaces the reporter (the SDK's, once there is one; a spy in a test). */
export function setErrorReporter(next: ErrorReporter): void {
  reporter = next;
}

/** What the page's `window` gives the reporter: only the two events nobody caught (a test hands in a stub). */
interface FaultSource {
  addEventListener(
    type: "error" | "unhandledrejection",
    listener: (event: { error?: unknown; reason?: unknown }) => void,
  ): void;
}

/**
 * Sends the faults no boundary caught (a script error outside React, a promise nobody handled) to the reporter,
 * once at start. Same rules as every report: the fault and the area only, no address, no message of the page. A
 * resource that failed to load (an image, a style) is not a script error and is not reported.
 */
export function installGlobalErrorReporting(source: FaultSource): void {
  source.addEventListener("error", (event) => {
    if (event.error !== undefined) reportError(event.error, { area: "app" });
  });
  source.addEventListener("unhandledrejection", (event) => {
    reportError(event.reason, { area: "app" });
  });
}

/** Reports a caught fault. Never throws: reporting must not become the next error. */
export function reportError(error: unknown, context: ErrorContext): void {
  try {
    reporter(error, context);
  } catch {
    /* a broken reporter is not an error of the page */
  }
}
