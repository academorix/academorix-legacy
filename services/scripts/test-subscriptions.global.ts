// Vitest global setup for the backend run (vite.config.ts `globalSetup`), ACA-2934.
//
// Runs once in the main process. Under the Encore runtime it clears the subscriber guard's list
// from an earlier run before the tests start, and at the end merges what the test processes
// recorded (test-subscriptions.setup.ts) into services/.test-subscriptions-report.json and prints
// a summary. The report is written in both modes, and also when it is empty: an empty list is
// the signal to flip the default to fail (apps/academorix/docs/src/internal/runbooks/ci.md §8b). Outside Encore it does nothing.
import path from "node:path";

import {
  formatReportSummary,
  guardMode,
  resetSubscriberReport,
  writeSubscriberReport,
} from "./test-subscriptions.ts";

/** services/, where the report is written. */
const ROOT = path.resolve(import.meta.dirname, "..");

/** Before the run: remove the report and the parts file of an earlier run. */
export function setup(): void {
  if (!process.env.ENCORE_RUNTIME_LIB) return;
  resetSubscriberReport(ROOT);
}

/** After the run: write the report and print its summary (a warning when it lists offenders). */
export function teardown(): void {
  if (!process.env.ENCORE_RUNTIME_LIB) return;
  const report = writeSubscriberReport(ROOT, guardMode());
  const summary = formatReportSummary(report);
  if (report.offenders.length > 0) console.warn(summary);
  else console.log(summary);
}
