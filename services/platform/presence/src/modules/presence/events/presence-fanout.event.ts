// Academorix file contract:
// Purpose: Declares the internal presence-fanout topic that carries content-free Presence Events between instances.
// Boundary: what presence-fanout.event declares and nothing the rest of the presence module owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md
import { Topic } from "encore.dev/pubsub";

/*
 * `presence-fanout` — the cross-instance hop for Presence Events (spec 047, 3.2). Internal to
 * presence: its own subscription writes each message into the shared-cache room log every
 * instance tails (`lib/realtime/relay.ts`). Payload = a Presence Event without record content
 * (3.5): ids, display name, state, version.
 */
export interface PresenceFanoutV1 {
  room: string;
  seq: number;
  origin: string;
  payload: string;
}

/** @internal-job — only this service publishes and subscribes; exempt from event versioning. */
export const presenceFanout = new Topic<PresenceFanoutV1>("presence-fanout", {
  deliveryGuarantee: "at-least-once",
});
