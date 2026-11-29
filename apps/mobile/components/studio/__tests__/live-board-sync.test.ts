import {
  BOARD_SHAPE,
  REMOTE,
  Y,
  docFromJson,
  readJson,
  writeJson,
} from "@academorix/collaboration";
import { emptyBoardContent, type BoardContent, type BoardToken } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import { LiveBoardSync } from "../live-board-sync";

const token = (id: string, x: number): BoardToken => ({
  id,
  layerId: "players",
  kind: "player",
  athleteId: null,
  label: id,
  number: null,
  role: null,
  slotId: null,
  x,
  y: 10,
  note: null,
});

/** The board as the screen loaded it. */
const loaded: BoardContent = {
  ...emptyBoardContent("field", null),
  tokens: [token("p1", 5), token("p2", 6)],
};

const withTokens = (c: BoardContent, tokens: BoardToken[]): BoardContent => ({ ...c, tokens });

/**
 * A client document after the first sync with the server's `content` (it arrives as a remote
 * update), and the local updates written into it from then on (what the session sends).
 */
function connect(content: BoardContent): { doc: Y.Doc; sent: Uint8Array[] } {
  const doc = new Y.Doc();
  Y.applyUpdate(doc, Y.encodeStateAsUpdate(docFromJson(BOARD_SHAPE, content)), REMOTE);
  const sent: Uint8Array[] = [];
  doc.on("update", (u: Uint8Array, origin: unknown) => {
    if (origin !== REMOTE) sent.push(u);
  });
  return { doc, sent };
}

const ids = (c: BoardContent | null) => c?.tokens.map((t) => t.id);

describe("LiveBoardSync — the first sync", () => {
  it("keeps a player added before the first sync (merged, sent once, not dropped)", () => {
    const sync = new LiveBoardSync(loaded);
    // The coach adds a player while the socket is still connecting.
    const present = withTokens(loaded, [...loaded.tokens, token("p3", 8)]);
    const { doc, sent } = connect(loaded);

    const next = sync.pull(doc, present, true);

    expect(ids(next)).toEqual(["p1", "p2", "p3"]);
    expect(ids(readJson<BoardContent>(doc, BOARD_SHAPE))).toEqual(["p1", "p2", "p3"]);
    expect(sent).toHaveLength(1);
    expect(sync.inSync(next!)).toBe(true);
  });

  it("sends nothing when nothing was edited before the first sync", () => {
    const sync = new LiveBoardSync(loaded);
    // Someone else moved p1 meanwhile; the screen takes the document as it is.
    const { doc, sent } = connect(withTokens(loaded, [token("p1", 20), token("p2", 6)]));

    const next = sync.pull(doc, loaded, true);

    expect(sent).toHaveLength(0);
    expect(next?.tokens.map((t) => t.x)).toEqual([20, 6]);
  });

  it("merges early edits with what others changed meanwhile", () => {
    const sync = new LiveBoardSync(loaded);
    const { doc } = connect(withTokens(loaded, [token("p1", 20), token("p2", 6)]));
    // This coach dragged p2 before the sync; the other coach's move of p1 stays.
    const present = withTokens(loaded, [token("p1", 5), token("p2", 9)]);

    const next = sync.pull(doc, present, true);

    expect(next?.tokens.map((t) => [t.id, t.x])).toEqual([
      ["p1", 20],
      ["p2", 9],
    ]);
  });

  it("does not bring back a player someone else deleted that this coach left alone", () => {
    const sync = new LiveBoardSync(loaded);
    // The other coach deleted p2; this coach added p3 before the sync and never touched p2.
    const { doc } = connect(withTokens(loaded, [token("p1", 5)]));
    const present = withTokens(loaded, [...loaded.tokens, token("p3", 8)]);

    const next = sync.pull(doc, present, true);

    expect(ids(next)).toEqual(["p1", "p3"]);
  });

  it("writes nothing for a read-only viewer, who takes the document as it is", () => {
    const sync = new LiveBoardSync(loaded);
    const { doc, sent } = connect(loaded);
    const present = withTokens(loaded, [...loaded.tokens, token("p3", 8)]);

    const next = sync.pull(doc, present, false);

    expect(sent).toHaveLength(0);
    expect(ids(next)).toEqual(["p1", "p2"]);
  });

  it("waits for a seeded document", () => {
    const sync = new LiveBoardSync(loaded);
    expect(sync.pull(new Y.Doc(), loaded, true)).toBeNull();
    // Nothing synced yet, so a flush has no base to diff from and writes nothing.
    const doc = new Y.Doc();
    sync.flush(doc, withTokens(loaded, []));
    expect(doc.getMap("fields").size).toBe(0);
  });
});

describe("LiveBoardSync — after the first sync", () => {
  it("writes only the edits since the last sync", () => {
    const sync = new LiveBoardSync(loaded);
    const { doc, sent } = connect(loaded);
    const synced = sync.pull(doc, loaded, true)!;

    sync.flush(doc, synced);
    expect(sent).toHaveLength(0);

    sync.flush(doc, withTokens(synced, [token("p1", 7), token("p2", 6)]));
    expect(sent).toHaveLength(1);
    expect(readJson<BoardContent>(doc, BOARD_SHAPE).tokens[0]?.x).toBe(7);
  });

  it("merges a pending local drag with a remote update", () => {
    const sync = new LiveBoardSync(loaded);
    const { doc, sent } = connect(loaded);
    const synced = sync.pull(doc, loaded, true)!;

    // Another coach adds p3; this coach has dragged p1 but the batch has not gone yet.
    const other = new Y.Doc();
    Y.applyUpdate(other, Y.encodeStateAsUpdate(doc));
    const o = readJson<BoardContent>(other, BOARD_SHAPE);
    writeJson(other, BOARD_SHAPE, o, withTokens(o, [...o.tokens, token("p3", 40)]));
    Y.applyUpdate(doc, Y.encodeStateAsUpdate(other), REMOTE);
    const dragged = withTokens(synced, [token("p1", 99), token("p2", 6)]);

    const next = sync.pull(doc, dragged, true);

    expect(ids(next)).toEqual(["p1", "p2", "p3"]);
    expect(next?.tokens[0]?.x).toBe(99);
    expect(sent).toHaveLength(1);
  });
});
