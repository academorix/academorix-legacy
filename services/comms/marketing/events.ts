import { Topic } from "encore.dev/pubsub";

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
