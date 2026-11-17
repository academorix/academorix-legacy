import assert from "node:assert/strict";
import { test } from "node:test";

import type { ApprovalStep, PendingAction } from "@academorix/oversight-api";

import {
  approvalRefusalOf,
  daysLeft,
  decisionOutcome,
  freeActions,
  governed,
  inboxQuery,
  inboxViewOf,
  isEndedRefusal,
  nextStep,
  ruleLinesOf,
  scopeCount,
  scopesFor,
  stateTabsFor,
  stepStatus,
  ungoverned,
} from "./approvals.ts";

const step = (over: Partial<ApprovalStep> = {}): ApprovalStep =>
  ({
    index: 0,
    approverRole: "chairman",
    state: "waiting",
    current: false,
    ...over,
  }) as ApprovalStep;

test("an official sees `all` only when the server grants it", () => {
  assert.deepEqual(scopesFor({ viewAccess: true }), ["mine", "requested", "all"]);
  assert.deepEqual(scopesFor({ viewAccess: false }), ["mine", "requested"]);
});

test("the view is read from the address, with what waits for me and every state as the default", () => {
  const offered = scopesFor({ viewAccess: false });
  assert.deepEqual(inboxViewOf({ scope: null, state: null }, offered), {
    scope: "mine",
    state: null,
  });
  // `all` is not offered to this official: the address falls back, it does not ask the server.
  assert.deepEqual(inboxViewOf({ scope: "all", state: "pending" }, offered), {
    scope: "mine",
    state: null,
  });
  assert.deepEqual(inboxViewOf({ scope: "requested", state: "declined" }, offered), {
    scope: "requested",
    state: "declined",
  });
  // What waits for me is pending by definition: it has no state tabs, so a state in the address is dropped.
  assert.deepEqual(stateTabsFor("mine"), []);
  assert.deepEqual(inboxViewOf({ scope: "mine", state: "approved" }, offered), {
    scope: "mine",
    state: null,
  });
  assert.deepEqual(inboxViewOf({ scope: "requested", state: "nonsense" }, offered), {
    scope: "requested",
    state: null,
  });
});

test("the query leaves `state` out for every state, and the tab counts are the server's", () => {
  assert.deepEqual(inboxQuery({ scope: "all", state: null }), { scope: "all" });
  assert.deepEqual(inboxQuery({ scope: "all", state: "pending" }), {
    scope: "all",
    state: "pending",
  });
  const counts = { mine: 2, requested: 1, pending: 5 };
  assert.equal(scopeCount(counts, "mine"), 2);
  assert.equal(scopeCount(counts, "requested"), 1);
  assert.equal(scopeCount(counts, "all"), 5);
  assert.equal(scopeCount(undefined, "mine"), undefined);
});

test("a step is decided, next, later, or not reached once the approval ended", () => {
  const pending = { state: "pending" } as Pick<PendingAction, "state">;
  assert.equal(stepStatus(pending, step({ state: "approved" })), "approved");
  assert.equal(stepStatus(pending, step({ state: "declined" })), "declined");
  assert.equal(stepStatus(pending, step({ current: true })), "next");
  assert.equal(stepStatus(pending, step()), "later");
  const withdrawn = { state: "withdrawn" } as Pick<PendingAction, "state">;
  assert.equal(stepStatus(withdrawn, step()), "not_reached");
  // A decided step stays decided after the approval closed.
  assert.equal(stepStatus({ state: "approved" }, step({ state: "approved" })), "approved");
});

test("the next step is the current one of a pending approval, and nothing otherwise", () => {
  const steps = [step({ state: "approved" }), step({ index: 1, current: true })];
  assert.equal(nextStep({ state: "pending", steps })?.index, 1);
  assert.equal(nextStep({ state: "declined", steps }), undefined);
});

test("days left count a part of a day as a day, never below zero, and only while pending", () => {
  const now = "2026-11-17T10:00:00+04:00";
  assert.equal(daysLeft({ state: "pending", expiresAt: "2026-11-24T10:00:00+04:00" }, now), 7);
  assert.equal(daysLeft({ state: "pending", expiresAt: "2026-11-24T09:00:00+04:00" }, now), 7);
  assert.equal(daysLeft({ state: "pending", expiresAt: "2026-11-24T11:00:00+04:00" }, now), 8);
  assert.equal(daysLeft({ state: "pending", expiresAt: "2026-11-17T10:30:00+04:00" }, now), 1);
  assert.equal(daysLeft({ state: "pending", expiresAt: "2026-11-10T10:00:00+04:00" }, now), 0);
  assert.equal(daysLeft({ state: "expired", expiresAt: "2026-11-24T10:00:00+04:00" }, now), null);
  assert.equal(daysLeft({ state: "pending", expiresAt: "not a date" }, now), null);
});

test("a held write is told from an applied one by its outcome, never by a field name", () => {
  const approval = { approvalId: "apr_0001" };
  const held = governed({ outcome: "pending_approval", approvalId: "apr_0001", approval });
  assert.equal(held.held, true);
  if (held.held) assert.equal(held.approval.approvalId, "apr_0001");
  const record = { id: "CC-2026-039", step: "notice" };
  const done = governed<typeof record, typeof approval>(record);
  assert.deepEqual(done, { held: false, value: record });
  // A record that happens to carry an approvalId is still a record.
  const odd = { id: "x", approvalId: "apr_0002" };
  assert.equal(governed<typeof odd, typeof approval>(odd).held, false);
});

test("a refusal of a decision or a withdrawal is read by its reason", () => {
  const e = (code: string, reason?: string, details: object[] = []) => ({ code, reason, details });
  assert.equal(approvalRefusalOf(e("failed_precondition", "same_approver")), "same_approver");
  assert.equal(approvalRefusalOf(e("permission_denied", "not_your_step")), "not_your_step");
  assert.equal(approvalRefusalOf(e("permission_denied", "not_requester")), "not_requester");
  assert.equal(approvalRefusalOf(e("failed_precondition", "approval_closed")), "approval_closed");
  assert.equal(approvalRefusalOf(e("failed_precondition", "approval_expired")), "approval_expired");
  assert.equal(approvalRefusalOf(e("failed_precondition", "approval_pending")), "approval_pending");
  assert.equal(approvalRefusalOf(e("aborted", "stale_revision")), "stale_revision");
  assert.equal(
    approvalRefusalOf(e("invalid_argument", undefined, [{ field: "reason", message: "x" }])),
    "reason",
  );
  assert.equal(approvalRefusalOf(e("invalid_argument", undefined, [{ field: "decision" }])), null);
  assert.equal(approvalRefusalOf(e("unavailable")), null);
  assert.equal(approvalRefusalOf({ kind: "cancelled" }), null);
  assert.equal(approvalRefusalOf(null), null);
});

test("a closed or expired approval is a refusal that ends the decision", () => {
  assert.equal(isEndedRefusal("approval_closed"), true);
  assert.equal(isEndedRefusal("approval_expired"), true);
  assert.equal(isEndedRefusal("same_approver"), false);
  assert.equal(isEndedRefusal(null), false);
});

test("which chain governs which action, and which actions nothing governs", () => {
  const lines = ruleLinesOf([
    {
      action: { governs: "warning" },
      source: { kind: "built_in", chain: "warning" },
      governed: true,
    },
    {
      action: { governs: "close_case" },
      source: { kind: "added", name: "Closing" },
      governed: false,
    },
  ]);
  assert.deepEqual(
    lines.map((l) => [l.governs, l.source.kind, l.governed]),
    [
      ["warning", "built_in", true],
      ["close_case", "added", false],
    ],
  );
  const rest = ungoverned(lines);
  assert.equal(rest.includes("warning"), false);
  assert.equal(rest.includes("close_case"), false);
  assert.equal(rest.includes("publish_pack"), true);
});

test("an action another added chain governs is not offered again", () => {
  assert.deepEqual(
    freeActions(["notice", "close_case", "publish_pack"], [{ governs: "close_case" }, {}]),
    ["notice", "publish_pack"],
  );
  assert.deepEqual(freeActions(["notice"], []), ["notice"]);
});

test("what a decision did is read from the approval the server answered", () => {
  const steps = [step({ state: "approved" })];
  assert.equal(decisionOutcome({ state: "pending", steps }), "next");
  assert.equal(decisionOutcome({ state: "declined", steps }), "declined");
  assert.equal(
    decisionOutcome({
      state: "approved",
      steps,
      application: { state: "applied", at: "2026-11-17T10:00:00+04:00" },
    }),
    "applied",
  );
  assert.equal(
    decisionOutcome({
      state: "approved",
      steps,
      application: {
        state: "not_applied",
        at: "2026-11-17T10:00:00+04:00",
        reason: "step_not_allowed",
      },
    }),
    "not_applied",
  );
  // An answer that shows it ended another way (the replay of an older decision) is only "closed".
  assert.equal(decisionOutcome({ state: "withdrawn", steps }), "closed");
  assert.equal(decisionOutcome({ state: "approved", steps }), "closed");
});
