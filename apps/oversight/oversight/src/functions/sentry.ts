import { type ErrorContext, setErrorReporter } from "./error-reporting.function.ts";
import { faultTags, scrubBreadcrumb, scrubEvent, shouldReport } from "./error-scrub.ts";

/*
 * The error reporter (apps/academorix/docs/src/internal/adr/0008-sentry-mobile-errors.md, ACA-812): Sentry, under the no-personal-data rules.
 *
 *   - It starts only when the build has a DSN (`VITE_OVERSIGHT_SENTRY_DSN`, checked by `lib/config.ts`); without
 *     one `reportError` stays the no-op it always was. The Worker allows the DSN's host in `connect-src` through
 *     its `ERROR_REPORTER_ORIGIN` binding (worker/headers.ts).
 *   - The SDK is not in the first load: `main.tsx` starts this after the first paint. Faults before then wait in a
 *     short queue (`EARLY_QUEUE_MAX`, so a crash loop cannot grow it) and are sent once it loads.
 *   - One path for every fault: the error boundaries and `installGlobalErrorReporting` call `reportError`, which
 *     lands here. The SDK's own global handlers, wrapped timers, console capture, sessions and tracing are off
 *     (`defaultIntegrations: false`), and of its breadcrumbs only navigation is recorded.
 *   - Every event and breadcrumb goes through `lib/error-scrub.ts`: no user, IP, cookies, headers, bodies, query
 *     strings or ids; route words only; value-free tags; an `ApiError`'s message withheld. A server answer the
 *     official can act on is not reported at all (`shouldReport`).
 *   - The release is the build id (`lib/mode.ts`), the environment the build's mode.
 */

/** Every data option of Sentry 11's `dataCollection` off (its defaults collect user info, cookies, headers, bodies, queries). */
export const NO_DATA_COLLECTION = {
  userInfo: false,
  cookies: false,
  httpHeaders: false,
  httpBodies: [],
  urlQueryParams: false,
};

/** Faults held before the SDK loads; the rest of a burst is dropped. */
export const EARLY_QUEUE_MAX = 20;

/** What the reporter reads of an integration it hands the SDK. */
export interface ReporterIntegration {
  name: string;
}

/** The breadcrumbs the reporter asks the SDK for: navigation only. */
export interface BreadcrumbChoice {
  dom: boolean;
  fetch: boolean;
  xhr: boolean;
  sentry: boolean;
  history: boolean;
}

/**
 * The only Sentry calls Oversight makes (the exports of `lib/sentry-sdk.ts`), as the reporter needs them. The SDK
 * module is one of these: `main.tsx` hands its lazy import to `startErrorReporter`, so the typecheck fails when it no
 * longer is. The unit test's stand-in is one too, with no cast.
 */
export interface SentryModule {
  init: (options: ReturnType<typeof reporterOptions>) => unknown;
  withScope: (run: (scope: { setTag: (key: string, value: string) => void }) => void) => void;
  captureException: (error: unknown) => unknown;
  eventFiltersIntegration: () => ReporterIntegration;
  functionToStringIntegration: () => ReporterIntegration;
  linkedErrorsIntegration: () => ReporterIntegration;
  dedupeIntegration: () => ReporterIntegration;
  breadcrumbsIntegration: (options: BreadcrumbChoice) => ReporterIntegration;
}

export interface ReporterSetup {
  dsn: string;
  /** The build id. */
  release: string;
  /** The build's mode (`demo` or `production`). */
  environment: string;
}

/** The options the SDK is started with. Exported for the unit test, which pins every privacy setting. */
export function reporterOptions(setup: ReporterSetup, sdk: SentryModule) {
  return {
    dsn: setup.dsn,
    release: setup.release,
    environment: setup.environment,
    dataCollection: NO_DATA_COLLECTION,
    // Nothing the SDK would add by itself: no global handlers (ours report), no wrapped timers, no console
    // capture, no sessions, no request context, no culture context, no tracing.
    defaultIntegrations: false as const,
    integrations: [
      sdk.eventFiltersIntegration(),
      sdk.functionToStringIntegration(),
      sdk.linkedErrorsIntegration(),
      sdk.dedupeIntegration(),
      sdk.breadcrumbsIntegration({
        dom: false,
        fetch: false,
        xhr: false,
        sentry: false,
        history: true,
      }),
    ],
    maxBreadcrumbs: 20,
    sendClientReports: false,
    beforeSend: scrubEvent,
    beforeBreadcrumb: scrubBreadcrumb,
  };
}

/** Sends one fault with its value-free tags, when it is a fault worth a report. */
function capture(sdk: SentryModule, error: unknown, context: ErrorContext): void {
  if (!shouldReport(error)) return;
  const tags = faultTags(error, context);
  sdk.withScope((scope) => {
    for (const [key, value] of Object.entries(tags)) scope.setTag(key, value);
    sdk.captureException(error);
  });
}

/**
 * Starts the reporter: queue faults now, load the SDK when `schedule` runs, start it and send the queue. A failed
 * load (offline, a deploy in flight) is dropped quietly: reporting never becomes the page's next error.
 */
export function startErrorReporter(
  setup: ReporterSetup,
  load: () => Promise<SentryModule>,
  schedule: (run: () => void) => void,
): Promise<void> {
  const early: Array<[unknown, ErrorContext]> = [];
  setErrorReporter((error, context) => {
    if (early.length < EARLY_QUEUE_MAX) early.push([error, context]);
  });
  return new Promise((resolve) =>
    schedule(() => {
      load()
        .then((sdk) => {
          sdk.init(reporterOptions(setup, sdk));
          setErrorReporter((error, context) => capture(sdk, error, context));
          for (const [error, context] of early.splice(0)) capture(sdk, error, context);
        })
        .catch(() => {
          early.length = 0;
          setErrorReporter(() => undefined);
        })
        .finally(resolve);
    }),
  );
}

/** After the first paint: two frames, then idle (the shell has been drawn by then). */
export function afterFirstPaint(run: () => void): void {
  const idle = globalThis.requestIdleCallback ?? ((cb: () => void) => setTimeout(cb, 1));
  requestAnimationFrame(() => requestAnimationFrame(() => idle(() => run())));
}
