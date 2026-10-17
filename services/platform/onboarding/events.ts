import { Topic } from "encore.dev/pubsub";

import type { AuthData } from "../../lib/auth-data";

/*
 * onboarding's events.
 *
 * `sample-load-requested` v1 (rows 20.3 / 20.14) — a member asked for sample data; the request
 * returned at once with the load `loading`, and onboarding's own worker runs the seed in the
 * background as that member (their AuthData, captured server-side at request time — never
 * request input), reporting progress on `jobId`. Internal to onboarding: no other subscriber.
 */
export interface SampleLoadRequestedV1 {
  version: 1;
  loadId: string;
  tenantId: string;
  size: "minimal" | "full";
  /** notifications' background job, or null when it couldn't be opened (the load still runs). */
  jobId: string | null;
  idempotencyKey: string;
  actor: AuthData;
}

export const sampleLoadRequested = new Topic<SampleLoadRequestedV1>("sample-load-requested", {
  deliveryGuarantee: "at-least-once",
});
