// Academorix file contract:
// Purpose: Declares the two internal topics, messaging-fanout and messaging-unfurl, with their ids-only payload types.
// Boundary: what messaging-topics.event declares and nothing the rest of the messaging module owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md
import { Topic } from "encore.dev/pubsub";

/*
 * `messaging-fanout` — the cross-instance hop for messaging events. Internal to messaging:
 * only messaging publishes and subscribes. The subscription writes each message into the
 * shared-cache room log every instance tails (`lib/realtime/relay.ts`). Room = the tenant id.
 * Payload = ids only (thread, message), never a body, subject, name or attachment.
 */

export interface MessagingFanoutV1 {
  room: string;
  seq: number;
  origin: string;
  payload: string;
}

/** @internal-job — only this service publishes and subscribes; exempt from event versioning. */
export const messagingFanout = new Topic<MessagingFanoutV1>("messaging-fanout", {
  deliveryGuarantee: "at-least-once",
});

/*
 * `messaging-unfurl` — "this message may hold a link to preview" (2.70). Internal to messaging:
 * published after a send or an edit commits (only while the academy's `messaging.linkPreviews`
 * is on), handled by `unfurl.ts`. Ids only: the handler reads the body from the message store.
 */
export interface MessagingUnfurlV1 {
  tenantId: string;
  threadId: string;
  messageId: string;
}

/** @internal-job — only this service publishes and subscribes; exempt from event versioning. */
export const messagingUnfurl = new Topic<MessagingUnfurlV1>("messaging-unfurl", {
  deliveryGuarantee: "at-least-once",
});
