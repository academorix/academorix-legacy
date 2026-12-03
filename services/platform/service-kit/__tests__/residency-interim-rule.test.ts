import { interimRegion } from "@academorix/domain";
import { describe, expect, it, vi } from "vitest";

import {
  logInterimOnce,
  realDataImportRefusal,
  RESIDENCY_INTERIM_EU_FLAG,
  residencyRuleOn,
} from "../residency-interim-rule";

/*
 * Interim EU hosting (ACA-3137, owner via the CTO, FIG-88, 3 Dec 2026), the pure rule: the Oryx /
 * real-data importers refuse while the cell runs in eu-west-3 or `residency.interimEu` is on, and FAIL
 * CLOSED when the flag can't be read; config holds the flag on where the host rule holds; one startup
 * line per process, no personal data. Free of Encore: plain Vitest.
 */
const paris = interimRegion("eu-interim")!;
const store = (on: boolean) => ({ on, source: "store" as const });

describe("realDataImportRefusal", () => {
  it("refuses on the host rule before anything else", () => {
    expect(
      realDataImportRefusal({ interimHost: true, flag: { ok: true, answer: store(false) } }),
    ).toBe("interim_host");
    expect(realDataImportRefusal({ interimHost: true, flag: { ok: false } })).toBe("interim_host");
  });

  it("fails closed when the flag can't be read: a throw, or catalogue defaults only", () => {
    expect(realDataImportRefusal({ interimHost: false, flag: { ok: false } })).toBe(
      "interim_flag_unreadable",
    );
    expect(
      realDataImportRefusal({
        interimHost: false,
        flag: { ok: true, answer: { on: false, source: "defaults" } },
      }),
    ).toBe("interim_flag_unreadable");
    expect(
      realDataImportRefusal({
        interimHost: false,
        flag: { ok: true, answer: { on: true, source: "defaults" } },
      }),
    ).toBe("interim_flag_unreadable");
  });

  it("refuses with the flag on, allows only a store answer of off", () => {
    expect(
      realDataImportRefusal({ interimHost: false, flag: { ok: true, answer: store(true) } }),
    ).toBe("interim_flag");
    expect(
      realDataImportRefusal({ interimHost: false, flag: { ok: true, answer: store(false) } }),
    ).toBeNull();
  });
});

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

  it("names the registry's flag", () => {
    expect(RESIDENCY_INTERIM_EU_FLAG).toBe(paris.flag);
  });
});

describe("the startup line", () => {
  it("logs nothing outside interim hosting", () => {
    const sink = vi.fn();
    expect(logInterimOnce(null, sink)).toBeNull();
    expect(sink).not.toHaveBeenCalled();
  });

  it("logs the notice once per process, with value-free fields only", () => {
    const sink = vi.fn();
    expect(logInterimOnce(paris, sink)).toBe(paris.notice);
    expect(logInterimOnce(paris, sink)).toBeNull();
    expect(sink).toHaveBeenCalledTimes(1);
    expect(sink).toHaveBeenCalledWith(
      "INTERIM EU HOSTING (eu-west-3): no real academy or child data until the owner signs the interim wording (FIG-88)",
      { code: "residency_interim_eu", region: "eu-west-3", flag: "residency.interimEu" },
    );
  });
});
