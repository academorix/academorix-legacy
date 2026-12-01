import { describe, expect, it } from "vitest";

import { formatDate, formatMoney } from "../index";

describe("formatMoney", () => {
  it("uses the ISO code, Latin digits and the currency's own minor digits", () => {
    expect(formatMoney(115000, "SAR")).toBe("SAR 1,150.00");
    expect(formatMoney(1500, "BHD")).toBe("BHD 1.500");
    expect(formatMoney(-2500, "AED")).toBe("-AED 25.00");
  });
});

describe("formatDate", () => {
  it("keeps Latin digits in Arabic", () => {
    expect(formatDate("2026-10-15", "en")).toBe("15 Oct 2026");
    expect(formatDate("2026-10-15", "ar")).toMatch(/^15 .+ 2026$/);
  });
});
