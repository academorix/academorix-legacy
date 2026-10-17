import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { needsReview, tillPhase } from "./till-model";

const can = { run: true, review: false };
const session = (status: "open" | "pending_review" | "closed") =>
  ({ status }) as unknown as NonNullable<Parameters<typeof tillPhase>[0]["session"]>;

describe("tillPhase", () => {
  it("hides the till from a role that can neither run nor review one", () => {
    assert.equal(tillPhase({ session: null, can: { run: false, review: false } }), "hidden");
  });
  it("is closed with no session or a closed one", () => {
    assert.equal(tillPhase({ session: null, can }), "closed");
    assert.equal(tillPhase({ session: session("closed"), can }), "closed");
  });
  it("follows the session while open or waiting for review", () => {
    assert.equal(tillPhase({ session: session("open"), can }), "open");
    assert.equal(tillPhase({ session: session("pending_review"), can }), "pending_review");
  });
  it("shows a reviewer-only role the closed state", () => {
    assert.equal(tillPhase({ session: null, can: { run: false, review: true } }), "closed");
  });
});

describe("needsReview", () => {
  it("flags a short or over count beyond the threshold, not at it", () => {
    assert.equal(needsReview(-501, 500), true);
    assert.equal(needsReview(501, 500), true);
    assert.equal(needsReview(-500, 500), false);
    assert.equal(needsReview(0, 500), false);
  });
});
