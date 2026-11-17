import { describe, expect, it } from "vitest";

import { checkVenue, tally } from "./checks";
import { choosableSpaces, parseVenueModel } from "./model";
import { campus, SAMPLE_VENUES } from "./samples/index";

describe("sample venues (T1)", () => {
  it.each(SAMPLE_VENUES.map((v) => [v.key, v] as const))(
    "%s parses and passes its own checks",
    (_key, v) => {
      const parsed = parseVenueModel(JSON.parse(JSON.stringify(v.model)));
      expect(parsed.ok ? [] : parsed.problems).toEqual([]);
      const results = checkVenue(v.model);
      expect(results.filter((r) => r.level === "fail").map((r) => r.message)).toEqual([]);
      expect(tally(results).fail).toBe(0);
    },
  );

  it("the campus has 30 spaces", () => {
    expect(campus.spaces).toHaveLength(30);
    expect(choosableSpaces(campus)).toHaveLength(30);
  });

  it("holds places only: no field that could hold a person (D7)", () => {
    const keys = new Set<string>();
    const walk = (v: unknown) => {
      if (Array.isArray(v)) v.forEach(walk);
      else if (v && typeof v === "object")
        for (const [k, x] of Object.entries(v)) {
          keys.add(k);
          walk(x);
        }
    };
    SAMPLE_VENUES.forEach((v) => walk(v.model));
    for (const k of keys)
      expect(k).not.toMatch(/coach|athlete|person|user|email|phone|guardian|child|member/i);
  });
});

describe("parseVenueModel", () => {
  it("refuses a space in a building that does not exist, a turned room and a gate on a missing edge", () => {
    const m = JSON.parse(JSON.stringify(SAMPLE_VENUES[0]!.model));
    m.spaces[8].buildingId = "nowhere";
    m.spaces[9].rotation = 30;
    m.gates[0].edge = 9;
    const r = parseVenueModel(m);
    expect(r.ok).toBe(false);
    const problems = r.ok ? "" : r.problems.join("\n");
    expect(problems).toMatch(/no building "nowhere"/);
    expect(problems).toMatch(/cannot be turned/);
    expect(problems).toMatch(/gates\.0\.edge/);
  });

  it("refuses two shapes drawing one schedule space", () => {
    const m = JSON.parse(JSON.stringify(SAMPLE_VENUES[0]!.model));
    m.spaces[3].resourceId = "res_abc";
    m.spaces[4].resourceId = "res_abc";
    const r = parseVenueModel(m);
    expect(r.ok).toBe(false);
  });

  it("refuses text where a number belongs and oversized drawings", () => {
    expect(parseVenueModel({ schema: 1 }).ok).toBe(false);
    const m = JSON.parse(JSON.stringify(SAMPLE_VENUES[0]!.model));
    m.plot.size = [5000, 10];
    expect(parseVenueModel(m).ok).toBe(false);
  });
});

describe("checkVenue catches what is wrong", () => {
  const clone = () => JSON.parse(JSON.stringify(SAMPLE_VENUES[0]!.model));
  it("an overlap, a space over the plot's edge and a padel court of the wrong size", () => {
    const m = clone();
    const padel1 = m.spaces.find((s: { id: string }) => s.id === "padel-1");
    padel1.rect = [40, 50, 21, 10]; // runs into Pitch 2 (4..44) and is 21 m long
    const pickup = m.spaces.find((s: { id: string }) => s.id === "pickup");
    pickup.rect = [80, 72, 45, 9]; // past the plot's east edge at 119
    const r = checkVenue(m);
    const fails = r.filter((x) => x.level === "fail").map((x) => x.message);
    expect(fails).toContain("Pitch 2 overlaps Padel 1");
    expect(fails.some((f) => f.startsWith("Padel 1: 21 x 10 m"))).toBe(true);
    expect(fails).toContain("Pickup zone crosses the plot's edge");
  });

  it("a turned space is checked by its turned corners", () => {
    const m = clone();
    const padel2 = m.spaces.find((s: { id: string }) => s.id === "padel-2");
    padel2.rotation = 90; // 10 wide, 20 deep around the same centre: now reaches into Padel 1
    expect(checkVenue(m).some((x) => x.message === "Padel 1 overlaps Padel 2")).toBe(true);
  });

  it("lists schedule spaces that are not placed yet (D8)", () => {
    const m = clone();
    m.spaces[3].resourceId = "res_pitch2";
    const r = checkVenue(m, [
      { id: "res_pitch2", name: "Pitch 2", kind: "pitch" },
      { id: "res_lane9", name: "Lane 9", kind: "lane" },
    ]);
    expect(r.filter((x) => x.topic === "link" && x.level === "warn").map((x) => x.message)).toEqual(
      ["Lane 9 is in the schedule and not placed yet"],
    );
  });
});
