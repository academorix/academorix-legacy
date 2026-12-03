import { INTERIM_REGION_REGISTRY, interimRegion } from "@academorix/domain";
import { describe, expect, it, vi } from "vitest";

import {
  logInterimOnce,
  RESIDENCY_INTERIM_EU_FLAG,
  residencyRuleOn,
} from "../residency-interim-rule";

/*
 * Interim EU hosting (ACA-3137, owner via the CTO, FIG-88, 3 Dec 2026), the pure rule: config holds
 * `residency.interimEu` on where the host rule holds (Milan eu-south-1, Paris eu-west-3) and touches no
 * other flag (medical stays on in the EU); one neutral startup line per process naming the running
 * region, no personal data. Free of Encore: plain Vitest.
 */
const milan = interimRegion("eu-milan")!;
const paris = interimRegion("eu-paris")!;
const LOGGED = Symbol.for("academorix.residencyInterim.startupLogged");
const resetLogged = () => {
  delete (globalThis as Record<symbol, unknown>)[LOGGED];
};

describe("residencyRuleOn (config's effective flags)", () => {
  it("holds residency.interimEu on while the host rule applies, and changes nothing otherwise", () => {
    const values = { [RESIDENCY_INTERIM_EU_FLAG]: false, other: true } as const;
    expect(residencyRuleOn(values, false)).toBe(values);
    expect(residencyRuleOn(values, true)).toEqual({
      [RESIDENCY_INTERIM_EU_FLAG]: true,
      other: true,
    });
    const on = { [RESIDENCY_INTERIM_EU_FLAG]: true };
    expect(residencyRuleOn(on, true)).toBe(on);
    expect(residencyRuleOn(on, false)).toBe(on);
  });

  it("never switches another flag off: medical and every module keep their own value", () => {
    const values = {
      [RESIDENCY_INTERIM_EU_FLAG]: false,
      "medical.profile": true,
      "care.medical": true,
    } as const;
    const ruled = residencyRuleOn(values, true);
    expect(ruled["medical.profile"]).toBe(true);
    expect(ruled["care.medical"]).toBe(true);
    expect(Object.keys(ruled).sort()).toEqual(Object.keys(values).sort());
  });

  it("names the registry's flag, the same for both EU regions", () => {
    for (const e of INTERIM_REGION_REGISTRY) expect(e.flag).toBe(RESIDENCY_INTERIM_EU_FLAG);
  });
});

describe("the startup line", () => {
  it("logs nothing outside interim hosting", () => {
    resetLogged();
    const sink = vi.fn();
    expect(logInterimOnce(null, sink)).toBeNull();
    expect(sink).not.toHaveBeenCalled();
  });

  it("logs Milan's neutral notice once per process, with value-free fields only", () => {
    resetLogged();
    const sink = vi.fn();
    expect(logInterimOnce(milan, sink)).toBe("Interim EU hosting (Milan, eu-south-1)");
    expect(logInterimOnce(milan, sink)).toBeNull();
    expect(sink).toHaveBeenCalledTimes(1);
    expect(sink).toHaveBeenCalledWith("Interim EU hosting (Milan, eu-south-1)", {
      code: "residency_interim_eu",
      region: "eu-south-1",
      flag: "residency.interimEu",
    });
  });

  it("names Paris when the cell runs there", () => {
    resetLogged();
    const sink = vi.fn();
    expect(logInterimOnce(paris, sink)).toBe("Interim EU hosting (Paris, eu-west-3)");
    expect(sink).toHaveBeenCalledWith("Interim EU hosting (Paris, eu-west-3)", {
      code: "residency_interim_eu",
      region: "eu-west-3",
      flag: "residency.interimEu",
    });
  });

  it("says nothing about real data or imports (the owner signed the interim package)", () => {
    for (const e of INTERIM_REGION_REGISTRY)
      expect(e.notice).not.toMatch(/real|child|import|until|sign/i);
  });
});
