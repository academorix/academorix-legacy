import { describe, expect, it } from "vitest";

import { consoleRolesWith, roleCan } from "../academy";

/* Messaging, documents & e-signature, medical (agent-care). Restricted keys are never implied. */

describe("care permissions", () => {
  it("medical profile keys are restricted: medical staff only, never owner or admin", () => {
    for (const p of [
      "medical.profile.read",
      "medical.profile.edit",
      "medical.clearance.manage",
    ] as const) {
      expect(roleCan("owner", p)).toBe(false);
      expect(roleCan("admin", p)).toBe(false);
      expect(roleCan("medical", p)).toBe(true);
      expect(roleCan("coach", p)).toBe(false);
    }
    expect(consoleRolesWith("medical.profile.read")).toEqual(["medical"]);
  });

  it("status words are not restricted: owners, branch managers and medical staff", () => {
    expect(consoleRolesWith("medical.status.read")).toEqual([
      "owner",
      "admin",
      "branch_manager",
      "medical",
    ]);
  });

  it("message oversight is the DSL's only", () => {
    expect(roleCan("owner", "messages.oversee")).toBe(false);
    expect(roleCan("dsl", "messages.oversee")).toBe(true);
    expect(consoleRolesWith("messages.send")).toEqual([
      "owner",
      "admin",
      "branch_manager",
      "front_desk",
      "medical",
    ]);
  });

  it("templates and signature requests", () => {
    expect(consoleRolesWith("documents.templates.manage")).toEqual([
      "owner",
      "admin",
      "branch_manager",
    ]);
    expect(consoleRolesWith("documents.signatures.send")).toEqual([
      "owner",
      "admin",
      "branch_manager",
      "front_desk",
    ]);
  });
});
