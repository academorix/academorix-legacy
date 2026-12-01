/*
 * Where a fault that was caught is reported (apps/academorix/docs/src/internal/adr/0008-sentry-mobile-errors.md). The error boundaries
 * (`components/route-error.tsx`, `components/widget.tsx`) and the faults nobody caught (`installGlobalErrorReporting`,
 * from `main.tsx`) all call `reportError`, the one place a report leaves from.
 *
 * Without a reporter it does nothing. A build with `VITE_OVERSIGHT_SENTRY_DSN` starts Sentry after the first paint
 * (`lib/sentry.ts`, ACA-812), which sets the reporter with `setErrorReporter`; every event it sends goes through
 * `lib/error-scrub.ts` first. ADR 0008's rules hold: no user, no IP, no cookies, no query strings, no ids or names in
 * a route, tag or message; no replay; navigation is the only breadcrumb. An official's session and a record's content
 * (a name, a case, a request) never reach a report. A `requestId` of an `ApiError` may be a tag: it is the server's
 * id of the call, not a person's.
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
