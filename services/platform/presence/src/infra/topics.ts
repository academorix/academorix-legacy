import { Topic } from "encore.dev/pubsub";

/*
 * `presence-fanout` — the cross-instance hop for Presence Events (spec 047, 3.2). Internal to
 * presence: its own subscription writes each message into the shared-cache room log every
 * instance tails (`platform/service-kit/realtime/relay.ts`). Payload = a Presence Event without record content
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
