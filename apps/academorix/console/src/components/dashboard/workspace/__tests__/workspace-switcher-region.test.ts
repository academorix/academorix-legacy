import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

/*
 * ACA-2872 r4 (CTO 30 Nov 2026): the academy switcher's rows no longer end in the combined region
 * chip (UAE flag + "UAE", its only words an aria-label inside the row's button). Under the role,
 * each row names two facts as sub-labels, in visible words:
 *   "Academy region"           the region's flag, then the country's full name (DataRegionLabel)
 *   "Personal data hosted in"  the map pin, then "Helsinki, Finland" (DataRegionHostingLabel)
 * Never a tooltip-only fact or a combined label; the lines wrap rather than truncate, so they stay
 * legible at phone width (ui.md "Flags", "Tooltips hold names, hints and shortcuts only").
 */

const read = (path: string) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), "utf8");
const src = read("../workspace-switcher.tsx");

function fn(name: string): string {
  const start = src.indexOf(`function ${name}(`);
  assert.ok(start >= 0, `${name} is declared`);
  const end = src.indexOf("\n}\n", start);
  return src.slice(start, end);
}

/** The academy row: the `<li>` the switcher draws per membership. */
function academyRow(): string {
  const start = src.indexOf("<li key={r.id}>");
  assert.ok(start >= 0, "the switcher draws one row per academy");
  return src.slice(start, src.indexOf("</li>", start));
}

test("each row names its region facts under the role, inside the row's text", () => {
  const row = academyRow();
  assert.match(row, /<RegionFacts id=\{r\.membership\.tenant\.dataRegion\} \/>/);
  // Inside the name column (before it closes), after the role line, not a trailing chip.
  const facts = row.indexOf("<RegionFacts");
  assert.ok(row.indexOf('t("console.workspace.roleConsole")') < facts, "after the role");
  assert.ok(facts < row.indexOf("<Mark"), "before the current mark");
  assert.doesNotMatch(row, /DataRegionChip|tooltip=\{false\}/);
});

test("'Academy region' and 'Personal data hosted in' are visible words, flag and pin beside them", () => {
  const facts = fn("RegionFacts");
  assert.match(facts, /\{t\("console\.settings\.organization\.academyRegion"\)\}/);
  assert.match(facts, /<DataRegionLabel region=\{region\} \/>/);
  assert.match(facts, /\{t\("dataRegion\.personalDataHostedIn"\)\}/);
  assert.match(facts, /<DataRegionHostingLabel region=\{region\} \/>/);
  // Region first, then hosting; each label's words come before its value.
  const order = [
    'organization.academyRegion")',
    "<DataRegionLabel",
    'personalDataHostedIn")',
    "<DataRegionHostingLabel",
  ].map((s) => facts.indexOf(s));
  assert.deepEqual(
    [...order].sort((a, b) => a - b),
    order,
  );
});

test("no tooltip, aria-label or truncation hides a fact; the lines wrap at phone width", () => {
  const facts = fn("RegionFacts");
  assert.doesNotMatch(facts, /Tooltip|aria-label|aria-hidden|sr-only|truncate/);
  assert.equal((facts.match(/flex flex-wrap/g) ?? []).length, 2, "each fact line wraps");
  // Theme tokens only: muted labels, foreground values; no raw colours.
  assert.match(facts, /text-muted/);
  assert.match(facts, /text-foreground/);
  assert.doesNotMatch(facts, /#[0-9a-f]{3,6}\b|rgb\(|oklch\(|text-(?:gray|slate|zinc)-/i);
});

test("an id the registry does not hold draws nothing; the chip is gone from the switcher", () => {
  const facts = fn("RegionFacts");
  assert.match(
    facts,
    /const region = id \? dataRegion\(id\) : undefined;\s*if \(!region\) return null;/,
  );
  assert.doesNotMatch(src, /DataRegionChip|useDataRegionChipLabel|dataRegion\.chipLabel/);
  assert.match(
    src,
    /import \{ DataRegionHostingLabel, DataRegionLabel \} from "@\/components\/platform\/data-region";/,
  );
});
