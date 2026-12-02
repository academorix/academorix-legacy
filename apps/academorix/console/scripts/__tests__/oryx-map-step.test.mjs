#!/usr/bin/env node
/*
 * MS-2b (ACA-658): the athletes import's Map step against the headers of the Oryx rehearsal file
 * and of the preparation helper's output: every column finds its field without a manual step,
 * every required field is mapped, and a label-style header ("First name") maps the same way.
 * Made-up rows only (the rehearsal's example.test families). The field list and labels are the
 * ones the console builds (domain IMPORT_COLUMNS, en catalogue), read from their sources so the
 * test fails when either moves.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { athletesCsv } from "../../../../../packages/academorix/cli/src/core/scripts/deploy/oryx-import-rehearsal.script.mjs";
import {
  parseCsv,
  prepare,
} from "../../../../../packages/academorix/cli/src/core/scripts/deploy/oryx-prepare-athletes.script.mjs";
import {
  autoMap,
  isAutoMapping,
  matchSummary,
  missingRequired,
} from "../../src/components/platform/import-csv.ts";

const root = fileURLToPath(new URL("../../../../../", import.meta.url));
const read = (p) => readFileSync(`${root}${p}`, "utf8");

/** The domain's column lists, read from the source (plain node cannot load the TypeScript package). */
const drafts = read("packages/academorix/domain/src/core/people/athlete-drafts.ts");
const list = (name) => {
  const m = new RegExp(`export const ${name}[^=]*=\\s*\\[([^\\]]*)\\]`).exec(drafts);
  assert.ok(m, `${name} not found in athlete-drafts.ts`);
  return [...m[1].matchAll(/"([a-z_]+)"/g)].map((x) => x[1]);
};
const COLUMNS = list("IMPORT_COLUMNS");
const REQUIRED = list("REQUIRED_IMPORT_COLUMNS");

const en = JSON.parse(read("packages/figentra/i18n/assets/lang/en.json"));
const fields = COLUMNS.map((key) => {
  const label = en[`console.athletes.import.field.${key}`];
  assert.ok(label, `console.athletes.import.field.${key} is missing in en.json`);
  return { key, label, required: REQUIRED.includes(key) };
});

const headerOf = (csv) => parseCsv(csv)[0];

test("the rehearsal's athletes header maps every column with no manual step", () => {
  const headers = headerOf(athletesCsv());
  const m = autoMap(headers, fields);
  assert.deepEqual(
    missingRequired(fields, m).map((f) => f.key),
    [],
  );
  for (const h of headers) {
    const key = h.trim();
    assert.ok(m[key] >= 0, `${key} was not matched to a field`);
    assert.equal(headers[m[key]], h);
  }
  assert.ok(isAutoMapping(headers, fields, m));
  const s = matchSummary(headers, fields, m);
  assert.deepEqual(s.unusedColumns, []);
  // The one field the Oryx file does not carry is the optional athlete ID.
  assert.deepEqual(
    s.unmatched.map((f) => f.key),
    ["id"],
  );
});

test("the helper's output keeps the header, so the Map step is the same after it", () => {
  const rows = parseCsv(athletesCsv({ genderStandIn: false }));
  const headers = prepare(rows).rows[0];
  assert.deepEqual(headers, rows[0]);
  const m = autoMap(headers, fields);
  assert.deepEqual(
    missingRequired(fields, m).map((f) => f.key),
    [],
  );
});

test("a label-style header from a spreadsheet maps by the label, and extra columns are left out", () => {
  const headers = [
    "First name",
    "Last name",
    "Date of birth",
    "Gender",
    "Guardian email",
    "Team",
    "Notes",
  ];
  const m = autoMap(headers, fields);
  assert.deepEqual(m.first_name, 0);
  assert.deepEqual(m.guardian_email, 4);
  assert.deepEqual(
    missingRequired(fields, m).map((f) => f.key),
    [],
  );
  assert.deepEqual(matchSummary(headers, fields, m).unusedColumns, [6]);
});

test("a file without a required column is flagged, never guessed", () => {
  const headers = ["first_name", "last_name", "date_of_birth", "team"];
  assert.deepEqual(
    missingRequired(fields, autoMap(headers, fields)).map((f) => f.key),
    ["gender"],
  );
});
