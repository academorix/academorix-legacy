import { stableCodeIn } from "@academorix/domain";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { oversight } from "~encore/clients";

import type { AuthData } from "../../../../../../platform/service-kit/auth-data";
import { getOrm } from "../../../database/orm";
import { newAuthorityId, officialAs } from "../../../__tests__/testing";
import { withAuthority } from "../../oversight/functions/authority-context";
import { OVERSIGHT_ROUTE_ROLES, routeRefusal } from "../../oversight/functions/route-guards";
import {
  APPROVAL_ROLES,
  VIEW_ACCESS_ROLES,
  canViewAccess,
  hasSectionFor,
} from "../functions/approvals";
import type { RegisterAcademyInput } from "../../oversight/actions/api";
import {
  ApplyRefused,
  clearAppliers,
  holdForApproval,
  registerApplier,
  type GovernSpec,
} from "../services/approvals-engine";

/*
 * The approvals engine over the store (ACA-1539; needs the Encore test runtime and its database, run by
 * the test track, never on the build box): a governed write is held, decided step by step by different
 * officials, applied once when the last step approves, and every decision is a line of the audit log.
 * The isolation of the tables is in approvals-isolation.test.ts.
 */

async function refusal(p: Promise<unknown>): Promise<{ code: string; stable: string | undefined }> {
  let refused: unknown;
  try {
    await p;
  } catch (e) {
    refused = e;
  }
  if (!refused) throw new Error("expected the call to be refused");
  const err = refused as { code: string; details?: unknown };
  return { code: err.code, stable: stableCodeIn(err.details) };
}

/** An official with a second factor proved just now (a decision is a step-up act). */
const proved = (a: AuthData): AuthData => ({
  ...a,
  secondFactorAt: new Date().toISOString(),
  secondFactor: "totp",
});

const row = (academyRef: string, office: string): RegisterAcademyInput => ({
  academyRef,
  officeIds: [office],
  areaPaths: ["country/north"],
  sports: ["football"],
  licenceStatus: "licensed",
  licenceExpiresOn: "2030-01-01",
  reportsThrough: "academorix",
  lastReportedOn: new Date().toISOString().slice(0, 10),
});

const asAuthority = <T>(authority: string, sql: string, params: unknown[] = []) =>
  getOrm().then((orm) => withAuthority(orm, authority, (em) => em.execute<T[]>(sql, params)));

const lines = async (authority: string, key: string) =>
  (
    await asAuthority<{ n: number }>(
      authority,
      `SELECT count(*)::int AS n FROM authority_audit_lines WHERE what_key = ?`,
      [`oversight.audit.text.${key}`],
    )
  )[0]?.n;

let n = 0;
const key = () => `decide-key-${String(++n).padStart(6, "0")}`;

/** A case step waiting on its chain, asked for by `asker`. */
async function hold(
  authority: string,
  asker: AuthData,
  governs: GovernSpec["governs"],
  over: Partial<GovernSpec> = {},
) {
  const id = `CC-2026-${String(++n).padStart(3, "0")}`;
  const answer = await withAuthority(await getOrm(), authority, (em) =>
    holdForApproval(em, authority, { userId: asker.userID, role: asker.authority!.role }, true, {
      governs,
      method: "issueCaseStep",
      subject: { kind: "case", id, academyRef: "A-1" },
      payload: { caseId: id },
      ...over,
    }),
  );
  if (!answer) throw new Error("expected the action to be governed");
  return answer;
}

describe("approvals: the engine over the store", () => {
  const A = newAuthorityId();
  // The suspension chain: the head of licensing asks; the appeals committee (an inspector here) and then
  // the chairman decide.
  const asker = officialAs({ authorityID: A, role: "head_of_licensing" });
  const committee = proved(officialAs({ authorityID: A, role: "inspector" }));
  const chair = proved(officialAs({ authorityID: A, role: "chairman" }));

  beforeAll(async () => {
    await oversight.replaceAuthorityRegister({
      authorityId: A,
      academies: [row("A-1", "office-1")],
    });
  });
  afterEach(() => clearAppliers());

  it("holds a governed write and lists it for the first approver, not for the asker", async () => {
    const held = await hold(A, asker, "suspension");
    expect(held.outcome).toBe("pending_approval");
    expect(held.approval).toMatchObject({
      state: "pending",
      action: { kind: "issue_case_step", step: "measure", governs: "suspension" },
      ruleId: "rule_suspension",
      requestedBy: { officialId: asker.userID, role: "head_of_licensing" },
      // The view is the asker's own: they may not decide their request, but they may take it back while it
      // is pending (viewOf: `withdraw: state === "pending" && a.byId === c.userId`).
      can: { decide: false, withdraw: true },
    });
    expect(held.approval.steps.map((s) => [s.approverRole, s.state, s.current])).toEqual([
      ["appeals_committee", "waiting", true],
      ["chairman", "waiting", false],
    ]);
    const inbox = await oversight.listApprovals({}, { authData: committee });
    expect(inbox.items.map((a) => a.approvalId)).toContain(held.approvalId);
    expect(inbox.counts.mine).toBeGreaterThanOrEqual(1);
    const askers = await oversight.listApprovals({}, { authData: asker });
    expect(askers.items.map((a) => a.approvalId)).not.toContain(held.approvalId);
    const requested = await oversight.listApprovals({ scope: "requested" }, { authData: asker });
    expect(requested.items.map((a) => a.approvalId)).toContain(held.approvalId);
    expect(await lines(A, "approval_requested")).toBeGreaterThanOrEqual(1);
  });

  it("applies nothing until the last step approves, then applies once", async () => {
    const applied: string[] = [];
    registerApplier("issueCaseStep", async (_em, ctx, payload) => {
      applied.push(`${ctx.requester.userId}:${String(payload.caseId)}`);
    });
    const held = await hold(A, asker, "suspension");
    const first = await oversight.decideApproval(
      {
        approvalId: held.approvalId,
        decision: "approve",
        revision: held.approval.revision,
        idempotencyKey: key(),
      },
      { authData: committee },
    );
    expect(first.state).toBe("pending");
    expect(first.steps.map((s) => [s.state, s.current])).toEqual([
      ["approved", false],
      ["waiting", true],
    ]);
    expect(applied).toEqual([]);

    const k = key();
    const last = await oversight.decideApproval(
      {
        approvalId: held.approvalId,
        decision: "approve",
        revision: first.revision,
        idempotencyKey: k,
      },
      { authData: chair },
    );
    expect(last.state).toBe("approved");
    expect(last.application?.state).toBe("applied");
    expect(applied).toHaveLength(1);
    expect(applied[0]).toContain(asker.userID);

    // A replay of the key answers the first result and applies nothing again.
    const again = await oversight.decideApproval(
      {
        approvalId: held.approvalId,
        decision: "approve",
        revision: first.revision,
        idempotencyKey: k,
      },
      { authData: chair },
    );
    expect(again).toEqual(last);
    expect(applied).toHaveLength(1);
    // Another key on a closed approval is refused.
    const r = await refusal(
      oversight.decideApproval(
        {
          approvalId: held.approvalId,
          decision: "approve",
          revision: last.revision,
          idempotencyKey: key(),
        },
        { authData: chair },
      ),
    );
    expect(r).toEqual({ code: "failed_precondition", stable: "oversight_approval_closed" });
    expect(applied).toHaveLength(1);
    expect(await lines(A, "approval_applied")).toBeGreaterThanOrEqual(1);
  });

  it("keeps the approval when the record moved on: approved, not applied, the reason kept", async () => {
    registerApplier("issueCaseStep", async () => {
      throw new ApplyRefused("step_not_allowed");
    });
    const held = await hold(A, asker, "measure");
    // The measure chain is the chairman's alone.
    const done = await oversight.decideApproval(
      {
        approvalId: held.approvalId,
        decision: "approve",
        revision: held.approval.revision,
        idempotencyKey: key(),
      },
      { authData: chair },
    );
    expect(done.state).toBe("approved");
    expect(done.application).toMatchObject({ state: "not_applied", reason: "step_not_allowed" });
    expect(await lines(A, "approval_not_applied")).toBeGreaterThanOrEqual(1);
  });

  it("is not applied when no domain registered what applies it (the reason is kept)", async () => {
    const held = await hold(A, asker, "measure");
    const done = await oversight.decideApproval(
      {
        approvalId: held.approvalId,
        decision: "approve",
        revision: held.approval.revision,
        idempotencyKey: key(),
      },
      { authData: chair },
    );
    expect(done.application).toMatchObject({ state: "not_applied", reason: "no_applier" });
  });

  it("a decline needs its words, applies nothing and closes the approval", async () => {
    const held = await hold(A, asker, "measure");
    const base = { approvalId: held.approvalId, revision: held.approval.revision };
    const short = await refusal(
      oversight.decideApproval(
        { ...base, decision: "decline", reason: "too short", idempotencyKey: key() },
        { authData: chair },
      ),
    );
    expect(short).toEqual({ code: "invalid_argument", stable: "invalid_input" });
    const person = await refusal(
      oversight.decideApproval(
        {
          ...base,
          decision: "decline",
          reason: "Write to someone@example.com about it",
          idempotencyKey: key(),
        },
        { authData: chair },
      ),
    );
    expect(person).toEqual({ code: "invalid_argument", stable: "oversight_person_in_text" });
    const bad = await refusal(
      oversight.decideApproval(
        { ...base, decision: "maybe", idempotencyKey: key() },
        { authData: chair },
      ),
    );
    expect(bad.stable).toBe("invalid_input");
    const declined = await oversight.decideApproval(
      {
        ...base,
        decision: "decline",
        reason: "The evidence does not support this step yet.",
        idempotencyKey: key(),
      },
      { authData: chair },
    );
    expect(declined.state).toBe("declined");
    expect(declined.application).toBeUndefined();
    expect(declined.steps[0]).toMatchObject({
      state: "declined",
      reason: "The evidence does not support this step yet.",
    });
    expect(await lines(A, "approval_declined")).toBeGreaterThanOrEqual(1);
  });

  it("refuses the asker, the wrong role, a stale revision and a missing step-up", async () => {
    const held = await hold(A, asker, "suspension");
    const base = {
      approvalId: held.approvalId,
      decision: "approve",
      revision: held.approval.revision,
    };
    // The official who asked.
    expect(
      await refusal(
        oversight.decideApproval({ ...base, idempotencyKey: key() }, { authData: proved(asker) }),
      ),
    ).toEqual({ code: "failed_precondition", stable: "oversight_same_approver" });
    // The chairman, whose step is the second one.
    expect(
      await refusal(
        oversight.decideApproval({ ...base, idempotencyKey: key() }, { authData: chair }),
      ),
    ).toEqual({ code: "permission_denied", stable: "oversight_not_your_step" });
    // A stale revision.
    expect(
      await refusal(
        oversight.decideApproval(
          { ...base, revision: "999", idempotencyKey: key() },
          { authData: committee },
        ),
      ),
    ).toEqual({ code: "aborted", stable: "oversight_stale_revision" });
    // No second factor proved just now.
    const noStepUp = officialAs({ authorityID: A, role: "inspector" });
    expect(
      await refusal(
        oversight.decideApproval({ ...base, idempotencyKey: key() }, { authData: noStepUp }),
      ),
    ).toEqual({ code: "permission_denied", stable: "step_up_required" });
    // An Idempotency-Key that is not a key.
    expect(
      await refusal(
        oversight.decideApproval({ ...base, idempotencyKey: "x" }, { authData: committee }),
      ),
    ).toEqual({ code: "invalid_argument", stable: "invalid_input" });
    // Nothing changed.
    const now = await oversight.getApproval(
      { approvalId: held.approvalId },
      { authData: committee },
    );
    expect(now.state).toBe("pending");
    expect(now.revision).toBe(held.approval.revision);
  });

  it("one official never decides two steps of one approval", async () => {
    const held = await hold(A, asker, "suspension");
    const step1 = await oversight.decideApproval(
      {
        approvalId: held.approvalId,
        decision: "approve",
        revision: held.approval.revision,
        idempotencyKey: key(),
      },
      { authData: committee },
    );
    // The same inspector again, with a new key: not the chairman's step, and never twice.
    const r = await refusal(
      oversight.decideApproval(
        {
          approvalId: held.approvalId,
          decision: "approve",
          revision: step1.revision,
          idempotencyKey: key(),
        },
        { authData: committee },
      ),
    );
    expect(r).toEqual({ code: "failed_precondition", stable: "oversight_same_approver" });
  });

  it("only the asker withdraws, while pending, and nothing is applied", async () => {
    let applied = 0;
    registerApplier("issueCaseStep", async () => {
      applied += 1;
    });
    const held = await hold(A, asker, "measure");
    const base = { approvalId: held.approvalId, revision: held.approval.revision };
    expect(
      await refusal(
        oversight.withdrawApproval({ ...base, idempotencyKey: key() }, { authData: chair }),
      ),
    ).toEqual({ code: "permission_denied", stable: "oversight_not_requester" });
    expect(
      await refusal(
        oversight.withdrawApproval(
          { ...base, revision: "999", idempotencyKey: key() },
          { authData: asker },
        ),
      ),
    ).toEqual({ code: "aborted", stable: "oversight_stale_revision" });
    const k = key();
    const w = await oversight.withdrawApproval(
      { ...base, reason: "Raised by mistake", idempotencyKey: k },
      { authData: asker },
    );
    expect(w.state).toBe("withdrawn");
    expect(w.can).toEqual({ decide: false, withdraw: false });
    // A replay answers the first result.
    expect(
      await oversight.withdrawApproval(
        { ...base, reason: "Raised by mistake", idempotencyKey: k },
        { authData: asker },
      ),
    ).toEqual(w);
    // Closed now.
    expect(
      await refusal(
        oversight.withdrawApproval(
          { ...base, revision: w.revision, idempotencyKey: key() },
          { authData: asker },
        ),
      ),
    ).toEqual({ code: "failed_precondition", stable: "oversight_approval_closed" });
    expect(
      await refusal(
        oversight.decideApproval(
          { ...base, decision: "approve", revision: w.revision, idempotencyKey: key() },
          { authData: chair },
        ),
      ),
    ).toEqual({ code: "failed_precondition", stable: "oversight_approval_closed" });
    expect(applied).toBe(0);
    expect(await lines(A, "approval_withdrawn")).toBeGreaterThanOrEqual(1);
  });

  it("waits seven days: after that it is expired, applies nothing and a new one may be asked", async () => {
    const held = await hold(A, asker, "measure");
    await asAuthority(
      A,
      `UPDATE authority_approvals SET expires_at = now() - interval '1 minute' WHERE id = ?`,
      [held.approvalId],
    );
    const seen = await oversight.getApproval({ approvalId: held.approvalId }, { authData: chair });
    expect(seen.state).toBe("expired");
    expect(seen.can.decide).toBe(false);
    expect(
      await refusal(
        oversight.decideApproval(
          {
            approvalId: held.approvalId,
            decision: "approve",
            revision: seen.revision,
            idempotencyKey: key(),
          },
          { authData: chair },
        ),
      ),
    ).toEqual({ code: "failed_precondition", stable: "oversight_approval_expired" });
    // The same record may be asked for again: the write sweeps the expired one first.
    const again = await withAuthority(await getOrm(), A, (em) =>
      holdForApproval(em, A, { userId: asker.userID, role: "head_of_licensing" }, true, {
        governs: "measure",
        method: "issueCaseStep",
        subject: { kind: "case", id: held.approval.subject.id, academyRef: "A-1" },
        payload: {},
      }),
    );
    expect(again?.approval.state).toBe("pending");
    const old = await oversight.getApproval({ approvalId: held.approvalId }, { authData: chair });
    expect(old.state).toBe("expired");
    expect(await lines(A, "approval_expired")).toBeGreaterThanOrEqual(1);
  });

  it("holds one approval at a time on a record", async () => {
    const held = await hold(A, asker, "measure");
    const r = await refusal(
      hold(A, asker, "measure", {
        subject: { kind: "case", id: held.approval.subject.id, academyRef: "A-1" },
      }),
    );
    expect(r).toEqual({ code: "failed_precondition", stable: "oversight_approval_pending" });
  });

  it("applies at once, holding nothing, when the flag is off or no rule governs the action", async () => {
    const off = await withAuthority(await getOrm(), A, (em) =>
      holdForApproval(em, A, { userId: asker.userID, role: "head_of_licensing" }, false, {
        governs: "measure",
        method: "issueCaseStep",
        subject: { kind: "case", id: "CC-OFF-1" },
        payload: {},
      }),
    );
    expect(off).toBeNull();
    const none = await withAuthority(await getOrm(), A, (em) =>
      holdForApproval(em, A, { userId: asker.userID, role: "head_of_licensing" }, true, {
        governs: "close_case",
        method: "issueCaseStep",
        subject: { kind: "case", id: "CC-OFF-2" },
        payload: {},
      }),
    );
    expect(none).toBeNull();
  });

  it("refuses a request note that holds a person, and a bad subject", async () => {
    const note = await refusal(hold(A, asker, "measure", { note: "Call 0501234567 about it" }));
    expect(note).toEqual({ code: "invalid_argument", stable: "oversight_person_in_text" });
    const subject = await refusal(
      hold(A, asker, "measure", { subject: { kind: "case", id: "bad id!", academyRef: "A-1" } }),
    );
    expect(subject.stable).toBe("invalid_input");
  });

  it("filters, counts and pages", async () => {
    const all = await oversight.listApprovals({ scope: "all" }, { authData: chair });
    const total = all.total;
    expect(total).toBeGreaterThan(3);
    expect(all.counts.states.pending).toBeGreaterThan(0);
    expect(all.counts.states.approved).toBeGreaterThan(0);
    const onlyDeclined = await oversight.listApprovals(
      { scope: "all", state: "declined" },
      { authData: chair },
    );
    expect(onlyDeclined.items.every((a) => a.state === "declined")).toBe(true);
    // The counts of the tabs do not follow the `state` filter.
    expect(onlyDeclined.counts.states.pending).toBe(all.counts.states.pending);
    const first = await oversight.listApprovals({ scope: "all", limit: 2 }, { authData: chair });
    expect(first.items).toHaveLength(2);
    expect(first.nextCursor).toBeDefined();
    const next = await oversight.listApprovals(
      { scope: "all", limit: 2, cursor: first.nextCursor },
      { authData: chair },
    );
    expect(next.items[0]!.approvalId).not.toBe(first.items[0]!.approvalId);
    const subject = first.items[0]!.subject;
    const one = await oversight.listApprovals(
      { scope: "all", subjectKind: subject.kind, subjectId: subject.id },
      { authData: chair },
    );
    expect(one.items.every((a) => a.subject.id === subject.id)).toBe(true);
    // A record is named by both its kind and its id; `all` needs viewAccess; a cursor we did not make.
    expect(
      (await refusal(oversight.listApprovals({ subjectKind: "case" }, { authData: chair }))).stable,
    ).toBe("invalid_input");
    expect(
      (await refusal(oversight.listApprovals({ scope: "all" }, { authData: committee }))).stable,
    ).toBe("missing_permission");
    expect(
      (await refusal(oversight.listApprovals({ cursor: "not-ours" }, { authData: chair }))).stable,
    ).toBe("invalid_cursor");
    expect(
      (await refusal(oversight.listApprovals({ limit: 101 }, { authData: chair }))).stable,
    ).toBe("invalid_input");
    expect(
      (await refusal(oversight.listApprovals({ scope: "nope" }, { authData: chair }))).stable,
    ).toBe("invalid_input");
  });

  it("serves the rules to the chairman and the head of licensing only", async () => {
    const rules = await oversight.listApprovalRules({ authData: chair });
    expect(rules.enforced).toBe(true);
    expect(rules.expiresAfterDays).toBe(7);
    expect(rules.rules.map((r) => r.action.governs).sort()).toEqual([
      "fine",
      "measure",
      "publish_pack",
      "suspension",
      "warning",
    ]);
    expect((await oversight.listApprovalRules({ authData: asker })).rules.length).toBe(5);
    for (const role of ["inspector", "analyst", "auditor", "safeguarding_lead", "call_centre"])
      expect(
        (
          await refusal(
            oversight.listApprovalRules({ authData: officialAs({ authorityID: A, role }) }),
          )
        ).stable,
        role,
      ).toBe("missing_permission");
  });

  it("answers not_found for an id that is not an approval's", async () => {
    for (const id of ["nope", `apr_${"0".repeat(32)}`, "apr_" + "A".repeat(32)])
      expect(
        await refusal(oversight.getApproval({ approvalId: id }, { authData: chair })),
        id,
      ).toEqual({
        code: "not_found",
        stable: "oversight_not_found",
      });
  });
});

describe("the route table", () => {
  it("lists the five routes and only the roles with the approvals section", () => {
    for (const route of ["listApprovals", "getApproval", "decideApproval", "withdrawApproval"])
      expect(OVERSIGHT_ROUTE_ROLES[route], route).toEqual(APPROVAL_ROLES);
    expect(OVERSIGHT_ROUTE_ROLES.listApprovalRules).toEqual(VIEW_ACCESS_ROLES);
  });

  it("refuses the auditor, the call centre, the technical director and the safeguarding lead", () => {
    for (const role of ["auditor", "call_centre", "technical_director", "safeguarding_lead"])
      expect(
        routeRefusal("listApprovals", { principal: "authority", authority: { role } }),
        role,
      ).toBe("missing_permission");
    expect(
      routeRefusal("listApprovals", { principal: "authority", authority: { role: "inspector" } }),
    ).toBeNull();
    expect(
      routeRefusal("listApprovalRules", {
        principal: "authority",
        authority: { role: "inspector" },
      }),
    ).toBe("missing_permission");
    expect(routeRefusal("decideApproval", { principal: "member", authority: null })).toBe(
      "not_found",
    );
  });

  it("keeps viewAccess a subset of the approvals roles", () => {
    for (const role of VIEW_ACCESS_ROLES) {
      expect(canViewAccess(role)).toBe(true);
      expect(APPROVAL_ROLES).toContain(role);
      expect(hasSectionFor(role, "case")).toBe(true);
    }
    expect(canViewAccess("inspector")).toBe(false);
  });
});
