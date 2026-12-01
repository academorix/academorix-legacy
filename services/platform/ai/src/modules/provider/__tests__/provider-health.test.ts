import { describe, expect, it } from "vitest";

import { providerHealth, STALE_AFTER_MS } from "../functions/provider-health.function";

const now = new Date("2026-11-26T12:00:00.000Z");
const base = {
  engineOn: true,
  allowed: true,
  configured: true,
  status: "callable" as const,
  checkedAt: "2026-11-26T11:00:00.000Z",
  now,
};

describe("providerHealth (ACA-1389)", () => {
  it("reads the kill switch, the flag and the secret before any recorded outcome", () => {
    expect(providerHealth({ ...base, engineOn: false })).toBe("engine_off");
    expect(providerHealth({ ...base, allowed: false })).toBe("not_allowed");
    expect(providerHealth({ ...base, configured: false })).toBe("not_configured");
  });

  it("is unchecked with nothing recorded", () => {
    expect(providerHealth({ ...base, status: "unknown", checkedAt: null })).toBe("unchecked");
    expect(providerHealth({ ...base, checkedAt: "not a date" })).toBe("unchecked");
  });

  it("is failing for every lasting refusal", () => {
    for (const status of ["key_rejected", "no_credit", "not_callable"] as const)
      expect(providerHealth({ ...base, status })).toBe("failing");
  });

  it("is healthy while recent and stale after a day", () => {
    expect(providerHealth(base)).toBe("healthy");
    const old = new Date(now.getTime() - STALE_AFTER_MS - 1).toISOString();
    expect(providerHealth({ ...base, checkedAt: old })).toBe("stale");
  });
});
