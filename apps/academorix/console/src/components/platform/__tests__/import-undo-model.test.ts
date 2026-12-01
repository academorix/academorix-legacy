import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  athleteConfirmLines,
  athleteOutcome,
  canOfferUndo,
  changesSomething,
  historyConfirmLines,
  historyOutcome,
  RECENT_IMPORTS_SHOWN,
  recentImports,
  rowState,
  type AthleteImportLike,
} from "../import-undo-model";

const batch = (over: Partial<AthleteImportLike>): AthleteImportLike => ({
  id: "b",
  createdAt: "2026-11-20T10:00:00Z",
  count: 12,
  stillActive: 12,
  undoneAt: null,
  ...over,
});

describe("recentImports", () => {
  it("lists the newest imports first, at most RECENT_IMPORTS_SHOWN, and leaves the server's list alone", () => {
    const list = Array.from({ length: 8 }, (_, i) =>
      batch({ id: `b${i}`, createdAt: `2026-11-1${i}T10:00:00Z` }),
    );
    const shown = recentImports(list);
    assert.equal(shown.length, RECENT_IMPORTS_SHOWN);
    assert.deepEqual(
      shown.map((b) => b.id),
      ["b7", "b6", "b5", "b4", "b3"],
    );
    assert.equal(list[0]?.id, "b0");
  });

  it("keeps undone and emptied imports (they show their state, not an undo)", () => {
    assert.equal(recentImports([batch({ id: "u", undoneAt: "2026-11-20T10:01:00Z" })])[0]?.id, "u");
  });
});

describe("canOfferUndo and rowState", () => {
  it("follow the server's undoneAt and stillActive", () => {
    assert.equal(canOfferUndo(batch({})), true);
    assert.equal(canOfferUndo(batch({ stillActive: 0 })), false);
    assert.equal(canOfferUndo(batch({ undoneAt: "2026-11-20T10:01:00Z" })), false);
    assert.equal(rowState(batch({})), "undoable");
    assert.equal(rowState(batch({ stillActive: 0 })), "noneActive");
    assert.equal(rowState(batch({ undoneAt: "2026-11-20T10:01:00Z", stillActive: 0 })), "undone");
  });
});

describe("the confirmation's lines", () => {
  it("say what an athlete undo archives, which places end, what stays and what was archived already", () => {
    assert.deepEqual(
      athleteConfirmLines({ willArchive: 10, placementsEnding: 9, inUse: 2, alreadyArchived: 1 }),
      [
        { key: "willArchive", count: 10 },
        { key: "placementsEnding", count: 9 },
        { key: "inUse", count: 2 },
        { key: "alreadyArchived", count: 1 },
      ],
    );
    assert.deepEqual(
      athleteConfirmLines({ willArchive: 3, placementsEnding: 0, inUse: 0, alreadyArchived: 0 }),
      [{ key: "willArchive", count: 3 }],
    );
  });

  it("say what a history undo removes and what stays", () => {
    assert.deepEqual(historyConfirmLines({ willRemove: 4, willKeep: 1 }), [
      { key: "willRemove", count: 4 },
      { key: "willKeep", count: 1 },
    ]);
    assert.deepEqual(historyConfirmLines({ willRemove: 4, willKeep: 0 }), [
      { key: "willRemove", count: 4 },
    ]);
  });

  it("an undo that would change nothing has nothing to confirm", () => {
    assert.equal(changesSomething(historyConfirmLines({ willRemove: 0, willKeep: 3 })), false);
    assert.equal(changesSomething(historyConfirmLines({ willRemove: 1, willKeep: 3 })), true);
    assert.equal(changesSomething([]), false);
  });
});

describe("the outcome", () => {
  it("reads an athlete undo from the server's counts", () => {
    assert.equal(athleteOutcome({ archived: 12, kept: 0, inUse: 0 }), "done");
    assert.equal(athleteOutcome({ archived: 10, kept: 1, inUse: 0 }), "partly");
    assert.equal(athleteOutcome({ archived: 10, kept: 0, inUse: 2 }), "partly");
    assert.equal(athleteOutcome({ archived: 0, kept: 0, inUse: 3 }), "nothing");
  });

  it("reads a history undo from the server's counts", () => {
    assert.equal(historyOutcome({ removed: 5, kept: 0 }), "done");
    assert.equal(historyOutcome({ removed: 5, kept: 2 }), "partly");
    assert.equal(historyOutcome({ removed: 0, kept: 2 }), "nothing");
  });
});
