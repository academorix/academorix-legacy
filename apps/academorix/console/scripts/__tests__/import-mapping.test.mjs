#!/usr/bin/env node
/* Spec 056 §11: the import drawer's Map step — header matching and the re-keyed CSV. */
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  applyMapping,
  autoMap,
  missingRequired,
} from "../../src/components/platform/import-csv.ts";

const fields = [
  { key: "first_name", label: "First name", required: true },
  { key: "team", label: "Team" },
];

test("headers match by key or label; missing required fields are flagged", () => {
  assert.deepEqual(autoMap(["Team", "First name"], fields), { first_name: 1, team: 0 });
  const m = autoMap(["Team"], fields);
  assert.deepEqual(
    missingRequired(fields, m).map((f) => f.key),
    ["first_name"],
  );
});

test("the file is re-keyed, unmapped columns dropped, cells quoted", () => {
  const rows = [
    ["Name", "Extra", "Squad"],
    ["Doe, Jo", "x", "U12"],
  ];
  assert.equal(
    applyMapping(rows, fields, { first_name: 0, team: 2 }),
    'first_name,team\r\n"Doe, Jo",U12',
  );
  assert.equal(applyMapping(rows, fields, { first_name: 0, team: -1 }), 'first_name\r\n"Doe, Jo"');
});

test("the match summary splits automatic, manual and unmatched fields", async () => {
  const { matchSummary, isAutoMapping } =
    await import("../../src/components/platform/import-csv.ts");
  const headers = ["Team", "First name", "Notes"];
  const auto = autoMap(headers, fields);
  const s = matchSummary(headers, fields, auto);
  assert.deepEqual(
    s.auto.map((f) => f.key),
    ["first_name", "team"],
  );
  assert.deepEqual(s.unusedColumns, [2]);
  assert.equal(isAutoMapping(headers, fields, auto), true);
  const changed = { ...auto, team: 2 };
  assert.equal(isAutoMapping(headers, fields, changed), false);
  assert.deepEqual(
    matchSummary(headers, fields, changed).manual.map((f) => f.key),
    ["team"],
  );
  assert.deepEqual(
    matchSummary(headers, fields, { first_name: 1, team: -1 }).unmatched.map((f) => f.key),
    ["team"],
  );
});
