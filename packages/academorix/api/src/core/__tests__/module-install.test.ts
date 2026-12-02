/*
 * Installed by default, activated through the Requirements centre (ACA-2564 step 3,
 * module-install.ts): every module is installed, Academorix's own part reads "Coming", a switched-on
 * module that still owes a blocking requirement reads "Installed, needs setup", and nothing is ever
 * ticked that the server did not answer done.
 */
import type { RequirementKey, RequirementStatus } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import { MODULE_FLAGS, MODULE_KEYS, PILOT_OFF_MODULES, type ModuleKey } from "../flags";
import {
  MODULE_REQUIREMENT_IDS,
  MODULE_REQUIREMENTS,
  moduleInstall,
  moduleRequirementsOf,
  registerOf,
  requirementStatus,
} from "../module-install";

const reg = (rows: Partial<Record<RequirementKey, RequirementStatus>>) =>
  new Map(Object.entries(rows) as [RequirementKey, RequirementStatus][]);

const on = { switchedOn: true, inPlan: true } as const;

describe("module install states (ACA-2564)", () => {
  const all = Object.values(MODULE_REQUIREMENTS).flatMap((reqs) => reqs ?? []);

  it("names only catalogue modules and known requirement ids", () => {
    const modules = Object.keys(MODULE_REQUIREMENTS) as ModuleKey[];
    expect(modules.filter((m) => !MODULE_KEYS.includes(m))).toEqual([]);
    expect(
      all.filter((r) => !(MODULE_REQUIREMENT_IDS as readonly string[]).includes(r.id)),
    ).toEqual([]);
  });

  it("a platform or guardian requirement never reads a register row, and a guardian one never blocks", () => {
    expect(all.filter((r) => r.source !== "register" && r.register !== null)).toEqual([]);
    expect(all.filter((r) => r.source === "register" && r.register === null)).toEqual([]);
    expect(all.filter((r) => r.source === "guardian" && r.blocks)).toEqual([]);
    expect(all.filter((r) => r.source === "platform" && r.type !== "platform")).toEqual([]);
  });

  it("a module with nothing to wait for is active when switched on and off when not", () => {
    expect(moduleRequirementsOf("athletes")).toEqual([]);
    expect(moduleInstall("athletes", { ...on, register: null }).state).toBe("active");
    expect(
      moduleInstall("athletes", { switchedOn: false, inPlan: true, register: null }).state,
    ).toBe("off");
    expect(
      moduleInstall("athletes", { switchedOn: false, inPlan: false, register: null }).state,
    ).toBe("not_in_plan");
  });

  it("Academorix's own part reads Coming while the module is off, whatever the plan", () => {
    const off = { switchedOn: false, inPlan: false, register: reg({}) };
    const coming = (["globalIds", "mediaday", "showcase", "community"] as const).map(
      (m) => moduleInstall(m, off).state,
    );
    expect(coming).toEqual(["coming", "coming", "coming", "coming"]);
  });

  it("every module off in production is installed: Coming or a plain switch, never gone", () => {
    const off = { switchedOn: false, inPlan: true, register: reg({}) };
    expect(PILOT_OFF_MODULES.filter((m) => MODULE_FLAGS[m].pilot)).toEqual([]);
    expect(
      PILOT_OFF_MODULES.filter((m) => !["coming", "off"].includes(moduleInstall(m, off).state)),
    ).toEqual([]);
  });

  it("a switched-on module that owes a blocking requirement needs setup until the server says done", () => {
    const todo = moduleInstall("payments", { ...on, register: reg({ payout_details: "todo" }) });
    expect(todo.state).toBe("needs_setup");
    const review = moduleInstall("payments", {
      ...on,
      register: reg({ payout_details: "in_review" }),
    });
    expect(review.state).toBe("needs_setup");
    expect(review.requirements[0]?.status).toBe("in_review");
    const done = moduleInstall("payments", { ...on, register: reg({ payout_details: "done" }) });
    expect(done.state).toBe("active");
  });

  it("a row the academy's centre does not list is not owed, never ticked", () => {
    const r = moduleInstall("payments", { ...on, register: reg({ terms: "done" }) });
    expect(r.state).toBe("active");
    expect(r.requirements.map((x) => x.status)).toEqual(["not_owed", "not_owed"]);
  });

  it("an optional requirement shows but never holds the module back", () => {
    const r = moduleInstall("messages", { ...on, register: reg({ safeguarding_lead: "todo" }) });
    expect(r.state).toBe("active");
    expect(r.requirements[0]?.status).toBe("to_do");
  });

  it("community needs its safeguarding lead once Academorix's part is done", () => {
    expect(
      moduleInstall("community", { ...on, register: reg({ safeguarding_lead: "todo" }) }).state,
    ).toBe("needs_setup");
    expect(
      moduleInstall("community", { ...on, register: reg({ safeguarding_lead: "done" }) }).state,
    ).toBe("active");
  });

  it("an unreadable answer is unknown, never met, and the state then trusts the switch", () => {
    const r = moduleInstall("payments", { ...on, register: null });
    expect(r.requirements.every((x) => x.status === "unknown")).toBe(true);
    expect(r.unverified).toBe(true);
    expect(r.state).toBe("active");
  });

  it("a guardian consent is the families' to give: coverage, never met by the academy", () => {
    const req = moduleRequirementsOf("wearables")[0]!;
    expect(requirementStatus(req, { switchedOn: true, register: reg({}) })).toBe("coverage");
    expect(moduleInstall("wearables", { ...on, register: reg({}) }).state).toBe("active");
  });

  it("reads the register from the requirements answer's items", () => {
    expect(registerOf(null)).toBeNull();
    expect(registerOf([{ key: "dpa", status: "done" }])?.get("dpa")).toBe("done");
  });
});
