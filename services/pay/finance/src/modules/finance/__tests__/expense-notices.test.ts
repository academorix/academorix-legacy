import { kindChannels } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import {
  expenseOutcomeIntents,
  expenseSubmittedIntents,
  reviewPermission,
} from "../functions/expense-notices.function";

/* NL5: a claim tells its reviewers when submitted and its claimant when decided or paid; ids only. */

const AT = "2026-11-11T10:00:00.000Z";
const claim = { id: "exp_1", submittedBy: "usr_coach", payeeUserId: "usr_coach" };

describe("expense notices", () => {
  it("a submitted claim reaches its reviewers, never the submitter or the person reimbursed", () => {
    const out = expenseSubmittedIntents({
      expense: { ...claim, payeeUserId: "usr_other" },
      reviewerUserIds: ["usr_fin", "usr_coach", "usr_other", "usr_fin"],
      at: AT,
    });
    expect(out.map((i) => i.recipientUserId)).toEqual(["usr_fin"]);
    expect(out[0]).toMatchObject({
      category: "staff",
      kind: "expense_submitted",
      data: { expenseId: "exp_1" },
    });
    // A staff task: no per-kind cap, so the staff matrix (email on by default) decides.
    expect(kindChannels(out[0]!)).toBeNull();
  });

  it("a decision reaches the submitter, in-app + push", () => {
    for (const change of ["approved", "rejected"] as const) {
      const [i, ...rest] = expenseOutcomeIntents({
        expense: claim,
        change,
        actorUserId: "usr_fin",
        at: AT,
      });
      expect(rest).toEqual([]);
      expect(i).toMatchObject({
        kind: "expense_decided",
        recipientUserId: "usr_coach",
        data: { expenseId: "exp_1", outcome: change },
      });
      expect(kindChannels(i!)).toEqual(["in_app", "push"]);
    }
  });

  it("a payment reaches the submitter and a different reimbursed person, never the payer", () => {
    const out = expenseOutcomeIntents({
      expense: { ...claim, payeeUserId: "usr_other" },
      change: "paid",
      actorUserId: "usr_fin",
      at: AT,
    });
    expect(out.map((i) => i.recipientUserId).sort()).toEqual(["usr_coach", "usr_other"]);
    expect(
      expenseOutcomeIntents({
        expense: { ...claim, payeeUserId: "usr_fin" },
        change: "paid",
        actorUserId: "usr_fin",
        at: AT,
      }).map((i) => i.recipientUserId),
    ).toEqual(["usr_coach"]);
  });

  it("carries the claim id only: no amount, description, vendor or note", () => {
    const all = [
      ...expenseSubmittedIntents({ expense: claim, reviewerUserIds: ["usr_fin"], at: AT }),
      ...expenseOutcomeIntents({ expense: claim, change: "rejected", actorUserId: "x", at: AT }),
    ];
    for (const i of all) {
      expect(Object.keys(i.data).sort()).toEqual(
        i.kind === "expense_decided" ? ["expenseId", "outcome"] : ["expenseId"],
      );
      expect(i.body).not.toMatch(/\d/);
    }
  });

  it("a claim over the threshold needs a large-claim reviewer", () => {
    expect(reviewPermission(50_000, 100_000)).toBe("expenses.approve");
    expect(reviewPermission(100_000, 100_000)).toBe("expenses.approve");
    expect(reviewPermission(100_001, 100_000)).toBe("expenses.approve_large");
    expect(reviewPermission(100_001, null)).toBe("expenses.approve");
  });
});
