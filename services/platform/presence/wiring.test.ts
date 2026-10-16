import { randomUUID } from "node:crypto";

import { roomId } from "@academorix/collaboration";
import { describe, expect, it } from "vitest";

import type { RecordChangedV1 } from "../../coaching/studio/events";
import { RoomRelay, type RelayMessage } from "../../lib/realtime/relay";
import { participants, relayLog, relaySeq, roomMembers } from "./cache";
import { forwardRecordChanged, materializeFanout, relay } from "./fanout";
import { PresenceHub, roomKey, type PresenceOutFrame, type RoomEvent } from "./hub";

/*
 * presence's two subscription handlers against the real cache (called directly: `encore test`
 * does not deliver Pub/Sub): `presence-fanout-log` writes a published Presence Event into the room log every
 * instance tails; `presence-record-changed` forwards studio's `record-changed` into the record's
 * Room. A hub on a second instance (own relay, tailing by hand) stands in for a connection
 * somewhere else.
 */

const tenant = () => `ten_${randomUUID().replace(/-/g, "").slice(0, 20)}`;

const changed = (tenantId: string, recordId: string, version: number): RecordChangedV1 => ({
  version: 1,
  dedupeKey: randomUUID(),
  tenantId,
  recordType: "board",
  recordId,
  recordVersion: version,
  byUserId: "usr_sara",
  byName: "Sara",
  occurredAt: new Date().toISOString(),
});

/** Another instance: its own relay + hub over the same cache, admitting everything. */
function otherInstance() {
  let ref: PresenceHub | null = null;
  const relayB: RoomRelay<RoomEvent> = new RoomRelay<RoomEvent>(
    { seq: relaySeq, log: relayLog },
    async () => undefined,
    (room, seq, ev) => ref?.deliver(room, seq, ev),
    Date.now,
    false,
  );
  const hub = new PresenceHub({
    relay: relayB,
    participants,
    members: roomMembers,
    admit: async () => true,
  });
  ref = hub;
  return { relay: relayB, hub };
}

function connect(tenantId: string, userId: string) {
  const frames: PresenceOutFrame[] = [];
  return {
    id: randomUUID(),
    tenantId,
    userId,
    name: userId,
    send: (m: PresenceOutFrame) => frames.push(m),
    frames,
  };
}

describe("presence ← fan-out topic (materialise)", () => {
  it("writes the message into the room log, so every instance's tail delivers it, in its tenant only", async () => {
    const T = tenant();
    const stranger = tenant();
    const rid = roomId("board", `brd_${randomUUID().slice(0, 12)}`);
    const B = otherInstance();
    const mine = connect(T, "usr_mine");
    const theirs = connect(stranger, "usr_theirs");
    B.hub.open(mine);
    B.hub.open(theirs);
    await B.hub.handle(mine.id, { t: "join", room: rid });
    await B.hub.handle(theirs.id, { t: "join", room: rid });
    try {
      // What instance A's relay publishes: a sequence number, then the topic message.
      const key = roomKey(T, rid);
      const seq = await relaySeq.increment({ room: key }, 1);
      const msg: RelayMessage = {
        room: key,
        seq,
        origin: randomUUID(),
        payload: JSON.stringify({ t: "record_changed", room: rid, version: 9, by: "Sara" }),
      };
      await materializeFanout(msg);
      expect(await relayLog.get({ room: key, seq })).toEqual({
        origin: msg.origin,
        payload: msg.payload,
      });
      await B.relay.tick();
      expect(mine.frames.filter((f) => f.t === "record_changed")).toEqual([
        expect.objectContaining({ room: rid, version: 9, by: "Sara", seq }),
      ]);
      expect(theirs.frames.filter((f) => f.t === "record_changed")).toEqual([]);
    } finally {
      await B.hub.close(mine.id);
      await B.hub.close(theirs.id);
    }
  });

  it("materialising the same message twice (at-least-once) leaves one entry", async () => {
    const key = roomKey(tenant(), roomId("board", `brd_${randomUUID().slice(0, 12)}`));
    const msg: RelayMessage = { room: key, seq: 1, origin: randomUUID(), payload: "{}" };
    await materializeFanout(msg);
    await materializeFanout(msg);
    expect(await relayLog.get({ room: key, seq: 1 })).toEqual({
      origin: msg.origin,
      payload: "{}",
    });
  });
});

describe("presence ← studio.record-changed", () => {
  it("forwarding allocates the next seq of the record's tenant-keyed Room and only that one", async () => {
    const T = tenant();
    const other = tenant();
    const id = `brd_${randomUUID().slice(0, 12)}`;
    const rid = roomId("board", id);
    const before = await relay.current(roomKey(T, rid));
    await forwardRecordChanged(changed(T, id, 3));
    expect(await relay.current(roomKey(T, rid))).toBe(before + 1);
    expect(await relay.current(roomKey(other, rid))).toBe(0);
  });
});
