import { INTERIM_REGION_REGISTRY, interimRegion } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import {
  currentInterimRegion,
  RESIDENCY_INTERIM_EU_FLAG,
  SELFHOST_REGION_ENV,
  withResidencyRule,
} from "../residency-interim";

/*
 * Interim EU hosting (ACA-3137): the host rule of the running cell, as a service reads it. Runs under
 * `encore test` (the module loads the Encore runtime for the startup line); the pure rule is
 * ./residency-interim-rule.test.ts, and ./residency-interim-imports.test.ts holds that no importer is
 * gated on it.
 */
const milan = interimRegion("eu-milan")!;
// ACA-3982 wave r6: the unsigned entry, from the registry (interimRegion never answers it)
const paris = INTERIM_REGION_REGISTRY.find((e) => e.key === "eu-paris")!;

describe("the host rule", () => {
  it("is the running interim entry only for a self-hosted environment in eu-south-1", () => {
    expect(currentInterimRegion("production-selfhost", "eu-south-1")).toBe(milan);
    // ACA-3982 wave r6: the unsigned entry is never the running one
    expect(paris.signed).toBe(false);
    expect(currentInterimRegion("production-selfhost", "eu-west-3")).toBeNull();
    expect(currentInterimRegion("production-selfhost", "me-central-1")).toBeNull();
    expect(currentInterimRegion("production-selfhost", "me-south-1")).toBeNull();
    expect(currentInterimRegion("production-selfhost", undefined)).toBeNull();
    expect(currentInterimRegion("production-aws", "eu-south-1")).toBeNull();
    expect(currentInterimRegion("production-aws", "eu-west-3")).toBeNull();
  });

  it("in this test run (no self-hosted EU host) it is clear", () => {
    expect(process.env[SELFHOST_REGION_ENV]).toBeUndefined();
    expect(currentInterimRegion()).toBeNull();
  });

  it("config's flags are unchanged where it does not apply", () => {
    const values = { [RESIDENCY_INTERIM_EU_FLAG]: false };
    expect(withResidencyRule(values)).toBe(values);
    expect(withResidencyRule(values, true)[RESIDENCY_INTERIM_EU_FLAG]).toBe(true);
  });
});
