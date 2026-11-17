// Academorix file contract:
// Purpose: Declares the community-fanout topic, the cross-instance hop for community realtime notices, internal to this service.
// Boundary: what community-fanout.event declares and nothing the rest of the realtime module owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md
import { Topic } from "encore.dev/pubsub";

/*
 * `community-fanout` — the cross-instance hop for community realtime notices. Internal to
 * community: only community publishes and subscribes. The subscription writes each message into
 * the shared-cache room log every instance tails (`lib/realtime/relay.ts`). Room = the tenant id.
 * The payload is what `hub.ts` needs to decide who may hear the notice (audience path, the
 * item's author, tagged athlete ids) plus the ids the frame carries; never a body, name or emoji.
 */

export interface CommunityFanoutV1 {
  room: string;
  seq: number;
  origin: string;
  payload: string;
}

/** @internal-job — only this service publishes and subscribes; exempt from event versioning. */
export const communityFanout = new Topic<CommunityFanoutV1>("community-fanout", {
  deliveryGuarantee: "at-least-once",
});
