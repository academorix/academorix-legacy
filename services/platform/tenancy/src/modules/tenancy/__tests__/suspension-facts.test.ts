import { describe, expect, it } from "vitest";

import { dunningStage as stageAfter } from "../functions/dunning-rules.function";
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

describe("suspensionFacts fails closed (ACA-3186 review)", () => {
  it("answers nothing when the academy's row can't be read, never 'not suspended'", () => {
    for (const status of [null, ""])
      for (const dunningStage of [null, "read_only", "suspended"])
        for (const canManageBilling of [true, false])
          expect(
            suspensionFacts({ status, dunningStage, unpaidSince: since, canManageBilling }),
          ).toBeNull();
  });
});

describe("an unpaid suspension, end to end through the rules (ACA-3186 review)", () => {
  // The sweep turns 31 unpaid days into the `suspended` stage and writes it on the subscription
  // only; the academy's row stays `active` (planState still reads the academy as suspended).
  const now = new Date("2026-12-02T09:00:00Z");
  const unpaidSince = new Date(now.getTime() - 31 * 86_400_000);

  it("the billing manager can pay; the date is read from the raw SQL text", () => {
    const stage = stageAfter(unpaidSince, now);
    expect(stage).toBe("suspended");
    expect(
      suspensionFacts({
        status: "active",
        dunningStage: stage,
        // em.execute returns timestamptz as text ("2026-11-01 09:00:00+00"), not a Date.
        unpaidSince: "2026-11-01 09:00:00+00",
        canManageBilling: true,
      }),
    ).toEqual({
      suspended: true,
      cause: "renewal_unpaid",
      unpaidSince: "2026-11-01T09:00:00.000Z",
      canPay: true,
    });
  });

  it("an unreadable date leaves the way out open", () => {
    expect(
      suspensionFacts({
        status: "active",
        dunningStage: "suspended",
        unpaidSince: "not a date",
        canManageBilling: true,
      }),
    ).toEqual({ suspended: true, cause: "renewal_unpaid", unpaidSince: null, canPay: true });
  });

  it("a member without billing still learns only that the academy is suspended", () => {
    expect(
      suspensionFacts({
        status: "active",
        dunningStage: stageAfter(unpaidSince, now),
        unpaidSince: "2026-11-01 09:00:00+00",
        canManageBilling: false,
      }),
    ).toEqual({ suspended: true, cause: null, unpaidSince: null, canPay: false });
  });
});
