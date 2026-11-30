import { describe, expect, it } from "vitest";

import { apiFailure, AUTHORITIES, key, makeAuth } from "../testing/auth-test-kit";
import { isPendingApproval, type OversightApi, type PendingApprovalAnswer } from "../index";

/*
 * APPROVALS ON LISTS (apps/academorix/docs/src/internal/specs/oversight-api.md, section 9): the record an approval waits on says so
 * where it is listed and on its own page (`pendingApprovalId`, `approvalPending`), the inbox can be
 * narrowed to one record and counts its states. Governing is on (`approvalsEnforced`), as in the
 * engine's own tests.
 */

const REASON = "The measure follows the corrective period that ended without a reply.";

const held = (answer: unknown): PendingApprovalAnswer => {
  if (!isPendingApproval(answer)) throw new Error("expected the write to be held for approval");
  return answer;
};

function make(authorityId: string) {
  const t = makeAuth(authorityId, { approvalsEnforced: true });
  const idOf = async (role: string) =>
    (await t.api.demo!.listDemoOfficials()).find((o) => o.role === role)!.id;
  return { ...t, idOf };
}

async function measureCase(api: OversightApi): Promise<string> {
  for (const c of (await api.listCases({ limit: 100 })).items) {
    const v = await api.getCase({ caseId: c.id });
    if (v.nextSteps.includes("measure") && v.pendingSteps.length === 0) return v.id;
  }
  throw new Error("no case allows a measure");
}

describe.each(AUTHORITIES)("approvals on lists (%s)", (authorityId) => {
  it("says on a case, its row and its academy's register row that an approval waits", async () => {
    const t = make(authorityId);
    await t.signInAs("head_of_licensing");
    const chairman = await t.idOf("chairman");
    const caseId = await measureCase(t.api);
    const before = await t.api.getCase({ caseId });
    expect(before.pendingApprovalId).toBeNull();
    const rowBefore = (await t.api.listCases({ limit: 100 })).items.find((r) => r.id === caseId)!;
    expect(rowBefore.approvalPending).toBe(false);

    const { approvalId } = held(
      await t.api.issueCaseStep({
        caseId,
        kind: "measure",
        reason: REASON,
        measure: { kind: "pause_new_members", until: "2027-02-01" },
        secondApproverId: chairman,
        idempotencyKey: key(),
      }),
    );
    const view = await t.api.getCase({ caseId });
    expect(view.pendingApprovalId).toBe(approvalId);
    const row = (await t.api.listCases({ limit: 100 })).items.find((r) => r.id === caseId)!;
    expect(row.approvalPending).toBe(true);
    // The register says it of the academy, as a flag and nothing more.
    const register = (await t.api.listAcademies({ limit: 100 })).items;
    expect(register.find((r) => r.academy.id === row.academy.id)!.approvalPending).toBe(true);
    expect(register.filter((r) => r.approvalPending).length).toBeGreaterThan(0);
    expect(JSON.stringify(register)).not.toContain(approvalId);

    // Decided, it no longer waits anywhere.
    await t.signInAs("chairman");
    await t.api.decideApproval({
      approvalId,
      decision: "decline",
      reason: "The grounds do not yet show a repeated breach, so the step is too strong.",
      idempotencyKey: key(),
    });
    expect((await t.api.getCase({ caseId })).pendingApprovalId).toBeNull();
    expect(
      (await t.api.listCases({ limit: 100 })).items.find((r) => r.id === caseId)!.approvalPending,
    ).toBe(false);
    expect((await t.api.listAcademies({ limit: 100 })).items.some((r) => r.approvalPending)).toBe(
      false,
    );
  });

  it("keeps the register's flag from a role that does not open cases", async () => {
    const t = make(authorityId);
    await t.signInAs("head_of_licensing");
    const chairman = await t.idOf("chairman");
    const caseId = await measureCase(t.api);
    held(
      await t.api.issueCaseStep({
        caseId,
        kind: "measure",
        reason: REASON,
        measure: { kind: "pause_new_members", until: "2027-02-01" },
        secondApproverId: chairman,
        idempotencyKey: key(),
      }),
    );
    await t.signInAs("call_centre");
    const rows = (await t.api.listAcademies({ limit: 100 })).items;
    expect(rows.every((r) => r.approvalPending === false)).toBe(true);
  });

  it("says on a request and a standard that an approval waits, and clears it when decided", async () => {
    const t = make(authorityId);
    await t.signInAs("head_of_licensing");
    await t.api.addApprovalChain({
      name: "Approving a record request",
      steps: ["chairman", "head_of_licensing"],
      governs: "approve_request",
      idempotencyKey: key(),
    });
    await t.api.addApprovalChain({
      name: "Changing a standard",
      steps: ["head_of_licensing", "chairman"],
      governs: "change_standard",
      idempotencyKey: key(),
    });
    // A change to a standard.
    const compare = await t.api.compareStandardPacks();
    const std = compare.rows.find((r) => !r.changed && r.gate.from === false)!;
    expect((await t.api.getStandard({ standardId: std.standardId })).pendingApprovalId).toBeNull();
    const change = held(
      await t.api.saveStandardChange({
        standardId: std.standardId,
        gate: true,
        grace: "keep",
        why: "Safe practice must be met by every academy",
        idempotencyKey: key(),
      }),
    );
    expect((await t.api.getStandard({ standardId: std.standardId })).pendingApprovalId).toBe(
      change.approvalId,
    );
    // A record request.
    await t.signInAs("chairman");
    const waiting = (await t.api.listRequests({ tab: "open" })).items.find(
      (r) => r.status === "awaiting_approval",
    )!;
    expect(waiting.pendingApprovalId).toBeNull();
    const ask = held(await t.api.approveRequest({ requestId: waiting.id, idempotencyKey: key() }));
    const listed = (await t.api.listRequests({ tab: "open" })).items.find(
      (r) => r.id === waiting.id,
    )!;
    expect(listed.pendingApprovalId).toBe(ask.approvalId);
    // The request's own page (the entity) says the same.
    const entity = await t.api.getEntity({ kind: "request", id: waiting.id });
    expect(entity).toMatchObject({ kind: "request", pendingApprovalId: ask.approvalId });
    await t.signInAs("head_of_licensing");
    await t.api.decideApproval({
      approvalId: ask.approvalId,
      decision: "approve",
      idempotencyKey: key(),
    });
    await t.signInAs("chairman");
    const after = (await t.api.listRequests({ tab: "open" })).items.find(
      (r) => r.id === waiting.id,
    )!;
    expect(after.pendingApprovalId).toBeNull();
  });

  it("narrows the inbox to one record, and counts every state of what it narrowed", async () => {
    const t = make(authorityId);
    await t.signInAs("head_of_licensing");
    const chairman = await t.idOf("chairman");
    const caseId = await measureCase(t.api);
    const first = held(
      await t.api.issueCaseStep({
        caseId,
        kind: "measure",
        reason: REASON,
        measure: { kind: "pause_new_members", until: "2027-02-01" },
        secondApproverId: chairman,
        idempotencyKey: key(),
      }),
    );
    const page = await t.api.listApprovals({
      scope: "requested",
      subjectKind: "case",
      subjectId: caseId,
    });
    expect(page.items.map((a) => a.approvalId)).toEqual([first.approvalId]);
    expect(page.counts.states).toEqual({
      pending: 1,
      approved: 0,
      declined: 0,
      withdrawn: 0,
      expired: 0,
    });
    // Another record has none.
    const other = await t.api.listApprovals({
      scope: "requested",
      subjectKind: "case",
      subjectId: "CC-0000-000",
    });
    expect(other.total).toBe(0);
    expect(Object.values(other.counts.states).every((n) => n === 0)).toBe(true);

    // The numbers of the states do not follow the state the list is narrowed to.
    await t.api.withdrawApproval({ approvalId: first.approvalId, idempotencyKey: key() });
    const closed = await t.api.listApprovals({
      scope: "requested",
      state: "withdrawn",
      subjectKind: "case",
      subjectId: caseId,
    });
    expect(closed.total).toBe(1);
    expect(closed.counts.states).toMatchObject({ pending: 0, withdrawn: 1 });
    const all = await t.api.listApprovals({ scope: "requested", state: "pending" });
    expect(all.total).toBe(0);
    expect(all.counts.states.withdrawn).toBe(1);

    // A record is named by its kind and its id together, and the kind is one of four.
    for (const query of [
      { subjectKind: "case" as const },
      { subjectId: caseId },
      { subjectKind: "child" as never, subjectId: caseId },
    ])
      expect(await apiFailure(() => t.api.listApprovals(query))).toMatchObject({
        code: "invalid_argument",
      });
  });
});
