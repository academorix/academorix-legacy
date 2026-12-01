#!/usr/bin/env node
/*
 * ACA-2650: a Live Board whose sync chunk (live-board-sync.ts) fails to load says "Not synced",
 * keeps the editor's edits, and loads again on retry; the edits made meanwhile then reach the
 * document. The load and the status are live-binding.ts, which use-live-board.ts wires.
 *
 *   node --test scripts/*.test.mjs    (= `pnpm --filter @academorix/console test`)
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { BOARD_SHAPE, Y, docFromJson, readJson } from "@academorix/collaboration";

import {
  RELOAD_GUARD_MS,
  STASH_TTL_MS,
  lastKeepEditsReload,
  liveSyncStatus,
  loadLiveBinding,
  shouldReloadKeepingEdits,
  stashBoardEdits,
  takeStashedEdits,
} from "../../src/components/studio/live/live-binding.ts";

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

/** The editor after the coach added a player while the board was not synced. */
const edited = {
  ...loaded,
  tokens: [
    ...loaded.tokens,
    { id: "p2", layerId: "players", kind: "player", x: 30, y: 20, label: "", athleteId: null },
  ],
};

/** The lazy import as a browser fails it (a chunk that did not download, or was replaced). */
const failingImport = () =>
  Promise.reject(new TypeError("Failed to fetch dynamically imported module"));
/** What use-live-board.ts builds from the module: a binding from the board as loaded. */
const bindFrom = (base) => (mod) => new mod.LiveBoardSync(base);
const ids = (content) => content.tokens.map((t) => t.id);

describe("Live Board binding load (ACA-2650)", () => {
  it("a rejected lazy import is a failed load: no binding, no throw", async () => {
    let built = 0;
    const out = await loadLiveBinding(failingImport, () => {
      built++;
      return {};
    });
    assert.deepEqual(out, { kind: "failed" });
    assert.equal(built, 0);
  });

  it("a failed load is not synced, even when the session reports synced", () => {
    assert.equal(liveSyncStatus(true, "failed"), "notSynced");
    assert.equal(liveSyncStatus(false, "failed"), "notSynced");
    assert.notEqual(liveSyncStatus(true, "failed"), "synced");
  });

  it("only a synced session with a loaded binding is synced", () => {
    assert.equal(liveSyncStatus(true, "ready"), "synced");
    assert.equal(liveSyncStatus(true, "loading"), "connecting");
    assert.equal(liveSyncStatus(false, "ready"), "connecting");
  });

  it("keeps the editor's edits while not synced and writes them on a successful retry", async () => {
    // The session has synced: the client document holds the server's board.
    const server = docFromJson(BOARD_SHAPE, loaded);
    const client = new Y.Doc();
    Y.applyUpdate(client, Y.encodeStateAsUpdate(server), "remote");

    // The chunk fails: there is no binding, so nothing pulls the document over the editor.
    const first = await loadLiveBinding(failingImport, bindFrom(loaded));
    assert.equal(first.kind, "failed");
    assert.equal(liveSyncStatus(true, "failed"), "notSynced");
    // The coach keeps editing; the editor's content is untouched by the failed load.
    const present = edited;
    assert.deepEqual(ids(present), ["p1", "p2"]);
    assert.deepEqual(ids(readJson(client, BOARD_SHAPE)), ["p1"]);

    // Retry: the chunk loads, and the binding starts from the board as loaded.
    const retry = await loadLiveBinding(
      () => import("../../src/components/studio/live/live-board-sync.ts"),
      bindFrom(loaded),
    );
    assert.equal(retry.kind, "ready");
    assert.equal(liveSyncStatus(true, "ready"), "synced");
    const merged = retry.binding.pull(client, present, true);
    assert.deepEqual(ids(merged), ["p1", "p2"]);
    // The edit is in the document now, so it goes out to the other editors.
    assert.deepEqual(ids(readJson(client, BOARD_SHAPE)), ["p1", "p2"]);
  });
});

/** A sessionStorage stand-in. */
function memoryStorage(opts = {}) {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => {
      if (opts.full) throw new Error("QuotaExceededError");
      m.set(k, v);
    },
    removeItem: (k) => void m.delete(k),
  };
}

describe("Keep the edits through a reload after a cached failed import (ACA-2931)", () => {
  const ready = {
    afterRetry: true,
    canEdit: true,
    online: true,
    lastReloadAt: null,
    now: 1_000_000,
  };

  it("reloads only after a failed retry, for an editor, online, and not twice in a row", () => {
    assert.equal(shouldReloadKeepingEdits(ready), true);
    assert.equal(shouldReloadKeepingEdits({ ...ready, afterRetry: false }), false);
    assert.equal(shouldReloadKeepingEdits({ ...ready, canEdit: false }), false);
    assert.equal(shouldReloadKeepingEdits({ ...ready, online: false }), false);
    assert.equal(
      shouldReloadKeepingEdits({ ...ready, lastReloadAt: ready.now - RELOAD_GUARD_MS + 1 }),
      false,
    );
    assert.equal(
      shouldReloadKeepingEdits({ ...ready, lastReloadAt: ready.now - RELOAD_GUARD_MS }),
      true,
    );
  });

  it("parks the edits and hands them back once", () => {
    const storage = memoryStorage();
    assert.equal(stashBoardEdits(storage, "b1", edited, 5_000), true);
    assert.equal(lastKeepEditsReload(storage), 5_000);
    assert.deepEqual(takeStashedEdits(storage, "b1", 6_000), edited);
    assert.equal(takeStashedEdits(storage, "b1", 6_000), null);
  });

  it("keeps boards apart and drops an expired or damaged stash", () => {
    const storage = memoryStorage();
    stashBoardEdits(storage, "b1", edited, 5_000);
    assert.equal(takeStashedEdits(storage, "b2", 6_000), null);
    assert.equal(takeStashedEdits(storage, "b1", 5_000 + STASH_TTL_MS + 1), null);
    storage.setItem("academorix.live-board.edits.b3", "{not json");
    assert.equal(takeStashedEdits(storage, "b3", 6_000), null);
    storage.setItem("academorix.live-board.edits.b4", JSON.stringify({ at: 5_000, content: "x" }));
    assert.equal(takeStashedEdits(storage, "b4", 6_000), null);
  });

  it("reports a stash that could not be stored, so the page does not reload", () => {
    assert.equal(stashBoardEdits(memoryStorage({ full: true }), "b1", edited, 1), false);
    assert.equal(stashBoardEdits(null, "b1", edited, 1), false);
    assert.equal(takeStashedEdits(null, "b1", 1), null);
    assert.equal(lastKeepEditsReload(null), null);
  });
});
