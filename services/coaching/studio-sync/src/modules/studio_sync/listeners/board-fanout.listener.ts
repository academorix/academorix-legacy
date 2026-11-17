// Academorix file contract:
// Purpose: Builds this instance's board hub and relay, wires them to studio's load and save endpoints, and subscribes to the fan-out topic to write each message into the shared-cache log.
// Boundary: what board-fanout.listener declares and nothing the rest of the studio_sync module owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md
import { Subscription } from "encore.dev/pubsub";
import { config, studio } from "~encore/clients";

import { RoomRelay } from "../../../../../../lib/realtime/relay";
import { relayLog, relaySeq } from "../../../../cache";
import { boardFanout } from "../events/board-fanout.event";
import { BoardHub, type BoardEvent } from "../../../../hub";

/*
 * This instance's board hub and relay. Loading and persisting go through studio's internal
 * endpoints from inside the stream handler, so they run as the connection's Member (tenant,
 * read / edit permission and RLS all from that AuthData).
 */

let hubRef: BoardHub | null = null;

export const relay = new RoomRelay<BoardEvent>(
  { seq: relaySeq, log: relayLog },
  (m) => boardFanout.publish(m),
  (room, seq, ev) => hubRef?.deliver(room, seq, ev),
);

export const hub = new BoardHub(relay, {
  load: async (id) => {
    const d = await studio.studioBoardDocument({ id });
    return { state: d.state, canEdit: d.canEdit };
  },
  save: async (id, state) => {
    await studio.saveStudioBoardDocument({ id, update: state });
  },
  // ADR 0039: read as the connection's Member (inside the stream handler).
  aiAllowed: async () => (await config.capabilityFlag({ key: "ai.studio.liveParticipant" })).on,
});
hubRef = hub;

export const materializeBoardFanout = async (m: {
  room: string;
  seq: number;
  origin: string;
  payload: string;
}) => relay.materialize(m);

export const fanoutLog = new Subscription(boardFanout, "studio-sync-fanout-log", {
  handler: materializeBoardFanout,
});
