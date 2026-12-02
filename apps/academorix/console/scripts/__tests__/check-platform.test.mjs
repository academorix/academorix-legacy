#!/usr/bin/env node
/*
 * The console platform check's table rule (scripts/check-platform.mjs), ACA-776 follow-up (CTO 30 Nov):
 * the stocktake count sheet is exempt only inside its marked data-entry region (apps/academorix/docs/src/internal/standards/ui.md
 * 5g.7), never as a whole file. Another raw or HeroUI table anywhere else in that file still fails,
 * as do a missing, unpaired or stray marker. The real stocktakes-view.tsx is read so the test follows
 * the file as it changes. The same holds for the Development performance view's results grid
 * (ACA-2902): it left the whole-file exemption and is listed under dataEntry like the stocktake sheet.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { dataEntry, findPlatformProblems, splitDataEntryRegions } from "../check-platform.mjs";

const STOCKTAKES = "src/components/dashboard/inventory/stocktakes-view.tsx";
const real = readFileSync(new URL(`../../${STOCKTAKES}`, import.meta.url), "utf8");
const PERFORMANCE = "src/components/dashboard/development/performance-view.tsx";
const performance = readFileSync(new URL(`../../${PERFORMANCE}`, import.meta.url), "utf8");
const BEGIN = "{/* check-platform: data-entry-table begin */}";
const END = "{/* check-platform: data-entry-table end */}";
const tableRule = (rel, text) => findPlatformProblems(rel, text).filter((p) => p.rule === "table");

const rawTable = `
function ExtraFigures() {
  return (
    <table>
      <tbody>
        <tr><td>1</td></tr>
      </tbody>
    </table>
  );
}
`;
const herouiTable = `
function ExtraList() {
  return (
    <Table>
      <Table.ScrollContainer>
        <Table.Content aria-label="Extra" />
      </Table.ScrollContainer>
    </Table>
  );
}
`;

test("the stocktake sheet passes with its table inside the marked region", () => {
  assert.deepEqual(findPlatformProblems(STOCKTAKES, real), []);
  assert.ok(dataEntry.includes(STOCKTAKES));
});

test("the marked regions hold every HeroUI Table use in the stocktake file", () => {
  const { inside, outside, errors } = splitDataEntryRegions(real);
  assert.deepEqual(errors, []);
  assert.equal(inside.length, 2);
  assert.match(inside.join("\n"), /<Table variant="secondary">/);
  assert.match(inside.join("\n"), /function SheetRow\(/);
  assert.match(inside.join("\n"), /function TotalsRow\(/);
  assert.doesNotMatch(outside, /<\/?Table[\s.>/]|(?<![\w.])Table\.[A-Z]/);
  // The stocktake list outside the region is still the shared ResourceTable.
  assert.match(outside, /<ResourceTable/);
});

test("the performance results grid passes with its table inside the marked region (ACA-2902)", () => {
  assert.deepEqual(findPlatformProblems(PERFORMANCE, performance), []);
  assert.ok(dataEntry.includes(PERFORMANCE));
  const { inside, outside, errors } = splitDataEntryRegions(performance);
  assert.deepEqual(errors, []);
  assert.equal(inside.length, 2);
  assert.match(inside.join("\n"), /<Table variant="secondary">/);
  assert.match(inside.join("\n"), /function ResultRow\(/);
  assert.match(inside.join("\n"), /function TotalsRow\(/);
  assert.doesNotMatch(outside, /<\/?Table[\s.>/]|(?<![\w.])Table\.[A-Z]/);
  assert.doesNotMatch(performance, /<table[\s>]/);
});

test("the performance view is no longer exempt as a whole file", () => {
  // Without its markers the file fails like any other screen, and a raw table or a HeroUI Table
  // outside the marked region fails too.
  const unmarked = performance.replaceAll(
    /\{?\/\*\s*check-platform:\s*data-entry-table\s+(begin|end)\s*\*\/\}?/g,
    "",
  );
  assert.notEqual(unmarked, performance);
  assert.match(tableRule(PERFORMANCE, unmarked)[0].why, /no data-entry-table region/);
  assert.match(tableRule(PERFORMANCE, performance + rawTable)[0].why, /raw <table>/);
  assert.match(
    tableRule(PERFORMANCE, performance + herouiTable)[0].why,
    /outside the marked data-entry-table region/,
  );
});

test("another raw <table> in the stocktake file still fails", () => {
  const problems = tableRule(STOCKTAKES, real + rawTable);
  assert.equal(problems.length, 1);
  assert.match(problems[0].why, /raw <table>/);
});

test("a raw <table> inside a marked region fails too (5g.7: the HeroUI Table only)", () => {
  const marked =
    real +
    `\n/* check-platform: data-entry-table begin */${rawTable}/* check-platform: data-entry-table end */\n`;
  const problems = tableRule(STOCKTAKES, marked);
  assert.equal(problems.length, 1);
  assert.match(problems[0].why, /raw <table>/);
});

test("another HeroUI Table outside the marked region fails", () => {
  const problems = tableRule(STOCKTAKES, real + herouiTable);
  assert.equal(problems.length, 1);
  assert.match(problems[0].why, /outside the marked data-entry-table region/);
});

test("a Table.Row used outside the region fails", () => {
  const stray = `\nfunction StrayRow() {\n  return <Table.Row id="x" />;\n}\n`;
  const problems = tableRule(STOCKTAKES, real + stray);
  assert.equal(problems.length, 1);
  assert.match(problems[0].why, /outside the marked/);
});

test("without its markers the stocktake file fails like any other screen", () => {
  const unmarked = real.replaceAll(
    /\{?\/\*\s*check-platform:\s*data-entry-table\s+(begin|end)\s*\*\/\}?/g,
    "",
  );
  assert.notEqual(unmarked, real);
  const problems = tableRule(STOCKTAKES, unmarked);
  assert.equal(problems.length, 1);
  assert.match(problems[0].why, /no data-entry-table region/);
});

test("an unpaired marker fails and exempts nothing", () => {
  const last = real.lastIndexOf("/* check-platform: data-entry-table end */");
  assert.ok(last > 0);
  const unpaired =
    real.slice(0, last) + real.slice(last + "/* check-platform: data-entry-table end */".length);
  const problems = tableRule(STOCKTAKES, unpaired);
  assert.equal(problems.length, 1);
  assert.match(problems[0].why, /begin marker without an end/);

  const endFirst = `${END}\n${real}`;
  assert.match(tableRule(STOCKTAKES, endFirst)[0].why, /end marker without a begin/);

  const nested = real.replace(BEGIN, `${BEGIN}\n${BEGIN}`);
  assert.match(tableRule(STOCKTAKES, nested)[0].why, /begin marker inside another region/);
});

test("a renamed Table import fails in the data-entry file", () => {
  const renamed = real.replace(
    /import \{ Button, Input, Label, Switch, Table, TextField \} from "@heroui\/react";/,
    'import { Button, Input, Label, Switch, Table, Table as Grid, TextField } from "@heroui/react";',
  );
  assert.notEqual(renamed, real);
  const problems = tableRule(STOCKTAKES, renamed);
  assert.equal(problems.length, 1);
  assert.match(problems[0].why, /imported under another name/);
});

test("the markers exempt nothing in a file that is not listed", () => {
  const other = "src/components/dashboard/inventory/other-view.tsx";
  const problems = tableRule(other, real);
  assert.ok(problems.some((p) => /not listed in dataEntry/.test(p.why)));
  assert.ok(
    problems.some((p) => p.why === ""),
    "the table itself still fails the plain rule",
  );

  // A stray marker alone (no table at all) fails too.
  const strayOnly = `export const x = 1;\n/* check-platform: data-entry-table begin */\n/* check-platform: data-entry-table end */\n`;
  assert.equal(tableRule(other, strayOnly).length, 1);
});

test("the rest of the rules are unchanged", () => {
  const screen = "src/components/dashboard/some-view.tsx";
  const imp = 'import { Table } from "@heroui/react";\n';
  assert.equal(tableRule(screen, imp).length, 1);
  assert.equal(tableRule(screen, "<table>\n").length, 1);
  assert.deepEqual(tableRule("src/components/dashboard/crud/resource-table.tsx", imp), []);
  assert.deepEqual(tableRule("src/components/platform/summary-table.tsx", "<table>\n"), []);
  assert.deepEqual(
    findPlatformProblems(screen, 'import { toast } from "@heroui/react";\n').map((p) => p.rule),
    ["toast"],
  );
  assert.deepEqual(
    findPlatformProblems(screen, 'const c = "#ff00aa";\n').map((p) => p.rule),
    ["hex"],
  );
  assert.deepEqual(findPlatformProblems("src/functions/api.function.ts", "fetch(url);\n"), []);
  assert.deepEqual(
    findPlatformProblems(screen, "fetch(url);\n").map((p) => p.rule),
    ["fetch"],
  );
  assert.deepEqual(findPlatformProblems(screen, "const ok = 1;\n"), []);
});

test("dataEntry lists exact files, never a folder", () => {
  for (const path of dataEntry) assert.match(path, /^src\/.+\.tsx$/);
});
