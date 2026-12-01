import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

/*
 * ACA-2872 r2 (CTO 30 Nov 2026, ui.md "Flags" and "Processing location"): every console line that
 * says where data is hosted shows the map pin from the platform set (Gravity), decorative and not
 * mirrored, then the place in words. Never a flag, the globe or the database icon. The region chip
 * and the sign-up choice name the country the academy operates in, so they keep its flag.
 */

const read = (path: string) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), "utf8");

/** The source of one top-level function, from its declaration to the next one. */
function fn(src: string, name: string): string {
  const start = src.indexOf(`function ${name}(`);
  assert.ok(start >= 0, `${name} is declared`);
  const next = src.indexOf("\nfunction ", start + 1);
  const nextExport = src.indexOf("\nexport function ", start + 1);
  const ends = [next, nextExport].filter((i) => i > start);
  return src.slice(start, ends.length ? Math.min(...ends) : undefined);
}

const PIN = /<MapPin aria-hidden className="mt-0\.5 size-4 shrink-0 text-muted" \/>/;

test("Settings, Data and privacy: 'Data hosted in' shows the map pin, then the place in words", () => {
  const src = read("../data-region.tsx");
  assert.match(src, /import \{ MapPin \} from "@gravity-ui\/icons";/);
  const label = fn(src, "DataRegionHostingLabel");
  assert.match(label, PIN);
  // The words carry the place: the registry's hosting name, or the region's name without one.
  assert.match(
    label,
    /<span>\{hosting \? hosting\.name : dataRegionName\(region, locale\)\}<\/span>/,
  );
  assert.ok(label.indexOf("<MapPin") < label.indexOf("hosting.name : "), "the pin comes first");
  assert.doesNotMatch(label, /DataRegionFlag|DataRegionLabel|\bGlobe\b|\bDatabase\b/);
  assert.doesNotMatch(label, /rtl:|scale-x/, "the pin is not mirrored in RTL");
});

test("a flag is the region's own country only, never where data is hosted", () => {
  const src = read("../data-region.tsx");
  const flag = fn(src, "DataRegionFlag");
  assert.doesNotMatch(flag, /country\?: string/);
  assert.match(flag, /FLAGS\[region\.country\]/);
  // The label names the region (where the academy operates): it keeps the flag.
  assert.match(fn(src, "DataRegionLabel"), /<DataRegionFlag region=\{region\} \/>/);
});

test("the combined region chip and its label hook are gone (ACA-2872 r4)", () => {
  const src = read("../data-region.tsx");
  assert.doesNotMatch(
    src,
    /DataRegionChip|RegionChip|useDataRegionChipLabel|dataRegion\.chipLabel/,
  );
  assert.doesNotMatch(src, /\bTooltip\b|\bChip\b|dataRegionShortName/);
  // No other console file draws it either: it had two callers left, both split in r4.
  for (const caller of [
    "../../dashboard/settings/organization-overview.tsx",
    "../../dashboard/workspace/workspace-switcher.tsx",
    "../../dashboard/settings/organization-page.tsx",
  ])
    assert.doesNotMatch(read(caller), /DataRegionChip|useDataRegionChipLabel/, caller);
});

test("the privacy row draws the hosting label under 'Data hosted in'", () => {
  const src = read("../../dashboard/settings/privacy-cards.tsx");
  assert.match(
    src,
    /label=\{t\("dataRegion\.storedIn"\)\}\s*value=\{<DataRegionHostingLabel region=\{region\} \/>\}/,
  );
});

test("website widgets, usage: 'hosted on …' shows the map pin, then the place in words", () => {
  const src = read("../../website/widgets/usage-tab.tsx");
  assert.match(
    src,
    /import \{ CircleCheck, EyeSlash, MapPin, PersonXmark \} from "@gravity-ui\/icons";/,
  );
  const line = fn(src, "HostedLine");
  assert.match(line, PIN);
  assert.match(
    line,
    /<span>\{w\("console\.website\.widgets\.usage\.how\.hosting", \{ region: hosting\.name \}\)\}<\/span>/,
  );
  assert.ok(line.indexOf("<MapPin") < line.indexOf("usage.how.hosting"), "the pin comes first");
  assert.doesNotMatch(src, /DataRegionFlag|country-flag-icons/);
  assert.doesNotMatch(line, /\bGlobe\b|\bDatabase\b|rtl:/);
});
