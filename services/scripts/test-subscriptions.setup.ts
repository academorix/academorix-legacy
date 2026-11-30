// Vitest setup file for every backend test file (vite.config.ts `setupFiles`), ACA-2934.
//
// Under the Encore runtime (`encore test`, ENCORE_RUNTIME_LIB set) it installs the subscriber
// guard from ./test-subscriptions.ts: before a topic's first publish in this test process, the
// modules that subscribe to it are imported and checked to have registered, so a suite can never
// pass on a publish that reached no subscriber. Guard failures fail the test that caused them in
// afterEach, even when the code under test swallowed the publish error. Outside Encore (a plain
// `vitest run` of pure tests) there is no Pub/Sub, and the file does nothing.
import { afterEach, inject } from "vitest";

import { installSubscriberGuard, type SubscribersByTopic } from "./test-subscriptions.ts";

declare module "vitest" {
  /** Values vite.config.ts provides to every test process. */
  export interface ProvidedContext {
    /** Topic name → absolute paths of its subscriber modules (scripts/test-subscriptions.ts). */
    subscriberModules: SubscribersByTopic;
  }
}

if (process.env.ENCORE_RUNTIME_LIB) {
  const pubsub = await import("encore.dev/pubsub");
  const guard = installSubscriberGuard(pubsub, inject("subscriberModules") ?? {}, (m) => import(m));
  afterEach(() => {
    const failures = guard.takeFailures();
    if (failures.length > 0) {
      throw new Error(`ACA-2934 subscriber guard:\n- ${[...new Set(failures)].join("\n- ")}`);
    }
  });
}
