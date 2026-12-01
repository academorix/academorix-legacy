/**
 * @file safeguarding-lead-gate.test.ts
 * @description The go-live gate's safeguarding lead item (ACA-2881): it clears only when the
 * academy has an accepted lead. Naming a lead (iam dsl-nominations.ts) gives the `dsl` grant only
 * on acceptance; safety's rota follows that grant and answers `leadCount`, which this item reads.
 * An open offer gives no grant, so the rota, the item and the gate stay as they were.
 *
 * Purpose: pin that `safeguarding_lead` is `todo` and blocks go-live with no lead (an open offer
 * included), and is `done` and stops blocking once one lead exists.
 * Boundary: pure: requirements-view.ts and the domain gate only; no service, client or database.
 * Runtime: vitest (node).
 * Governing contract: Linear ACA-2881; ACA-2165 (the requirements gate).
 */
import { goLiveGate } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import {
  requirementRowsOf,
  safeguardingLeadStatus,
  type RequirementsInput,
} from "../../requirements/functions/requirements-view.function";

/** An academy with nothing done but the facts the test sets. */
const input = (leadCount: number | null): RequirementsInput => ({
  businessType: "academy",
  cardPayments: false,
  foundingOffer: false,
  items: [],
  requests: [],
  business: null,
  registerKnown: true,
  acceptances: [],
  founding: null,
  pay: null,
  safety: leadCount === null ? null : { leadCount, coaches: [] },
  verifiedAt: null,
});

const leadRow = (leadCount: number | null) =>
  requirementRowsOf(input(leadCount)).find((r) => r.key === "safeguarding_lead");

describe("go-live: the safeguarding lead item (ACA-2881)", () => {
  it("no lead (no offer, or an offer still open): to do, and it blocks going live", () => {
    expect(safeguardingLeadStatus({ leadCount: 0, coaches: [] })).toBe("todo");
    expect(safeguardingLeadStatus(null)).toBe("todo");
    const row = leadRow(0);
    expect(row).toMatchObject({ status: "todo", gates: true });
    expect(goLiveGate(requirementRowsOf(input(0))).blocked).toContain("safeguardingLead");
  });

  it("an accepted lead (one on the rota): done, and the safeguarding group no longer blocks", () => {
    expect(safeguardingLeadStatus({ leadCount: 1, coaches: [] })).toBe("done");
    expect(leadRow(1)).toMatchObject({ status: "done" });
    expect(goLiveGate(requirementRowsOf(input(1))).blocked).not.toContain("safeguardingLead");
  });

  it("safety unreachable reads as no lead (never cleared by a missing answer)", () => {
    expect(leadRow(null)).toMatchObject({ status: "todo" });
  });
});
