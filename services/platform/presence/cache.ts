// Academorix file contract:
// Purpose: cache, part of this unit.
// Boundary: what cache declares and nothing the rest of this unit owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md

import {
  IntKeyspace,
  StringSetKeyspace,
  StructKeyspace,
  expireInHours,
  expireInSeconds,
} from "encore.dev/storage/cache";

import { cluster } from "../../lib/cache-cluster";
import type { RelayEntry, RelayKey, RelayLogKey } from "../../lib/realtime/relay";

/** A Participant's identity + state; gone 30 s after the last heartbeat (1.5, 3.3). */
export interface ParticipantKey {
  tenant: string;
  room: string;
  user: string;
}
export interface ParticipantValue {
  userId: string;
  name: string;
  avatarRef: string | null;
  colour: number;
  state: "viewing" | "editing";
  /** The Member's AI (ADR 0039), stored under `<userId>.ai` next to the Member's own key. */
  agent: boolean;
}

export const participants = new StructKeyspace<ParticipantKey, ParticipantValue>(cluster, {
  keyPattern: "presence/p/:tenant/:room/:user",
  defaultExpiry: expireInSeconds(30),
});

/** The user ids that joined a Room (members without a live participant key are swept). */
export const roomMembers = new StringSetKeyspace<{ tenant: string; room: string }>(cluster, {
  keyPattern: "presence/r/:tenant/:room",
  defaultExpiry: expireInSeconds(60),
});

/** Room Sequence (fan-out relay). `room` = `<tenant>/<roomId>`. */
export const relaySeq = new IntKeyspace<RelayKey>(cluster, {
  keyPattern: "presence/seq/:room",
  defaultExpiry: expireInHours(1),
});

/** Fan-out log: one entry per published event, read by every instance tailing the room. */
export const relayLog = new StructKeyspace<RelayLogKey, RelayEntry>(cluster, {
  keyPattern: "presence/log/:room/:seq",
  defaultExpiry: expireInSeconds(60),
});
