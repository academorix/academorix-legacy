import assert from "node:assert/strict";
import { test } from "node:test";

import type { RequirementHistoryEntry } from "@academorix/api";

import {
  academyReasonOk,
  ASK_KINDS,
  awaitsDecision,
  decisionInput,
  decisionOptions,
  historyInOrder,
  linkExpired,
  needsAcademyReason,
  nextRequirement,
  requirementDecisionProblem,
  USUAL_REQUESTER,
} from "../requirement-review.function.ts";

const WHY = "Checked against the trade registry";
const FOR_ACADEMY = "The licence has expired; send the renewed one.";

test("only a waiting item takes decisions; an escalated one is not escalated again", () => {
  assert.deepEqual(decisionOptions("submitted"), [
    "approve",
    "request_reupload",
    "reject",
    "escalate",
  ]);
  assert.deepEqual(decisionOptions("escalated"), ["approve", "request_reupload", "reject"]);
  for (const s of ["approved", "rejected", "reupload_requested", "asked", "nonsense"]) {
    assert.deepEqual(decisionOptions(s), [], s);
    assert.equal(awaitsDecision(s), false, s);
  }
});

test("a rejection or a new-upload request needs the reason the academy reads", () => {
  assert.equal(needsAcademyReason("reject"), true);
  assert.equal(needsAcademyReason("request_reupload"), true);
  assert.equal(needsAcademyReason("approve"), false);
  assert.equal(needsAcademyReason("escalate"), false);
  assert.equal(needsAcademyReason(null), false);
  assert.equal(academyReasonOk("too short"), false);
  assert.equal(academyReasonOk(`   ${"x".repeat(10)}   `), true);
  assert.equal(academyReasonOk("x".repeat(501)), false);
});

test("the form names the first thing it still needs", () => {
  const form = { action: null, academyReason: "", reason: "" };
  assert.equal(requirementDecisionProblem(form, "submitted"), "action");
  assert.equal(
    requirementDecisionProblem({ ...form, action: "escalate" }, "escalated"),
    "action",
    "escalate is not offered on an escalated item",
  );
  assert.equal(
    requirementDecisionProblem({ ...form, action: "reject", reason: WHY }, "submitted"),
    "academyReason",
  );
  assert.equal(
    requirementDecisionProblem(
      { action: "reject", academyReason: FOR_ACADEMY, reason: "short" },
      "submitted",
    ),
    "reason",
  );
  assert.equal(
    requirementDecisionProblem(
      { action: "reject", academyReason: FOR_ACADEMY, reason: WHY },
      "submitted",
    ),
    null,
  );
  assert.equal(
    requirementDecisionProblem({ action: "approve", academyReason: "", reason: WHY }, "escalated"),
    null,
  );
  assert.equal(
    requirementDecisionProblem({ action: "approve", academyReason: "", reason: WHY }, "approved"),
    "action",
  );
});

test("the reviewer's reason follows the platform rule", () => {
  const rule = { min: 20, max: 100 };
  const form = { action: "approve" as const, academyReason: "", reason: "Fifteen chars.." };
  assert.equal(requirementDecisionProblem(form, "submitted"), null);
  assert.equal(requirementDecisionProblem(form, "submitted", rule), "reason");
});

test("the academy reason is sent only where the academy reads one, trimmed", () => {
  assert.deepEqual(
    decisionInput({ action: "approve", academyReason: "left over", reason: ` ${WHY} ` }),
    {
      action: "approve",
      reason: WHY,
    },
  );
  assert.deepEqual(
    decisionInput({ action: "request_reupload", academyReason: ` ${FOR_ACADEMY} `, reason: WHY }),
    { action: "request_reupload", reason: WHY, academyReason: FOR_ACADEMY },
  );
});

test("next item: the one after, then wrapping to the first; none when nothing else waits", () => {
  const order = ["a", "b", "c"];
  assert.equal(nextRequirement(order, "a"), "b");
  assert.equal(nextRequirement(order, "c"), "a");
  assert.equal(nextRequirement(order, "gone"), "a");
  assert.equal(nextRequirement(["a"], "a"), null);
  assert.equal(nextRequirement([], "a"), null);
});

test("a document link stops working at its expiry; an unreadable time counts as expired", () => {
  const now = Date.parse("2026-11-27T10:00:00.000Z");
  assert.equal(linkExpired("2026-11-27T10:04:59.000Z", now), false);
  assert.equal(linkExpired("2026-11-27T10:00:00.000Z", now), true);
  assert.equal(linkExpired("not a time", now), true);
});

test("history reads oldest first", () => {
  const e = (id: string, at: string): RequirementHistoryEntry => ({
    id,
    actorUserId: "usr_1",
    actorKind: "reviewer",
    action: "approve",
    academyReason: null,
    operatorReason: null,
    stateBefore: "submitted",
    stateAfter: "approved",
    decidedAt: at,
  });
  assert.deepEqual(
    historyInOrder([
      e("2", "2026-11-27T10:00:00.000Z"),
      e("1", "2026-11-26T10:00:00.000Z"),
      e("0", "2026-11-27T10:00:00.000Z"),
    ]).map((x) => x.id),
    ["1", "0", "2"],
  );
});

test("asking: every kind is offered once, each with the requester the server defaults to", () => {
  assert.equal(new Set(ASK_KINDS).size, 4);
  assert.deepEqual(
    ASK_KINDS.map((k) => USUAL_REQUESTER[k]),
    ["academorix", "stripe", "safety", "telecom_regulator"],
  );
});
