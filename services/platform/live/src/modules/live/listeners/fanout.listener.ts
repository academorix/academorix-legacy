import { Subscription } from "encore.dev/pubsub";

import { RoomRelay, type RelayMessage } from "#lib/realtime/relay";
import { relayLog, relaySeq } from "../../../infra/cache";
import { recordChanged, type RecordChangedV1 } from "../../../infra/topics";
import { ChangeHub } from "../functions/hub.function";

/*
 * This instance's hub and relay, and the one subscription live runs (presence's fan-out
 * pattern, `platform/service-kit/realtime/relay.ts`):
 *
 *   record-changed   (any one instance) INCR the tenant's seq, deliver locally, write the
 *                    entry into the shared-cache log; every instance holding a connection for
 *                    the tenant tails that log (100 ms) and delivers in seq order.
 *
 * The subscription already is the durable hop, so the relay's "publish" writes the log entry
 * directly instead of going through a second topic.
 */

let hubRef: ChangeHub | null = null;

export const relay: RoomRelay<RecordChangedV1> = new RoomRelay<RecordChangedV1>(
  { seq: relaySeq, log: relayLog },
  (m: RelayMessage) => relay.materialize(m),
  (room, seq, ev) => hubRef?.deliver(room, seq, ev),
);

export const hub = new ChangeHub(relay);
hubRef = hub;

export const forwardRecordChanged = (e: RecordChangedV1) => hub.publish(e);

export const recordChangedLive = new Subscription(recordChanged, "live-record-changed", {
  handler: forwardRecordChanged,
});
