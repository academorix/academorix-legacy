import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { normTable, PERFORMANCE_TESTS } from "@academorix/domain";

import { draftFromRows, draftKey, rowsFromDraft } from "../norm-draft";

const test = PERFORMANCE_TESTS.sprint_20m;

describe("norm table editor draft", () => {
  it("an untouched coded table saves as a reset (no rows)", () => {
    const draft = draftFromRows(test, normTable("sprint_20m"));
    assert.deepEqual(rowsFromDraft("sprint_20m", test, draft), { rows: [], bad: [], error: null });
  });

  it("saves only the edited row", () => {
    const coded = normTable("sprint_20m");
    const draft = draftFromRows(test, coded);
    const row = coded.find((r) => r.gender === "male" && r.age === 12)!;
    // A faster P90 still improves from P10 to P90.
    draft[draftKey("male", 12, "p90")] = (row.p90 - 0.1).toFixed(test.decimals);
    const out = rowsFromDraft("sprint_20m", test, draft);
    assert.equal(out.error, null);
    assert.deepEqual(
      out.rows.map((r) => [r.gender, r.age]),
      [["male", 12]],
    );
  });

  it("names cells that don't parse", () => {
    const draft = draftFromRows(test, normTable("sprint_20m"));
    draft[draftKey("female", 9, "p90")] = "fast";
    assert.deepEqual(rowsFromDraft("sprint_20m", test, draft).bad, [draftKey("female", 9, "p90")]);
  });

  it("rejects anchors that don't improve from P10 to P90", () => {
    const coded = normTable("sprint_20m");
    const draft = draftFromRows(test, coded);
    const row = coded.find((r) => r.gender === "male" && r.age === 10)!;
    // Lower is better for a sprint: a P90 slower than P10 is wrong.
    draft[draftKey("male", 10, "p90")] = (row.p10 + 1).toFixed(test.decimals);
    assert.match(rowsFromDraft("sprint_20m", test, draft).error ?? "", /smaller/);
  });
});
