/**
 * Guards the console's error-reporting contract (backlog 1.3, ADR 0017): the Sentry setup sends
 * no personal data. The scrub itself is tested in `@academorix/analytics` (error-scrub.test.ts)
 * and the fault filter in `@academorix/api` (errors.test.ts); this pins that the console wires
 * them and keeps replay, tracing and default PII off.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
const reporting = read("../src/lib/error-reporting.ts");

test("init sends no personal data and runs every event through the shared scrub", () => {
  assert.match(reporting, /sendDefaultPii:\s*false/);
  assert.match(reporting, /tracesSampleRate:\s*0/);
  assert.match(reporting, /beforeSend:\s*scrubErrorEvent/);
  assert.match(reporting, /beforeBreadcrumb:\s*scrubBreadcrumb/);
  assert.doesNotMatch(
    reporting,
    /replayIntegration|replaysSessionSampleRate|browserTracingIntegration/,
  );
  assert.doesNotMatch(reporting, /setUser\(/);
});

test("nothing is initialised without a real DSN", () => {
  assert.match(reporting, /errorReportingConfigured\s*=\s*DSN\.length > 0 && DSN !== "__unset__"/);
  assert.match(reporting, /if \(!errorReportingConfigured\) return;/);
});

test("request errors are filtered to faults before they are sent", () => {
  assert.match(reporting, /isReportableError\(error\)/);
  assert.match(read("../src/app/providers.tsx"), /onError:\s*reportRequestError/);
});

test("React 19 render errors reach the reporter from the root", () => {
  assert.match(read("../src/main.tsx"), /reactRootErrorHandlers\(\)/);
  assert.match(read("../src/app/root.tsx"), /reportError\(/);
});

test("source maps upload only with CI credentials and are deleted from dist", () => {
  const vite = read("../vite.config.ts");
  assert.match(vite, /if \(!authToken \|\| !org\) return \[\];/);
  assert.match(vite, /filesToDeleteAfterUpload/);
  assert.doesNotMatch(vite, /authToken:\s*["'`]/);
});
