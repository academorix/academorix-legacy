import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { canUndo, latestUndoable, undoOutcome, type ImportBatchLike } from "./import-undo-model";

const batch = (over: Partial<ImportBatchLike>): ImportBatchLike => ({
  id: "b",
  createdAt: "2026-11-20T10:00:00Z",
  athleteCount: 12,
  stillActive: 12,
  undoneAt: null,
  ...over,
});

describe("latestUndoable", () => {
  it("takes the newest batch that is not undone and still has active athletes", () => {
    const list = [
      batch({ id: "old", createdAt: "2026-11-19T10:00:00Z" }),
      batch({ id: "new", createdAt: "2026-11-20T11:00:00Z" }),
      batch({ id: "undone", createdAt: "2026-11-20T12:00:00Z", undoneAt: "2026-11-20T12:05:00Z" }),
      batch({ id: "empty", createdAt: "2026-11-20T13:00:00Z", stillActive: 0 }),
    ];
    assert.equal(latestUndoable(list)?.id, "new");
  });
  it("is null when nothing can be undone", () => {
    assert.equal(latestUndoable([]), null);
    assert.equal(latestUndoable([batch({ undoneAt: "2026-11-20T10:01:00Z" })]), null);
  });
});

describe("canUndo and undoOutcome", () => {
  it("follows the server's undoneAt and stillActive", () => {
    assert.equal(canUndo(batch({})), true);
    assert.equal(canUndo(batch({ stillActive: 0 })), false);
    assert.equal(canUndo(batch({ undoneAt: "2026-11-20T10:01:00Z" })), false);
  });
  it("reads the server's counts", () => {
    assert.equal(undoOutcome({ archived: 12, skipped: 0, failed: [] }), "done");
    assert.equal(undoOutcome({ archived: 10, skipped: 0, failed: [{}, {}] }), "partly");
    assert.equal(undoOutcome({ archived: 0, skipped: 12, failed: [] }), "nothing");
  });
});
