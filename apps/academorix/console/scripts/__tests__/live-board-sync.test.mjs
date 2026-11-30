#!/usr/bin/env node
/*
 * The Live Board binding (use-live-board.ts → live-board-sync.ts): edits made while the socket
 * connects survive the first sync; a sync with no edits sends nothing; a remote update merges
 * with this editor's pending edit.
 *
 *   node --test scripts/*.test.mjs    (= `pnpm --filter @academorix/console test`)
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { BOARD_SHAPE, Y, docFromJson, readJson, writeJson } from "@academorix/collaboration";

import { LiveBoardSync } from "../../src/components/studio/live/live-board-sync.ts";

/** A board as the editor loads it (the fields the codec carries). */
const loaded = {
  schemaVersion: 1,
  mode: "field",
  surfaceId: "football-7",
  formationId: null,
  layers: [{ id: "players", name: "Players", visible: true, locked: false }],
  tokens: [
    { id: "p1", layerId: "players", kind: "player", x: 10, y: 10, label: "", athleteId: null },
  ],
  arrows: [],
  zones: [],
  equipment: [],
  notes: [],
  frames: [],
};

const token = (id, x) => ({
  id,
  layerId: "players",
  kind: "player",
  x,
  y: 20,
  label: "",
  athleteId: null,
});

/** The server's copy of the board and a client document that has synced with it. */
function connect(server) {
  const client = new Y.Doc();
  const sent = [];
  client.on("update", (_u, origin) => {
    if (origin === "local") sent.push(origin);
  });
  // sync2: the server's state arrives as a remote update.
  Y.applyUpdate(client, Y.encodeStateAsUpdate(server), "remote");
  return { client, sent };
}

const ids = (content) => content.tokens.map((t) => t.id);

describe("LiveBoardSync", () => {
  it("keeps an element added before the first sync (merged, sent, not reported as deleted)", () => {
    const server = docFromJson(BOARD_SHAPE, loaded);
    const sync = new LiveBoardSync(loaded);
    // The Coach adds a player while the socket connects.
    const present = { ...loaded, tokens: [...loaded.tokens, token("pab12-1", 30)] };
    const { client, sent } = connect(server);

    const next = sync.pull(client, present, true);

    assert.deepEqual(ids(readJson(client, BOARD_SHAPE)), ["p1", "pab12-1"]);
    assert.deepEqual(ids(next), ["p1", "pab12-1"]);
    assert.equal(sent.length, 1, "the pre-sync edit goes to the server as one local update");
    assert.equal(sync.inSync(next), true);
  });

  it("sends nothing on a first sync without edits", () => {
    const server = docFromJson(BOARD_SHAPE, loaded);
    const sync = new LiveBoardSync(loaded);
    const { client, sent } = connect(server);

    const next = sync.pull(client, loaded, true);

    assert.deepEqual(ids(next), ["p1"]);
    assert.equal(sent.length, 0);
  });

  it("does not write a read-only member's content into the document", () => {
    const server = docFromJson(BOARD_SHAPE, loaded);
    const sync = new LiveBoardSync(loaded);
    const present = { ...loaded, tokens: [...loaded.tokens, token("x", 30)] };
    const { client, sent } = connect(server);

    const next = sync.pull(client, present, false);

    assert.deepEqual(ids(next), ["p1"]);
    assert.equal(sent.length, 0);
  });

  it("a batch queued before a remote update does not undo it after the pull", () => {
    // Timers the test fires by hand: "the queued batch fires before the editor re-renders".
    const queued = [];
    const timers = {
      set: (run) => {
        const h = { run, live: true };
        queued.push(h);
        return h;
      },
      clear: (h) => {
        h.live = false;
      },
    };
    const fire = () => {
      for (const h of queued.splice(0)) if (h.live) h.run();
    };
    const server = docFromJson(BOARD_SHAPE, loaded);
    const sync = new LiveBoardSync(loaded, timers);
    const { client } = connect(server);
    const synced = sync.pull(client, loaded, true);

    // Coach A drags p1: the editor holds the moved board and a batch is queued.
    const present = { ...synced, tokens: synced.tokens.map((t) => ({ ...t, x: 55 })) };
    sync.schedule(() => sync.flush(client, present));

    // Coach B's new player arrives; the pull writes A's move and reads the merged board…
    const other = new Y.Doc();
    Y.applyUpdate(other, Y.encodeStateAsUpdate(server));
    const o = readJson(other, BOARD_SHAPE);
    writeJson(other, BOARD_SHAPE, o, { ...o, tokens: [...o.tokens, token("pB-1", 40)] });
    Y.applyUpdate(client, Y.encodeStateAsUpdate(other), "remote");
    const merged = sync.pull(client, present, true);
    assert.deepEqual(ids(merged), ["p1", "pB-1"]);

    // …and the queued batch fires before React re-renders with `merged` (present is stale).
    fire();

    const doc = readJson(client, BOARD_SHAPE);
    assert.deepEqual(ids(doc), ["p1", "pB-1"], "B's player survives");
    assert.equal(doc.tokens[0].x, 55, "A's move is kept");
  });

  it("schedules one batch at a time and flushes the latest content", () => {
    const queued = [];
    const timers = { set: (run) => (queued.push(run), queued.length), clear: () => {} };
    const server = docFromJson(BOARD_SHAPE, loaded);
    const sync = new LiveBoardSync(loaded, timers);
    const { client, sent } = connect(server);
    const synced = sync.pull(client, loaded, true);
    let present = synced;
    for (const x of [1, 2, 3]) {
      present = { ...present, tokens: present.tokens.map((t) => ({ ...t, x })) };
      sync.schedule(() => sync.flush(client, present));
    }
    assert.equal(queued.length, 1);
    queued[0]();
    assert.equal(readJson(client, BOARD_SHAPE).tokens[0].x, 3);
    assert.equal(sent.length, 1);
  });

  it("merges a pending local edit with a remote update", () => {
    const server = docFromJson(BOARD_SHAPE, loaded);
    const sync = new LiveBoardSync(loaded);
    const { client, sent } = connect(server);
    const synced = sync.pull(client, loaded, true);

    // Another coach adds p2 on the server; this coach has moved p1 but not flushed yet.
    const other = new Y.Doc();
    Y.applyUpdate(other, Y.encodeStateAsUpdate(server));
    const o = readJson(other, BOARD_SHAPE);
    writeJson(other, BOARD_SHAPE, o, { ...o, tokens: [...o.tokens, token("p2", 40)] });
    const moved = { ...synced, tokens: synced.tokens.map((t) => ({ ...t, x: 99 })) };
    Y.applyUpdate(client, Y.encodeStateAsUpdate(other), "remote");

    const next = sync.pull(client, moved, true);

    assert.deepEqual(ids(next), ["p1", "p2"]);
    assert.equal(next.tokens[0].x, 99);
    assert.equal(sent.length, 1);
  });
});
