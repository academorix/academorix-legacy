import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { buildDeskReceipt, recordedAmount } from "../desk-receipt.function";

const typed = { invoiceNumber: "INV-1", method: "cash" as const, reference: "R-9" };
const read = (rel: string) => readFileSync(resolve(__dirname, "..", "..", "..", rel), "utf8");

describe("desk receipt (M8: the server's recorded amount, never a client figure)", () => {
  it("shows the till's recorded amount", () => {
    const r = buildDeskReceipt(
      {
        number: "ORD-7",
        deskTaken: { amountMinor: 12_500, currency: "AED" },
        paidOn: "2026-11-18",
      },
      typed,
    );
    expect(r.amount).toEqual({ amountMinor: 12_500, currency: "AED" });
    expect(r.orderNumber).toBe("ORD-7");
    expect(r.paidOn).toBe("2026-11-18");
  });

  it("cash rounding: the till took 10.05 for a 10.00 invoice, the receipt shows 10.05", () => {
    const r = buildDeskReceipt(
      {
        number: "ORD-8",
        deskTaken: { amountMinor: 1005, currency: "AED" },
        paidOn: "2026-11-18",
      },
      typed,
    );
    expect(r.amount).toEqual({ amountMinor: 1005, currency: "AED" });
  });

  it("the invoice's cumulative paidAtDesk (rounding left out) is never the receipt amount", () => {
    const r = buildDeskReceipt(
      {
        number: "ORD-8",
        paidAtDesk: { amountMinor: 1000, currency: "AED" },
        paidOn: null,
      } as never,
      typed,
    );
    expect(r.amount).toBeNull();
  });

  it("a missing server amount is null (confirming), never a client figure", () => {
    const r = buildDeskReceipt({ number: "ORD-7", paidOn: null }, typed);
    expect(r.amount).toBeNull();
    expect(Object.keys(typed)).not.toContain("amount");
  });

  it("refuses a fractional or non-positive server figure rather than showing it", () => {
    expect(recordedAmount({ deskTaken: { amountMinor: 10.5, currency: "AED" } })).toBeNull();
    expect(recordedAmount({ deskTaken: { amountMinor: 0, currency: "AED" } })).toBeNull();
  });

  it("the payment screen no longer falls back to the amount asked", () => {
    const src = read("src/app/staff/(desk)/payment.tsx");
    expect(src).toContain("buildDeskReceipt(recorded");
    expect(src).not.toMatch(/paidAtDesk/);
  });

  it("the receipt shows a confirming line, not an amount, when none is recorded", () => {
    const src = read("src/components/front-desk/desk-receipt.tsx");
    expect(src).toContain("desk.receipt.confirming");
    expect(src).toContain("data.amount ? formatMoney(data.amount) : null");
  });
});

describe("the contract carries the till's figure (MV6)", () => {
  const root = resolve(__dirname, "..", "..", "..", "..", "..", "..");
  const api = (p: string) =>
    readFileSync(resolve(root, "packages/academorix/api/src/core", p), "utf8");

  it("recordDeskPayment returns the till movement's amount as deskTaken, rounding included", () => {
    const routes = api("http/routes-money.ts");
    expect(routes).toContain("const movement = await c.enc.frontdesk.takeTillPayment");
    expect(routes).toContain("deskTaken: movement.amount");
  });

  it("OrderView has the optional deskTaken the receipt reads", () => {
    expect(api("money/commerce.ts")).toContain("deskTaken?: Money;");
  });
});
