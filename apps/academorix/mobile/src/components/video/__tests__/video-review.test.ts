import { describe, expect, it } from "vitest";

import {
  canConfirmPick,
  confirmReason,
  initialPick,
  inHundred,
  metricConfidenceWord,
  newestMatchesFirst,
  numberReading,
  orderMetrics,
  sheetOptions,
  shownMetric,
  summaryCards,
  tracksToConfirm,
  type ReviewRosterEntry,
  type ReviewTrack,
} from "../video-review";

const track = (o: Partial<ReviewTrack> & { trackId: string }): ReviewTrack => ({
  role: "player",
  ours: true,
  shirtNumber: null,
  numberConfidence: 0,
  athleteId: null,
  suggestedAthleteId: null,
  confirmed: false,
  ...o,
});

const roster: ReviewRosterEntry[] = [
  { athleteId: "a1", name: "Faris Mansour", shirtNumber: 9, consented: true },
  { athleteId: "a2", name: "Hamad Al Ketbi", shirtNumber: 14, consented: true },
  { athleteId: "a3", name: "Ali Siddiqui", shirtNumber: 12, consented: true },
  { athleteId: "a4", name: "Theo Martin", shirtNumber: 4, consented: true },
  { athleteId: "a5", name: "Yousef Hamdan", shirtNumber: 14, consented: false },
  { athleteId: "a6", name: "Zed Bench", shirtNumber: null, consented: true },
];

describe("inHundred", () => {
  it("shows a confidence as whole numbers out of 100", () => {
    expect(inHundred(0.62)).toBe(62);
    expect(inHundred(0.855)).toBe(86);
  });
  it("clamps and survives bad input", () => {
    expect(inHundred(-1)).toBe(0);
    expect(inHundred(4)).toBe(100);
    expect(inHundred(Number.NaN)).toBe(0);
  });
});

describe("numberReading", () => {
  it("has none without a number", () => {
    expect(numberReading({ shirtNumber: null, numberConfidence: 0.99 })).toBe("none");
  });
  it("is clear from 85 in 100, fair from the threshold, unclear below it", () => {
    expect(numberReading({ shirtNumber: 14, numberConfidence: 0.9 })).toBe("clear");
    expect(numberReading({ shirtNumber: 14, numberConfidence: 0.85 })).toBe("clear");
    expect(numberReading({ shirtNumber: 14, numberConfidence: 0.7 })).toBe("fair");
    expect(numberReading({ shirtNumber: 14, numberConfidence: 0.62 })).toBe("unclear");
  });
  it("follows a stricter server threshold", () => {
    expect(numberReading({ shirtNumber: 14, numberConfidence: 0.8 }, 0.9)).toBe("unclear");
    expect(numberReading({ shirtNumber: 14, numberConfidence: 0.95 }, 0.9)).toBe("clear");
  });
});

describe("tracksToConfirm", () => {
  it("keeps our unconfirmed players, never the referee or the other side, by shirt number", () => {
    const list = tracksToConfirm([
      track({ trackId: "t5", shirtNumber: 14 }),
      track({ trackId: "t1", shirtNumber: 3 }),
      track({ trackId: "t2", shirtNumber: null }),
      track({ trackId: "t3", role: "referee", shirtNumber: 1 }),
      track({ trackId: "t4", ours: false, shirtNumber: 7 }),
      track({ trackId: "t6", shirtNumber: 8, confirmed: true }),
      track({ trackId: "t7", role: "goalkeeper", shirtNumber: 1 }),
    ]);
    expect(list.map((x) => x.trackId)).toEqual(["t7", "t1", "t5", "t2"]);
  });
  it("orders equal numbers by track id", () => {
    const list = tracksToConfirm([
      track({ trackId: "b", shirtNumber: 5 }),
      track({ trackId: "a", shirtNumber: 5 }),
    ]);
    expect(list.map((x) => x.trackId)).toEqual(["a", "b"]);
  });
  it("does not change its input", () => {
    const input = [
      track({ trackId: "b", shirtNumber: 5 }),
      track({ trackId: "a", shirtNumber: 2 }),
    ];
    tracksToConfirm(input);
    expect(input.map((x) => x.trackId)).toEqual(["b", "a"]);
  });
});

describe("confirmReason", () => {
  it("says by shirt number when the number was read well", () => {
    expect(confirmReason(track({ trackId: "x", shirtNumber: 14, numberConfidence: 0.9 }))).toBe(
      "number",
    );
    expect(confirmReason(track({ trackId: "x", shirtNumber: 14, numberConfidence: 0.7 }))).toBe(
      "number",
    );
  });
  it("says check this number when it is doubtful or missing", () => {
    expect(confirmReason(track({ trackId: "x", shirtNumber: 14, numberConfidence: 0.62 }))).toBe(
      "check",
    );
    expect(confirmReason(track({ trackId: "x", shirtNumber: null, numberConfidence: 0.9 }))).toBe(
      "check",
    );
  });
});

describe("sheetOptions", () => {
  it("puts the suggestion first, then the number's wearers, then the rest by number", () => {
    const options = sheetOptions({ shirtNumber: 14, suggestedAthleteId: "a4" }, roster);
    expect(options.map((o) => o.athleteId)).toEqual(["a4", "a2", "a1", "a3", "a6", "a5"]);
  });
  it("lists a player without consent last and never lets them be picked", () => {
    const options = sheetOptions({ shirtNumber: 14, suggestedAthleteId: null }, roster);
    const last = options[options.length - 1]!;
    expect(last).toMatchObject({ athleteId: "a5", pickable: false, numberMatch: true });
    expect(options.filter((o) => !o.pickable)).toHaveLength(1);
  });
  it("marks the number match and the suggestion", () => {
    const options = sheetOptions({ shirtNumber: 14, suggestedAthleteId: "a1" }, roster);
    expect(options.find((o) => o.athleteId === "a2")).toMatchObject({
      numberMatch: true,
      suggested: false,
    });
    expect(options.find((o) => o.athleteId === "a1")).toMatchObject({
      numberMatch: false,
      suggested: true,
    });
  });
  it("matches nobody by number when none was read", () => {
    const options = sheetOptions({ shirtNumber: null, suggestedAthleteId: null }, roster);
    expect(options.some((o) => o.numberMatch)).toBe(false);
  });
  it("orders by shirt number (no number last), then by name, when nothing matches", () => {
    const options = sheetOptions({ shirtNumber: null, suggestedAthleteId: null }, roster);
    expect(options.filter((o) => o.pickable).map((o) => o.athleteId)).toEqual([
      "a4",
      "a1",
      "a3",
      "a2",
      "a6",
    ]);
  });
});

describe("initialPick and canConfirmPick", () => {
  const options = sheetOptions({ shirtNumber: 14, suggestedAthleteId: "a2" }, roster);
  it("starts on the confirmed player, else the suggestion", () => {
    expect(initialPick({ athleteId: "a1", suggestedAthleteId: "a2" }, options)).toBe("a1");
    expect(initialPick({ athleteId: null, suggestedAthleteId: "a2" }, options)).toBe("a2");
  });
  it("never starts on a player who can't be picked", () => {
    expect(initialPick({ athleteId: "a5", suggestedAthleteId: "a5" }, options)).toBeNull();
    expect(initialPick({ athleteId: null, suggestedAthleteId: null }, options)).toBeNull();
  });
  it("confirms only a pickable player of the list", () => {
    expect(canConfirmPick("a2", options)).toBe(true);
    expect(canConfirmPick("a5", options)).toBe(false);
    expect(canConfirmPick("zzz", options)).toBe(false);
    expect(canConfirmPick(null, options)).toBe(false);
  });
});

describe("orderMetrics", () => {
  it("follows the board's order and keeps unknown metrics last, in server order", () => {
    const ordered = orderMetrics([
      { metric: "passes" },
      { metric: "other_b" },
      { metric: "top_speed_mps" },
      { metric: "other_a" },
      { metric: "sprints" },
      { metric: "distance_m" },
    ]);
    expect(ordered.map((m) => m.metric)).toEqual([
      "distance_m",
      "sprints",
      "top_speed_mps",
      "passes",
      "other_b",
      "other_a",
    ]);
  });
});

describe("shownMetric", () => {
  it("shows distance from 1,000 m in km with one decimal", () => {
    expect(shownMetric("distance_m", 3120)).toEqual({ value: 3.1, unit: "km", decimals: 1 });
    expect(shownMetric("distance_m", 2700)).toEqual({ value: 2.7, unit: "km", decimals: 1 });
  });
  it("keeps shorter distances in metres", () => {
    expect(shownMetric("distance_m", 640)).toMatchObject({ value: 640, unit: "m" });
  });
  it("shows top speed in km/h and counts as counts", () => {
    expect(shownMetric("top_speed_mps", 5.94)).toMatchObject({ unit: "km/h" });
    expect(shownMetric("sprints", 9)).toMatchObject({ value: 9, unit: "count" });
  });
});

describe("metricConfidenceWord", () => {
  it("says high from 85 in 100, else good", () => {
    expect(metricConfidenceWord(0.85)).toBe("high");
    expect(metricConfidenceWord(0.84)).toBe("good");
  });
});

describe("newestMatchesFirst and summaryCards", () => {
  const metric = { metric: "sprints", value: 1, confidence: 0.9, confident: true };
  const matches = [
    {
      matchId: "m1",
      approvedAt: "2026-10-31T10:00:00Z",
      athletes: [{ athleteId: "z", firstName: "Zayd", metrics: [metric] }],
    },
    {
      matchId: "m2",
      approvedAt: "2026-11-08T10:00:00Z",
      athletes: [
        { athleteId: "b", firstName: "Yara", metrics: [metric] },
        { athleteId: "a", firstName: "Adam", metrics: [metric] },
        { athleteId: "c", firstName: "Empty", metrics: [] },
      ],
    },
  ];
  it("lists the newest approval first, without changing its input", () => {
    expect(newestMatchesFirst(matches).map((m) => m.matchId)).toEqual(["m2", "m1"]);
    expect(matches.map((m) => m.matchId)).toEqual(["m1", "m2"]);
  });
  it("makes one card per child per match, newest first, children by name", () => {
    expect(summaryCards(matches).map((c) => `${c.match.matchId}:${c.athlete.firstName}`)).toEqual([
      "m2:Adam",
      "m2:Yara",
      "m1:Zayd",
    ]);
  });
  it("leaves out a child with no numbers", () => {
    expect(summaryCards(matches).some((c) => c.athlete.firstName === "Empty")).toBe(false);
  });
  it("has no cards for no matches", () => {
    expect(summaryCards([])).toEqual([]);
  });
});
