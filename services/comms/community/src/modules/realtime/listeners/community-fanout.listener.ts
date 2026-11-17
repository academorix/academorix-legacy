// Academorix file contract:
// Purpose: Holds this instance's hub and relay, subscribes to community-fanout to write each notice into the shared-cache room log every instance tails, and exports announce(), which tells open streams about committed changes without ever failing the write.
// Boundary: what community-fanout.listener declares and nothing the rest of the realtime module owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md
import { warn } from "encore.dev/log";
import { Subscription } from "encore.dev/pubsub";

import { RoomRelay, type RelayMessage } from "../../../../../../lib/realtime/relay";
import { relayLog, relaySeq } from "../../../../cache";
import { communityFanout } from "../events/community-fanout.event";
import { CommunityHub, type CommunityEvent } from "../../../../hub";

/*
 * This instance's hub and relay, and the one subscription community runs for realtime:
 *
 *   community-fanout   (any one instance) INCR the tenant's seq, deliver locally, write the
 *                       entry into the shared-cache log; every instance holding a connection for
 *                       the tenant tails that log (100 ms) and delivers in seq order.
 *
 * Same shape as messaging's `fanout.ts`: the subscription is the durable hop, so the relay's
 * "publish" writes the log entry directly instead of going through a second topic.
 */

let hubRef: CommunityHub | null = null;

async function publishToTopic(m: RelayMessage): Promise<unknown> {
  return communityFanout.publish(m);
}

export const relay: RoomRelay<CommunityEvent> = new RoomRelay<CommunityEvent>(
  { seq: relaySeq, log: relayLog },
  publishToTopic,
  (room, seq, ev) => hubRef?.deliver(room, seq, ev),
  Date.now,
  false, // autoTail: the subscription drives materialize(), a manual tick follows
);

export const hub = new CommunityHub(relay);
hubRef = hub;

export const communityFanoutLog = new Subscription(communityFanout, "community-fanout-log", {
  handler: async (m: { room: string; seq: number; origin: string; payload: string }) => {
    await relay.materialize(m);
    await relay.tick();
  },
});

/**
 * Announce committed changes to the members' open streams. A failed notice is swallowed (logged):
 * a live notice is advisory (clients poll while the stream is down), and a failed fan-out must
 * never fail a committed write.
 */
export const announce = async (
  tenantId: string,
  events: readonly CommunityEvent[],
): Promise<void> => {
  for (const event of events) {
    try {
      await hub.publish(tenantId, event);
    } catch (e) {
      warn("community fan-out failed", {
        tenant: tenantId,
        kind: event.kind,
        error: e instanceof Error ? e.message : String(e),
      });
    }
  }
};
