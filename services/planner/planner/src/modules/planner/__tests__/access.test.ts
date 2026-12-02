import { describe, expect, it } from "vitest";

import { auditMessage } from "#lib/audit";
import { canPlan } from "../functions/access.function";
import { plannerWorld } from "../../../__tests__/test-world";

/*
 * P13: who may plan is decided in one server function. Owners and admins plan, a branch manager only reads, an
 * Ops operator inside an Impersonation Session can do what the member they act as can do (and the audit names both),
 * everyone else can do nothing. Pure: no database, no request.
 */
const w = plannerWorld("pla");

describe("canPlan", () => {
  it("an owner and an admin plan (and so read)", () => {
    expect(canPlan(w.owner)).toEqual({ canPlan: true, canView: true });
    expect(canPlan(w.admin)).toEqual({ canPlan: true, canView: true });
  });

  it("a branch manager reads and changes nothing", () => {
    expect(canPlan(w.branchManager)).toEqual({ canPlan: false, canView: true });
  });

  it("a coach has no right at all", () => {
    expect(canPlan(w.coach)).toEqual({ canPlan: false, canView: false });
  });

  it("an operator on behalf of the owner plans; on behalf of a branch manager only reads", () => {
    expect(canPlan(w.operatorAsOwner)).toEqual({ canPlan: true, canView: true });
    expect(canPlan(w.operatorAsBranchManager)).toEqual({ canPlan: false, canView: true });
  });

  it("an Oversight official is never in an academy", () => {
    expect(canPlan({ ...w.owner, principal: "authority" })).toEqual({
      canPlan: false,
      canView: false,
    });
  });

  it("a write on behalf records the operator as the actor and the member as on-behalf-of", () => {
    const m = auditMessage(
      w.operatorAsOwner,
      w.tenantId,
      {
        action: "venue_plan.created",
        scopePath: w.rootPath,
        target: { type: "venue_plan", id: "vpl_x" },
      },
      { name: "Member", operatorName: "Operator" },
    );
    expect(m.actor.userId).toBe(w.operatorAsOwner.actingFor!.operatorUserID);
    expect(m.actor.onBehalfOf).toMatchObject({ userId: w.owner.userID });
  });
});
