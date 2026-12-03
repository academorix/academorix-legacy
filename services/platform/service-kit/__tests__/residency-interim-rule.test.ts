import {
  INTERIM_REGION_REGISTRY,
  interimRegion,
  interimRegionForEncoreEnv,
} from "@academorix/domain";
import { describe, expect, it, vi } from "vitest";

import {
  logInterimOnce,
  RESIDENCY_INTERIM_EU_FLAG,
  residencyRuleOn,
} from "../residency-interim-rule";

/*
 * Interim EU hosting (ACA-3137, owner via the CTO, FIG-88, 3 Dec 2026), the pure rule: config holds
 * `residency.interimEu` on where the host rule holds (Milan eu-south-1; ACA-3982 wave r6: never in the
 * unsigned eu-west-3) and touches no
 * other flag (medical stays on in the EU); one neutral startup line per process naming the running
 * region, no personal data. Free of Encore: plain Vitest.
 */
const milan = interimRegion("eu-milan")!;
// ACA-3982 wave r6: the unsigned entry, from the registry (interimRegion never answers it)
const paris = INTERIM_REGION_REGISTRY.find((e) => e.key === "eu-paris")!;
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

  it("never logs the unsigned entry (ACA-3982 wave r6)", () => {
    resetLogged();
    const sink = vi.fn();
    expect(paris.signed).toBe(false);
    expect(logInterimOnce(paris, sink)).toBeNull();
    expect(sink).not.toHaveBeenCalled();
  });

  it("says nothing about real data or imports (the owner signed the interim package)", () => {
    for (const e of INTERIM_REGION_REGISTRY)
      expect(e.notice).not.toMatch(/real|child|import|until|sign/i);
  });
});

/*
 * Wave h3 (CTO, 3 Dec; RUNBOOK-PROD section 12 pins env_name=production-selfhost): the forced-on rule
 * needs BOTH the self-hosted environment name AND an EU ACADEMORIX_SELFHOST_REGION. Either alone leaves
 * residency.interimEu as stored (off by default). `residencyInterimFromHost` is exactly
 * `interimRegionForEncoreEnv(env, host) !== undefined` (residency-interim.ts `currentInterimRegion`).
 */
describe("the forced-on rule needs both the selfhost env name and an EU host region", () => {
  const forced = (env: string, host: string | undefined) =>
    residencyRuleOn(
      { [RESIDENCY_INTERIM_EU_FLAG]: false },
      interimRegionForEncoreEnv(env, host) !== undefined,
    )[RESIDENCY_INTERIM_EU_FLAG];

  it("production-selfhost (the pinned env_name) in Milan: forced on", () => {
    expect(forced("production-selfhost", "eu-south-1")).toBe(true);
  });

  it("the selfhost env name alone (no host region, a GCC, other or unsigned region): off", () => {
    for (const host of [
      undefined,
      "",
      "me-central-1",
      "me-south-1",
      "eu-north-1",
      "eu-west-1",
      "eu-west-3",
    ])
      expect(forced("production-selfhost", host), String(host)).toBe(false);
  });

  it("an EU host region alone (any other environment name): off", () => {
    for (const env of [
      "production-aws",
      "production",
      "prod",
      "staging-aws",
      "staging",
      "local",
      "",
    ])
      for (const host of ["eu-south-1", "eu-west-3"])
        expect(forced(env, host), `${env} ${host}`).toBe(false);
  });

  it("neither: off", () => {
    expect(forced("production-aws", undefined)).toBe(false);
    expect(forced("prod", "me-central-1")).toBe(false);
  });

  // Wave h5 (CTO, 3 Dec): the env name must be EXACTLY production-selfhost or staging-selfhost.
  it("staging-selfhost (the exact staging name) in Milan: forced on; never in eu-west-3", () => {
    expect(forced("staging-selfhost", "eu-south-1")).toBe(true);
    expect(forced("staging-selfhost", "eu-west-3")).toBe(false);
  });

  it("a lookalike, an empty or an unset env name in Milan or Paris: off", () => {
    for (const env of [
      "selfhost-dev",
      "my-selfhost",
      "production-selfhost-x",
      "PRODUCTION-SELFHOST",
      "Production-Selfhost",
      " production-selfhost",
      "production-self-host",
      "staging-selfhost-2",
      "",
    ])
      for (const host of ["eu-south-1", "eu-west-3"])
        expect(forced(env, host), `${JSON.stringify(env)} ${host}`).toBe(false);
    for (const host of ["eu-south-1", "eu-west-3"])
      expect(
        residencyRuleOn(
          { [RESIDENCY_INTERIM_EU_FLAG]: false },
          interimRegionForEncoreEnv(undefined, host) !== undefined,
        )[RESIDENCY_INTERIM_EU_FLAG],
      ).toBe(false);
  });
});
