import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  backEntry,
  canBack,
  canForward,
  emptyTrack,
  forwardEntry,
  splitEntry,
  visit,
} from "../history-model";

describe("history track", () => {
  it("has no step on the first page", () => {
    const t = visit(emptyTrack, { idx: 0, entry: "/", action: "POP" });
    assert.equal(canBack(t), false);
    assert.equal(canForward(t), false);
  });

  it("goes back to the page it came from, then forward again", () => {
    let t = visit(emptyTrack, { idx: 0, entry: "/", action: "POP" });
    t = visit(t, { idx: 1, entry: "/teams", action: "PUSH" });
    t = visit(t, { idx: 2, entry: "/people/athletes", action: "PUSH" });
    assert.equal(backEntry(t), "/teams");
    t = visit(t, { idx: 1, entry: "/teams", action: "POP" });
    assert.equal(canForward(t), true);
    assert.equal(forwardEntry(t), "/people/athletes");
    assert.equal(backEntry(t), "/");
  });

  it("a push drops what was ahead", () => {
    let t = visit(emptyTrack, { idx: 0, entry: "/", action: "POP" });
    t = visit(t, { idx: 1, entry: "/teams", action: "PUSH" });
    t = visit(t, { idx: 0, entry: "/", action: "POP" });
    t = visit(t, { idx: 1, entry: "/schedule/training", action: "PUSH" });
    assert.equal(canForward(t), false);
    assert.deepEqual(t.entries, ["/", "/schedule/training"]);
  });

  it("a replace keeps the position", () => {
    let t = visit(emptyTrack, { idx: 0, entry: "/", action: "POP" });
    t = visit(t, { idx: 0, entry: "/teams", action: "REPLACE" });
    assert.deepEqual(t.entries, ["/teams"]);
  });

  it("after a reload deep in the stack the earlier pages are unknown", () => {
    const t = visit(emptyTrack, { idx: 3, entry: "/finance/invoices", action: "POP" });
    assert.equal(canBack(t), true);
    assert.equal(backEntry(t), null);
    assert.equal(canForward(t), false);
  });

  it("splits path and search", () => {
    assert.deepEqual(splitEntry("/reports?tab=saved"), {
      pathname: "/reports",
      search: "?tab=saved",
    });
    assert.deepEqual(splitEntry("/teams"), { pathname: "/teams", search: "" });
  });
});
