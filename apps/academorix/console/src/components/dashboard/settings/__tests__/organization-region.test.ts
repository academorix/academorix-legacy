import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { dataRegion, dataRegionHosting, dataRegionName } from "@academorix/domain";

/*
 * ACA-2872 r3 (CTO 30 Nov 2026): the organisation page's academies table no longer shows one
 * "Data region" chip (UAE flag + "UAE", while the data is in Qatar). It names two facts:
 *   "Academy region"           the UAE flag, then "United Arab Emirates" (a country shown as a
 *                              country gets its flag, ui.md "Flags")
 *   "Personal data hosted in"  the map pin, then the place, through the one hosting label the
 *                              privacy card uses (ACA-2872 r2), never a fork of it
 * The flag and the pin are decorative: the visible words are each cell's whole accessible text, and
 * the old combined label ("Academy region: UAE · data stored in Qatar") is gone from the page.
 */

const read = (path: string) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), "utf8");
const catalog = (lang: string): Record<string, unknown> =>
  JSON.parse(read(`../../../../../../../../packages/figentra/i18n/assets/lang/${lang}.json`));

const page = read("../organization-page.tsx");

/** The academies table's columns: `useAcademyColumns`, up to the next top-level declaration. */
function academyColumns(): string {
  const start = page.indexOf("function useAcademyColumns(");
  assert.ok(start >= 0, "useAcademyColumns is declared");
  const end = page.indexOf("\n/** ", start);
  return page.slice(start, end > start ? end : undefined);
}

/** One column object of the table, by its id. */
function column(id: string): string {
  const cols = academyColumns();
  const start = cols.indexOf(`id: "${id}",`);
  assert.ok(start >= 0, `column ${id} exists`);
  const end = cols.indexOf("\n      },", start);
  return cols.slice(start, end);
}

test("'Academy region': the region's flag, then the country's full name", () => {
  const col = column("region");
  assert.match(col, /header: t\("console\.settings\.organization\.academyRegion"\)/);
  assert.match(col, /<DataRegionLabel region=\{r\} \/>/);
  // The label draws the flag (decorative) beside the full name, in the reader's language.
  const label = read("../../../platform/data-region.tsx");
  const fn = label.slice(label.indexOf("export function DataRegionLabel("));
  assert.match(
    fn,
    /<DataRegionFlag region=\{region\} \/>\s*<span>\{dataRegionName\(region, locale\)\}<\/span>/,
  );
  const uae = dataRegion("uae");
  assert.ok(uae);
  assert.equal(dataRegionName(uae, "en"), "United Arab Emirates");
  assert.equal(uae.country, "AE");
});

test("'Personal data hosted in': the map pin, then the place, by the shared hosting label", () => {
  const col = column("hosting");
  assert.match(col, /header: t\("dataRegion\.personalDataHostedIn"\)/);
  assert.match(col, /<DataRegionHostingLabel region=\{r\} \/>/);
  // Not forked: the page draws no pin, flag or hosting words of its own.
  assert.doesNotMatch(page, /\bMapPin\b|dataRegionHosting\(|country-flag-icons/);
  const uae = dataRegion("uae");
  assert.ok(uae);
  assert.match(dataRegionHosting(uae, "en")?.name ?? "", /Helsinki, Finland/);
});

test("the old chip and its combined label are gone; the words are the accessible text", () => {
  assert.doesNotMatch(page, /DataRegionChip|useDataRegionChipLabel|dataRegion\.chipLabel/);
  const cols = academyColumns();
  assert.doesNotMatch(cols, /console\.settings\.organization\.region"/);
  // No aria-label that could differ from what the cell shows.
  assert.doesNotMatch(column("region"), /aria-label/);
  assert.doesNotMatch(column("hosting"), /aria-label/);
  assert.ok(cols.indexOf('id: "region"') < cols.indexOf('id: "hosting"'), "region comes first");
});

test("the region filter is named for what it filters: the academy's region", () => {
  assert.match(page, /label=\{t\("console\.settings\.organization\.academyRegion"\)\}/);
  assert.doesNotMatch(page, /"console\.settings\.organization\.region"/);
});

test("the column words exist in en, ar and ru; the old 'Data region' key is retired", () => {
  const en = catalog("en");
  assert.equal(en["console.settings.organization.academyRegion"], "Academy region");
  assert.equal(en["dataRegion.personalDataHostedIn"], "Personal data hosted in");
  for (const lang of ["ar", "ru"]) {
    const c = catalog(lang);
    for (const key of [
      "console.settings.organization.academyRegion",
      "dataRegion.personalDataHostedIn",
    ])
      assert.equal(typeof c[key], "string", `${lang} ${key}`);
  }
  for (const lang of ["en", "ar", "ru"])
    assert.equal(catalog(lang)["console.settings.organization.region"], undefined, lang);
});
