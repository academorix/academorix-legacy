#!/usr/bin/env node
/* Header scope switcher + language combobox rows: order, grouping, search (2026-11 shell review). */
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  filterScopeRows,
  scopeSwitcherRows,
} from "../../src/components/dashboard/pickers/scope-rows.ts";
import { filterLanguages, languageRows } from "../../src/components/platform/language-rows.ts";

const opt = (id, label, level, levelLabel, path, context = null) => ({
  id,
  label,
  level,
  levelLabel,
  path,
  context,
});

const options = [
  opt("b2", "Marina", "branch", "Branch", "o1.r1.b2", "Elite Sport › Dubai"),
  opt("r1", "Dubai", "region", "Region", "o1.r1", "Elite Sport"),
  opt(null, "All branches", null, null, null),
  opt("o1", "Elite Sport", "organisation", "Organisation", "o1"),
  opt("b10", "Branch 10", "branch", "Branch", "o1.r1.b10", "Elite Sport › Dubai"),
  opt("b1", "Al Ain", "branch", "Branch", "o1.r1.b1", "Elite Sport › Dubai"),
  opt("b9", "Branch 9", "branch", "Branch", "o1.r1.b9", "Elite Sport › Dubai"),
];

test("All first, then levels top-down, each A-Z (numbers in order)", () => {
  const rows = scopeSwitcherRows(options, "en");
  assert.deepEqual(
    rows.map((r) => r.id),
    ["all", "o1", "r1", "b1", "b9", "b10", "b2"],
  );
  assert.deepEqual(
    [...new Set(rows.map((r) => r.group))],
    [undefined, "Organisation", "Region", "Branch"],
  );
});

test("level words are the tenant's, never hard-coded", () => {
  const renamed = options.map((o) =>
    o.levelLabel === "Branch" ? { ...o, levelLabel: "Club" } : o,
  );
  assert.ok(scopeSwitcherRows(renamed, "en").some((r) => r.group === "Club"));
});

test("typing narrows many branches by name, level or parent trail", () => {
  const rows = scopeSwitcherRows(options, "en");
  assert.deepEqual(
    filterScopeRows(rows, "al ain").map((r) => r.id),
    ["b1"],
  );
  // "dubai" is the region itself and the trail of its four branches.
  assert.equal(filterScopeRows(rows, "dubai").length, 5);
  assert.equal(filterScopeRows(rows, "  ").length, rows.length);
  assert.equal(filterScopeRows(rows, "zzz").length, 0);
});

test("languages show their own script, English name second, and search all three", () => {
  const rows = languageRows([
    { code: "en", label: "English", nativeLabel: "English" },
    { code: "ar", label: "Arabic", nativeLabel: "العربية" },
    { code: "ru", label: "Russian", nativeLabel: "Русский", beta: true },
  ]);
  assert.deepEqual(
    rows.map((r) => [r.id, r.label, r.description, r.beta]),
    [
      ["en", "English", "English", false],
      ["ar", "العربية", "Arabic", false],
      ["ru", "Русский", "Russian", true],
    ],
  );
  assert.deepEqual(
    filterLanguages(rows, "arab").map((r) => r.id),
    ["ar"],
  );
  assert.deepEqual(
    filterLanguages(rows, "русс").map((r) => r.id),
    ["ru"],
  );
  assert.deepEqual(
    filterLanguages(rows, "RU").map((r) => r.id),
    ["ru"],
  );
});
