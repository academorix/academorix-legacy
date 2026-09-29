import { describe, expect, it } from "vitest";

import {
  isStrictEnv,
  MODULE_FLAGS,
  MODULE_KEYS,
  moduleEnabled,
  moduleFlags,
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

  it("shows everything in development and only the pilot set in staging / production", () => {
    for (const k of MODULE_KEYS) {
      expect(moduleEnabled(k, "development")).toBe(true);
      expect(moduleEnabled(k, "staging")).toBe(MODULE_FLAGS[k].pilot);
      expect(moduleEnabled(k, "production")).toBe(MODULE_FLAGS[k].pilot);
    }
  });

  it("keeps the launch plan's hidden modules hidden", () => {
    for (const k of [
      "studio",
      "competition",
      "wearables",
      "payroll",
      "expenses",
      "frontDesk",
    ] as const)
      expect(moduleEnabled(k, "production")).toBe(false);
    for (const k of ["athletes", "schedule", "attendance", "invoices", "enrollment"] as const)
      expect(moduleEnabled(k, "production")).toBe(true);
    // Medical STATUS only; concerns and credentials wait for their backends (BE-2 handoff).
    for (const k of ["raiseConcern", "medicalRecords", "credentials", "safeguarding"] as const)
      expect(moduleEnabled(k, "production")).toBe(false);
    for (const k of ["medical", "pickup", "incidents", "consents", "emergency"] as const)
      expect(moduleEnabled(k, "production")).toBe(true);
  });

  it("lets ops flip one module by env; off wins; unknown names are ignored", () => {
    expect(moduleEnabled("studio", "production", { on: "studio" })).toBe(true);
    expect(moduleEnabled("athletes", "production", { off: "athletes" })).toBe(false);
    expect(moduleEnabled("studio", "production", { on: "studio", off: "studio" })).toBe(false);
    expect(moduleEnabled("studio", "production", { on: "nope, studio " })).toBe(true);
    const flag = moduleFlags("production", { on: "payroll" });
    expect(flag("payroll")).toBe(true);
    expect(flag("expenses")).toBe(false);
  });
});
