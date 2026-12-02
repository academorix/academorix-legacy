import { describe, expect, it } from "vitest";

import { applied } from "../testing/approvals-test-kit";
import { apiFailure, AUTHORITIES, DAY, key, makeAuth, reasonOf } from "../testing/auth-test-kit";
import { createFixtureOversightApi, type StorageLike } from "../core/fixture/index";
import {
  isPendingApproval,
  OVERSIGHT_METHOD_DOMAINS,
  OVERSIGHT_STEP_UP,
  OVERSIGHT_TEXT_KEYS,
  OVERSIGHT_WRITES,
  type OversightApi,
  type PendingAction,
  type PendingApprovalAnswer,
} from "../index";

/*
 * THE APPROVALS ENGINE (boards CcApprovalChain, CcApprovals): a governed write answers
 * `pending_approval` and applies nothing; the approvers decide, step by step, different people;
 * the last yes applies the original action once; a decline, a withdrawal or the end of the waiting
 * time applies nothing. Governing is on in these tests (`approvalsEnforced: true`); the demo has it
 * off until the demo menu turns it on, so every other test applies at once.
 */

const REASON = "The measure follows the corrective period that ended without a reply.";
const NO = "The grounds do not yet show a repeated breach, so the step is too strong.";

function make(authorityId: string, options: { approvalsEnforced?: boolean } = {}) {
  const t = makeAuth(authorityId, { approvalsEnforced: true, ...options });
  const idOf = async (role: string, nth = 0) =>
    (await t.api.demo!.listDemoOfficials()).filter((o) => o.role === role)[nth]!.id;
  /** The audit log's keys, newest first, read by the chairman, then back to who was signed in. */
  const auditKeys = async (back: [string, number]) => {
    await t.signInAs("chairman");
    const lines = (await t.api.listAuditEntries({ limit: 100 })).items;
    await t.signInAs(...back);
    return lines.map((l) => l.what.key);
  };
  return { ...t, idOf, auditKeys };
}

/** A measure as the form sends it, for a case that allows one. */
const measure = (caseId: string, approver: string) => ({
  caseId,
  kind: "measure" as const,
  reason: REASON,
  measure: { kind: "pause_new_members" as const, until: "2027-02-01" },
  secondApproverId: approver,
});

const held = (answer: unknown): PendingApprovalAnswer => {
  if (!isPendingApproval(answer)) throw new Error("expected the write to be held for approval");
  return answer;
};

describe("the engine's registries", () => {
  it("registers the calls, the writes and the step-up of a decision", () => {
    for (const m of [
      "listApprovalRules",
      "listApprovals",
      "getApproval",
      "decideApproval",
      "withdrawApproval",
    ] as const)
      expect(OVERSIGHT_METHOD_DOMAINS[m]).toBe("access");
    expect(OVERSIGHT_WRITES).toContain("decideApproval");
    expect(OVERSIGHT_WRITES).toContain("withdrawApproval");
    for (const read of ["listApprovalRules", "listApprovals", "getApproval"])
      expect(OVERSIGHT_WRITES).not.toContain(read);
    expect(OVERSIGHT_STEP_UP.decideApproval).toBe("approval");
  });

  it("answers a screen the way it tells a held write from an applied one", () => {
    expect(isPendingApproval({ outcome: "pending_approval", approvalId: "apr_0001" })).toBe(true);
    expect(isPendingApproval({ id: "CC-2026-039", step: "notice" })).toBe(false);
    expect(isPendingApproval(null)).toBe(false);
  });
});

describe.each(AUTHORITIES)("approvals engine (%s)", (authorityId) => {
  it("holds nothing in the demo's default: every existing flow applies at once", async () => {
    const t = make(authorityId, { approvalsEnforced: false });
    await t.signInAs("head_of_licensing");
    expect((await t.api.listApprovalRules()).enforced).toBe(false);
    const chairman = await t.idOf("chairman");
    const id = await caseWhere(t.api, "measure");
    const view = applied(
      await t.api.issueCaseStep({ ...measure(id, chairman), idempotencyKey: key() }),
    );
    expect(view.step).toBe("measure");
    expect(view.pendingSteps).toEqual([]);
    expect((await t.api.listApprovals({ scope: "all" })).total).toBe(0);
  });

  it("switches on from the demo menu, and Reset demo data switches it off again", async () => {
    const t = make(authorityId, { approvalsEnforced: false });
    await t.signInAs("head_of_licensing");
    expect(await t.api.demo!.getDemoApprovals()).toEqual({ enforced: false });
    await t.api.demo!.setDemoApprovals({ enforced: true, idempotencyKey: key() });
    expect(await t.api.demo!.getDemoApprovals()).toEqual({ enforced: true });
    const rules = await t.api.listApprovalRules();
    expect(rules.enforced).toBe(true);
    expect(rules.rules.every((r) => r.governed)).toBe(true);
    await t.api.demo!.resetDemoData({ idempotencyKey: key() });
    await t.signInAs("head_of_licensing");
    expect((await t.api.demo!.getDemoApprovals()).enforced).toBe(false);
  });

  it("lists the rules: the built-in chains that decide, who proposes and who decides", async () => {
    const t = make(authorityId);
    await t.signInAs("head_of_licensing");
    const { rules, expiresAfterDays } = await t.api.listApprovalRules();
    expect(expiresAfterDays).toBe(7);
    const byId = Object.fromEntries(rules.map((r) => [r.id, r]));
    expect(byId.rule_fine_small).toMatchObject({
      action: { kind: "issue_case_step", step: "fine_reference", governs: "fine" },
      source: { kind: "built_in", chain: "fine_small" },
      approvers: ["chairman"],
      differentPeople: 2,
    });
    expect(byId.rule_fine_large!.approvers).toEqual(["chairman", "second_approver"]);
    expect(byId.rule_fine_large!.threshold!.amountMinor).toBeGreaterThan(0);
    expect(byId.rule_measure!.approvers).toEqual(["chairman"]);
    expect(byId.rule_suspension!.approvers).toEqual(["appeals_committee", "chairman"]);
    // The first step proposes: it is never one of the approvers' steps, and the pack keeps its own flow.
    for (const r of rules) expect(r.approvers).toHaveLength(r.differentPeople - 1);
    expect(rules.some((r) => r.action.kind === "publish_pack")).toBe(false);
    // The law decides whether a warning needs a second person (one authority asks, the other not).
    expect(Boolean(byId.rule_warning)).toBe(authorityId === "auth_nysa");
    await t.signInAs("inspector");
    expect(await apiFailure(() => t.api.listApprovalRules())).toMatchObject({
      code: "permission_denied",
    });
  });

  it("holds a governed step: nothing is applied, the case says it waits, a second step is refused", async () => {
    const t = make(authorityId);
    await t.signInAs("head_of_licensing");
    const chairman = await t.idOf("chairman");
    const before = await t.api.getCase({ caseId: await caseWhere(t.api, "measure") });
    const answer = held(
      await t.api.issueCaseStep({ ...measure(before.id, chairman), idempotencyKey: key() }),
    );
    expect(answer.outcome).toBe("pending_approval");
    expect(answer.approval).toMatchObject({
      approvalId: answer.approvalId,
      action: { kind: "issue_case_step", step: "measure", governs: "measure" },
      subject: { kind: "case", id: before.id },
      state: "pending",
      requesterNote: REASON,
      can: { decide: false, withdraw: true },
    });
    expect(OVERSIGHT_TEXT_KEYS.approvalText).toContain(answer.approval.summary.key);
    expect(answer.approval.steps).toHaveLength(1);
    expect(answer.approval.steps[0]).toMatchObject({
      approverRole: "chairman",
      state: "waiting",
      current: true,
    });
    expect(answer.approval.steps[0]!.approver!.id).toBe(chairman);

    // Nothing was applied: the timeline, the ladder, the measure and the register are as they were.
    const after = await t.api.getCase({ caseId: before.id });
    expect(after.timeline).toEqual(before.timeline);
    expect(after.step).toBe(before.step);
    expect(after.measure).toBeUndefined();
    expect(after.publicRegister).toEqual(before.publicRegister);
    expect(after.revision).toBe(before.revision);
    // It shows as a step waiting for approval, and blocks another until decided.
    expect(after.pendingSteps).toEqual([
      expect.objectContaining({
        approvalId: answer.approvalId,
        kind: "measure",
        state: "pending_approval",
        reason: REASON,
      }),
    ]);
    expect(after.can.issueStep).toBe(false);
    const second = await apiFailure(() =>
      t.api.issueCaseStep({
        caseId: before.id,
        kind: "close",
        reason: "Closing it while another step waits for approval.",
        idempotencyKey: key(),
      }),
    );
    expect(second.reason).toBe("approval_pending");
    // The request is one audit line.
    expect(await t.auditKeys(["head_of_licensing", 0])).toContain("approval_requested");
  });

  it("still refuses a bad request for what it is, before holding it", async () => {
    const t = make(authorityId);
    await t.signInAs("head_of_licensing");
    const chairman = await t.idOf("chairman");
    const id = await caseWhere(t.api, "measure");
    const short = await apiFailure(() =>
      t.api.issueCaseStep({ ...measure(id, chairman), reason: "Too short", idempotencyKey: key() }),
    );
    expect(short.code).toBe("invalid_argument");
    const noApprover = await apiFailure(() =>
      t.api.issueCaseStep({
        caseId: id,
        kind: "measure",
        reason: REASON,
        measure: { kind: "pause_new_members", until: "2027-02-01" },
        idempotencyKey: key(),
      }),
    );
    expect(noApprover.reason).toBe("approver_required");
    // The named approver must fill the chain's first approving step: the measure chain is the chairman's.
    const licensing = await t.idOf("head_of_licensing");
    const wrongRole = await apiFailure(() =>
      t.api.issueCaseStep({ ...measure(id, licensing), idempotencyKey: key() }),
    );
    expect(["same_approver", "approver_not_allowed"]).toContain(wrongRole.reason);
    expect((await t.api.listApprovals({ scope: "all" })).total).toBe(0);
  });

  it("is decided by the named approver: approved once, applied once, replays change nothing", async () => {
    const t = make(authorityId);
    await t.signInAs("head_of_licensing");
    const chairman = await t.idOf("chairman");
    const id = await caseWhere(t.api, "measure");
    const { approvalId } = held(
      await t.api.issueCaseStep({ ...measure(id, chairman), idempotencyKey: key() }),
    );

    // The one who asked has it in "requested", never in "mine", and cannot decide it.
    expect((await t.api.listApprovals({ scope: "mine" })).total).toBe(0);
    const asked = await t.api.listApprovals({ scope: "requested" });
    expect(asked.items.map((a) => a.approvalId)).toEqual([approvalId]);
    expect(asked.counts).toMatchObject({ mine: 0, requested: 1 });
    const own = await apiFailure(() =>
      t.api.decideApproval({ approvalId, decision: "approve", idempotencyKey: key() }),
    );
    expect(own).toMatchObject({ code: "failed_precondition", reason: "same_approver" });

    // The chairman has it in the inbox, and its decide right is the server's answer.
    await t.signInAs("chairman");
    const inbox = await t.api.listApprovals();
    expect(inbox.items.map((a) => a.approvalId)).toEqual([approvalId]);
    expect(inbox.counts.mine).toBe(1);
    expect(inbox.items[0]!.can.decide).toBe(true);
    const seen = await t.api.getApproval({ approvalId });
    const decideKey = key();
    const done = await t.api.decideApproval({
      approvalId,
      decision: "approve",
      reason: "Agreed: the notice period ended with no reply from the academy.",
      revision: seen.revision,
      idempotencyKey: decideKey,
    });
    expect(done.state).toBe("approved");
    expect(done.steps[0]).toMatchObject({ state: "approved", current: false });
    expect(done.steps[0]!.decidedBy!.id).toBe(chairman);
    expect(done.application).toMatchObject({ state: "applied" });
    expect(done.revision).not.toBe(seen.revision);

    // The original action was applied: the ladder moved, with the second approver on the step.
    const view = await t.api.getCase({ caseId: id });
    expect(view.step).toBe("measure");
    expect(view.pendingSteps).toEqual([]);
    const issued = view.timeline.filter((e) => e.kind === "measure");
    expect(issued).toHaveLength(1);
    expect(issued[0]!.approvedBy!.id).toBe(chairman);
    expect(issued[0]!.reason).toBe(REASON);

    // A replay of the key answers the first result and applies nothing again; a new key is closed.
    const again = await t.api.decideApproval({
      approvalId,
      decision: "approve",
      reason: "Agreed: the notice period ended with no reply from the academy.",
      revision: seen.revision,
      idempotencyKey: decideKey,
    });
    expect(again).toEqual(done);
    const closed = await apiFailure(() =>
      t.api.decideApproval({ approvalId, decision: "approve", idempotencyKey: key() }),
    );
    expect(closed).toMatchObject({ code: "failed_precondition", reason: "approval_closed" });
    expect(
      (await t.api.getCase({ caseId: id })).timeline.filter((e) => e.kind === "measure"),
    ).toHaveLength(1);

    // The audit log has the request, the decision and the application, each once.
    const keys = await t.auditKeys(["chairman", 0]);
    for (const k of ["approval_requested", "approval_step_approved", "approval_applied"]) {
      expect(OVERSIGHT_TEXT_KEYS.auditText).toContain(k);
      expect(keys.filter((x) => x === k)).toHaveLength(1);
    }
    expect((await t.api.listApprovals({ scope: "mine" })).total).toBe(0);
    expect((await t.api.listApprovals({ scope: "all", state: "approved" })).total).toBe(1);
  });

  it("walks a two-step chain with two different officials: neither the asker nor the same person twice", async () => {
    const t = make(authorityId);
    // A fine over the threshold: the chairman, then a second approver; the inspector asks.
    await t.signInAs("inspector", 1);
    const chairman = await t.idOf("chairman");
    const licensing = await t.idOf("head_of_licensing");
    const id = await caseWhere(t.api, "fine_reference");
    const asked = held(
      await t.api.issueCaseStep({
        caseId: id,
        kind: "fine_reference",
        reason: "The fine follows the two unanswered notices on this standard.",
        fineReference: { reference: "FIN-2026-9001", amountMinor: 5_000_000 },
        secondApproverId: chairman,
        idempotencyKey: key(),
      }),
    );
    expect(asked.approval.steps.map((s) => [s.approverRole, s.state, s.current])).toEqual([
      ["chairman", "waiting", true],
      ["second_approver", "waiting", false],
    ]);
    const { approvalId } = asked;

    // Not their turn: the second approver cannot decide step 1, the asker cannot decide at all.
    await t.signInAs("head_of_licensing");
    const early = await apiFailure(() =>
      t.api.decideApproval({ approvalId, decision: "approve", idempotencyKey: key() }),
    );
    expect(early).toMatchObject({ code: "permission_denied", reason: "not_your_step" });
    expect((await t.api.getApproval({ approvalId })).can.decide).toBe(false);
    await t.signInAs("inspector", 1);
    const own = await apiFailure(() =>
      t.api.decideApproval({ approvalId, decision: "approve", idempotencyKey: key() }),
    );
    expect(own.reason).toBe("same_approver");

    // Step 1: the chairman. The approval is still pending and nothing is applied.
    await t.signInAs("chairman");
    const first = await t.api.decideApproval({
      approvalId,
      decision: "approve",
      idempotencyKey: key(),
    });
    expect(first.state).toBe("pending");
    expect(first.application).toBeUndefined();
    expect(first.steps.map((s) => [s.state, s.current])).toEqual([
      ["approved", false],
      ["waiting", true],
    ]);
    expect(
      (await t.api.getCase({ caseId: id })).timeline.some((e) => e.kind === "fine_reference"),
    ).toBe(false);
    // The same person never fills two steps.
    const twice = await apiFailure(() =>
      t.api.decideApproval({ approvalId, decision: "approve", idempotencyKey: key() }),
    );
    expect(twice.reason).toBe("same_approver");
    expect((await t.api.listApprovals({ scope: "mine" })).total).toBe(0);

    // A decision from the first view is stale now.
    await t.signInAs("head_of_licensing");
    const staleRevision = await apiFailure(() =>
      t.api.decideApproval({
        approvalId,
        decision: "approve",
        revision: asked.approval.revision,
        idempotencyKey: key(),
      }),
    );
    expect(staleRevision).toMatchObject({ code: "aborted", reason: "stale_revision" });
    expect((await t.api.listApprovals({ scope: "mine" })).items[0]!.approvalId).toBe(approvalId);

    // Step 2: a different official. Now the action applies, once.
    const last = await t.api.decideApproval({
      approvalId,
      decision: "approve",
      idempotencyKey: key(),
    });
    expect(last.state).toBe("approved");
    expect(last.application).toMatchObject({ state: "applied" });
    expect(last.steps.map((s) => s.decidedBy!.id)).toEqual([chairman, licensing]);
    const fine = (await t.api.getCase({ caseId: id })).timeline.filter(
      (e) => e.kind === "fine_reference",
    );
    expect(fine).toHaveLength(1);
    expect(fine[0]!.fine).toMatchObject({ reference: "FIN-2026-9001", amountMinor: 5_000_000 });
    expect(await t.auditKeys(["head_of_licensing", 0])).toEqual(
      expect.arrayContaining(["approval_step_approved", "approval_applied"]),
    );
  });

  it("applies nothing on a decline, and a decline needs a reason of its own", async () => {
    const t = make(authorityId);
    await t.signInAs("head_of_licensing");
    const chairman = await t.idOf("chairman");
    const id = await caseWhere(t.api, "measure");
    const before = await t.api.getCase({ caseId: id });
    const { approvalId } = held(
      await t.api.issueCaseStep({ ...measure(id, chairman), idempotencyKey: key() }),
    );
    await t.signInAs("chairman");
    for (const reason of [undefined, "No.", "A".repeat(501)])
      expect(
        (
          await apiFailure(() =>
            t.api.decideApproval({
              approvalId,
              decision: "decline",
              reason,
              idempotencyKey: key(),
            }),
          )
        ).details[0]!.field,
      ).toBe("reason");
    const person = await apiFailure(() =>
      t.api.decideApproval({
        approvalId,
        decision: "decline",
        reason: "Call ATH-0000 7731 before any step is taken at all.",
        idempotencyKey: key(),
      }),
    );
    expect(reasonOf(person)).toBe("person_in_text");

    const declined = await t.api.decideApproval({
      approvalId,
      decision: "decline",
      reason: NO,
      idempotencyKey: key(),
    });
    expect(declined.state).toBe("declined");
    expect(declined.steps[0]).toMatchObject({ state: "declined", reason: NO });
    expect(declined.application).toBeUndefined();
    await t.signInAs("head_of_licensing");
    const after = await t.api.getCase({ caseId: id });
    expect(after.timeline).toEqual(before.timeline);
    expect(after.pendingSteps).toEqual([]);
    expect(after.can.issueStep).toBe(true);
    await t.signInAs("chairman");
    const closed = await apiFailure(() =>
      t.api.decideApproval({ approvalId, decision: "approve", idempotencyKey: key() }),
    );
    expect(closed.reason).toBe("approval_closed");
    expect(await t.auditKeys(["chairman", 0])).toContain("approval_declined");
    // The same step can be asked for again.
    await t.signInAs("head_of_licensing");
    held(await t.api.issueCaseStep({ ...measure(id, chairman), idempotencyKey: key() }));
  });

  it("lets only the official who asked withdraw it, applies nothing, and frees the case", async () => {
    const t = make(authorityId);
    await t.signInAs("head_of_licensing");
    const chairman = await t.idOf("chairman");
    const id = await caseWhere(t.api, "measure");
    const before = await t.api.getCase({ caseId: id });
    const { approvalId, approval } = held(
      await t.api.issueCaseStep({ ...measure(id, chairman), idempotencyKey: key() }),
    );
    await t.signInAs("chairman");
    const notYours = await apiFailure(() =>
      t.api.withdrawApproval({ approvalId, idempotencyKey: key() }),
    );
    expect(notYours).toMatchObject({ code: "permission_denied", reason: "not_requester" });
    await t.signInAs("head_of_licensing");
    const stale = await apiFailure(() =>
      t.api.withdrawApproval({ approvalId, revision: "r0", idempotencyKey: key() }),
    );
    expect(stale.reason).toBe("stale_revision");
    const withdrawKey = key();
    const out = await t.api.withdrawApproval({
      approvalId,
      reason: "Withdrawn: the academy replied this morning.",
      revision: approval.revision,
      idempotencyKey: withdrawKey,
    });
    expect(out.state).toBe("withdrawn");
    expect(out.closedAt).toBeTruthy();
    expect(out.can).toEqual({ decide: false, withdraw: false });
    expect(await t.api.withdrawApproval({ approvalId, idempotencyKey: withdrawKey })).toEqual(out);
    const again = await apiFailure(() =>
      t.api.withdrawApproval({ approvalId, idempotencyKey: key() }),
    );
    expect(again.reason).toBe("approval_closed");
    const after = await t.api.getCase({ caseId: id });
    expect(after.timeline).toEqual(before.timeline);
    expect(after.pendingSteps).toEqual([]);
    await t.signInAs("chairman");
    const late = await apiFailure(() =>
      t.api.decideApproval({ approvalId, decision: "approve", idempotencyKey: key() }),
    );
    expect(late.reason).toBe("approval_closed");
    expect(await t.auditKeys(["chairman", 0])).toContain("approval_withdrawn");
  });

  it("lets an approval expire: it applies nothing, and it is written to the audit log", async () => {
    const t = make(authorityId);
    await t.signInAs("head_of_licensing");
    const chairman = await t.idOf("chairman");
    const id = await caseWhere(t.api, "measure");
    const before = await t.api.getCase({ caseId: id });
    const { approvalId, approval } = held(
      await t.api.issueCaseStep({ ...measure(id, chairman), idempotencyKey: key() }),
    );
    expect(Date.parse(approval.expiresAt)).toBeGreaterThan(Date.parse(approval.requestedAt));

    t.advance(8 * DAY);
    await t.signInAs("chairman");
    // A read already shows it as expired; the case no longer shows a step waiting.
    expect((await t.api.getApproval({ approvalId })).state).toBe("expired");
    expect((await t.api.listApprovals({ scope: "mine" })).total).toBe(0);
    expect((await t.api.getCase({ caseId: id })).pendingSteps).toEqual([]);
    const late = await apiFailure(() =>
      t.api.decideApproval({ approvalId, decision: "approve", idempotencyKey: key() }),
    );
    expect(late).toMatchObject({ code: "failed_precondition", reason: "approval_expired" });
    const after = await t.api.getCase({ caseId: id });
    expect(after.timeline).toEqual(before.timeline);
    const keys = await t.auditKeys(["chairman", 0]);
    expect(keys.filter((k) => k === "approval_expired")).toHaveLength(1);
    // The case is free for a new step.
    await t.signInAs("head_of_licensing");
    held(await t.api.issueCaseStep({ ...measure(id, chairman), idempotencyKey: key() }));
  });

  it("shows an approval only to those it concerns, and `all` only to those who may see them all", async () => {
    const t = make(authorityId);
    await t.signInAs("head_of_licensing");
    const chairman = await t.idOf("chairman");
    const id = await caseWhere(t.api, "measure");
    const { approvalId } = held(
      await t.api.issueCaseStep({ ...measure(id, chairman), idempotencyKey: key() }),
    );
    await t.signInAs("analyst");
    expect(await apiFailure(() => t.api.getApproval({ approvalId }))).toMatchObject({
      code: "not_found",
    });
    expect((await t.api.listApprovals({ scope: "requested" })).total).toBe(0);
    expect(await apiFailure(() => t.api.listApprovals({ scope: "all" }))).toMatchObject({
      code: "permission_denied",
    });
    await t.signInAs("chairman");
    expect((await t.api.listApprovals({ scope: "all" })).counts.pending).toBe(1);
    expect(await apiFailure(() => t.api.getApproval({ approvalId: "apr_9999" }))).toMatchObject({
      code: "not_found",
    });
    expect(await apiFailure(() => t.api.listApprovals({ scope: "mine", limit: 0 }))).toMatchObject({
      code: "invalid_argument",
    });
  });

  it("counts the approvals waiting for an official in the session, for the rail's badge", async () => {
    const t = make(authorityId);
    await t.signInAs("head_of_licensing");
    const chairman = await t.idOf("chairman");
    const id = await caseWhere(t.api, "measure");
    held(await t.api.issueCaseStep({ ...measure(id, chairman), idempotencyKey: key() }));
    // The asker holds the section but waits for nobody; the named approver has one waiting.
    const asker = await t.api.getSession();
    expect(asker.can.sections).toContain("approvals");
    expect(asker.counts.approvals).toBe(0);
    await t.signInAs("chairman");
    const approver = await t.api.getSession();
    expect(approver.can.sections).toContain("approvals");
    expect(approver.counts.approvals).toBe((await t.api.listApprovals()).counts.mine);
    expect(approver.counts.approvals).toBe(1);
    // A role with no part in any chain has no section and no count.
    await t.signInAs("safeguarding_lead");
    const outside = await t.api.getSession();
    expect(outside.can.sections).not.toContain("approvals");
    expect(outside.counts.approvals).toBeNull();
  });

  it("tells the approvals section of a change in the feed, and a decision moves the badge", async () => {
    const t = make(authorityId);
    await t.signInAs("chairman");
    const head = await t.api.listChanges();
    await t.signInAs("head_of_licensing");
    const chairman = await t.idOf("chairman");
    const id = await caseWhere(t.api, "measure");
    held(await t.api.issueCaseStep({ ...measure(id, chairman), idempotencyKey: key() }));
    await t.signInAs("chairman");
    const kinds = (await t.api.listChanges({ sinceCursor: head.cursor })).changes.map(
      (c) => c.kind,
    );
    expect(kinds).toContain("approval.requested");
    // The call centre has no approvals section: it never hears of one.
    await t.signInAs("call_centre");
    expect(
      (await t.api.listChanges({ sinceCursor: head.cursor })).changes.map((c) => c.kind),
    ).not.toContain("approval.requested");
  });

  it("pages the approvals with a cursor", async () => {
    const t = make(authorityId);
    await t.signInAs("head_of_licensing");
    const chairman = await t.idOf("chairman");
    for (const suffix of ["039", "042"]) {
      const id = (await t.api.listCases({ limit: 100 })).items.find((c) =>
        c.id.endsWith(suffix),
      )!.id;
      held(await t.api.issueCaseStep({ ...measure(id, chairman), idempotencyKey: key() }));
    }
    const first = await t.api.listApprovals({ scope: "requested", limit: 1 });
    expect(first.items).toHaveLength(1);
    expect(first.total).toBe(2);
    const next = await t.api.listApprovals({
      scope: "requested",
      limit: 1,
      cursor: first.nextCursor,
    });
    expect(next.items[0]!.approvalId).not.toBe(first.items[0]!.approvalId);
    expect(next.nextCursor).toBeUndefined();
    // Newest first.
    expect(first.items[0]!.requestedAt >= next.items[0]!.requestedAt).toBe(true);
  });

  it("governs with a chain the authority adds, bound to one action, and replaces nothing else", async () => {
    const t = make(authorityId);
    await t.signInAs("head_of_licensing");
    const options = (await t.api.listApprovalChains()).options;
    expect(options.governs).toContain("close_case");
    // Refusals: an action the options do not list, and a second chain for the same action.
    const bad = await apiFailure(() =>
      t.api.addApprovalChain({
        name: "Closing cases",
        steps: ["inspector", "head_of_licensing", "chairman"],
        governs: "nonsense" as never,
        idempotencyKey: key(),
      }),
    );
    expect(bad.details[0]!.field).toBe("governs");
    const chain = await t.api.addApprovalChain({
      name: "Closing a case",
      steps: ["inspector", "head_of_licensing", "chairman"],
      governs: "close_case",
      idempotencyKey: key(),
    });
    expect(chain.governs).toBe("close_case");
    const dup = await apiFailure(() =>
      t.api.addApprovalChain({
        name: "Closing cases again",
        steps: ["inspector", "chairman"],
        governs: "close_case",
        idempotencyKey: key(),
      }),
    );
    expect(dup.reason).toBe("already_governed");
    const rules = (await t.api.listApprovalRules()).rules;
    const mine = rules.find((r) => r.source.kind === "added")!;
    expect(mine).toMatchObject({
      action: { kind: "close_case", governs: "close_case" },
      proposer: "inspector",
      approvers: ["head_of_licensing", "chairman"],
      differentPeople: 3,
      source: { chainId: chain.id, name: "Closing a case" },
    });

    // An inspector closes a case: two different officials decide, in order, then it closes.
    await t.signInAs("inspector", 1);
    const id = await caseWhere(t.api, "close");
    const { approvalId } = held(
      await t.api.issueCaseStep({
        caseId: id,
        kind: "close",
        reason: "The corrective actions were verified on site and the standard is met.",
        idempotencyKey: key(),
      }),
    );
    expect((await t.api.getCase({ caseId: id })).step).not.toBe("closed");
    await t.signInAs("chairman");
    expect(
      await apiFailure(() =>
        t.api.decideApproval({ approvalId, decision: "approve", idempotencyKey: key() }),
      ),
    ).toMatchObject({ code: "permission_denied", reason: "not_your_step" });
    await t.signInAs("head_of_licensing");
    const one = await t.api.decideApproval({
      approvalId,
      decision: "approve",
      idempotencyKey: key(),
    });
    expect(one.steps.map((s) => s.state)).toEqual(["approved", "waiting"]);
    expect(
      await apiFailure(() =>
        t.api.decideApproval({ approvalId, decision: "approve", idempotencyKey: key() }),
      ),
    ).toMatchObject({ reason: "same_approver" });
    await t.signInAs("chairman");
    const two = await t.api.decideApproval({
      approvalId,
      decision: "approve",
      idempotencyKey: key(),
    });
    expect(two.application).toMatchObject({ state: "applied" });
    expect((await t.api.getCase({ caseId: id })).step).toBe("closed");
  });

  it("holds a request's approval when a chain governs it, and the request stays as it is until the chain approves", async () => {
    const t = make(authorityId);
    await t.signInAs("head_of_licensing");
    await t.api.addApprovalChain({
      name: "Approving a record request",
      steps: ["chairman", "head_of_licensing"],
      governs: "approve_request",
      idempotencyKey: key(),
    });
    await t.signInAs("chairman");
    const waiting = (await t.api.listRequests({ tab: "open" })).items.find(
      (r) => r.status === "awaiting_approval",
    )!;
    const answer = held(
      await t.api.approveRequest({ requestId: waiting.id, idempotencyKey: key() }),
    );
    expect(answer.approval.subject).toMatchObject({ kind: "request", id: waiting.id });
    expect(answer.approval.action).toMatchObject({ kind: "approve_request" });
    const row = (await t.api.listRequests({ tab: "open" })).items.find((r) => r.id === waiting.id)!;
    expect(row.status).toBe("awaiting_approval");
    expect(row.approvedAt).toBeNull();
    // A second approval of the same request is refused while one waits.
    expect(
      await apiFailure(() =>
        t.api.approveRequest({ requestId: waiting.id, idempotencyKey: key() }),
      ),
    ).toMatchObject({ reason: "approval_pending" });

    await t.signInAs("head_of_licensing");
    await t.api.decideApproval({
      approvalId: answer.approvalId,
      decision: "approve",
      idempotencyKey: key(),
    });
    await t.signInAs("chairman");
    const done = (await t.api.listRequests({ tab: "open" })).items.find(
      (r) => r.id === waiting.id,
    )!;
    expect(done.status).toBe("awaiting_academy");
    expect(done.approver.name).toEqual((await t.api.getSession()).official.name);
    // Declining is never held.
    await t.signInAs("head_of_licensing");
  });

  it("holds a change to a standard and the publication of the pack when chains govern them", async () => {
    const t = make(authorityId);
    await t.signInAs("head_of_licensing");
    for (const [name, governs] of [
      ["Changing a standard", "change_standard"],
      ["Publishing the pack", "publish_pack"],
    ] as const)
      await t.api.addApprovalChain({
        name,
        steps: ["head_of_licensing", "chairman"],
        governs,
        idempotencyKey: key(),
      });
    const before = await t.api.compareStandardPacks();
    const std = before.rows.find((r) => !r.changed && r.gate.from === false)!;
    const asked = held(
      await t.api.saveStandardChange({
        standardId: std.standardId,
        gate: true,
        grace: "keep",
        why: "Safe practice must be met by every academy",
        idempotencyKey: key(),
      }),
    );
    expect(asked.approval.subject).toEqual({ kind: "standard", id: std.key });
    expect((await t.api.compareStandardPacks()).changed).toBe(before.changed);
    await t.signInAs("chairman");
    const done = await t.api.decideApproval({
      approvalId: asked.approvalId,
      decision: "approve",
      idempotencyKey: key(),
    });
    expect(done.application).toMatchObject({ state: "applied" });
    const after = await t.api.compareStandardPacks();
    expect(after.changed).toBe(before.changed + 1);
    expect(after.rows.find((r) => r.key === std.key)!.gate).toEqual({ from: false, to: true });

    // The publication: nothing is asked for until the chain approves.
    await t.signInAs("head_of_licensing");
    const publish = await t.api.getPackPublish();
    const request = held(
      await t.api.requestPackPublication({
        revision: publish.revision,
        takesEffect: "2027-03-01",
        graceDays: 60,
        idempotencyKey: key(),
      }),
    );
    expect(request.approval.subject).toEqual({ kind: "pack", id: after.to.id });
    expect((await t.api.getPackPublish()).publication).toBeFalsy();
    await t.signInAs("chairman");
    await t.api.decideApproval({
      approvalId: request.approvalId,
      decision: "approve",
      idempotencyKey: key(),
    });
    expect((await t.api.getPackPublish()).publication).toMatchObject({
      status: "awaiting_approval",
      takesEffect: "2027-03-01",
    });
  });

  it("keeps an approval and the engine's switch across a page load, and forgets them on reset", async () => {
    const memory = new Map<string, string>();
    const storage: StorageLike = {
      getItem: (k) => memory.get(k) ?? null,
      setItem: (k, v) => void memory.set(k, v),
      removeItem: (k) => void memory.delete(k),
    };
    const first = createFixtureOversightApi({ latencyMs: 0, authorityId, storage });
    const sign = async (api: OversightApi, role: string) => {
      const o = (await api.demo!.listDemoOfficials()).find((x) => x.role === role)!;
      await api.demo!.signInAs({ officialId: o.id, idempotencyKey: key() });
      return o;
    };
    const licensing = await sign(first, "head_of_licensing");
    const chair = (await first.demo!.listDemoOfficials()).find((x) => x.role === "chairman")!;
    await first.demo!.setDemoApprovals({ enforced: true, idempotencyKey: key() });
    const id = await caseWhere(first, "measure");
    const { approvalId } = held(
      await first.issueCaseStep({ ...measure(id, chair.id), idempotencyKey: key() }),
    );

    const second = createFixtureOversightApi({ latencyMs: 0, authorityId, storage });
    expect(await second.demo!.getDemoApprovals()).toEqual({ enforced: true });
    const kept: PendingAction = await second.getApproval({ approvalId });
    expect(kept.state).toBe("pending");
    expect(kept.requestedBy.id).toBe(licensing.id);
    await sign(second, "chairman");
    const done = await second.decideApproval({
      approvalId,
      decision: "approve",
      idempotencyKey: key(),
    });
    expect(done.application).toMatchObject({ state: "applied" });

    await second.demo!.resetDemoData({ idempotencyKey: key() });
    await sign(second, "head_of_licensing");
    expect((await second.listApprovals({ scope: "all" })).total).toBe(0);
    expect((await second.demo!.getDemoApprovals()).enforced).toBe(false);
  });

  it("asks for a step-up before a decision, and reading an approval never does", async () => {
    const t = make(authorityId);
    await t.signInAs("head_of_licensing");
    const chairman = await t.idOf("chairman");
    const id = await caseWhere(t.api, "measure");
    const { approvalId } = held(
      await t.api.issueCaseStep({ ...measure(id, chairman), idempotencyKey: key() }),
    );
    await t.signInAs("chairman");
    await t.api.demo!.setDemoAuth({ stepUp: "stale", idempotencyKey: key() });
    expect((await t.api.getApproval({ approvalId })).can.decide).toBe(true);
    const stale = await apiFailure(() =>
      t.api.decideApproval({ approvalId, decision: "approve", idempotencyKey: key() }),
    );
    expect(stale).toMatchObject({ code: "permission_denied", reason: "reauth_required" });
    expect(stale.details).toEqual([{ field: "purpose", message: "approval" }]);
    expect((await t.api.getCase({ caseId: id })).timeline.some((e) => e.kind === "measure")).toBe(
      false,
    );
    await t.api.beginStepUp({ purpose: "approval" });
    const { secondFactorCode } = await t.api.demo!.getDemoAuthSamples();
    await t.api.completeStepUp({ code: secondFactorCode });
    const done = await t.api.decideApproval({
      approvalId,
      decision: "approve",
      idempotencyKey: key(),
    });
    expect(done.application).toMatchObject({ state: "applied" });
  });

  it("applies a held write at most once even when the same approval is decided twice at the same moment", async () => {
    const t = make(authorityId);
    await t.signInAs("head_of_licensing");
    const chairman = await t.idOf("chairman");
    const id = await caseWhere(t.api, "measure");
    const { approvalId } = held(
      await t.api.issueCaseStep({ ...measure(id, chairman), idempotencyKey: key() }),
    );
    await t.signInAs("chairman");
    const sameKey = key();
    const results = await Promise.allSettled([
      t.api.decideApproval({ approvalId, decision: "approve", idempotencyKey: sameKey }),
      t.api.decideApproval({ approvalId, decision: "approve", idempotencyKey: key() }),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(
      (await t.api.getCase({ caseId: id })).timeline.filter((e) => e.kind === "measure"),
    ).toHaveLength(1);
    expect(await t.api.getApproval({ approvalId })).toMatchObject({ state: "approved" });
  });
});

/** The id of a case in the caller's reach that allows a step. */
async function caseWhere(
  api: OversightApi,
  step: "measure" | "fine_reference" | "close" | "warning",
): Promise<string> {
  for (const c of (await api.listCases({ limit: 100 })).items) {
    const v = await api.getCase({ caseId: c.id });
    if (v.nextSteps.includes(step) && v.pendingSteps.length === 0) return v.id;
  }
  throw new Error(`no case allows ${step}`);
}
