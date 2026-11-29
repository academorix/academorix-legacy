import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { AttributeDef } from "@academorix/domain";

import { attributeBreakdown, gapToTarget, skillTargets } from "../skill-taxonomy-model";

const attrs = [
  { key: "pas", label: "Passing", type: "rating", group: "P" },
  { key: "pac", label: "Pace", type: "rating", group: "P", skillCategory: "physical" },
  { key: "time", label: "Time", type: "rating", group: "P", lowerIsBetter: true },
  { key: "pos", label: "Pos", type: "select", group: "P" },
] as unknown as AttributeDef[];

describe("attributeBreakdown", () => {
  it("groups rated attributes under all four categories and reads change", () => {
    const out = attributeBreakdown(
      attrs,
      [
        { assessedAt: "2026-02-01T00:00:00Z", values: { pas: 60, pac: 70 }, changed: [] },
        { assessedAt: "2026-05-01T00:00:00Z", values: { pas: 66, pac: 70 }, changed: ["pas"] },
      ],
      { pas: 75 },
    );
    assert.equal(out.length, 4);
    const tech = out[0]!.rows;
    assert.deepEqual(
      tech.map((r) => r.key),
      ["pas"],
    );
    assert.equal(tech[0]!.change, 6);
    assert.equal(tech[0]!.trend, "improving");
    assert.equal(tech[0]!.target, 75);
    assert.equal(tech[0]!.changedLast, true);
    assert.equal(out[2]!.rows[0]!.trend, "steady");
    assert.equal(out[1]!.rows.length, 0);
  });
  it("one assessment has no change", () => {
    const [t] = attributeBreakdown(attrs, [
      { assessedAt: "2026-02-01T00:00:00Z", values: { pas: 60 }, changed: [] },
    ]);
    assert.equal(t!.rows[0]!.trend, "insufficient");
    assert.equal(t!.rows[0]!.previous, null);
  });
});

describe("skillTargets", () => {
  it("takes active attribute goals with numbers only", () => {
    const t = (attribute: string | null, target: number | null) => ({ attribute, target });
    const g = (o: object) =>
      ({ status: "active", numbersHidden: false, target: t("pas", 80), ...o }) as never;
    assert.deepEqual(skillTargets([g({}), g({ status: "achieved" }), g({ numbersHidden: true })]), {
      pas: 80,
    });
    assert.deepEqual(skillTargets([g({ target: t(null, 3) })]), {});
  });
});

describe("gapToTarget", () => {
  it("is null without both, signed otherwise", () => {
    assert.equal(gapToTarget(null, 5), null);
    assert.equal(gapToTarget(60, 75), 15);
    assert.equal(gapToTarget(80, 75), -5);
  });
});
