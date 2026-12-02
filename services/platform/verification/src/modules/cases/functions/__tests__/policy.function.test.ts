import { validateDefinition } from "@academorix/settings";
import { describe, expect, it } from "vitest";

import {
  acceptedIdTypes,
  DEFAULT_VERIFICATION_POLICY,
  kybRequiredBefore,
  policyFromValues,
  VERIFICATION_KEYS,
} from "../policy.function";
import definitions from "../settings-definitions.function";

/* The decided KYC / KYB policy (ACA-704, ID-D18) and how stored values become it. */

describe("verification policy settings", () => {
  it("defaults to the decision: UAE on, Saudi Arabia configured but off, staff checks off", () => {
    expect(policyFromValues({})).toEqual(DEFAULT_VERIFICATION_POLICY);
    expect(DEFAULT_VERIFICATION_POLICY.countries).toEqual(["AE"]);
    expect(DEFAULT_VERIFICATION_POLICY.idTypes).toEqual({
      AE: ["emirates_id", "passport_visa"],
      SA: ["national_id", "iqama"],
    });
    expect(DEFAULT_VERIFICATION_POLICY.subjects).toEqual([
      "academy_owner",
      "payout_beneficiary",
      "signatory",
    ]);
    expect(DEFAULT_VERIFICATION_POLICY.childContactStaff).toBe(false);
    expect(DEFAULT_VERIFICATION_POLICY.kybRequiredBefore).toEqual([
      "first_payout",
      "connect_paid_plan",
    ]);
  });

  it("accepts a country's documents only while that country is on", () => {
    expect(acceptedIdTypes(DEFAULT_VERIFICATION_POLICY, "AE")).toEqual([
      "emirates_id",
      "passport_visa",
    ]);
    expect(acceptedIdTypes(DEFAULT_VERIFICATION_POLICY, "SA")).toEqual([]);
    expect(acceptedIdTypes(DEFAULT_VERIFICATION_POLICY, "FR")).toEqual([]);
    const saOn = policyFromValues({ [VERIFICATION_KEYS.countries]: ["AE", "SA"] });
    expect(acceptedIdTypes(saOn, "SA")).toEqual(["national_id", "iqama"]);
  });

  it("reads stored values and falls back to the default for a value that fails its check", () => {
    const p = policyFromValues({
      [VERIFICATION_KEYS.countries]: ["AE", "XX"],
      [VERIFICATION_KEYS.idTypes("AE")]: ["emirates_id"],
      [VERIFICATION_KEYS.idTypes("SA")]: [],
      [VERIFICATION_KEYS.subjects]: ["academy_owner"],
      [VERIFICATION_KEYS.childContactStaff]: true,
      [VERIFICATION_KEYS.kybRequiredBefore]: ["first_payout"],
    });
    expect(p.countries).toEqual(["AE"]);
    expect(p.idTypes).toEqual({ AE: ["emirates_id"], SA: ["national_id", "iqama"] });
    expect(p.subjects).toEqual(["academy_owner"]);
    expect(p.childContactStaff).toBe(true);
    expect(kybRequiredBefore(p, "first_payout")).toBe(true);
    expect(kybRequiredBefore(p, "connect_paid_plan")).toBe(false);
  });

  it("declares valid definitions: Ops sets the platform policy, each academy its staff checks", () => {
    for (const def of Object.values(definitions))
      expect(() => validateDefinition(def)).not.toThrow();
    expect(Object.keys(definitions).sort()).toEqual(
      [
        "verification.countries.enabled",
        "verification.idTypes.ae",
        "verification.idTypes.sa",
        "verification.kyb.requiredBefore",
        "verification.kyc.childContactStaff",
        "verification.kyc.subjects",
      ].sort(),
    );
    expect(definitions["verification.kyc.childContactStaff"]?.scopes).toEqual(["tenant"]);
    const rest = Object.entries(definitions).filter(
      ([key]) => key !== "verification.kyc.childContactStaff",
    );
    for (const [, def] of rest) {
      expect(def.scopes).toEqual(["platform"]);
      expect(def.operatorOnly).toBe(true);
    }
  });
});
