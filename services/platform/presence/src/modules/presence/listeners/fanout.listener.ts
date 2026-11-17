// Academorix file contract:
// Purpose: Creates this instance's hub and relay and runs the presence-fanout and studio record-changed subscriptions.
// Boundary: what fanout.listener declares and nothing the rest of the presence module owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md
import { roomId } from "@academorix/collaboration";
import { Subscription } from "encore.dev/pubsub";
import {
  commerce,
  config,
  marketing,
  messaging,
  people,
  scheduling,
  studio,
} from "~encore/clients";

import { RoomRelay } from "../../../../../../lib/realtime/relay";
import { recordChanged } from "../../../../../../coaching/studio/src/modules/boards/events/record-changed.event";
import { participants, relayLog, relaySeq, roomMembers } from "../../../../cache";
import { admitter } from "../functions/admission.function";
import { presenceFanout } from "../events/presence-fanout.event";
import { PresenceHub, type RoomEvent } from "../../../../hub";

/*
 * This instance's hub and relay, and the two subscriptions presence runs:
 *
 *   presence-fanout          materialise each event into the room log every instance tails
 *   studio-record-changed    an owner's committed write → `record_changed` in the record's Room
 *
 * Admission asks the record's owner (an internal `*RecordAccess` endpoint; `messaging.threadAccess`
 * for threads) as the connection's Member: the call runs inside the stream handler, so the
 * Member's AuthData rides along. Studio documents, athletes, invoices, sessions, threads and the
 * academy website (marketing) are admitted today (`admission.ts`). The website's Room is
 * re-admitted once a minute on the member's heartbeat (`hub.ts` `READMIT_TYPES`), so a removed
 * permission drops them.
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
  admit: admitter({
    board: (id) => studio.studioRecordAccess({ type: "board", id }),
    plan: (id) => studio.studioRecordAccess({ type: "plan", id }),
    lineup: (id) => studio.studioRecordAccess({ type: "lineup", id }),
    athlete: (id) => people.athleteRecordAccess({ id }),
    invoice: (id) => commerce.invoiceRecordAccess({ id }),
    session: (id) => scheduling.sessionRecordAccess({ id }),
    thread: (id) => messaging.threadAccess({ threadId: id }),
    // The Website editor (`site:<tenant id>`): `site.content.edit` + `sites.builder`, marketing's call.
    site: (id) => marketing.siteRecordAccess({ id }),
  }),
  // ADR 0039: read as the connection's Member (the call runs inside the stream handler).
  agentAllowed: async () => (await config.capabilityFlag({ key: "ai.studio.liveParticipant" })).on,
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
