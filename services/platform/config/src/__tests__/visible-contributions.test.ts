/**
 * @file visible-contributions.test.ts
 * @description The visible contribution ids of GET /me/config (ADR 0084 section 5, ACA-2961 wave
 * 0), and the shells' fail-closed reader.
 *
 *   flag off → unavailable, nothing visible · no academy → unavailable · a HIGH wave's switch off
 *   hides its product's moved items · module, feature flag and permission at the active scope each
 *   hide an entry · a missing, unavailable or malformed answer renders nothing (fails closed).
 *
 * Purpose: the pure rule; every gate is passed in, so each one is driven alone.
 * Boundary: a plain unit test (no database, no Encore runtime).
 * Runtime: vitest.
 * Governing contract: apps/academorix/docs/src/internal/adr/0084-module-contribution-points.md (section 5).
 */
import {
  contributedItems,
  visibleContributionIds,
  type ContributionRegistryEntry,
  type MemberContributions,
} from "@academorix/api";
import { describe, expect, it } from "vitest";

import { visibleContributions } from "../modules/bootstrap/services/contributions.service";

const entry = (over: Partial<ContributionRegistryEntry>): ContributionRegistryEntry => ({
  key: "academorix.people.roster",
  kind: "widget",
  product: "academorix",
  unit: "services/academorix/people",
  ownerModule: "people",
  permission: null,
  module: null,
  flag: null,
  ...over,
});

const base = {
  registry: [
    entry({}),
    entry({ key: "academorix.people.billing_tile", permission: "finance.view" }),
    entry({ key: "vision.analysis.matches", product: "vision", module: "video_analysis" }),
    entry({ key: "academorix.people.beta", flag: "people.beta" }),
    entry({ key: "academorix.people.menu", kind: "menu" }),
  ],
  registryHash: "sha256:test",
  flags: { "config.visibleContributions": true } as Record<string, unknown>,
  enabledModules: [] as string[],
  hasAcademy: true,
  scope: null as string | null,
  holds: (_permission: string, _scope: string | null) => false,
};

describe("visibleContributions", () => {
  it("answers unavailable while config.visibleContributions is off", () => {
    const a = visibleContributions({ ...base, flags: {} });
    expect(a.status).toBe("unavailable");
    expect(a.reason).toBe("flag_off");
    expect(a.visible.widget).toEqual([]);
  });

  it("answers unavailable without an academy", () => {
    expect(visibleContributions({ ...base, hasAcademy: false }).reason).toBe("no_academy");
  });

  it("shows an ungated entry and hides the gated ones the caller lacks", () => {
    const a = visibleContributions(base);
    expect(a.status).toBe("ok");
    expect(a.visible.widget).toEqual(["academorix.people.roster"]);
    expect(a.visible.menu).toEqual(["academorix.people.menu"]);
  });

  it("checks the permission at the active scope, with the server's own check", () => {
    const seen: Array<string | null> = [];
    const a = visibleContributions({
      ...base,
      scope: "ten_1.branch_2",
      holds: (p, s) => {
        seen.push(s);
        return p === "finance.view";
      },
    });
    expect(a.visible.widget).toContain("academorix.people.billing_tile");
    expect(seen).toEqual(["ten_1.branch_2"]);
    expect(a.scope).toBe("ten_1.branch_2");
  });

  it("needs the module enabled and the feature flag on", () => {
    const a = visibleContributions({
      ...base,
      enabledModules: ["video_analysis"],
      flags: { ...base.flags, "people.beta": true },
    });
    expect(a.visible.widget).toEqual(
      expect.arrayContaining(["vision.analysis.matches", "academorix.people.beta"]),
    );
  });

  it("hides a HIGH wave's moved items while contributions.<product> is off", () => {
    const a = visibleContributions({
      ...base,
      enabledModules: ["video_analysis"],
      flags: { ...base.flags, "contributions.vision": false },
    });
    expect(a.visible.widget).not.toContain("vision.analysis.matches");
  });
});

describe("the shells fail closed", () => {
  const registry = [{ key: "a.b.c" }, { key: "a.b.d" }];
  const ok: MemberContributions = {
    status: "ok",
    registry: "sha256:x",
    scope: null,
    visible: { ...visibleContributions({ ...base, flags: {} }).visible, widget: ["a.b.c"] },
  };

  it("renders what is both in the registry and in the answer", () => {
    expect(contributedItems(registry, ok, "widget")).toEqual([{ key: "a.b.c" }]);
  });

  it("renders nothing for a missing, unavailable or malformed answer", () => {
    expect(contributedItems(registry, undefined, "widget")).toEqual([]);
    expect(contributedItems(registry, null, "widget")).toEqual([]);
    expect(contributedItems(registry, { ...ok, status: "unavailable" }, "widget")).toEqual([]);
    const malformed = { ...ok, visible: { widget: "a.b.c" } } as unknown as MemberContributions;
    expect(visibleContributionIds(malformed, "widget").size).toBe(0);
  });
});
