import { describe, expect, it } from "vitest";

import { ADD_ONS, METERS } from "../../billing/pricing-catalogue";
import { defineAddOn, type AddOnManifest } from "../manifest";
import { ADD_ON_MANIFESTS } from "../manifests";

const sample: AddOnManifest = {
  id: "wearables",
  kind: "add_on",
  entitlementKey: "wearables",
  minimumPlan: "starter",
  meters: [],
  entryPoints: { console: [], mobile: [] },
  onDowngrade: { billing: "convert_to_paid", readOnlyDays: "undecided", exportOffered: true },
  onErase: { academy: "deletes", account: "none", reportsOn: "tenant-erasure-handled" },
  services: [{ name: "wearables", shared: false }],
};

describe("add-on manifests", () => {
  it("has the first manifests and none for e-signatures (built in, D13)", () => {
    expect(ADD_ON_MANIFESTS.map((m) => m.id).sort()).toEqual([
      "live_streaming",
      "payroll",
      "planner",
      "wearables",
    ]);
  });

  it("gives the Planner its own service and its own entitlement, included on every plan (ACA-1334)", () => {
    const planner = ADD_ON_MANIFESTS.find((m) => m.id === "planner");
    expect(planner?.entitlementKey).toBe("planner");
    expect(planner?.services).toEqual([{ name: "planner", shared: false }]);
    expect(planner?.meters).toEqual([]);
    expect(ADD_ONS.planner.launchState).toBe("live");
  });

  it("names only add-ons that exist in the price catalogue", () => {
    for (const m of ADD_ON_MANIFESTS) expect(ADD_ONS[m.id], m.id).toBeDefined();
  });

  it("has a minimumPlan equal to the price catalogue's", () => {
    for (const m of ADD_ON_MANIFESTS) expect(m.minimumPlan, m.id).toBe(ADD_ONS[m.id].minimumPlan);
  });

  it("has a downgrade billing rule equal to the price catalogue's", () => {
    for (const m of ADD_ON_MANIFESTS)
      expect(m.onDowngrade.billing, m.id).toBe(ADD_ONS[m.id].onDowngrade);
  });

  it("uses the entitlement key equal to the id, and no duplicates", () => {
    const ids = new Set<string>();
    for (const m of ADD_ON_MANIFESTS) {
      expect(m.entitlementKey).toBe(m.id);
      expect(ids.has(m.id)).toBe(false);
      ids.add(m.id);
    }
  });

  it("reports only on meters the catalogue defines", () => {
    for (const m of ADD_ON_MANIFESTS)
      for (const use of m.meters) expect(METERS[use.meter], `${m.id} ${use.meter}`).toBeDefined();
  });

  it("covers the unit meter the catalogue names for the add-on", () => {
    const missing = ADD_ON_MANIFESTS.filter((m) => {
      const unit = ADD_ONS[m.id].unitMeter;
      return unit !== undefined && !m.meters.some((x) => x.meter === unit);
    }).map((m) => m.id);
    expect(missing).toEqual([]);
  });

  it("marks finance and community shared, wearables not", () => {
    const shared = (id: string) =>
      ADD_ON_MANIFESTS.find((m) => m.id === id)?.services.map((s) => s.shared);
    expect(shared("payroll")).toEqual([true]);
    expect(shared("live_streaming")).toEqual([true]);
    expect(shared("wearables")).toEqual([false]);
    expect(shared("planner")).toEqual([false]);
  });
});

describe("defineAddOn", () => {
  it("returns a valid manifest unchanged", () => {
    expect(defineAddOn(sample)).toBe(sample);
  });

  it("refuses an id that is not lower snake case", () => {
    // @ts-expect-error an id that is not lower snake is refused at compile time and at run time
    expect(() => defineAddOn({ ...sample, id: "Wear-ables" })).toThrow(/lower snake/);
  });

  it("refuses an entitlement key that is not lower snake case", () => {
    expect(() => defineAddOn({ ...sample, entitlementKey: "Wear" })).toThrow(/entitlementKey/);
  });

  it("refuses a manifest with no service", () => {
    expect(() => defineAddOn({ ...sample, services: [] })).toThrow(/at least one service/);
  });

  it("refuses a service or a meter listed twice", () => {
    expect(() =>
      defineAddOn({
        ...sample,
        services: [
          { name: "a", shared: false },
          { name: "a", shared: false },
        ],
      }),
    ).toThrow(/twice/);
    expect(() =>
      defineAddOn({
        ...sample,
        meters: [
          { meter: "api.requests", reportedBy: "x" },
          { meter: "api.requests", reportedBy: "y" },
        ],
      }),
    ).toThrow(/twice/);
  });
});
