import { randomUUID } from "node:crypto";

import {
  BOARD_SHAPE,
  Y,
  docFromJson,
  fromBase64,
  readJson,
  toBase64,
  writeJson,
} from "@academorix/collaboration";
import { describe, expect, it } from "vitest";

import { RoomRelay, type RelayMessage } from "../../lib/realtime/relay";
import { relayLog, relaySeq } from "./cache";
import { materializeBoardFanout, relay } from "./fanout";
import { BoardHub, docKey, type BoardEvent, type DocOutFrame } from "./hub";

/*
 * studio-sync's one subscription (`studio-sync-fanout-log`) against the real cache: a Live Board
 * frame published on one instance becomes a log entry every other instance's tail delivers to
 * the connections on that board, inside its tenant. A hub on a second instance (own relay,
 * tailing by hand, a fake studio store) stands in for a socket somewhere else.
 */

const BOARD = "brd_01JWIRINGBOARD";
const emptyBoard = {
  schemaVersion: 2,
  mode: "field",
  surfaceId: "football-11",
  formation: null as null | { name: string },
  layers: [{ id: "players", name: "Players", visible: true, locked: false }],
  tokens: [] as unknown[],
  arrows: [],
  zones: [],
  equipment: [],
  notes: [],
  frames: [],
  swim: null,
  sequence: null,
};
type BoardJson = typeof emptyBoard;

/** The stored document every instance loads (and every client starts from). */
const seed = Y.encodeStateAsUpdate(docFromJson(BOARD_SHAPE, emptyBoard));

const tenant = () => `ten_${randomUUID().replace(/-/g, "").slice(0, 20)}`;

function otherInstance() {
  const ref: { hub?: BoardHub } = {};
  const relayB = new RoomRelay<BoardEvent>(
    { seq: relaySeq, log: relayLog },
    async () => undefined,
    (room, seq, ev) => ref.hub!.deliver(room, seq, ev),
    Date.now,
    false,
  );
  const state = toBase64(seed);
  const hub = (ref.hub = new BoardHub(relayB, {
    load: async () => ({ state, canEdit: true }),
    save: async () => undefined,
  }));
  return { relay: relayB, hub };
}

function client(tenantId: string, userId: string) {
  const frames: DocOutFrame[] = [];
  const doc = new Y.Doc();
  const conn = {
    key: randomUUID(),
    tenantId,
    userId,
    name: userId,
    send: (m: DocOutFrame) => {
      frames.push(m);
      if ((m.t === "update" || m.t === "sync2") && m.update)
        Y.applyUpdate(doc, fromBase64(m.update), "remote");
    },
  };
  return { conn, frames, doc };
}

/** A Yjs update that sets the formation, made from the stored document as a client would. */
function formationUpdate(name: string): string {
  const doc = new Y.Doc();
  Y.applyUpdate(doc, seed);
  const sv = Y.encodeStateVector(doc);
  writeJson(doc, BOARD_SHAPE, emptyBoard, { ...emptyBoard, formation: { name } });
  return toBase64(Y.encodeStateAsUpdate(doc, sv));
}

describe("studio-sync ← fan-out topic (materialise)", () => {
  it("writes the message into the board's log; another instance's tail applies it, in its tenant only", async () => {
    const T = tenant();
    const stranger = tenant();
    const B = otherInstance();
    const mine = client(T, "usr_mine");
    const theirs = client(stranger, "usr_theirs");
    Y.applyUpdate(mine.doc, seed);
    Y.applyUpdate(theirs.doc, seed);
    expect(await B.hub.open(mine.conn, BOARD)).toBe(true);
    expect(await B.hub.open(theirs.conn, BOARD)).toBe(true);
    try {
      const key = docKey(T, BOARD);
      const seq = await relaySeq.increment({ room: key }, 1);
      const event: BoardEvent = {
        t: "update",
        update: formationUpdate("from-A"),
        from: "remote-A",
      };
      const msg: RelayMessage = {
        room: key,
        seq,
        origin: randomUUID(),
        payload: JSON.stringify(event),
      };
      await materializeBoardFanout(msg);
      expect(await relayLog.get({ room: key, seq })).toEqual({
        origin: msg.origin,
        payload: msg.payload,
      });
      await B.relay.tick();
      expect(readJson<BoardJson>(mine.doc, BOARD_SHAPE).formation).toEqual({ name: "from-A" });
      expect(readJson<BoardJson>(theirs.doc, BOARD_SHAPE).formation).toBeNull();
      expect(mine.frames.filter((f) => f.t === "update")).toEqual([
        { t: "update", update: event.update },
      ]);
      expect(theirs.frames.filter((f) => f.t === "update")).toEqual([]);
    } finally {
      await B.hub.close(mine.conn, BOARD);
      await B.hub.close(theirs.conn, BOARD);
    }
  });

  it("the singleton relay shares the log: a frame it allocates is the next seq of the tenant's board", async () => {
    const key = docKey(tenant(), BOARD);
    const before = await relay.current(key);
    const msg: RelayMessage = {
      room: key,
      seq: before + 1,
      origin: randomUUID(),
      payload: JSON.stringify({ t: "peer_left", key: "k1" }),
    };
    await materializeBoardFanout(msg);
    expect(await relayLog.get({ room: key, seq: msg.seq })).toBeDefined();
    expect(await relay.current(docKey(tenant(), BOARD))).toBe(0);
  });
});
