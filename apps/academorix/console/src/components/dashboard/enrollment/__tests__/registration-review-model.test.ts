import assert from "node:assert/strict";
import { test } from "node:test";
import { reviewChecks, reviewSummary, type ReviewInput } from "../registration-review-model.ts";

const base = (over: Partial<ReviewInput> = {}): ReviewInput =>
  ({
    registration: {
      guardian: { userId: "usr_1" },
      child: { medicalNotes: null },
    },
    placements: [
      { teamId: "t1", free: 2, eligible: true, plan: { id: "p1" } },
      { teamId: "t2", free: 0, eligible: false, plan: null },
    ],
    duplicateOf: null,
    ...over,
  }) as unknown as ReviewInput;

const status = (checks: ReturnType<typeof reviewChecks>, id: string) =>
  checks.find((c) => c.id === id)?.status;

test("a clean request into a team with a place is all clear", () => {
  const checks = reviewChecks(base(), "t1", false);
  assert.equal(reviewSummary(checks).allClear, true);
});

test("a full team asks for a look (waitlist), an age miss blocks until overridden", () => {
  const checks = reviewChecks(base(), "t2", false);
  assert.equal(status(checks, "place"), "review");
  assert.equal(status(checks, "age"), "blocked");
  assert.equal(status(checks, "plan"), "review");
  assert.equal(reviewSummary(checks).blocked, 1);
  assert.equal(status(reviewChecks(base(), "t2", true), "age"), "review");
});

test("no team picked leaves the team checks out", () => {
  const checks = reviewChecks(base(), null, false);
  assert.equal(status(checks, "age"), undefined);
  assert.equal(status(checks, "place"), undefined);
});

test("a duplicate, medical notes and a missing account each ask for a look", () => {
  const checks = reviewChecks(
    base({
      duplicateOf: { id: "ath_1", name: "A" },
      registration: { guardian: { userId: null }, child: { medicalNotes: "asthma" } },
    } as unknown as Partial<ReviewInput>),
    "t1",
    false,
  );
  assert.equal(status(checks, "duplicate"), "review");
  assert.equal(status(checks, "medical"), "review");
  assert.equal(status(checks, "account"), "review");
  assert.equal(reviewSummary(checks).review, 3);
});

test("blank medical notes are not a check", () => {
  const checks = reviewChecks(
    base({
      registration: { guardian: { userId: "u" }, child: { medicalNotes: "  " } },
    } as unknown as Partial<ReviewInput>),
    "t1",
    false,
  );
  assert.equal(status(checks, "medical"), "ok");
});
