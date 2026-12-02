import { describe, expect, it } from "vitest";

import { ALL_REACH, officeReach } from "../testing/auth-test-kit";
import { collectMembers } from "../core/fixture/access";
import { createFixtureOversightApi } from "../core/fixture/index";
import { isApiError, OVERSIGHT_METHOD_DOMAINS, OVERSIGHT_WRITES } from "../index";

const AUTHORITIES = ["auth_nysa", "auth_cryso"] as const;

const key = (() => {
  let n = 0;
  return () => `access-test-${(n += 1)}`;
})();

function make(authorityId: string) {
  const api = createFixtureOversightApi({ latencyMs: 0, authorityId });
  return {
    api,
    async signInAs(role: string, nth = 0) {
      const official = (await api.demo!.listDemoOfficials()).filter((o) => o.role === role)[nth];
      if (!official) throw new Error(`no sample official ${nth} with role ${role}`);
      await api.demo!.signInAs({ officialId: official.id, idempotencyKey: key() });
      return official;
    },
  };
}

const failure = async (run: () => Promise<unknown>) => {
  try {
    await run();
  } catch (error) {
    return error;
  }
  throw new Error("expected the call to fail");
};

const reasonOf = (error: unknown) => (error as { reason?: string }).reason;

/** No answer of these domains may hold a figure about children or a child's reference. */
const CHILD = /"kind":"(value|suppressed)"|ATH-/;

/*
 * ACCESS domain (design canvas, boards CcRoles and CcApprovalChain), in the style of
 * contract.test.ts: written against `OversightApi`, run for both sample authorities.
 */

describe.each(AUTHORITIES)("access (%s)", (authorityId) => {
  it("lists its calls in the registry", () => {
    for (const call of [
      "getAccess",
      "listMembers",
      "getMember",
      "getReachOptions",
      "resendInvitation",
      "inviteOfficial",
      "remindOfficial",
      "removeOfficial",
      "getApprovals",
      "delegateApprovals",
    ] as const)
      expect(OVERSIGHT_METHOD_DOMAINS[call]).toBe("access");
    for (const write of [
      "inviteOfficial",
      "resendInvitation",
      "remindOfficial",
      "removeOfficial",
      "delegateApprovals",
    ])
      expect(OVERSIGHT_WRITES).toContain(write);
  });

  it("shows the board's nine officials, ten roles and the matrix to the head of licensing", async () => {
    const { api, signInAs } = make(authorityId);
    const me = await signInAs("head_of_licensing");
    const view = await api.getAccess();
    const members = await collectMembers(api);
    expect(members).toHaveLength(9);
    expect(view.offices).toBe(3);
    expect(members.filter((o) => o.isYou).map((o) => o.official.id)).toEqual([me.id]);
    expect(view.roles.map((r) => r.role)).toHaveLength(10);
    expect(view.roles.find((r) => r.role === "inspector")!.people).toBe(2);
    expect(view.roles.find((r) => r.role === "approver")!.people).toBe(2);
    expect(view.matrix.flatMap((g) => g.rows)).toHaveLength(15);
    // Nobody but the safeguarding lead sees safeguarding by academy; no role reads a child's record.
    const safeguarding = view.matrix.find((g) => g.key === "safeguarding")!.rows[0]!;
    expect(
      Object.entries(safeguarding.cells)
        .filter(([, c]) => c.kind !== "no")
        .map(([r]) => r),
    ).toEqual(["safeguarding_lead"]);
    // The one official who cannot sign in is the thing that needs someone.
    expect(view.attention).not.toBeNull();
    expect(members.filter((o) => o.blocked)).toHaveLength(1);
    expect(view.can).toEqual({ invite: true, export: true });
    expect(JSON.stringify(view)).not.toMatch(CHILD);
  });

  it("is read only for the chairman and the auditor, and closed to the other roles", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("chairman");
    expect((await api.getAccess()).can.invite).toBe(false);
    await signInAs("auditor");
    const view = await api.getAccess();
    expect(view.can.invite).toBe(false);
    expect(
      (await collectMembers(api)).every((o) => !o.can.remove && !o.can.remind && !o.can.resend),
    ).toBe(true);
    const denied = await failure(() =>
      api.inviteOfficial({
        email: `new.person@${view.invite.emailDomains[0]}`,
        role: "inspector",
        admin: false,
        reach: ALL_REACH,
        extraRoles: [],
        idempotencyKey: key(),
      }),
    );
    expect(isApiError(denied, "permission_denied")).toBe(true);
    for (const role of ["inspector", "analyst", "safeguarding_lead", "call_centre"]) {
      await signInAs(role);
      expect(isApiError(await failure(() => api.getAccess()), "permission_denied")).toBe(true);
      expect(isApiError(await failure(() => api.getApprovals()), "permission_denied")).toBe(true);
    }
  });

  it("invites an official for approval, refuses a wrong address and a second invitation, and withdraws it", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    const { invite } = await api.getAccess();
    const email = `sara.hill@${invite.emailDomains[0]}`;
    const bad = await failure(() =>
      api.inviteOfficial({
        email: "sara.hill@elsewhere.example",
        role: "inspector",
        admin: false,
        reach: { allReach: false, officeIds: ["nowhere"], areaIds: [], sports: null },
        extraRoles: [],
        idempotencyKey: key(),
      }),
    );
    expect(isApiError(bad, "invalid_argument")).toBe(true);
    expect((bad as { details: { field: string }[] }).details.map((d) => d.field)).toEqual([
      "email",
      "reach",
    ]);

    const row = await api.inviteOfficial({
      email,
      role: "inspector",
      admin: false,
      reach: officeReach(invite.offices[0]!.officeId),
      extraRoles: ["reviewer"],
      idempotencyKey: key(),
    });
    expect(row).toMatchObject({ status: "waiting_approval", email, lastActiveAt: null });
    expect(row.reach).toEqual({ kind: "office", officeId: invite.offices[0]!.officeId });
    expect(await collectMembers(api)).toHaveLength(10);

    const again = await failure(() =>
      api.inviteOfficial({
        email,
        role: "analyst",
        admin: false,
        reach: ALL_REACH,
        extraRoles: [],
        idempotencyKey: key(),
      }),
    );
    expect(reasonOf(again)).toBe("already_invited");

    await api.removeOfficial({ officialId: row.official.id, idempotencyKey: key() });
    expect(await collectMembers(api)).toHaveLength(9);

    await api.demo!.resetDemoData({ idempotencyKey: key() });
  });

  it("reminds the blocked official once a day and refuses the others", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    const members = await collectMembers(api);
    const blocked = members.find((o) => o.blocked)!;
    expect(blocked.can.remind).toBe(true);
    const row = await api.remindOfficial({
      officialId: blocked.official.id,
      idempotencyKey: key(),
    });
    expect(row).toMatchObject({ remindedToday: true, can: { remind: false } });
    expect((await api.getAccess()).attention!.reminded).toBe(true);
    const twice = await failure(() =>
      api.remindOfficial({ officialId: blocked.official.id, idempotencyKey: key() }),
    );
    expect(reasonOf(twice)).toBe("already_reminded");
    const other = members.find((o) => !o.blocked && !o.isYou)!;
    expect(
      reasonOf(
        await failure(() =>
          api.remindOfficial({ officialId: other.official.id, idempotencyKey: key() }),
        ),
      ),
    ).toBe("not_blocked");
    const unknown = await failure(() =>
      api.remindOfficial({ officialId: "ofc_nobody", idempotencyKey: key() }),
    );
    expect(isApiError(unknown, "not_found")).toBe(true);
  });

  it("never removes the last holder of a needed role, and sends another removal for approval once", async () => {
    const { api, signInAs } = make(authorityId);
    const me = await signInAs("head_of_licensing");
    const last = await failure(() =>
      api.removeOfficial({ officialId: me.id, idempotencyKey: key() }),
    );
    expect(isApiError(last, "failed_precondition")).toBe(true);
    expect(reasonOf(last)).toBe("last_holder");

    const inspector = (await collectMembers(api)).find((o) => o.role === "inspector")!;
    await api.removeOfficial({
      officialId: inspector.official.id,
      idempotencyKey: key(),
    });
    expect(
      (await collectMembers(api)).find((o) => o.official.id === inspector.official.id)!.status,
    ).toBe("removal_waiting");
    const twice = await failure(() =>
      api.removeOfficial({ officialId: inspector.official.id, idempotencyKey: key() }),
    );
    expect(reasonOf(twice)).toBe("already_waiting");
  });

  it("reads the approval chains from the rule the cases enforce", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    const view = await api.getApprovals();
    expect(view.chains.map((c) => c.action)).toEqual([
      "warning",
      "fine_small",
      "fine_large",
      "measure",
      "suspension",
      "pack_publish",
    ]);
    for (const chain of view.chains) {
      // The same person never fills two steps: a chain never needs more people than it has steps.
      expect(chain.differentPeople).toBeLessThanOrEqual(chain.steps.length);
      expect(chain.differentPeople).toBeGreaterThanOrEqual(1);
    }
    // A fine and a measure always need a second person, whatever the authority's law says of a warning.
    for (const action of ["fine_small", "fine_large", "measure", "suspension"])
      expect(view.chains.find((c) => c.action === action)!.differentPeople).toBeGreaterThanOrEqual(
        2,
      );
    const small = view.chains.find((c) => c.action === "fine_small")!;
    const large = view.chains.find((c) => c.action === "fine_large")!;
    expect(small.threshold).toEqual(large.threshold);
    expect(small.threshold!.amountMinor).toBeGreaterThan(0);
    expect(view.multiRole.length).toBeGreaterThanOrEqual(3);
    expect(view.delegations.map((d) => d.status)).toEqual(["upcoming", "ended"]);
    expect(view.delegate).not.toBeNull();
    expect(view.delegate!.scopes.find((s) => s.scope === "suspension")!.state).toBe("never");
    expect(JSON.stringify(view)).not.toMatch(CHILD);
  });

  it("cuts recent approvals to the caller's reach", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("chairman");
    const all = (await api.getApprovals()).recent;
    expect(all).toHaveLength(2);
    await signInAs("auditor");
    const mine = (await api.getApprovals()).recent;
    expect(mine.length).toBeLessThanOrEqual(all.length);
    // The auditor holds no approver role: nothing to hand over.
    expect((await api.getApprovals()).delegate).toBeNull();
  });

  it("lets the chairman delegate for at most 30 days, never a suspension, only to an approver", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("chairman");
    const { delegate } = await api.getApprovals();
    const to = delegate!.to[0]!.official.id;
    const input = {
      toOfficialId: to,
      scopes: ["fine_small", "measure"] as const,
      starts: "2026-11-20",
      ends: "2026-12-04",
      reason: "Annual leave",
    };
    const made = await api.delegateApprovals({ ...input, idempotencyKey: key() });
    expect(made).toMatchObject({ status: "upcoming", reason: "Annual leave" });
    expect(made.what).toEqual({ kind: "approvals", scopes: ["fine_small", "measure"] });
    expect((await api.getApprovals()).delegations[0]!.id).toBe(made.id);

    const long = await failure(() =>
      api.delegateApprovals({ ...input, ends: "2027-01-20", idempotencyKey: key() }),
    );
    expect(reasonOf(long)).toBe("too_long");
    const theirs = await failure(() =>
      api.delegateApprovals({ ...input, scopes: ["warning"], idempotencyKey: key() }),
    );
    expect(reasonOf(theirs)).toBe("scope_not_allowed");
    const empty = await failure(() =>
      api.delegateApprovals({ ...input, scopes: [], reason: "", idempotencyKey: key() }),
    );
    expect(isApiError(empty, "invalid_argument")).toBe(true);

    const inspector = (await collectMembers(api)).find((o) => o.role === "inspector")!;
    const notApprover = await failure(() =>
      api.delegateApprovals({
        ...input,
        toOfficialId: inspector.official.id,
        idempotencyKey: key(),
      }),
    );
    expect(reasonOf(notApprover)).toBe("not_an_approver");

    await api.demo!.resetDemoData({ idempotencyKey: key() });
    await signInAs("chairman");
    expect((await api.getApprovals()).delegations).toHaveLength(2);
  });
});
