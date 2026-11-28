import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";

import { reportError, setErrorReporter } from "./error-reporting.ts";
import { scrubBreadcrumb, scrubEvent } from "./error-scrub.ts";
import {
  EARLY_QUEUE_MAX,
  NO_DATA_COLLECTION,
  reporterOptions,
  type SentryModule,
  startErrorReporter,
} from "./sentry.ts";

const SETUP = {
  dsn: "https://public@reports.example.test/7",
  release: "3f9a1c2b7d4e",
  environment: "production",
};

/** A stand-in for the SDK: records what was started and what was sent, with the tags of each send. */
function fakeSdk() {
  const sent: Array<{ error: unknown; tags: Record<string, string> }> = [];
  const inits: unknown[] = [];
  const breadcrumbOptions: unknown[] = [];
  let tags: Record<string, string> = {};
  const integration = (name: string) => () => ({ name });
  const sdk = {
    init: (options: unknown) => inits.push(options),
    withScope: (run: (scope: { setTag: (k: string, v: string) => void }) => void) => {
      tags = {};
      run({ setTag: (k, v) => (tags[k] = v) });
    },
    captureException: (error: unknown) => sent.push({ error, tags }),
    eventFiltersIntegration: integration("EventFilters"),
    functionToStringIntegration: integration("FunctionToString"),
    linkedErrorsIntegration: integration("LinkedErrors"),
    dedupeIntegration: integration("Dedupe"),
    breadcrumbsIntegration: (options: unknown) => {
      breadcrumbOptions.push(options);
      return { name: "Breadcrumbs" };
    },
  };
  return { sdk: sdk as unknown as SentryModule, sent, inits, breadcrumbOptions };
}

afterEach(() => setErrorReporter(() => undefined));

describe("the reporter's options", () => {
  it("collect no personal data, add nothing by themselves and scrub every event and breadcrumb", () => {
    const { sdk, breadcrumbOptions } = fakeSdk();
    const options = reporterOptions(SETUP, sdk);
    assert.equal(options.dsn, SETUP.dsn);
    assert.equal(options.release, "3f9a1c2b7d4e");
    assert.equal(options.environment, "production");
    assert.deepEqual(options.dataCollection, {
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false,
    });
    assert.equal(options.dataCollection, NO_DATA_COLLECTION);
    assert.equal(options.defaultIntegrations, false);
    assert.deepEqual(
      options.integrations.map((i) => (i as { name: string }).name),
      ["EventFilters", "FunctionToString", "LinkedErrors", "Dedupe", "Breadcrumbs"],
    );
    assert.deepEqual(breadcrumbOptions, [
      { dom: false, fetch: false, xhr: false, sentry: false, history: true },
    ]);
    assert.equal(options.beforeSend, scrubEvent);
    assert.equal(options.beforeBreadcrumb, scrubBreadcrumb);
    assert.ok(!("tracesSampleRate" in options), "no tracing");
    assert.ok(!("replaysSessionSampleRate" in options), "no replay");
  });
});

describe("starting the reporter", () => {
  it("holds faults until the SDK loads after the first paint, then sends them with their tags", async () => {
    const { sdk, sent, inits } = fakeSdk();
    let run: (() => void) | undefined;
    const started = startErrorReporter(
      SETUP,
      async () => sdk,
      (r) => (run = r),
    );
    const early = new Error("before paint");
    reportError(early, { area: "app" });
    assert.equal(sent.length, 0, "nothing is sent before the SDK loads");
    run!();
    await started;
    assert.equal(inits.length, 1);
    assert.deepEqual(sent, [{ error: early, tags: { area: "app" } }]);
    const later = new Error("after");
    reportError(later, { area: "route", staleChunk: true });
    assert.deepEqual(sent[1], { error: later, tags: { area: "route", stale_chunk: "yes" } });
  });

  it("caps the early queue and never sends an answer the official can act on", async () => {
    const { sdk, sent } = fakeSdk();
    let run: (() => void) | undefined;
    const started = startErrorReporter(
      SETUP,
      async () => sdk,
      (r) => (run = r),
    );
    for (let i = 0; i < EARLY_QUEUE_MAX + 5; i++) reportError(new Error(`f${i}`), { area: "app" });
    run!();
    await started;
    assert.equal(sent.length, EARLY_QUEUE_MAX);
    reportError(
      Object.assign(new Error("not yours"), { name: "ApiError", code: "permission_denied" }),
      {
        area: "section",
      },
    );
    assert.equal(sent.length, EARLY_QUEUE_MAX);
  });

  it("drops reporting quietly when the SDK cannot load", async () => {
    let run: (() => void) | undefined;
    const started = startErrorReporter(
      SETUP,
      () => Promise.reject(new Error("offline")),
      (r) => (run = r),
    );
    reportError(new Error("held"), { area: "app" });
    run!();
    await assert.doesNotReject(started);
    assert.doesNotThrow(() => reportError(new Error("after"), { area: "app" }));
  });
});
