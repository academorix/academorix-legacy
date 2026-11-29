import assert from "node:assert/strict";
import { test } from "node:test";

import { historyCheckRow } from "../history-import-model";

test("a session row reads title, then team and start", () => {
  const r = historyCheckRow(
    "sessions",
    {
      line: 2,
      raw: { title: "Practice", team: "U10", start: "2024-01-05" },
      errors: [],
      exists: false,
    },
    "skipped",
  );
  assert.equal(r.label, "Practice");
  assert.equal(r.detail, "U10 · 2024-01-05");
  assert.deepEqual(r.warnings, []);
});

test("a session row without a title falls back to its external id", () => {
  const r = historyCheckRow(
    "sessions",
    { line: 3, raw: { external_id: "x1" }, errors: [], exists: false },
    "s",
  );
  assert.equal(r.label, "x1");
  assert.equal(r.detail, undefined);
});

test("an attendance row reads the athlete, then session id and status; an existing one warns", () => {
  const r = historyCheckRow(
    "attendance",
    {
      line: 4,
      raw: { athlete: "Sam", external_id: "x1", status: "present" },
      errors: [{ field: "status", message: "bad" }],
      exists: true,
    },
    "skipped",
  );
  assert.equal(r.label, "Sam");
  assert.equal(r.detail, "x1 · present");
  assert.deepEqual(r.warnings, ["skipped"]);
  assert.equal(r.errors.length, 1);
});
