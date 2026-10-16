import { roomId } from "@academorix/collaboration";
import { Subscription } from "encore.dev/pubsub";
import { messaging, studio } from "~encore/clients";

import { RoomRelay } from "../../lib/realtime/relay";
import { recordChanged } from "../../coaching/studio/events";
import { participants, relayLog, relaySeq, roomMembers } from "./cache";
import { presenceFanout } from "./events";
import { PresenceHub, type RoomEvent } from "./hub";

/*
 * This instance's hub and relay, and the two subscriptions presence runs:
 *
 *   presence-fanout          materialise each event into the room log every instance tails
 *   studio-record-changed    an owner's committed write → `record_changed` in the record's Room
 *
 * Admission asks the owner (`studio.studioRecordAccess`, internal; `messaging.threadAccess`
 * for threads) as the connection's Member: the call runs inside the stream handler, so the
 * Member's AuthData rides along. Studio documents and threads are the Room types admitted today.
 */

let hubRef: PresenceHub | null = null;

export const relay = new RoomRelay<RoomEvent>(
  { seq: relaySeq, log: relayLog },
  (m) => presenceFanout.publish(m),
  (room, seq, ev) => hubRef?.deliver(room, seq, ev),
);

export const hub = new PresenceHub({
  relay,
  participants,
  members: roomMembers,
  admit: async (type, id) => {
    if (type === "thread") return (await messaging.threadAccess({ threadId: id })).readable;
    if (type === "board" || type === "plan" || type === "lineup")
      return (await studio.studioRecordAccess({ type, id })).readable;
    return false;
  },
});
hubRef = hub;

export const materializeFanout = async (m: {
  room: string;
  seq: number;
  origin: string;
  payload: string;
}) => relay.materialize(m);

export const fanoutLog = new Subscription(presenceFanout, "presence-fanout-log", {
  handler: materializeFanout,
});

export const forwardRecordChanged = async (e: {
  tenantId: string;
  recordType: "board" | "plan" | "lineup";
  recordId: string;
  recordVersion: number;
  byName: string;
}) => hub.recordChanged(e.tenantId, roomId(e.recordType, e.recordId), e.recordVersion, e.byName);

export const recordChangedForward = new Subscription(recordChanged, "presence-record-changed", {
  handler: forwardRecordChanged,
});
