import { ADD_ONS } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import {
  END_REFUSAL_MESSAGE,
  GRANT_REFUSAL_MESSAGE,
  MAX_END_AHEAD_DAYS,
  OPS_GRANTABLE_ADD_ONS,
  endAtOf,
  endRefusal,
  grantRefusal,
  isAddOnId,
  isOpsGrantSource,
  onPlanOf,
} from "../modules/support/actions/ops-add-ons-rule";

/*
 * What Ops may grant or end (ACA-2501). Pure: no Encore runtime needed.
 */

const off = { active: false, source: null, endsAt: null };
const running = (source: string, endsAt: string | null = null) => ({
  active: true,
  source,
  endsAt,
});
const NOW = new Date("2026-11-29T10:00:00.000Z");
const DAY = 86_400_000;

describe("what Ops may grant", () => {
  it("only the own domain today, and every listed one is a catalogue add-on", () => {
    expect(OPS_GRANTABLE_ADD_ONS).toEqual(["own_domain"]);
    for (const id of OPS_GRANTABLE_ADD_ONS) expect(ADD_ONS[id]).toBeDefined();
  });

  it("the own domain on Starter and Pro, where it is sold, while it does not run", () => {
    expect(grantRefusal("own_domain", "starter", off)).toBeNull();
    expect(grantRefusal("own_domain", "pro", null)).toBeNull();
    // An academy with no plan on record has nothing that includes it.
    expect(grantRefusal("own_domain", null, off)).toBeNull();
  });

  it("never where the plan includes it (Business, Enterprise)", () => {
    expect(grantRefusal("own_domain", "business", off)).toBe("included");
    expect(grantRefusal("own_domain", "enterprise", off)).toBe("included");
  });

  it("never while it runs: a purchase, a trial, another grant or a contract keeps its stretch", () => {
    for (const source of ["purchase", "trial", "operator", "contract"])
      expect(grantRefusal("own_domain", "starter", running(source))).toBe("running");
    // An end set for later still runs.
    expect(grantRefusal("own_domain", "pro", running("purchase", "2026-12-31T00:00:00.000Z"))).toBe(
      "running",
    );
  });

  it("an add-on Ops does not grant is refused first, whatever the plan", () => {
    expect(grantRefusal("white_label", "pro", off)).toBe("not_offered");
    expect(grantRefusal("payroll", "starter", off)).toBe("not_offered");
  });

  it("each refusal has words for the operator", () => {
    for (const k of ["not_offered", "included", "running"] as const)
      expect(GRANT_REFUSAL_MESSAGE[k].length).toBeGreaterThan(10);
  });
});

describe("what Ops may end", () => {
  it("only a running Ops grant or contract", () => {
    expect(endRefusal(running("operator"))).toBeNull();
    expect(endRefusal(running("contract", "2026-12-31T00:00:00.000Z"))).toBeNull();
  });

  it("never a purchase (the academy cancels it, Stripe stops the charge) or a trial", () => {
    expect(endRefusal(running("purchase"))).toBe("not_ops_grant");
    expect(endRefusal(running("trial"))).toBe("not_ops_grant");
    expect(END_REFUSAL_MESSAGE.not_ops_grant).toContain("purchase");
  });

  it("nothing to end when it does not run", () => {
    expect(endRefusal(off)).toBe("not_running");
    expect(endRefusal(null)).toBe("not_running");
  });
});

describe("the end an operator asks for", () => {
  it("null or omitted is now", () => {
    expect(endAtOf(null, NOW)).toBeNull();
    expect(endAtOf(undefined, NOW)).toBeNull();
  });

  it("a time from now to a year ahead, sent as ISO", () => {
    expect(endAtOf("2026-12-31T00:00:00.000Z", NOW)).toBe("2026-12-31T00:00:00.000Z");
    const edge = new Date(NOW.getTime() + MAX_END_AHEAD_DAYS * DAY).toISOString();
    expect(endAtOf(edge, NOW)).toBe(edge);
  });

  it("a past time, more than a year ahead, or not a date is invalid", () => {
    expect(endAtOf("2026-11-28T00:00:00.000Z", NOW)).toBe("invalid");
    expect(
      endAtOf(new Date(NOW.getTime() + (MAX_END_AHEAD_DAYS + 1) * DAY).toISOString(), NOW),
    ).toBe("invalid");
    expect(endAtOf("soon", NOW)).toBe("invalid");
  });
});

describe("plan and inputs", () => {
  it("how the plan has the own domain", () => {
    expect(onPlanOf("own_domain", "starter")).toBe("price");
    expect(onPlanOf("own_domain", "pro")).toBe("price");
    expect(onPlanOf("own_domain", "business")).toBe("included");
    expect(onPlanOf("own_domain", null)).toBeNull();
    expect(onPlanOf("own_domain", "gold")).toBeNull();
  });

  it("only catalogue ids and the two grant sources pass", () => {
    expect(isAddOnId("own_domain")).toBe(true);
    expect(isAddOnId("own-domain")).toBe(false);
    expect(isAddOnId(7)).toBe(false);
    expect(isOpsGrantSource("operator")).toBe(true);
    expect(isOpsGrantSource("contract")).toBe(true);
    expect(isOpsGrantSource("purchase")).toBe(false);
    expect(isOpsGrantSource("trial")).toBe(false);
  });
});
