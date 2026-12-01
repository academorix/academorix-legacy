import { ADD_ONS, ADD_ON_IDS, type AcademyPlanId, type AddOnId } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import {
  addOnEndsOnPlanChange,
  termEnd,
  type HeldAddOn,
} from "../functions/add-on-downgrade-rule.function";

/*
 * The downgrade rule (P21, ACA-764): a plan change keeps what the new plan includes or sells and the
 * operator's or contract's grants, and ends the rest with the paid period or the add-on's own year,
 * never at once and never later than a year ahead.
 */

const NOW = new Date("2026-11-26T12:00:00Z");
const PERIOD_END = new Date("2026-12-01T00:00:00Z");
const DAY = 86_400_000;

/** A catalogue add-on whose kind on `plan` is `kind` (and, optionally, with that downgrade rule). */
function addOnWith(
  plan: AcademyPlanId,
  kind: string,
  onDowngrade?: (typeof ADD_ONS)[AddOnId]["onDowngrade"],
): AddOnId {
  const id = ADD_ON_IDS.find(
    (x) =>
      ADD_ONS[x].perPlan[plan].kind === kind &&
      (onDowngrade === undefined || ADD_ONS[x].onDowngrade === onDowngrade),
  );
  if (!id) throw new Error(`no add-on ${kind} on ${plan} (${onDowngrade ?? "any"})`);
  return id;
}

const held = (id: AddOnId, more: Partial<HeldAddOn> = {}): HeldAddOn => ({
  id,
  source: "purchase",
  since: new Date(NOW.getTime() - 40 * DAY),
  endsAt: null,
  ...more,
});

describe("addOnEndsOnPlanChange", () => {
  it("keeps what the new plan includes or sells", () => {
    const included = addOnWith("starter", "included");
    const sold = ADD_ON_IDS.find((x) => ADD_ONS[x].perPlan.business.kind === "price")!;
    expect(
      addOnEndsOnPlanChange({
        plan: "starter",
        held: [held(included)],
        now: NOW,
        periodEnd: PERIOD_END,
      }),
    ).toEqual([]);
    expect(
      addOnEndsOnPlanChange({
        plan: "business",
        held: [held(sold)],
        now: NOW,
        periodEnd: PERIOD_END,
      }),
    ).toEqual([]);
  });

  it("ends a purchase the new plan does not sell at the end of the paid period", () => {
    const id = addOnWith("starter", "not_sold", "end_at_period_end");
    expect(
      addOnEndsOnPlanChange({ plan: "starter", held: [held(id)], now: NOW, periodEnd: PERIOD_END }),
    ).toEqual([{ id, at: PERIOD_END, why: "not_on_plan_period_end" }]);
  });

  it("runs a yearly add-on to the end of its own year", () => {
    const id = addOnWith("starter", "not_sold", "run_to_term_end");
    const since = new Date("2026-03-10T09:00:00Z");
    const out = addOnEndsOnPlanChange({
      plan: "starter",
      held: [held(id, { since })],
      now: NOW,
      periodEnd: PERIOD_END,
    });
    expect(out).toEqual([
      { id, at: new Date("2027-03-10T09:00:00Z"), why: "not_on_plan_term_end" },
    ]);
  });

  it("leaves an operator's grant and a contract alone", () => {
    const id = addOnWith("starter", "not_sold");
    expect(
      addOnEndsOnPlanChange({
        plan: "starter",
        held: [held(id, { source: "operator" }), held(id, { source: "contract" })],
        now: NOW,
        periodEnd: PERIOD_END,
      }),
    ).toEqual([]);
  });

  it("ends a trial with the period, and keeps an end already set sooner", () => {
    const id = addOnWith("starter", "not_sold");
    expect(
      addOnEndsOnPlanChange({
        plan: "starter",
        held: [held(id, { source: "trial" })],
        now: NOW,
        periodEnd: PERIOD_END,
      }),
    ).toEqual([{ id, at: PERIOD_END, why: "not_on_plan_period_end" }]);
    expect(
      addOnEndsOnPlanChange({
        plan: "starter",
        held: [held(id, { source: "trial", endsAt: new Date(NOW.getTime() + DAY) })],
        now: NOW,
        periodEnd: PERIOD_END,
      }),
    ).toEqual([]);
  });

  it("ends now when no paid period is known, and never more than a year ahead", () => {
    const id = addOnWith("starter", "not_sold", "end_at_period_end");
    expect(
      addOnEndsOnPlanChange({ plan: "starter", held: [held(id)], now: NOW, periodEnd: null }),
    ).toEqual([{ id, at: NOW, why: "not_on_plan_period_end" }]);
    const [far] = addOnEndsOnPlanChange({
      plan: "starter",
      held: [held(id)],
      now: NOW,
      periodEnd: new Date(NOW.getTime() + 800 * DAY),
    });
    expect(far!.at.getTime()).toBe(NOW.getTime() + 365 * DAY);
  });
});

describe("termEnd", () => {
  it("is the first anniversary after now", () => {
    expect(termEnd(new Date("2024-12-01T00:00:00Z"), NOW)).toEqual(
      new Date("2026-12-01T00:00:00Z"),
    );
    expect(termEnd(new Date("2026-11-26T12:00:00Z"), NOW)).toEqual(
      new Date("2027-11-26T12:00:00Z"),
    );
  });
});
