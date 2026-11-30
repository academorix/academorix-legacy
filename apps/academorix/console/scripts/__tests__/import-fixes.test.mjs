#!/usr/bin/env node
/* T8 / T13: the import fixes, error grouping and the error file are pure. */
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  applyFix,
  normaliseDates,
  normaliseGender,
  normalisePhones,
  offeredFixes,
  removeDuplicateRows,
  trimSpaces,
} from "../../src/components/platform/import-fixes.ts";
import {
  errorFileCsv,
  errorFileRows,
  errorsToText,
  groupErrors,
  lineRanges,
} from "../../src/components/platform/import-errors.ts";
import {
  applyMapping,
  columnKeys,
  mappedLineRows,
  rowsToCsv,
} from "../../src/components/platform/import-csv.ts";

const keys = ["first_name", "date_of_birth", "gender", "guardian_phone"];

test("trim removes outer and doubled spaces and leaves the header", () => {
  const r = trimSpaces(
    [
      [" first_name ", "a", "b", "c"],
      ["  Jo   Doe ", " x", "y ", ""],
    ],
    keys,
  );
  assert.deepEqual(r.rows, [
    [" first_name ", "a", "b", "c"],
    ["Jo Doe", "x", "y", ""],
  ]);
  assert.equal(r.changed, 3);
});

test("dates become ISO; ambiguous ones read day-first unless the column is mixed", () => {
  const rows = [
    keys,
    ["a", "31/01/2014", "", ""],
    ["b", "03.04.2015", "", ""],
    ["c", "2016/5/6", "", ""],
    ["d", "31/02/2014", "", ""],
  ];
  const r = normaliseDates(rows, keys);
  assert.deepEqual(
    r.rows.slice(1).map((x) => x[1]),
    ["2014-01-31", "2015-04-03", "2016-05-06", "31/02/2014"],
  );
  const mixed = normaliseDates(
    [keys, ["a", "03/04/2015", "", ""], ["b", "04/25/2015", "", ""]],
    keys,
  );
  assert.deepEqual(
    mixed.rows.slice(1).map((x) => x[1]),
    ["03/04/2015", "2015-04-25"],
  );
});

test("gender words map to male / female; unknown words stay", () => {
  const r = normaliseGender(
    [keys, ["a", "", "M", ""], ["b", "", "Girl", ""], ["c", "", "ذكر", ""], ["d", "", "other", ""]],
    keys,
  );
  assert.deepEqual(
    r.rows.slice(1).map((x) => x[2]),
    ["male", "female", "male", "other"],
  );
});

test("phones lose punctuation and 00 becomes +", () => {
  const r = normalisePhones(
    [
      keys,
      ["a", "", "", "00971 50-123.4567"],
      ["b", "", "", "+971 (50) 123 4567"],
      ["c", "", "", "call me"],
      ["d", "", "", "12"],
    ],
    keys,
  );
  assert.deepEqual(
    r.rows.slice(1).map((x) => x[3]),
    ["+971501234567", "+971501234567", "call me", "12"],
  );
});

test("exact duplicate rows are removed, the first stays", () => {
  const r = removeDuplicateRows(
    [keys, ["a", "1", "m", "p"], ["A", "1", "m", "p "], ["b", "1", "m", "p"]],
    keys,
  );
  assert.equal(r.changed, 1);
  assert.deepEqual(
    r.rows.map((x) => x[0]),
    ["first_name", "a", "b"],
  );
});

test("only fixes that relate to the errors and change something are offered", () => {
  const rows = [keys, [" a", "1/2/2014", "M", "p"]];
  const offered = offeredFixes(rows, keys, new Set(["gender"]), true).map((f) => f.id);
  assert.deepEqual(offered, ["trim", "gender"]);
  assert.deepEqual(offeredFixes(rows, keys, new Set(), false), []);
  assert.equal(applyFix("dates", rows, keys).rows[1][1], "2014-02-01");
});

const rows = [
  { line: 2, errors: [{ field: "team", message: "Team U11 has no season" }] },
  {
    line: 3,
    errors: [
      { field: "team", message: "Team U11 has no season" },
      { field: "gender", message: "bad" },
    ],
  },
  { line: 4, errors: [{ field: "team", message: "Team U11 has no season" }] },
  { line: 6, errors: [{ message: "x, y" }] },
];

test("identical errors group, largest first, with line ranges", () => {
  const g = groupErrors(rows);
  assert.equal(g[0].count, 3);
  assert.deepEqual(g[0].lines, [2, 3, 4]);
  assert.equal(g.length, 3);
  assert.equal(lineRanges([1, 2, 3, 5, 7, 8]), "1-3, 5, 7-8");
  assert.equal(
    errorsToText(g, (x, l) => `${x.count}|${x.message}|${l}`).split("\n")[0],
    "3|Team U11 has no season|2-4",
  );
});

test("the error file holds row, column, value and message, quoted and formula-safe", () => {
  const values = { "3:gender": "=cmd" };
  const r = errorFileRows(
    [
      { line: 3, errors: [{ field: "gender", message: "bad, really" }] },
      { line: 2, errors: [{ message: "whole row" }] },
    ],
    (line, field) => values[`${line}:${field}`] ?? "",
  );
  assert.deepEqual(r[1], { line: 3, column: "gender", value: "=cmd", message: "bad, really" });
  assert.equal(r[0].value, "");
  assert.equal(r[0].line, 2);
  const csv = errorFileCsv(r, ["Row", "Column", "Value", "What is wrong"]);
  assert.equal(csv.split("\r\n")[2], `3,gender,'=cmd,"bad, really"`);
});

test("errors that differ only by the quoted value share one group", () => {
  const g = groupErrors([
    { line: 2, errors: [{ field: "gender", message: '"Boy " isn\'t a gender' }] },
    { line: 5, errors: [{ field: "gender", message: '"x" isn\'t a gender' }] },
    { line: 7, errors: [{ field: "team", message: '"x" isn\'t a gender' }] },
  ]);
  assert.equal(g.length, 2);
  assert.equal(g[0].message, '"…" isn\'t a gender');
  assert.equal(g[0].count, 2);
  assert.equal(g[1].message, '"x" isn\'t a gender');
});

test("mapped CSV lines lead back to the file's rows, across line breaks in cells", () => {
  const fields = [
    { key: "name", label: "Name" },
    { key: "note", label: "Note" },
  ];
  const mapping = { name: 1, note: 0 };
  const fileRows = [
    ["Note", "Name"],
    ["one\ntwo", "A"],
    ["", "B"],
  ];
  const csv = applyMapping(fileRows, fields, mapping);
  const lines = mappedLineRows(fileRows, fields, mapping);
  // B sits on line 4 of the mapped CSV (the note above it spans two lines).
  assert.deepEqual(
    [...lines],
    [
      [2, 1],
      [4, 2],
    ],
  );
  assert.equal(csv.split("\r\n").length, 3);
  assert.deepEqual(columnKeys(["Note", "Name", "Extra"], fields, mapping), ["note", "name", ""]);
  assert.equal(rowsToCsv([["a,b", "c"]]), '"a,b",c');
});
