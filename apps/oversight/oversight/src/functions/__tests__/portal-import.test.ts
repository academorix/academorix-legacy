import assert from "node:assert/strict";
import { test } from "node:test";

import {
  importProblemsOf,
  PROBLEMS_SHOWN,
  refusesTheFile,
  shownProblems,
} from "../portal-import.function.ts";

const refusal = (details: object[]) => ({ code: "invalid_argument", details });

test("a refused file gives its problems with the row and the form's column", () => {
  const problems = importProblemsOf(
    refusal([
      { field: "importFileId", reason: "bad_header", row: 1, column: "girls" },
      { field: "importFileId", reason: "duplicate_rows", row: 7 },
      { field: "importFileId", reason: "out_of_period", row: 3, column: "period" },
    ]),
  );
  assert.deepEqual(problems, [
    { reason: "bad_header", row: 1, column: "girls" },
    { reason: "duplicate_rows", row: 7 },
    { reason: "out_of_period", row: 3, column: "period" },
  ]);
});

test("a column that could hold a person is never given back", () => {
  const [problem] = importProblemsOf(
    refusal([
      { field: "importFileId", reason: "names_not_accepted", row: 1, column: "Ahmed Al Mansoori" },
    ]),
  );
  assert.deepEqual(problem, { reason: "names_not_accepted", row: 1 });
  // Even a column that looks like one the form knows is dropped for a names refusal.
  const [again] = importProblemsOf(
    refusal([{ field: "importFileId", reason: "names_not_accepted", row: 1, column: "sport" }]),
  );
  assert.equal(again?.column, undefined);
});

test("a column of the file the form does not know is not shown", () => {
  const [problem] = importProblemsOf(
    refusal([{ field: "importFileId", reason: "bad_header", row: 1, column: "Sara Ali" }]),
  );
  assert.deepEqual(problem, { reason: "bad_header", row: 1 });
});

test("other refusals and odd rows give nothing a screen could mistake for the file", () => {
  assert.deepEqual(importProblemsOf(null), []);
  assert.deepEqual(importProblemsOf({ details: "x" }), []);
  assert.deepEqual(
    importProblemsOf(refusal([{ field: "athletes.total", reason: "totals_mismatch" }])),
    [],
  );
  assert.deepEqual(
    importProblemsOf(refusal([{ field: "importFileId", reason: "something_else", row: 2 }])),
    [],
  );
  const [odd] = importProblemsOf(
    refusal([{ field: "importFileId", reason: "duplicate_rows", row: -4 }]),
  );
  assert.deepEqual(odd, { reason: "duplicate_rows" });
  assert.equal(
    refusesTheFile(refusal([{ field: "importFileId", reason: "bad_header", row: 1 }])),
    true,
  );
  assert.equal(refusesTheFile(refusal([{ field: "staff.total" }])), false);
});

test("a long list shows the first problems and counts the rest", () => {
  const many = Array.from({ length: PROBLEMS_SHOWN + 3 }, (_, i) => ({
    reason: "duplicate_rows" as const,
    row: i + 2,
  }));
  const { shown, more } = shownProblems(many);
  assert.equal(shown.length, PROBLEMS_SHOWN);
  assert.equal(more, 3);
  assert.deepEqual(shownProblems(many.slice(0, 2)), { shown: many.slice(0, 2), more: 0 });
});
