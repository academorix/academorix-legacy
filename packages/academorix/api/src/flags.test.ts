import { describe, expect, it } from "vitest";

import {
  businessTypeModules,
  defaultFlags,
  FLAG_CATALOGUE,
  isStrictEnv,
  MODULE_FLAGS,
  MODULE_KEYS,
  moduleEnabled,
  moduleFlags,
  overrideRefusal,
  PILOT_OFF_MODULES,
  resolveAppEnv,
} from "./flags";

describe("module flags", () => {
  it("resolves the environment; anything unknown is development", () => {
    expect(resolveAppEnv("production")).toBe("production");
    expect(resolveAppEnv(" Prod ")).toBe("production");
    expect(resolveAppEnv("staging")).toBe("staging");
    expect(resolveAppEnv(undefined)).toBe("development");
    expect(resolveAppEnv("prodution")).toBe("development");
    expect(isStrictEnv("development")).toBe(false);
    expect(isStrictEnv("staging")).toBe(true);
    expect(isStrictEnv("production")).toBe(true);
  });

  it("shows everything in development, all but the staging-held in staging, the pilot set in production", () => {
    for (const k of MODULE_KEYS) {
      const m = MODULE_FLAGS[k] as { staging?: boolean };
      expect(moduleEnabled(k, "development")).toBe(true);
      expect(moduleEnabled(k, "staging")).toBe(m.staging ?? true);
      expect(moduleEnabled(k, "production")).toBe(MODULE_FLAGS[k].pilot);
    }
  });

  it("holds back only the modules waiting on an owner decision and those P-2 keeps off", () => {
    // globalIds: data-residency decision; marketing: consent-text legal review + SMS sender;
    // community: spec 055 release gate (store answers, moderation process, DPIA, video provider);
    // the rest: owner decision P-2 (2026-11-10), modules for pilot academies.
    const held = MODULE_KEYS.filter((k) => !MODULE_FLAGS[k].pilot);
    expect([...held].sort()).toEqual(
      ["community", "globalIds", "marketing", ...PILOT_OFF_MODULES].sort(),
    );
    expect(defaultFlags("production").community).toBe(false);
    // community is held in staging too until findings 1-8 of the PR 874 review are fixed.
    expect(defaultFlags("staging").community).toBe(false);
    expect(moduleEnabled("community", "staging")).toBe(false);
    expect(
      MODULE_KEYS.filter((k) => (MODULE_FLAGS[k] as { staging?: boolean }).staging === false),
    ).toEqual(["community"]);
    // safeguarding and raiseConcern switch together (a concern needs a queue to land in).
    expect(MODULE_FLAGS.raiseConcern.pilot).toBe(MODULE_FLAGS.safeguarding.pilot);
  });

  it("a new pilot academy starts with exactly the P-2 set (owner decision 2026-11-10)", () => {
    const prod = defaultFlags("production");
    // Off: medical records, safeguarding cases, identity documents, wearables.
    for (const k of PILOT_OFF_MODULES) expect(prod[k]).toBe(false);
    // On: roster, schedule, attendance, fees at the desk, documents, messaging, pickup.
    for (const k of [
      "athletes",
      "rosters",
      "schedule",
      "attendance",
      "invoices",
      "frontDesk",
      "documents",
      "messages",
      "pickup",
    ] as const)
      expect(prod[k]).toBe(true);
    // Off is a default, not a removal: an operator may turn each on for one academy.
    for (const k of PILOT_OFF_MODULES) {
      expect(overrideRefusal(FLAG_CATALOGUE, k, "tenant", true)).toBeNull();
      expect(defaultFlags("staging")[k]).toBe(true);
    }
  });

  it("lets ops flip one module by env; off wins; unknown names are ignored", () => {
    expect(moduleEnabled("studio", "production", { on: "studio" })).toBe(true);
    expect(moduleEnabled("athletes", "production", { off: "athletes" })).toBe(false);
    expect(moduleEnabled("studio", "production", { on: "studio", off: "studio" })).toBe(false);
    expect(moduleEnabled("studio", "production", { on: "nope, studio " })).toBe(true);
    const flag = moduleFlags("production", { on: "marketing", off: "payroll" });
    expect(flag("marketing")).toBe(true);
    expect(flag("payroll")).toBe(false);
    expect(flag("globalIds")).toBe(false);
  });
});

describe("AI platform kill switch", () => {
  it("is on everywhere by default and only an operator can turn it off (globally)", () => {
    for (const env of ["development", "staging", "production"] as const)
      expect(defaultFlags(env)["ai.engine"]).toBe(true);
    expect(overrideRefusal(FLAG_CATALOGUE, "ai.engine", "global", false)).toBeNull();
    expect(overrideRefusal(FLAG_CATALOGUE, "ai.engine", "tenant", false)).toBe("not_overridable");
  });
});

describe("Claude API inference location (owner decision: US)", () => {
  it("defaults to us everywhere and only an operator can change it (globally)", () => {
    for (const env of ["development", "staging", "production"] as const)
      expect(defaultFlags(env)["ai.anthropic.inferenceGeo"]).toBe("us");
    expect(
      overrideRefusal(FLAG_CATALOGUE, "ai.anthropic.inferenceGeo", "global", "global"),
    ).toBeNull();
    expect(overrideRefusal(FLAG_CATALOGUE, "ai.anthropic.inferenceGeo", "tenant", "global")).toBe(
      "not_overridable",
    );
  });
});

describe("Bedrock provider flag (the Claude API at launch)", () => {
  it("is off everywhere and only an operator can turn it on (globally)", () => {
    for (const env of ["development", "staging", "production"] as const)
      expect(defaultFlags(env)["ai.provider.bedrock"]).toBe(false);
    expect(overrideRefusal(FLAG_CATALOGUE, "ai.provider.bedrock", "global", true)).toBeNull();
    expect(overrideRefusal(FLAG_CATALOGUE, "ai.provider.bedrock", "tenant", true)).toBe(
      "not_overridable",
    );
  });
});

describe("verification provider kill switch", () => {
  it("is off in production until the launch gate, on elsewhere, and global only", () => {
    expect(defaultFlags("production")["verification.provider.didit"]).toBe(false);
    expect(defaultFlags("staging")["verification.provider.didit"]).toBe(true);
    expect(defaultFlags("development")["verification.provider.didit"]).toBe(true);
    expect(
      overrideRefusal(FLAG_CATALOGUE, "verification.provider.didit", "global", false),
    ).toBeNull();
    expect(overrideRefusal(FLAG_CATALOGUE, "verification.provider.didit", "tenant", true)).toBe(
      "not_overridable",
    );
  });
});

describe("KYB before Academorix Pay (row 17.6)", () => {
  it("is on in staging only by default, and an academy can't switch it off for itself", () => {
    const key = "pay.requireBusinessVerification";
    expect(defaultFlags("staging")[key]).toBe(true);
    expect(defaultFlags("development")[key]).toBe(false);
    expect(defaultFlags("production")[key]).toBe(false);
    expect(overrideRefusal(FLAG_CATALOGUE, key, "global", true)).toBeNull();
    expect(overrideRefusal(FLAG_CATALOGUE, key, "tenant", false)).toBe("not_overridable");
  });
});

describe("business-type modules (decision D-1, row 2.49)", () => {
  it("a gym loses competition, progress, medical and safeguarding; keeps core and front desk", () => {
    const m = businessTypeModules("gym", MODULE_KEYS);
    for (const k of ["competition", "goals", "medical", "safeguarding", "raiseConcern"])
      expect(m).not.toContain(k);
    for (const k of ["schedule", "athletes", "frontDesk", "facilities"]) expect(m).toContain(k);
  });

  it("an academy keeps competition but not front desk; a multi-sport academy keeps all", () => {
    expect(businessTypeModules("academy", MODULE_KEYS)).toContain("competition");
    expect(businessTypeModules("academy", MODULE_KEYS)).not.toContain("frontDesk");
    expect(businessTypeModules("multi_sport", MODULE_KEYS)).toEqual([...MODULE_KEYS]);
  });

  it("an academy override of true wins over the type; an unknown type reads as an academy", () => {
    expect(businessTypeModules("gym", MODULE_KEYS, { competition: true })).toContain("competition");
    expect(businessTypeModules("nope", MODULE_KEYS)).toEqual(
      businessTypeModules("academy", MODULE_KEYS),
    );
  });
});
