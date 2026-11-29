import { describe, expect, it } from "vitest";

import {
  addOnQuote,
  addOnSeats,
  creditRoom,
  organizationCreditPool,
  organizationInvoices,
  organizationLimits,
  organizationUsage,
  type OrganizationAcademy,
} from "../organization-billing";

const academy = (
  id: string,
  branches: number,
  extra: Partial<OrganizationAcademy> = {},
): OrganizationAcademy => ({
  tenantId: id,
  name: `Academy ${id}`,
  billingEntityId: null,
  branches: Array.from({ length: branches }, (_, i) => ({
    scopeId: `${id}-b${i}`,
    name: `Branch ${i}`,
  })),
  activeAthletes: 10,
  staffSeats: 2,
  ...extra,
});

describe("organization billing (row 2.72)", () => {
  it("sums usage across academies and flags a missing count", () => {
    const u = organizationUsage([academy("a", 2), academy("b", 1, { activeAthletes: null })]);
    expect(u).toEqual({
      academies: 2,
      branches: 3,
      activeAthletes: 10,
      staffSeats: 4,
      partial: true,
    });
  });

  it("takes the organization limits from the single plan catalogue", () => {
    expect(organizationLimits("business")).toEqual({
      academies: 3,
      branches: 5,
      activeAthletes: 750,
      staffSeats: null,
    });
    // D2: Enterprise includes 5 academies (more by contract) and 2,000 athletes.
    expect(organizationLimits("enterprise")).toEqual({
      academies: 5,
      branches: null,
      activeAthletes: 2_000,
      staffSeats: null,
    });
  });

  it("counts academies and branches past the allowance as add-on seats", () => {
    expect(addOnSeats("pro", { academies: 2, branches: 5 })).toEqual({ academy: 1, branch: 3 });
    expect(addOnSeats("pro", { academies: 1, branches: 1 })).toEqual({ academy: 0, branch: 0 });
    expect(addOnSeats("enterprise", { academies: 9, branches: 90 })).toEqual({
      academy: 4,
      branch: 0,
    });
  });

  it("quotes the add-on before checkout: free inside the allowance, priced past it", () => {
    expect(addOnQuote("pro", { academies: 1, branches: 1 }, "branch")).toEqual({
      seats: 0,
      periodMinor: 0,
      allowed: true,
    });
    expect(addOnQuote("pro", { academies: 1, branches: 2 }, "branch")).toEqual({
      seats: 1,
      periodMinor: 9_900,
      allowed: true,
    });
    // Already past the allowance: every new one is a seat; adding two straddling the line bills one.
    expect(addOnQuote("pro", { academies: 3, branches: 2 }, "academy").seats).toBe(1);
    expect(addOnQuote("pro", { academies: 0, branches: 1 }, "branch", 2).seats).toBe(1);
    // An extra academy: AED 349 on Pro, 329 on Business; never on Starter, by contract on Enterprise.
    expect(addOnQuote("pro", { academies: 1, branches: 1 }, "academy").periodMinor).toBe(34_900);
    expect(addOnQuote("business", { academies: 3, branches: 1 }, "academy").periodMinor).toBe(
      32_900,
    );
    expect(addOnQuote("business", { academies: 1, branches: 5 }, "branch").periodMinor).toBe(7_900);
    expect(addOnQuote("starter", { academies: 1, branches: 1 }, "academy")).toEqual({
      seats: 1,
      periodMinor: 0,
      allowed: false,
    });
    expect(addOnQuote("enterprise", { academies: 5, branches: 1 }, "academy").allowed).toBe(false);
    // L4: priced in the academy's price-book currency, not AED digits.
    expect(addOnQuote("pro", { academies: 1, branches: 2 }, "branch", 1, "month", "USD")).toEqual({
      seats: 1,
      periodMinor: 2_800,
      allowed: true,
    });
    expect(
      addOnQuote("pro", { academies: 1, branches: 1 }, "academy", 1, "month", "SAR").periodMinor,
    ).toBe(34_900);
    // A currency without an authored seat price is quoted by sales, never AED digits.
    expect(addOnQuote("pro", { academies: 1, branches: 2 }, "branch", 1, "month", "KWD")).toEqual({
      seats: 1,
      periodMinor: 0,
      allowed: false,
    });
    // Yearly charges ten months for twelve.
    expect(addOnQuote("pro", { academies: 1, branches: 2 }, "branch", 1, "year").periodMinor).toBe(
      99_000,
    );
  });

  it("puts a line per academy and branch on one organization invoice", () => {
    const [inv, ...rest] = organizationInvoices("pro", "month", 44_900, [
      academy("a", 1),
      academy("b", 1),
    ]);
    expect(rest).toHaveLength(0);
    expect(inv!.billingEntityId).toBeNull();
    expect(inv!.lines.map((l) => [l.kind, l.addOn, l.amountMinor])).toEqual([
      ["plan", false, 44_900],
      ["academy", false, 0],
      ["branch", false, 0],
      ["academy", true, 34_900],
      ["branch", false, 0],
    ]);
    expect(inv!.totalMinor).toBe(44_900 + 34_900);
  });

  it("gives an academy with its own billing entity its own invoice", () => {
    const invoices = organizationInvoices("business", "month", 109_900, [
      academy("a", 1),
      academy("b", 2, { billingEntityId: "ent_b" }),
    ]);
    expect(invoices.map((i) => i.billingEntityId)).toEqual([null, "ent_b"]);
    expect(invoices[1]!.lines.every((l) => l.tenantId === "b")).toBe(true);
    expect(invoices[1]!.lines).toHaveLength(3);
    expect(invoices[0]!.lines.filter((l) => l.kind === "plan")).toHaveLength(1);
  });

  it("pools credits per organization and honours the academy cap", () => {
    expect(organizationCreditPool("pro", "ai")).toBe(500);
    expect(organizationCreditPool("pro", "sms")).toBe(1_000);
    expect(organizationCreditPool(null, "ai")).toBeNull();
    expect(creditRoom({ pool: 500, poolUsed: 450, academyCap: 0, academyUsed: 0 })).toBe(50);
    expect(creditRoom({ pool: 500, poolUsed: 100, academyCap: 120, academyUsed: 100 })).toBe(20);
    expect(creditRoom({ pool: 500, poolUsed: 500, academyCap: 120, academyUsed: 0 })).toBe(0);
    expect(creditRoom({ pool: null, poolUsed: 9, academyCap: null, academyUsed: 9 })).toBeNull();
    expect(creditRoom({ pool: null, poolUsed: 9, academyCap: 10, academyUsed: 9 })).toBe(1);
  });
});
