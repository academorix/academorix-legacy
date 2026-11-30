import { describe, expect, it } from "vitest";

import { payoutsCsv } from "../functions/payouts-csv.function";

/* Spec 058 E.41: the payouts as CSV (pure). */

describe("payoutsCsv", () => {
  it("one row per payout, money in minor units beside its currency, CRLF", () => {
    const out = payoutsCsv(
      [
        {
          id: "po_1",
          amount: { amountMinor: 125_050, currency: "AED" },
          status: "paid",
          arrivalDate: "2026-11-03",
          createdAt: "2026-11-01T08:00:00Z",
          failureCode: null,
          bank: { last4: "3456", bankName: "Test Bank" },
          bankReference: "TRACE-1",
        },
        {
          id: "po_2",
          amount: { amountMinor: 900, currency: "USD" },
          status: "failed",
          arrivalDate: "2026-11-05",
          createdAt: "2026-11-02T08:00:00Z",
          failureCode: "account_closed",
          bank: null,
          bankReference: null,
        },
      ],
      "2026-11-19",
    );
    expect(out.filename).toBe("payouts-2026-11-19.csv");
    expect(out.rows).toBe(2);
    const lines = out.csv.split("\r\n").filter(Boolean);
    expect(lines[0]).toBe(
      "Payout,Status,Arrival date,Created at,Currency,Amount (minor units),Failure code,Bank reference",
    );
    expect(lines[1]).toBe("po_1,paid,2026-11-03,2026-11-01T08:00:00Z,AED,125050,,TRACE-1");
    expect(lines[2]).toBe("po_2,failed,2026-11-05,2026-11-02T08:00:00Z,USD,900,account_closed,");
    // the bank's last 4 and name never reach the file
    expect(out.csv).not.toMatch(/3456|Test Bank/);
  });

  it("neutralises a status that looks like a formula; no payouts is a header only", () => {
    const evil = payoutsCsv(
      [
        {
          id: "po_3",
          amount: { amountMinor: 1, currency: "AED" },
          status: "=cmd|' /C calc'!A0",
          arrivalDate: "2026-11-03",
          createdAt: "2026-11-01T08:00:00Z",
          failureCode: null,
          bank: null,
          bankReference: null,
        },
      ],
      "2026-11-19",
    );
    expect(evil.csv.split("\r\n")[1]).not.toMatch(/^po_3,=/);
    const none = payoutsCsv([], "2026-11-19");
    expect(none.rows).toBe(0);
    expect(none.csv.split("\r\n").filter(Boolean)).toHaveLength(1);
  });
});
