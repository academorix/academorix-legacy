import { describe, expect, it } from "vitest";

import { localDateIn, timezoneForCountry } from "../index";

describe("the academy's calendar day (money audit D-L6)", () => {
  it("02:00 on 1 January in Dubai is 1 January, not the UTC 31 December", () => {
    const now = new Date("2026-12-31T22:00:00Z"); // 02:00 on 1 Jan, UTC+4
    expect(now.toISOString().slice(0, 10)).toBe("2026-12-31");
    expect(localDateIn(now, timezoneForCountry("AE"))).toBe("2027-01-01");
    expect(localDateIn(now, "UTC")).toBe("2026-12-31");
  });

  it("each launch country has its zone; unknown falls back to Dubai", () => {
    expect(timezoneForCountry("SA")).toBe("Asia/Riyadh");
    expect(timezoneForCountry("EG")).toBe("Africa/Cairo");
    expect(timezoneForCountry(undefined)).toBe("Asia/Dubai");
  });
});
