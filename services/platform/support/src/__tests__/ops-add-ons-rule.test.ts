import { ADD_ONS, addOnEnvConfig } from "@academorix/domain";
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

/** The configuration each environment's server passes (`envConfig()` selects the same values). */
const PROD = addOnEnvConfig("production");
const STAGING = addOnEnvConfig("staging");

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
    expect(grantRefusal("own_domain", "starter", off, PROD)).toBeNull();
    expect(grantRefusal("own_domain", "pro", null, PROD)).toBeNull();
    // An academy with no plan on record has nothing that includes it.
    expect(grantRefusal("own_domain", null, off, PROD)).toBeNull();
  });

  it("never where the plan includes it (Business, Enterprise)", () => {
    expect(grantRefusal("own_domain", "business", off, PROD)).toBe("included");
    expect(grantRefusal("own_domain", "enterprise", off, PROD)).toBe("included");
  });

  it("never while it runs: a purchase, a trial, another grant or a contract keeps its stretch", () => {
    for (const source of ["purchase", "trial", "operator", "contract"])
      expect(grantRefusal("own_domain", "starter", running(source), PROD)).toBe("running");
    // An end set for later still runs.
    expect(
      grantRefusal("own_domain", "pro", running("purchase", "2026-12-31T00:00:00.000Z"), PROD),
    ).toBe("running");
  });

  it("an add-on this environment can't run, or one that is Coming, is refused first (ACA-2971)", () => {
    // Production: Own WhatsApp number is not configured; staging (Meta's test number) is, so
    // there it falls through to Ops's own list. The Ads connector is Coming everywhere.
    expect(grantRefusal("whatsapp_number", "starter", off, PROD)).toBe("not_available");
    expect(grantRefusal("whatsapp_number", "starter", off, STAGING)).toBe("not_offered");
    for (const config of [PROD, STAGING])
      expect(grantRefusal("ads_connector", "pro", off, config)).toBe("not_available");
    // A Live add-on Ops grants is granted in every environment.
    for (const config of [PROD, STAGING])
      expect(grantRefusal("own_domain", "starter", off, config)).toBeNull();
    expect(GRANT_REFUSAL_MESSAGE.not_available).toBe("This add-on isn't available yet.");
  });

  it("of the add-ons on sale here, one Ops does not grant is refused, whatever the plan", () => {
    expect(grantRefusal("white_label", "pro", off, PROD)).toBe("not_offered");
    expect(grantRefusal("payroll", "starter", off, PROD)).toBe("not_offered");
  });

  it("each refusal has words for the operator", () => {
    for (const k of ["not_available", "not_offered", "included", "running"] as const)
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
