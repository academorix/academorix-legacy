#!/usr/bin/env node
/* Spec 056 §15: "use the right age group" rewrites one cell of the pasted CSV. */
import assert from "node:assert/strict";
import { test } from "node:test";

import { withCsvCell } from "../src/components/dashboard/athletes/import-csv.ts";

test("replaces the team cell on a line", () => {
  const csv = "first_name,team\nRami,U10 Boys\nJad,U10 Boys";
  assert.equal(
    withCsvCell(csv, 3, "team", "U12, Reds"),
    'first_name,team\nRami,U10 Boys\nJad,"U12, Reds"',
  );
});

test("adds the column when the header lacks it", () => {
  assert.equal(withCsvCell("first_name\nRami", 2, "team", "U12"), "first_name,team\nRami,U12");
});
