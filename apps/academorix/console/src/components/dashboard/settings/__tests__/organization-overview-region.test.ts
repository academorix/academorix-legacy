import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { dataRegion, dataRegionHosting, dataRegionName } from "@academorix/domain";

/*
 * ACA-2872 r4 (CTO 30 Nov 2026): the organization overview's academies table no longer shows the
 * combined region chip beside each name (UAE flag + "UAE", while the data is in Qatar). Like the
 * academies table on the same page (r3), it names two facts, each in its own column:
 *   "Academy region"           the region's flag, then the country's full name (DataRegionLabel)
 *   "Personal data hosted in"  the map pin, then "Helsinki, Finland" (DataRegionHostingLabel)
 * The flag and the pin are decorative; the visible words are each cell's accessible text.
 */

const read = (path: string) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), "utf8");
const src = read("../organization-overview.tsx");

/** The rollup table's columns: from `const columns` in the overview card to its closing `];`. */
function overviewColumns(): string {
  const card = src.indexOf("export function OrganizationOverviewCard(");
  assert.ok(card >= 0, "OrganizationOverviewCard is declared");
  const start = src.indexOf("const columns", card);
  const end = src.indexOf("\n  ];", start);
  assert.ok(start > card && end > start, "the overview declares its columns");
  return src.slice(start, end);
}

/** One column object, by its id. */
function column(id: string): string {
  const cols = overviewColumns();
  const start = cols.indexOf(`id: "${id}",`);
  assert.ok(start >= 0, `column ${id} exists`);
  const end = cols.indexOf("\n    },", start);
  return cols.slice(start, end);
}

test("the academy column is the name alone: no chip, flag or hosting words", () => {
  const name = column("name");
  assert.match(name, /\{r\.name\}/);
  assert.doesNotMatch(name, /DataRegion|dataRegion|aria-label/);
});

test("'Academy region': the region's flag, then the country's full name", () => {
  const col = column("region");
  assert.match(col, /header: t\("console\.settings\.organization\.academyRegion"\)/);
  assert.match(col, /const region = dataRegion\(r\.dataRegion\);/);
  assert.match(col, /<DataRegionLabel region=\{region\} \/>/);
  assert.doesNotMatch(col, /aria-label|Tooltip/);
  const uae = dataRegion("uae");
  assert.ok(uae);
  assert.equal(dataRegionName(uae, "en"), "United Arab Emirates");
});

test("'Personal data hosted in': the map pin, then Helsinki, Finland, by the shared hosting label", () => {
  const col = column("hosting");
  assert.match(col, /header: t\("dataRegion\.personalDataHostedIn"\)/);
  assert.match(col, /<DataRegionHostingLabel region=\{region\} \/>/);
  assert.doesNotMatch(col, /aria-label|Tooltip/);
  // Not forked: the card draws no pin, flag or hosting words of its own.
  assert.doesNotMatch(src, /\bMapPin\b|dataRegionHosting\(|country-flag-icons/);
  const uae = dataRegion("uae");
  assert.ok(uae);
  assert.equal(dataRegionHosting(uae, "en")?.name, "Helsinki, Finland");
});

test("the columns run name, region, hosting; the chip and its combined label are gone", () => {
  const cols = overviewColumns();
  const order = ["name", "region", "hosting", "athletes"].map((id) => cols.indexOf(`id: "${id}",`));
  assert.deepEqual(
    [...order].sort((a, b) => a - b),
    order,
  );
  assert.doesNotMatch(src, /DataRegionChip|useDataRegionChipLabel|dataRegion\.chipLabel/);
});
