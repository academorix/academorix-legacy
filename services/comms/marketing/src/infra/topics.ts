import { Topic } from "encore.dev/pubsub";

import type { JobRequestedV1 } from "../../../../lib/queued-jobs";

/*
 * marketing's events (spec 048).
 *
 * `marketing-consent-changed` v1 — a consent record was appended (opt-in / opt-out per
 * channel). Subscribers keep their own view; notifications' second consent layer is kept in
 * step synchronously (`syncMarketingConsent`) so a send never races the event.
 *
 * `campaign-state-changed` v1 — a campaign moved state (scheduled, approved, sent, cancelled).
 * Ids, enums and counts only.
 */
export interface MarketingConsentChangedV1 {
  version: 1;
  tenantId: string;
  consentId: string;
  userId: string;
  channel: string;
  value: "opt_in" | "opt_out" | "pending_double_opt_in";
  source: string;
  at: string;
}

export const marketingConsentChanged = new Topic<MarketingConsentChangedV1>(
  "marketing-consent-changed",
  { deliveryGuarantee: "at-least-once" },
);

export interface CampaignStateChangedV1 {
  version: 1;
  tenantId: string;
  campaignId: string;
  state: string;
  channels: string[];
  recipients: number;
  occurredAt: string;
}

export const campaignStateChanged = new Topic<CampaignStateChangedV1>("campaign-state-changed", {
  deliveryGuarantee: "at-least-once",
});

/**
 * `marketing-job-requested` v1 (row 20.14) — a member asked for the marketing report as a file; the request returned at once and
 * marketing's own worker (`api-library.ts`) builds the file in the background as that member (their
 * AuthData, captured server-side at request time — never request input), then finishes the
 * notifications job with the file. The export's parameters are not in the message: they wait in
 * marketing's cache until the worker claims them. Internal to marketing: no other subscriber.
 *
 * @internal-job — only this service publishes and subscribes; exempt from event versioning.
 */
export const marketingJobRequested = new Topic<JobRequestedV1>("marketing-job-requested", {
  deliveryGuarantee: "at-least-once",
});
