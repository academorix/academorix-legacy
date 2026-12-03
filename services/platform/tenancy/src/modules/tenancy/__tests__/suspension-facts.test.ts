import { describe, expect, it } from "vitest";

import { suspensionFacts } from "../functions/suspension-facts.function";

const since = new Date("2026-11-01T09:00:00Z");

describe("suspensionFacts (ACA-3186)", () => {
  it("says nothing while the academy is not suspended", () => {
    for (const status of ["active", "setup", "closing"])
      expect(
        suspensionFacts({
          status,
          dunningStage: "read_only",
          unpaidSince: since,
          canManageBilling: true,
        }),
      ).toEqual({ suspended: false, cause: null, unpaidSince: null, canPay: false });
  });

  it("gives a billing manager the unpaid renewal and the way out", () => {
    expect(
      suspensionFacts({
        status: "active",
        dunningStage: "suspended",
        unpaidSince: since,
        canManageBilling: true,
      }),
    ).toEqual({
      suspended: true,
      cause: "renewal_unpaid",
      unpaidSince: "2026-11-01T09:00:00.000Z",
      canPay: true,
    });
  });

  it("keeps the billing state from every other member", () => {
    for (const [status, dunningStage] of [
      ["active", "suspended"],
      ["suspended", null],
      ["suspended", "suspended"],
    ] as const)
      expect(
        suspensionFacts({ status, dunningStage, unpaidSince: since, canManageBilling: false }),
      ).toEqual({ suspended: true, cause: null, unpaidSince: null, canPay: false });
  });

  it("lets the operator's decision win: paying alone would not restore the academy", () => {
    expect(
      suspensionFacts({
        status: "suspended",
        dunningStage: "suspended",
        unpaidSince: since,
        canManageBilling: true,
      }),
    ).toEqual({ suspended: true, cause: "operator", unpaidSince: null, canPay: false });
    expect(
      suspensionFacts({
        status: "suspended",
        dunningStage: null,
        unpaidSince: null,
        canManageBilling: true,
      }),
    ).toEqual({ suspended: true, cause: "operator", unpaidSince: null, canPay: false });
  });
});
