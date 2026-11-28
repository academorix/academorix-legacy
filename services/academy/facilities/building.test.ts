import { downtown, type VenueModel } from "@academorix/venue";
import { beforeAll, describe, expect, it } from "vitest";
import { facilities } from "~encore/clients";

import { idem } from "../../lib/testing";
import { opsWorld, type OpsWorld } from "../scheduling/test-world";
import {
  buildingPoints,
  fakeProvider,
  readBuilding,
  stableHash,
  venueProvidersFrom,
  withVenueProviders,
  type BuildingProvider,
} from "./building-providers";
import { buildingProvidersError } from "./settings-definitions";

/*
 * The building layer of Venue in 3D (V13, ACA-1226; CTO decision 26 Nov 2026): lights, gates, AC and pool read through
 * provider adapters chosen per venue; fake providers first, marked simulated; first release read-only (no command
 * endpoint); a failing provider never fails the building; no person in any answer. Written to run under `encore test`.
 */

const TZ = "Asia/Dubai";
/** 21:00 in Dubai on 16 November 2026: after dusk, open. */
const EVENING = Date.parse("2026-11-16T17:00:00Z");
/** 11:00 in Dubai: daylight, open. */
const MORNING = Date.parse("2026-11-16T07:00:00Z");
/** 02:00 in Dubai: closed. */
const NIGHT = Date.parse("2026-11-15T22:00:00Z");

const model = (): VenueModel => structuredClone(downtown);

describe("buildingPoints", () => {
  it("lists floodlit and indoor spaces for lights, gates, indoor spaces for AC and pools, never parts", () => {
    const p = buildingPoints(model());
    const ids = (s: keyof typeof p) => p[s].map((x) => x.id);
    expect(ids("lights")).toContain("pitch-1");
    expect(ids("lights")).toContain("pool");
    expect(ids("lights")).not.toContain("pitch-1a"); // a part shares its whole's circuit
    expect(ids("gates")).toEqual(model().gates.map((g) => g.id));
    expect(ids("ac")).toContain("pool");
    expect(ids("ac")).not.toContain("pitch-1");
    expect(ids("pool")).toEqual(["pool"]);
    expect(p.lights.every((x) => x.system === "lights")).toBe(true);
  });
});

describe("the fake provider", () => {
  const read = (system: "lights" | "gates" | "ac" | "pool", at: number) =>
    fakeProvider.read({
      venueId: "res_v",
      at,
      model: model(),
      timeZone: TZ,
      system,
      points: buildingPoints(model())[system],
    });

  it("is marked simulated and covers every system", () => {
    expect(fakeProvider.simulated).toBe(true);
    expect(fakeProvider.systems).toEqual(["lights", "gates", "ac", "pool"]);
  });

  it("floodlights are on after dusk and off in daylight; indoor lights follow opening hours", async () => {
    const evening = await read("lights", EVENING);
    const morning = await read("lights", MORNING);
    const night = await read("lights", NIGHT);
    expect(evening["pitch-1"]!.on).toBe(true);
    expect(morning["pitch-1"]!.on).toBe(false);
    expect(morning["pool"]!.on).toBe(true);
    expect(night["pool"]!.on).toBe(false);
    expect(evening["pitch-1"]!.levelPct).toBeGreaterThanOrEqual(80);
    expect(morning["pitch-1"]!.levelPct).toBe(0);
  });

  it("gates are open by day and locked at night; AC cools when open; a pool reads plausible water", async () => {
    expect((await read("gates", MORNING))["gate-a"]!.gate).toBe("open");
    expect((await read("gates", NIGHT))["gate-a"]!.gate).toBe("locked");
    const ac = (await read("ac", MORNING))["pool"]!;
    expect(ac.mode).toBe("cool");
    expect(ac.setPointC).toBeGreaterThanOrEqual(22);
    expect(ac.setPointC).toBeLessThanOrEqual(24);
    expect((await read("ac", NIGHT))["pool"]!.mode).toBe("off");
    const pool = (await read("pool", MORNING))["pool"]!;
    expect(pool.waterC).toBeGreaterThanOrEqual(27);
    expect(pool.waterC).toBeLessThanOrEqual(28.5);
    expect(pool.ph).toBeGreaterThanOrEqual(7.2);
    expect(pool.ph).toBeLessThanOrEqual(7.6);
    expect(pool.chlorinePpm).toBeGreaterThanOrEqual(1);
    expect(pool.chlorinePpm).toBeLessThanOrEqual(3);
  });

  it("holds still within the hour, so a polling page does not flicker", async () => {
    const a = await read("pool", MORNING);
    const b = await read("pool", MORNING + 20 * 60_000);
    expect(b).toEqual(a);
    expect(stableHash("x")).toBe(stableHash("x"));
  });
});

describe("readBuilding", () => {
  it("a system with no provider is not connected; one with the fake answers simulated readings", async () => {
    const systems = await readBuilding({
      venueId: "res_v",
      at: EVENING,
      model: model(),
      timeZone: TZ,
      providers: { lights: "fake" },
    });
    expect(systems.map((s) => s.system)).toEqual(["lights", "gates", "ac", "pool"]);
    const lights = systems[0]!;
    expect(lights).toMatchObject({ provider: "fake", simulated: true, state: "connected" });
    expect(lights.points.find((p) => p.id === "pitch-1")!.reading).toMatchObject({ on: true });
    const gates = systems[1]!;
    expect(gates).toMatchObject({ provider: null, simulated: false, state: "not_connected" });
    expect(gates.points.every((p) => p.reading === null)).toBe(true);
  });

  it("one unreachable provider never fails the building", async () => {
    const broken: BuildingProvider = {
      ...fakeProvider,
      async read() {
        throw new Error("vendor down");
      },
    };
    const original = fakeProvider.read;
    // swap the fake's read for one call: the system answers unreachable, nothing throws
    (fakeProvider as { read: BuildingProvider["read"] }).read = broken.read;
    try {
      const systems = await readBuilding({
        venueId: "res_v",
        at: EVENING,
        model: model(),
        timeZone: TZ,
        providers: { pool: "fake" },
      });
      expect(systems[3]).toMatchObject({ provider: "fake", state: "unreachable" });
      expect(systems[3]!.points.every((p) => p.reading === null)).toBe(true);
      expect(systems[0]!.state).toBe("not_connected");
    } finally {
      (fakeProvider as { read: BuildingProvider["read"] }).read = original;
    }
  });
});

describe("the per-venue choice", () => {
  it("reads leniently: an unknown system or provider is dropped", () => {
    const stored = { res_a: { lights: "fake", gates: "acme", sauna: "fake" }, res_b: "nope" };
    expect(venueProvidersFrom(stored, "res_a")).toEqual({ lights: "fake" });
    expect(venueProvidersFrom(stored, "res_b")).toEqual({});
    expect(venueProvidersFrom(null, "res_a")).toEqual({});
  });

  it("replaces one venue's entry: null removes, absent keeps, an empty venue leaves the map", () => {
    const stored = { res_a: { lights: "fake", pool: "fake" }, res_b: { gates: "fake" } };
    expect(withVenueProviders(stored, "res_a", { pool: null, ac: "fake" })).toEqual({
      res_a: { lights: "fake", ac: "fake" },
      res_b: { gates: "fake" },
    });
    expect(withVenueProviders(stored, "res_b", { gates: null })).toEqual({
      res_a: { lights: "fake", pool: "fake" },
    });
  });

  it("the setting's validator refuses anything but venue -> system -> known provider", () => {
    expect(buildingProvidersError({})).toBeNull();
    expect(buildingProvidersError({ res_a: { lights: "fake" } })).toBeNull();
    expect(buildingProvidersError([])).not.toBeNull();
    expect(buildingProvidersError({ "not a venue": { lights: "fake" } })).not.toBeNull();
    expect(buildingProvidersError({ res_a: { sauna: "fake" } })).not.toBeNull();
    expect(buildingProvidersError({ res_a: { lights: "acme" } })).not.toBeNull();
  });
});

// --- the endpoints -------------------------------------------------------------------------------

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

function linkedSample(w: OpsWorld): VenueModel {
  const m = model();
  const link: Record<string, string> = {
    "pitch-1": w.resources.pitch1,
    "pitch-2": w.resources.pitch2,
    pool: w.resources.pool,
  };
  m.spaces = m.spaces.map((s) => (link[s.id] ? { ...s, resourceId: link[s.id]! } : s));
  return m;
}

describe("GET /facilities/venues/:venueId/building", () => {
  let w: OpsWorld;
  beforeAll(async () => {
    w = await opsWorld("vbuild");
  });

  it("before any provider is chosen every system is not connected; read-only, managers may choose", async () => {
    const r = await facilities.venueBuilding({ venueId: w.resources.venue }, { authData: w.owner });
    expect(r.readOnly).toBe(true);
    expect(r.canManage).toBe(true);
    expect(r.providers).toEqual(["fake"]);
    expect(r.systems.map((s) => s.system)).toEqual(["lights", "gates", "ac", "pool"]);
    expect(r.systems.every((s) => s.state === "not_connected")).toBe(true);
  });

  it("a manager picks the fake provider per system; the published shape's points then read simulated", async () => {
    const saved = await facilities.saveVenueDraft(
      {
        idempotencyKey: idem(),
        venueId: w.resources.venue,
        draftVersion: 0,
        model: linkedSample(w),
      },
      { authData: w.owner },
    );
    await facilities.publishVenue(
      { idempotencyKey: idem(), venueId: w.resources.venue, draftVersion: saved.draftVersion },
      { authData: w.owner },
    );
    const set = await facilities.setVenueBuildingProviders(
      { idempotencyKey: idem(), venueId: w.resources.venue, lights: "fake", pool: "fake" },
      { authData: w.owner },
    );
    const lights = set.systems.find((s) => s.system === "lights")!;
    expect(lights).toMatchObject({ provider: "fake", simulated: true, state: "connected" });
    expect(lights.points.length).toBeGreaterThan(0);
    expect(set.systems.find((s) => s.system === "gates")!.state).toBe("not_connected");

    const r = await facilities.venueBuilding(
      { venueId: w.resources.venue, at: "2026-11-16T07:00:00Z" },
      { authData: w.owner },
    );
    expect(r.systems.find((s) => s.system === "pool")!.points[0]!.reading).toMatchObject({
      pumpOn: true,
    });

    // null removes one system's provider and keeps the other
    const cleared = await facilities.setVenueBuildingProviders(
      { idempotencyKey: idem(), venueId: w.resources.venue, pool: null },
      { authData: w.owner },
    );
    expect(cleared.systems.find((s) => s.system === "pool")!.state).toBe("not_connected");
    expect(cleared.systems.find((s) => s.system === "lights")!.provider).toBe("fake");
  });

  it("refuses an unknown provider, a non-manager's choice, a bad time and a caller without facilities", async () => {
    expect(
      await code(
        facilities.setVenueBuildingProviders(
          { idempotencyKey: idem(), venueId: w.resources.venue, gates: "acme" },
          { authData: w.owner },
        ),
      ),
    ).toBe("invalid_argument");
    expect(
      await code(
        facilities.setVenueBuildingProviders(
          { idempotencyKey: idem(), venueId: w.resources.venue, gates: "fake" },
          { authData: w.frontDesk },
        ),
      ),
    ).not.toBe("ok");
    expect(
      await code(
        facilities.venueBuilding(
          { venueId: w.resources.venue, at: "next tuesday" },
          { authData: w.owner },
        ),
      ),
    ).toBe("invalid_argument");
    expect(
      await code(facilities.venueBuilding({ venueId: w.resources.venue }, { authData: w.coach })),
    ).toBe("not_found");
  });

  it("no person reaches the answer", async () => {
    const r = await facilities.venueBuilding({ venueId: w.resources.venue }, { authData: w.owner });
    expect(JSON.stringify(r)).not.toMatch(/@|usr_|per_|ath_/);
  });
});
