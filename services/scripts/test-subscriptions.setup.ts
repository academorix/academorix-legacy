// Vitest setup file for every backend test file (vite.config.ts `setupFiles`), ACA-2934.
//
// Under the Encore runtime (`encore test`, ENCORE_RUNTIME_LIB set) it installs the subscriber
// guard from ./test-subscriptions.ts: before a topic's first publish in this test process, the
// modules that subscribe to it are imported and checked to have registered. After each test (and
// after the file's last hook) the offenders are appended to the run's list with this test file's
// path; test-subscriptions.global.ts writes that list to services/.test-subscriptions-report.json.
//
// - Report mode (default): each new offender is printed as a warning and no test fails.
// - Fail mode (ACA_2934_SUBSCRIBER_GUARD=fail, the nightly full suite): the test that caused it
//   fails, even when the code under test swallowed the publish error.
//
// Outside Encore (a plain `vitest run` of pure tests) there is no Pub/Sub, and the file does nothing.
import path from "node:path";

import { afterAll, afterEach, expect, inject } from "vitest";

import {
  appendReportEntries,
  guardMode,
  installSubscriberGuard,
  reportEntries,
  type SubscribersByTopic,
} from "./test-subscriptions.ts";

declare module "vitest" {
  /** Values vite.config.ts provides to every test process. */
  export interface ProvidedContext {
    /** Topic name → absolute paths of its subscriber modules (scripts/test-subscriptions.ts). */
    subscriberModules: SubscribersByTopic;
  }
}

if (process.env.ENCORE_RUNTIME_LIB) {
  const root = path.resolve(import.meta.dirname, "..");
  const mode = guardMode();
  const pubsub = await import("encore.dev/pubsub");
  const guard = installSubscriberGuard(
    pubsub,
    inject("subscriberModules") ?? {},
    (m) => import(m),
    mode,
  );
  // Offenders already warned about for this test file, so report mode prints each once.
  const warned = new Set<string>();
  const collect = (): void => {
    const offences = guard.takeFailures();
    if (offences.length === 0) return;
    const testFile = expect.getState().testPath ?? path.join(root, "(unknown test file)");
    const entries = reportEntries(root, testFile, offences);
    appendReportEntries(root, entries);
    if (mode === "fail") {
      const messages = [...new Set(offences.map((o) => o.message))];
      throw new Error(`ACA-2934 subscriber guard:\n- ${messages.join("\n- ")}`);
    }
    for (const e of entries) {
      const key = `${e.testFile}\0${e.topic}\0${e.module}\0${e.problem}`;
      if (warned.has(key)) continue;
      warned.add(key);
      console.warn(
        `ACA-2934 subscriber guard (report mode, not failing): ${e.message} [test file ${e.testFile}]`,
      );
    }
  };
  afterEach(collect);
  afterAll(collect);
}
