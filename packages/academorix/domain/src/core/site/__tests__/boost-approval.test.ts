import { describe, expect, it } from "vitest";

import { BOOST_STATES } from "../boost";
import {
  boostApprovalMode,
  boostApprovalView,
  judgeBoostApproval,
  ownBoost,
  type BoostApprovalAsk,
} from "../boost-approval";

const ask = (over: Partial<BoostApprovalAsk> = {}): BoostApprovalAsk => ({
  state: "submitted",
  approver: "usr_sender",
  createdBy: "usr_sender",
  submittedBy: "usr_sender",
  mayApprove: true,
  secondApproverRequired: false,
  freshStepUp: false,
  ...over,
});

describe("boost approval (ACA-1521 round 2)", () => {
  it("refuses the member who sent their own boost without a step-up", () => {
    expect(judgeBoostApproval(ask())).toEqual({ ok: false, refusal: "step_up" });
  });

  it("lets the member who sent it approve after a step-up, marked as their own", () => {
    expect(judgeBoostApproval(ask({ freshStepUp: true }))).toEqual({ ok: true, own: true });
  });

  it("with the second-approver setting on, refuses an own boost even with a step-up", () => {
    expect(judgeBoostApproval(ask({ secondApproverRequired: true, freshStepUp: true }))).toEqual({
      ok: false,
      refusal: "another_member",
    });
    expect(judgeBoostApproval(ask({ secondApproverRequired: true }))).toEqual({
      ok: false,
      refusal: "another_member",
    });
  });

  it("counts the member who made it as its own too, whoever sent it", () => {
    const made = ask({ createdBy: "usr_maker", submittedBy: "usr_sender", approver: "usr_maker" });
    expect(judgeBoostApproval(made)).toEqual({ ok: false, refusal: "step_up" });
    expect(
      judgeBoostApproval({ ...made, secondApproverRequired: true, freshStepUp: true }),
    ).toEqual({ ok: false, refusal: "another_member" });
    expect(ownBoost("usr_maker", "usr_maker", null)).toBe(true);
    expect(ownBoost("usr_other", "usr_maker", null)).toBe(false);
  });

  it("another member approves in both modes, with or without a step-up", () => {
    for (const secondApproverRequired of [false, true])
      for (const freshStepUp of [false, true])
        expect(
          judgeBoostApproval(ask({ approver: "usr_other", secondApproverRequired, freshStepUp })),
        ).toEqual({ ok: true, own: false });
  });

  it("refuses a member without marketing.approve and a boost that isn't waiting", () => {
    expect(judgeBoostApproval(ask({ mayApprove: false, freshStepUp: true }))).toEqual({
      ok: false,
      refusal: "not_permitted",
    });
    for (const state of BOOST_STATES.filter((s) => s !== "submitted"))
      expect(judgeBoostApproval(ask({ state, approver: "usr_other" }))).toEqual({
        ok: false,
        refusal: "not_waiting",
      });
  });

  it("the view says whether this member may approve and whether a step-up comes first", () => {
    const view = (a: BoostApprovalAsk) =>
      boostApprovalView({
        state: a.state,
        approver: a.approver,
        createdBy: a.createdBy,
        submittedBy: a.submittedBy,
        mayApprove: a.mayApprove,
        secondApproverRequired: a.secondApproverRequired,
      });
    expect(view(ask())).toEqual({ canApprove: true, approveNeedsStepUp: true });
    expect(view(ask({ secondApproverRequired: true }))).toEqual({
      canApprove: false,
      approveNeedsStepUp: false,
    });
    expect(view(ask({ approver: "usr_other" }))).toEqual({
      canApprove: true,
      approveNeedsStepUp: false,
    });
    expect(view(ask({ approver: "usr_other", secondApproverRequired: true }))).toEqual({
      canApprove: true,
      approveNeedsStepUp: false,
    });
    expect(view(ask({ state: "active" }))).toEqual({
      canApprove: false,
      approveNeedsStepUp: false,
    });
  });

  it("names the mode from the setting", () => {
    expect(boostApprovalMode(false)).toBe("self_with_step_up");
    expect(boostApprovalMode(true)).toBe("second_approver");
  });
});
