import { Topic } from "encore.dev/pubsub";

/*
 * notifications' events (spec 048).
 *
 * `delivery-updated` v1 — a delivery of a marketing notification changed status (attempted,
 * then provider webhooks: delivered / failed). marketing keeps campaign results from it, keyed
 * by `sendId` (the intent's `data.sendId`). Only intents that carry a `sendId` are published.
 * No address, number or body: ids, channel, status, provider facts.
 *
 * `inbound-keyword` v1 — a signed provider webhook carried an opt-out keyword (STOP, إيقاف …)
 * from a number this academy messaged (channel `sms` or `whatsapp`), or Resend reported a spam complaint on
 * a marketing email (channel `email`, keyword `complaint`). marketing appends an opt-out
 * (`keyword`) for the recipient (6.3, 6.4). The number / address never leaves notifications.
 */
export interface DeliveryUpdatedV1 {
  version: 1;
  tenantId: string;
  deliveryId: string;
  sendId: string;
  campaignId: string | null;
  recipientUserId: string;
  channel: string;
  status: "sent" | "delivered" | "failed" | "bounced" | "skipped" | "opened" | "clicked";
  error: string | null;
  provider: string | null;
  accountModel: string | null;
  units: number | null;
  occurredAt: string;
}

export const deliveryUpdated = new Topic<DeliveryUpdatedV1>("delivery-updated", {
  deliveryGuarantee: "at-least-once",
});

export interface InboundKeywordV1 {
  version: 1;
  /** `${provider}:${providerMessageId or hash}` — redelivery-safe. */
  dedupeKey: string;
  tenantId: string;
  recipientUserId: string;
  channel: "sms" | "whatsapp" | "email";
  keyword: string;
  occurredAt: string;
}

export const inboundKeyword = new Topic<InboundKeywordV1>("inbound-keyword", {
  deliveryGuarantee: "at-least-once",
});
