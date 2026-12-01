import { describe, expect, it } from "vitest";

import {
  assertBalanced,
  invoiceIssuedEntries,
  invoiceVoidBlocker,
  invoiceVoidEntries,
  manualPaymentEntries,
} from "../ledger";
import {
  applyDeskMembershipChange,
  applyPayerMembershipAction,
  MembershipChangeError,
  membershipCan,
  membershipRenewalOn,
  type MembershipState,
} from "../memberships";

const active: MembershipState = {
  status: "active",
  currentPeriodEnd: "2026-10-31",
  nextBillOn: "2026-11-01",
  cancelAtPeriodEnd: false,
  pausedAt: null,
};
const ctx = {
  today: "2026-10-01",
  now: "2026-10-01T08:00:00.000Z",
  currentPlanId: "pln_a",
  planAllowed: true as boolean | string,
};

describe("membership changes", () => {
  it("pause needs a reason and stops billing; resume bills again from the period end", () => {
    expect(() => applyDeskMembershipChange(active, { kind: "pause", reason: " " }, ctx)).toThrow(
      MembershipChangeError,
    );
    const p = applyDeskMembershipChange(active, { kind: "pause", reason: "Injury" }, ctx);
    expect(p.state).toMatchObject({ status: "paused", nextBillOn: null });
    expect(membershipCan(p.state)).toMatchObject({ pause: false, resume: true });
    expect(membershipRenewalOn(p.state)).toBe("2026-10-31");
    const r = applyDeskMembershipChange(p.state, { kind: "resume" }, ctx);
    expect(r.state).toMatchObject({ status: "active", nextBillOn: "2026-10-31", pausedAt: null });
  });

  it("cancel now ends it; at period end keeps it running until then", () => {
    const now = applyDeskMembershipChange(
      active,
      { kind: "cancel", atPeriodEnd: false, reason: "Left" },
      ctx,
    );
    expect(now.state).toMatchObject({ status: "cancelled", nextBillOn: null });
    expect(now.pendingPlanId).toBeNull();
    expect(membershipRenewalOn(now.state)).toBeNull();
    const later = applyDeskMembershipChange(
      active,
      { kind: "cancel", atPeriodEnd: true, reason: "Moving" },
      ctx,
    );
    expect(later.state).toMatchObject({ status: "active", cancelAtPeriodEnd: true });
    expect(membershipRenewalOn(later.state)).toBe("2026-10-31");
    expect(() =>
      applyDeskMembershipChange(now.state, { kind: "change_plan", planId: "pln_b" }, ctx),
    ).toThrow(/cancelled/);
  });

  it("a plan change waits for the next period; the current plan clears it; a team plan must fit", () => {
    expect(
      applyDeskMembershipChange(active, { kind: "change_plan", planId: "pln_b" }, ctx)
        .pendingPlanId,
    ).toBe("pln_b");
    expect(
      applyDeskMembershipChange(active, { kind: "change_plan", planId: "pln_a" }, ctx)
        .pendingPlanId,
    ).toBeNull();
    expect(() =>
      applyDeskMembershipChange(
        active,
        { kind: "change_plan", planId: "pln_b" },
        { ...ctx, planAllowed: "Squad plan is for another team" },
      ),
    ).toThrow(/another team/);
  });

  it("the payer's actions", () => {
    const p = applyPayerMembershipAction(active, "pause", ctx.now);
    expect(p.status).toBe("paused");
    expect(() => applyPayerMembershipAction(p, "pause", ctx.now)).toThrow(/active/);
    const c = applyPayerMembershipAction(active, "cancel_at_period_end", ctx.now);
    expect(c.cancelAtPeriodEnd).toBe(true);
    expect(applyPayerMembershipAction(c, "reactivate", ctx.now).cancelAtPeriodEnd).toBe(false);
    expect(() => applyPayerMembershipAction(active, "reactivate", ctx.now)).toThrow();
  });
});

describe("manual payments and voids", () => {
  it("a transfer debits the bank, cash the drawer; both balance", () => {
    const t = manualPaymentEntries("usr_1", 5_000, "AED", "transfer");
    expect(t[0]).toMatchObject({ account: "bank", amountMinor: 5_000 });
    expect(manualPaymentEntries("usr_1", 5_000, "AED", "cash")[0]!.account).toBe("cash_desk");
    expect(() => assertBalanced(t)).not.toThrow();
  });

  it("a void reverses the issue exactly", () => {
    const issue = invoiceIssuedEntries("usr_1", 10_000, 500, "AED");
    const back = invoiceVoidEntries("usr_1", 10_000, 500, "AED");
    expect(() => assertBalanced(back)).not.toThrow();
    for (const [i, e] of issue.entries()) expect(back[i]!.amountMinor).toBe(-e.amountMinor);
  });

  it("only an unpaid open invoice can be voided", () => {
    expect(invoiceVoidBlocker("issued", 0)).toBeNull();
    expect(invoiceVoidBlocker("overdue", 0)).toBeNull();
    expect(invoiceVoidBlocker("partially_paid", 100)).toMatch(/refund/);
    expect(invoiceVoidBlocker("paid", 1)).toMatch(/refund/);
    expect(invoiceVoidBlocker("void", 0)).toMatch(/already/);
  });
});
