import { describe, expect, it } from "vitest";

import { checkVenue, tally } from "#core/planning/checks";
import { specKeysOf } from "../kinds";
import { choosableSpaces, parseVenueModel, validateForWrite } from "../model";
import { GUARD_MAX_INPUT, holdsContact } from "#core/planning/privacy";
import { campus, SAMPLE_VENUES } from "#core/samples/index";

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

  it("holds no email or phone in any text and no spec key its kind does not declare (D7)", () => {
    for (const v of SAMPLE_VENUES) {
      const m = JSON.parse(JSON.stringify(v.model));
      const strings: string[] = [m.name];
      for (const b of m.buildings)
        strings.push(b.name, ...b.levels.map((l: { name: string }) => l.name));
      for (const s of m.spaces) {
        strings.push(s.name, s.use ?? "");
        for (const key of Object.keys(s.spec ?? {}))
          expect(specKeysOf(s.kind), `${v.key}: ${s.id}.spec.${key}`).toContain(key);
      }
      for (const g of m.gates) strings.push(g.name, g.note ?? "");
      for (const f of m.fixtures) strings.push(f.name ?? "");
      for (const t of strings) expect(holdsContact(t), `${v.key}: "${t}"`).toBe(false);
    }
  });
});

describe("holdsContact (D7)", () => {
  it("lets ordinary names with a few digits through", () => {
    for (const name of [
      "Pitch 1",
      "Court 12",
      "Padel 2A",
      "5-a-side",
      "Hall 40 x 20 m",
      "Pitch 1, half B",
      "Level 2",
      "Opens 2026-11-17",
      "Under 10s, 2026/27",
      "Pitch 1 - 2 - 3",
      "123456",
      "ملعب ٢",
      "قاعة ١٢ - الطابق ٢",
      "Training 2026/11/17",
      "Opens 17.11.2026",
      "Level 2 / 3",
    ])
      expect(holdsContact(name), name).toBe(false);
  });

  it("catches an email address, a phone number and a link with credentials", () => {
    for (const text of [
      "ask sam@example.com",
      "a@b.co",
      "0501234567",
      "+971 50 123 4567",
      "(04) 123 4567",
      "call 123-4567",
      "https://user:secret@example",
      "٠٥٠١٢٣٤٥٦٧",
      "اتصل ٠٥٠ ١٢٣ ٤٥٦٧",
      "۰۵۰۱۲۳۴۵۶۷",
      "０５０１２３４５６７",
      "०५० १२३ ४५६७", // Devanagari
      "০৫০ ১২৩ ৪৫৬৭", // Bengali
      "0\u200b5\u200b0\u200b1\u200b2\u200b3\u200b4\u200b5\u200b6\u200b7", // zero-width spaces between digits
      "050  123  4567", // doubled spaces
      "050/123/4567",
      "050_123_4567",
      "050 - 123 - 4567",
    ])
      expect(holdsContact(text), text).toBe(true);
  });
});

describe("holdsContact: dates, long texts (V2)", () => {
  it("exempts only a REAL calendar date; a date-shaped number is a number", () => {
    for (const ok of [
      "Opens 2026-11-17",
      "Opens 17.11.2026",
      "Opens 11/17/2026",
      "Opens 2028-02-29", // a leap day
      "Opens 31.12.2026",
    ])
      expect(holdsContact(ok), ok).toBe(false);
    for (const bad of [
      "1234-56-78", // eight digits, not a date
      "12.34.5678",
      "2026-13-40",
      "2027-02-29", // not a leap year
      "31.04.2026", // April has 30 days
      "0000-00-00",
      "call 1234-56-78",
    ])
      expect(holdsContact(bad), bad).toBe(true);
  });

  it("refuses a text longer than the guard examines at once, however it is made, and fast", () => {
    expect(GUARD_MAX_INPUT).toBe(2000);
    for (const text of [
      "a".repeat(80_000),
      "a ".repeat(40_000),
      "1".repeat(100_000),
      "x".repeat(2_000_000),
    ]) {
      const started = performance.now();
      expect(holdsContact(text), `${text.length} characters`).toBe(true);
      expect(performance.now() - started).toBeLessThan(50);
    }
    // at the limit the patterns still run (and a long run of letters is still quick there)
    const started = performance.now();
    expect(holdsContact("a".repeat(GUARD_MAX_INPUT))).toBe(false);
    expect(performance.now() - started).toBeLessThan(50);
  });
});

describe("the schema refuses a contact in a name (D7)", () => {
  const clone = () => JSON.parse(JSON.stringify(SAMPLE_VENUES[0]!.model));
  const WORDS = "a name cannot hold an email address or a phone number";

  it("in the venue, building, level, space, gate and fixture names and the free-text lines", () => {
    const m = clone();
    m.name = "Elite, mail sam@example.com";
    m.buildings[0].name = "Call 0501234567";
    m.buildings[0].levels[0].name = "Ground +971 50 123 4567";
    m.spaces[0].name = "Pitch, ring 050 123 4567";
    m.spaces[1].use = "Football, ask coach@example.com";
    m.gates[0].name = "Gate 0501234567";
    m.gates[0].note = "Ring 04 123 4567 on arrival";
    m.fixtures[0].name = "First aid, nurse@example.com";
    const r = parseVenueModel(m);
    expect(r.ok).toBe(false);
    const problems = r.ok ? [] : r.problems;
    for (const path of [
      "name",
      "buildings.0.name",
      "buildings.0.levels.0.name",
      "spaces.0.name",
      "spaces.1.use",
      "gates.0.name",
      "gates.0.note",
      "fixtures.0.name",
    ])
      expect(problems, path).toContain(`${path}: ${WORDS}`);
  });

  it("keeps names with a few digits valid", () => {
    const m = clone();
    m.name = "Al Ain 2";
    m.spaces[0].name = "Pitch 1";
    m.spaces[1].name = "Court 12";
    m.spaces[2].name = "Padel 2A";
    m.spaces[3].name = "5-a-side";
    expect(parseVenueModel(m).ok).toBe(true);
  });

  it("drops a spec key its kind does not declare on read and names it on write", () => {
    const m = clone();
    m.spaces[0].spec = { masts: 4, headcount: 40 };
    const read = parseVenueModel(m);
    expect(read.ok).toBe(true);
    expect(read.ok ? read.model.spaces[0]!.spec : null).toEqual({ masts: 4 });
    const write = validateForWrite(m);
    expect(write.ok).toBe(false);
    expect(write.ok ? "" : write.problems.join("\n")).toMatch(/spaces\.0\.spec\.headcount/);
    const clean = clone();
    expect(validateForWrite(clean).ok).toBe(true);
  });

  it("refuses a spec number outside 0 to 1000", () => {
    const m = clone();
    m.spaces[0].spec = { masts: 5000 };
    const r = parseVenueModel(m);
    expect(r.ok).toBe(false);
    expect(r.ok ? "" : r.problems.join("\n")).toMatch(/spaces\.0\.spec\.masts/);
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

  it("fails when a court's run-off crosses a path, and passes 3 m further away (E9)", () => {
    const m = clone();
    const padel1 = m.spaces.find((s: { id: string }) => s.id === "padel-1");
    padel1.rect = [48, 50, 20, 10]; // 48 to 68 m: the path p1 runs along x = 66.5
    const crossed = checkVenue(m).filter((x) => x.topic === "path");
    expect(crossed).toEqual([
      {
        topic: "path",
        level: "fail",
        spaceId: "padel-1",
        message: "Padel 1's run-off crosses the path p1",
      },
    ]);
    padel1.rect = [45, 50, 20, 10]; // 3 m back: 65 m, the path's edge is at 65.8 m
    expect(checkVenue(m).filter((x) => x.topic === "path")).toEqual([]);
  });

  it("says a path that comes up to a space and stops in it leads to it (warn, not fail)", () => {
    const m = clone();
    m.paths.push({
      id: "p9",
      width: 1,
      points: [
        [30, 80 - 4],
        [30, 60],
      ],
    });
    const hits = checkVenue(m).filter((x) => x.topic === "path" && x.message.includes("p9"));
    expect(hits.map((x) => x.level)).toEqual(["warn"]);
    expect(hits[0]!.message).toBe("The path p9 ends inside Pitch 2's run-off");
  });

  it("fails when a space stands on a gate's opening (E9)", () => {
    const m = clone();
    expect(checkVenue(m).filter((x) => x.topic === "gate")).toEqual([]);
    const pickup = m.spaces.find((s: { id: string }) => s.id === "pickup");
    pickup.rect = [100, 74, 15, 5]; // Gate A is 7 m wide, centred at x = 110.5 on the south edge
    const r = checkVenue(m).filter((x) => x.topic === "gate");
    expect(r).toEqual([
      {
        topic: "gate",
        level: "fail",
        spaceId: "pickup",
        message: "Pickup zone stands on the opening of Gate A",
      },
    ]);
  });

  it("fails when a path lies outside the plot or a gate runs past its edge (E9)", () => {
    const m = clone();
    m.paths.push({
      id: "p9",
      width: 1.4,
      points: [
        [10, 78],
        [150, 78],
      ],
    });
    m.gates[1].at = 79; // edge 3 is 78 m long; a 3.6 m gate centred at 79 runs past the end
    const fails = checkVenue(m)
      .filter((x) => x.level === "fail")
      .map((x) => x.message);
    expect(fails).toContain("The path p9 crosses the plot's edge");
    expect(fails).toContain("The gate Gate B runs past the end of its edge of the plot");
  });

  it("fails for a fixture inside a pitch and allows a mast on its edge or outside it (E9)", () => {
    const m = clone();
    const fixtures = (...at: [number, number][]) =>
      at.map((p, i) => ({ id: `fl-${i}`, kind: "floodlight", at: p }));
    // Pitch 2 is [4, 50, 40, 20]
    m.fixtures = fixtures([20, 60]);
    expect(checkVenue(m).filter((x) => x.topic === "fixture")).toEqual([
      {
        topic: "fixture",
        level: "fail",
        spaceId: "pitch-2",
        message: "The floodlight mast fl-0 stands inside Pitch 2",
      },
    ]);
    m.fixtures = fixtures([4, 60], [3, 60], [20, 49], [20, 71]);
    expect(checkVenue(m).filter((x) => x.topic === "fixture")).toEqual([]);
  });

  it("every sample venue has no fail (E9: its paths, gates and fixtures are placed right)", () => {
    for (const v of SAMPLE_VENUES) {
      const fails = checkVenue(v.model).filter((r) => r.level === "fail");
      expect(
        fails.map((r) => r.message),
        v.key,
      ).toEqual([]);
    }
  });
});
