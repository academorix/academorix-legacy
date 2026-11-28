import { METERS, PLAN_CATALOGUE } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import { RATED_AT, ledgerMonth, usageLedger } from "./usage-ledger";

const NOV = new Date("2026-11-20T10:00:00Z");
const none = { sms: { used: 0, notCounted: 0 }, whatsapp: { used: 0, notCounted: 0 } };

describe("usageLedger (R1-73, ACA-840)", () => {
  it("shows nothing without an active self-serve plan or a catalogue currency", () => {
    expect(usageLedger(null, "active", none, "AED", NOV)).toBeNull();
    expect(usageLedger("starter", "trialing", none, "AED", NOV)).toBeNull();
    expect(usageLedger("starter", "read_only", none, "AED", NOV)).toBeNull();
    expect(usageLedger("enterprise", "active", none, "AED", NOV)).toBeNull();
    expect(usageLedger("starter", "active", none, "EGP", NOV)).toBeNull();
    expect(usageLedger("mystery", "active", none, "AED", NOV)).toBeNull();
  });

  it("bills nothing inside the allowance and says the allowance and the unit price", () => {
    const sms = PLAN_CATALOGUE.starter.allowances.sms;
    const v = usageLedger(
      "starter",
      "active",
      { sms: { used: sms, notCounted: 4 }, whatsapp: { used: 10, notCounted: 0 } },
      "AED",
      NOV,
    );
    expect(v?.month).toBe("2026-11");
    expect(v?.totalMinor).toBe(0);
    expect(v?.lines).toEqual([
      {
        key: "sms",
        used: sms,
        notCounted: 4,
        included: sms,
        over: 0,
        perUnitMinor: METERS[RATED_AT.sms].overage?.AED,
        amountMinor: 0,
      },
      {
        key: "whatsapp",
        used: 10,
        notCounted: 0,
        included: PLAN_CATALOGUE.starter.allowances.whatsapp,
        over: 0,
        perUnitMinor: METERS[RATED_AT.whatsapp].overage?.AED,
        amountMinor: 0,
      },
    ]);
  });

  it("rates use past the allowance at the catalogue's usage price, never the safety sends", () => {
    const included = PLAN_CATALOGUE.pro.allowances.sms;
    const v = usageLedger(
      "pro",
      "active",
      { sms: { used: included + 10, notCounted: 500 }, whatsapp: null },
      "SAR",
      NOV,
    );
    const sms = v?.lines.find((l) => l.key === "sms");
    const price = METERS[RATED_AT.sms].overage?.SAR ?? 0;
    expect(sms).toMatchObject({ over: 10, amountMinor: 10 * price });
    expect(v?.currency).toBe("SAR");
    expect(v?.totalMinor).toBe(10 * price);
    // A meter the server could not read says so and rates nothing.
    expect(v?.lines.find((l) => l.key === "whatsapp")).toMatchObject({
      used: null,
      notCounted: null,
      over: 0,
      amountMinor: 0,
    });
  });

  it("names the month in UTC", () => {
    expect(ledgerMonth(new Date("2026-12-31T23:30:00Z"))).toBe("2026-12");
    expect(ledgerMonth(new Date("2027-01-01T00:00:00Z"))).toBe("2027-01");
  });
});
