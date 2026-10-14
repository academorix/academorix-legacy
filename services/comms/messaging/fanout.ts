import { Subscription } from "encore.dev/pubsub";
import { warn } from "encore.dev/log";

import { RoomRelay, type RelayMessage } from "../../lib/realtime/relay";
import { relayLog, relaySeq } from "./cache";
import { messagingFanout } from "./events";
import { ThreadHub, type ThreadEvent } from "./hub";

/*
 * This instance's hub and relay, and the one subscription messaging runs:
 *
 *   messaging-fanout   (any one instance) INCR the tenant's seq, deliver locally, write the
 *                       entry into the shared-cache log; every instance holding a connection for
 *                       the tenant tails that log (100 ms) and delivers in seq order.
 *
 * The subscription already is the durable hop, so the relay's "publish" writes the log entry
 * directly instead of going through a second topic.
 */

let hubRef: ThreadHub | null = null;

export const relay: RoomRelay<ThreadEvent> = new RoomRelay<ThreadEvent>(
  { seq: relaySeq, log: relayLog },
  (m: RelayMessage) => relay.materialize(m),
  (room, seq, ev) => hubRef?.deliver(room, seq, ev),
);

export const hub = new ThreadHub(relay);
hubRef = hub;

export const messagingFanoutLog = new Subscription(messagingFanout, "messaging-fanout-log", {
  handler: (m: { room: string; seq: number; origin: string; payload: string }) =>
    relay.materialize(m),
});

/**
 * Announce a thread event to all members' devices. A failed notice is swallowed (logged):
 * a messaging notification is advisory, and a failed fan-out must never fail a committed write.
 */
export const announceThreadEvent = async (tenantId: string, event: ThreadEvent): Promise<void> => {
  try {
    await hub.publish(tenantId, event);
  } catch (e) {
    warn("messaging fan-out failed", {
      tenant: tenantId,
      thread: event.threadId,
      error: e instanceof Error ? e.message : String(e),
    });
  }
};
