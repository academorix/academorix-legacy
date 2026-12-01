import { describe, expect, it } from "vitest";

import { paymentsSummary } from "../ops-metrics.function";
import type { OperatorPaymentsWire } from "../../../support/functions/wire.function";

const now = new Date("2026-10-21T00:00:00Z");

function row(over: Partial<OperatorPaymentsWire>): OperatorPaymentsWire {
  return {
    tenantId: "ten_1",
    name: "A",
    slug: "a",
    connectState: "active",
    accountRef: "acct_…1234",
    country: "AE",
    chargesEnabled: true,
    payoutsEnabled: true,
    currentlyDueCount: 0,
    currentlyDue: [],
    connectUpdatedAt: null,
    fees30d: [],
    openDisputes: 0,
    nextEvidenceDueBy: null,
    available: true,
    ...over,
  };
}

describe("paymentsSummary", () => {
  it("counts Connect states, skips unreadable academies and keeps currencies apart", () => {
    const s = paymentsSummary(
      [
        row({
          fees30d: [{ currency: "AED", charges: 2, chargedMinor: 20_000, feeMinor: 300 }],
        }),
        row({
          connectState: "restricted",
          fees30d: [
            { currency: "AED", charges: 1, chargedMinor: 5_000, feeMinor: 75 },
            { currency: "SAR", charges: 1, chargedMinor: 10_000, feeMinor: 150 },
          ],
        }),
        row({ connectState: "onboarding" }),
        row({ connectState: "not_started" }),
        row({ available: false, connectState: "not_started", openDisputes: 9 }),
      ],
      now,
    );
    expect(s).toMatchObject({
      academies: 5,
      active: 1,
      pending: 2,
      notStarted: 1,
      openDisputes: 0,
    });
    expect(s.fees30d).toEqual([
      { currency: "AED", charges: 3, chargedMinor: 25_000, feeMinor: 375 },
      { currency: "SAR", charges: 1, chargedMinor: 10_000, feeMinor: 150 },
    ]);
  });

  it("flags evidence due within 3 days (overdue included), not later ones", () => {
    const s = paymentsSummary(
      [
        row({ openDisputes: 2, nextEvidenceDueBy: "2026-10-23T00:00:00Z" }),
        row({ openDisputes: 1, nextEvidenceDueBy: "2026-10-20T00:00:00Z" }),
        row({ openDisputes: 1, nextEvidenceDueBy: "2026-10-30T00:00:00Z" }),
        row({ openDisputes: 0, nextEvidenceDueBy: null }),
      ],
      now,
    );
    expect(s.openDisputes).toBe(4);
    expect(s.evidenceDueSoon).toBe(2);
  });
});
