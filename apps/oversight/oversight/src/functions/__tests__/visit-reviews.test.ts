import assert from "node:assert/strict";
import { test } from "node:test";

import {
  canDecide,
  decisionFields,
  REASON_MAX,
  REASON_MIN,
  reasonProblem,
  reviewQuery,
  reviewViewOf,
} from "../visit-reviews.function.ts";

const person = (text: string) => /ahmed|sara/i.test(text);

test("the address asks for a state and a flag, and falls back to what is waiting", () => {
  assert.deepEqual(reviewViewOf({ state: null, flag: null }), { state: "waiting", flag: null });
  assert.deepEqual(reviewViewOf({ state: "decided", flag: "fast_answers" }), {
    state: "decided",
    flag: "fast_answers",
  });
  assert.deepEqual(reviewViewOf({ state: "all", flag: "huge" }), { state: "waiting", flag: null });
});

test("the query carries the state, and the flag only when one is chosen", () => {
  assert.deepEqual(reviewQuery({ state: "waiting", flag: null }), { state: "waiting" });
  assert.deepEqual(reviewQuery({ state: "decided", flag: "random_sample" }), {
    state: "decided",
    flag: "random_sample",
  });
});

test("only a visit still waiting may be decided", () => {
  assert.equal(canDecide({ state: "waiting" }), true);
  assert.equal(canDecide({ state: "decided" }), false);
});

test("accepted needs no reason, and a reason that is given must name no one", () => {
  assert.equal(reasonProblem("accepted", "", person), null);
  assert.equal(reasonProblem("accepted", "   ", person), null);
  assert.equal(reasonProblem("accepted", "Looks fine.", person), null);
  assert.equal(reasonProblem("accepted", "Ahmed was late.", person), "person");
});

test("a follow-up or an escalation needs a reason of ten to five hundred characters", () => {
  for (const decision of ["needs_follow_up", "escalated"] as const) {
    assert.equal(reasonProblem(decision, "", person), "short");
    assert.equal(reasonProblem(decision, "too short", person), "short");
    assert.equal(reasonProblem(decision, "x".repeat(REASON_MIN), person), null);
    assert.equal(reasonProblem(decision, "x".repeat(REASON_MAX), person), null);
    assert.equal(reasonProblem(decision, "x".repeat(REASON_MAX + 1), person), "long");
    assert.equal(reasonProblem(decision, "Ask Sara about the gate.", person), "person");
  }
});

test("the reason is measured trimmed and sent only when there is one", () => {
  assert.equal(reasonProblem("escalated", `  ${"x".repeat(9)}  `, person), "short");
  assert.deepEqual(decisionFields("accepted", "  "), { decision: "accepted" });
  assert.deepEqual(decisionFields("escalated", "  The place was not the address.  "), {
    decision: "escalated",
    reason: "The place was not the address.",
  });
});

test("accepting a visit flagged for tampering or an off-site start needs a reason; other flags do not", () => {
  const nobody = () => false;
  for (const flag of ["tamper_signal", "off_site_start"] as const) {
    assert.equal(reasonProblem("accepted", "", nobody, [flag]), "short");
    assert.equal(reasonProblem("accepted", "too short", nobody, [flag, "fast_answers"]), "short");
    assert.equal(reasonProblem("accepted", "The phone was replaced.", nobody, [flag]), null);
  }
  for (const flag of [
    "fast_answers",
    "evidence_missing",
    "long_out_of_app",
    "random_sample",
  ] as const)
    assert.equal(reasonProblem("accepted", "", nobody, [flag]), null);
});
