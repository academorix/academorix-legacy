import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { AttributeDef } from "@academorix/domain";

import {
  assessmentRecommendations,
  categoryComparison,
  placeAssessment,
  RECOMMENDATION_LIMIT,
  scoreReadings,
  type ScoreReading,
} from "../assessment-detail-model";

const attrs: AttributeDef[] = [
  { key: "pas", label: "Passing", type: "rating", group: "Skills" },
  { key: "dri", label: "Dribbling", type: "rating", group: "Skills" },
  { key: "pos", label: "Positioning", type: "rating", group: "Game", skillCategory: "tactical" },
  { key: "pac", label: "Pace", type: "rating", group: "Body", skillCategory: "physical" },
  { key: "sprint", label: "Sprint", type: "rating", group: "Body", lowerIsBetter: true },
  { key: "foot", label: "Foot", type: "select", group: "Body", options: ["left", "right"] },
];

const row = (id: string, assessedAt: string, sportKey: "football" | "tennis" = "football") => ({
  id,
  sportKey,
  assessedAt,
  values: {},
});

describe("placeAssessment", () => {
  const all = [
    row("a3", "2026-06-01T00:00:00Z"),
    row("t1", "2026-04-01T00:00:00Z", "tennis"),
    row("a1", "2026-02-01T00:00:00Z"),
    row("a2", "2026-04-01T00:00:00Z"),
  ];
  it("places an assessment in its own sport's history, oldest first", () => {
    const place = placeAssessment(all, "a2");
    assert.ok(place);
    assert.deepEqual(
      place.history.map((a) => a.id),
      ["a1", "a2", "a3"],
    );
    assert.equal(place.previous?.id, "a1");
    assert.equal(place.position, 2);
  });
  it("the first assessment has nothing before it", () => {
    const place = placeAssessment(all, "a1");
    assert.ok(place);
    assert.equal(place.previous, null);
    assert.equal(place.position, 1);
  });
  it("another sport's assessment is alone in its history", () => {
    const place = placeAssessment(all, "t1");
    assert.ok(place);
    assert.deepEqual(
      place.history.map((a) => a.id),
      ["t1"],
    );
  });
  it("an id that is not the athlete's finds nothing", () => {
    assert.equal(placeAssessment(all, "other"), null);
  });
});

describe("scoreReadings", () => {
  it("reads every rated attribute under all four categories against the one before", () => {
    const groups = scoreReadings(
      attrs,
      { values: { pas: 64, dri: 70, pos: 55, sprint: 12.1, foot: "left" } },
      { values: { pas: 60, dri: 72, pac: 68 } },
      { pas: 75, pos: 50 },
    );
    assert.deepEqual(
      groups.map((g) => g.category),
      ["technical", "tactical", "physical", "mental"],
    );
    const [technical, tactical, physical, mental] = groups;
    assert.ok(technical && tactical && physical && mental);
    // Lower-is-better times and selects never count.
    assert.deepEqual(
      technical.rows.map((r) => r.key),
      ["pas", "dri"],
    );
    const [pas, dri] = technical.rows;
    assert.ok(pas && dri);
    assert.equal(pas.change, 4);
    assert.equal(pas.trend, "improving");
    assert.equal(pas.gap, 11);
    assert.equal(dri.change, -2);
    assert.equal(dri.trend, "declining");
    assert.equal(dri.target, null);
    const [pos] = tactical.rows;
    assert.ok(pos);
    assert.equal(pos.previous, null);
    assert.equal(pos.trend, "insufficient");
    assert.equal(pos.gap, -5);
    // Rated before, left unrated now: no current value, no change.
    const [pac] = physical.rows;
    assert.ok(pac);
    assert.equal(pac.current, null);
    assert.equal(pac.previous, 68);
    assert.equal(pac.change, null);
    assert.equal(mental.rows.length, 0);
  });
  it("the first assessment reads no previous values", () => {
    const [technical] = scoreReadings(attrs, { values: { pas: 60 } }, null);
    assert.ok(technical);
    assert.ok(technical.rows.every((r) => r.previous === null && r.trend === "insufficient"));
  });
});

describe("categoryComparison", () => {
  it("averages current, previous and target per category and keeps both points", () => {
    const groups = scoreReadings(
      attrs,
      { values: { pas: 64, dri: 70 } },
      { values: { pas: 60, dri: 60 } },
      { pas: 80, dri: 70 },
    );
    const [technical, tactical] = categoryComparison(
      groups,
      "2026-06-01T00:00:00Z",
      "2026-02-01T00:00:00Z",
    );
    assert.ok(technical && tactical);
    assert.equal(technical.current, 67);
    assert.equal(technical.previous, 60);
    assert.equal(technical.target, 75);
    assert.equal(technical.trend, "improving");
    assert.deepEqual(
      technical.history.map((h) => h.value),
      [60, 67],
    );
    assert.equal(tactical.current, null);
    assert.equal(tactical.trend, "insufficient");
    assert.deepEqual(tactical.history, []);
  });
});

const reading = (over: Partial<ScoreReading> & Pick<ScoreReading, "key">): ScoreReading => ({
  label: over.key,
  category: "technical",
  current: null,
  previous: null,
  change: null,
  trend: "insufficient",
  target: null,
  gap: null,
  ...over,
});

describe("assessmentRecommendations", () => {
  it("puts drops first, then gaps to target, then unrated categories, then a strength", () => {
    const recs = assessmentRecommendations([
      {
        category: "technical",
        rows: [
          reading({ key: "a", current: 60, previous: 62, change: -2 }),
          reading({ key: "b", current: 50, previous: 58, change: -8, target: 70, gap: 20 }),
          reading({ key: "c", current: 66, target: 70, gap: 4 }),
          reading({ key: "d", current: 55, target: 75, gap: 20 }),
          reading({ key: "e", current: 81 }),
        ],
      },
      { category: "tactical", rows: [reading({ key: "f", category: "tactical" })] },
      { category: "mental", rows: [] },
    ]);
    assert.deepEqual(
      recs.map((r) =>
        r.kind === "rate_category" ? `${r.kind}:${r.category}` : `${r.kind}:${r.key}`,
      ),
      [
        "reverse_decline:b",
        "reverse_decline:a",
        "close_gap:d",
        "close_gap:c",
        "rate_category:tactical",
      ],
    );
    assert.equal(recs.length, RECOMMENDATION_LIMIT);
  });
  it("an attribute is listed once, under its most pressing reason", () => {
    const recs = assessmentRecommendations([
      {
        category: "technical",
        rows: [reading({ key: "a", current: 50, previous: 60, change: -10, target: 70, gap: 20 })],
      },
    ]);
    assert.deepEqual(
      recs.map((r) => r.kind),
      ["reverse_decline"],
    );
  });
  it("a passed target is not a gap; the strongest rating is offered to build on", () => {
    const recs = assessmentRecommendations([
      {
        category: "physical",
        rows: [
          reading({ key: "pac", category: "physical", current: 80, target: 75, gap: -5 }),
          reading({ key: "sta", category: "physical", current: 70 }),
        ],
      },
    ]);
    assert.equal(recs.length, 1);
    const [only] = recs;
    assert.ok(only && only.kind === "build_on_strength");
    assert.equal(only.key, "pac");
    assert.equal(only.current, 80);
  });
  it("nothing rated at all asks for each category the sport rates", () => {
    const recs = assessmentRecommendations([
      { category: "technical", rows: [reading({ key: "a" })] },
      { category: "tactical", rows: [] },
    ]);
    assert.deepEqual(recs, [{ kind: "rate_category", category: "technical" }]);
  });
});
