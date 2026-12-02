import {
  AI_KIND_MAX_RISK,
  generatedToolAllowed,
  isOrgAction,
  maxRisk,
  riskAllowsAiKind,
  RISK_LEVELS,
} from "@academorix/domain";
import { describe, expect, it } from "vitest";

import {
  ORG_PERMISSION_RISK,
  orgPermissionRisk,
  PERMISSION_RISK,
  permissionRisk,
} from "../permission-risk";
import { ACADEMORIX_PERMISSIONS } from "../permissions";

const keys: readonly string[] = ACADEMORIX_PERMISSIONS.keys;

describe("permission risk (F5)", () => {
  it("has a level for every permission key and no row for a key that does not exist", () => {
    // Report-only in CI terms: a missing row is also a catalogue finding; here it is the proof.
    expect(keys.filter((k) => permissionRisk(k) === null)).toEqual([]);
    expect(Object.keys(PERMISSION_RISK).filter((k) => !keys.includes(k))).toEqual([]);
  });

  it("puts every restricted key at L4", () => {
    const restricted = ACADEMORIX_PERMISSIONS.keys.filter(
      (k) => ACADEMORIX_PERMISSIONS.info(k).restricted,
    );
    expect(restricted.length).toBeGreaterThan(0);
    expect(restricted.filter((k) => permissionRisk(k) !== "L4")).toEqual([]);
  });

  it("uses only the five levels", () => {
    for (const level of Object.values(PERMISSION_RISK)) expect(RISK_LEVELS).toContain(level);
  });

  it("joins the AI kinds: read up to L1, draft and act up to L2, never L3 or L4", () => {
    expect(AI_KIND_MAX_RISK).toEqual({ read: "L1", draft: "L2", act: "L2" });
    expect(riskAllowsAiKind("L1", "read")).toBe(true);
    expect(riskAllowsAiKind("L2", "read")).toBe(false);
    expect(riskAllowsAiKind("L2", "act")).toBe(true);
    expect(riskAllowsAiKind("L3", "act")).toBe(false);
    expect(generatedToolAllowed("L2")).toBe(true);
    expect(generatedToolAllowed("L3")).toBe(false);
    expect(generatedToolAllowed(null)).toBe(false);
    expect(maxRisk(["L1", "L3", "L0"])).toBe("L3");
    expect(maxRisk([])).toBeNull();
  });

  it("keeps money movement and access at L3 or above", () => {
    for (const k of [
      "invoices.refund",
      "invoices.pay",
      "wallet.adjust",
      "payroll.approve",
      "iam.grants.manage",
      "settings.billing.manage",
    ])
      expect(["L3", "L4"]).toContain(permissionRisk(k));
  });
});

describe("organization permission risk (ACA-2720)", () => {
  it("has a level for every organization action, under its org:<action> key", () => {
    const orgKeys = Object.keys(ORG_PERMISSION_RISK);
    expect(orgKeys.length).toBeGreaterThan(0);
    for (const key of orgKeys) {
      expect(key.startsWith("org:")).toBe(true);
      expect(isOrgAction(key.slice("org:".length))).toBe(true);
    }
    for (const level of Object.values(ORG_PERMISSION_RISK)) expect(RISK_LEVELS).toContain(level);
  });

  it("reads org keys through permissionRisk, and an unknown action has no level", () => {
    expect(permissionRisk("org:manage_sso")).toBe("L3");
    expect(permissionRisk("org:view")).toBe("L0");
    expect(orgPermissionRisk("org:move_academy")).toBe("L4");
    expect(permissionRisk("org:not_an_action")).toBeNull();
    expect(orgPermissionRisk("athletes.view")).toBeNull();
    // an academy key never reads the organization table, and the other way round
    expect(permissionRisk("athletes.view")).toBe("L1");
    expect(permissionRisk("manage_sso")).toBeNull();
  });

  it("keeps access, ownership and credentials at L3 or above", () => {
    for (const k of [
      "org:manage_sso",
      "org:mint_scim_token",
      "org:manage_members",
      "org:move_academy",
      "org:create_academy",
    ])
      expect(["L3", "L4"]).toContain(permissionRisk(k));
    expect(permissionRisk("org:mint_scim_token")).toBe("L4");
    expect(permissionRisk("org:move_academy")).toBe("L4");
  });
});
