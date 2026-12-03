/**
 * /trust on an interim EU hosting build (ACA-3137 wave h2, the owner's display of 3 Dec 2026, FIG-88):
 * with `eu-milan` (or `eu-paris`) the map shows the running EU place, its flag and pin, never the UAE's
 * or Doha's, and the region display lists the running region Active (temporary), then the UAE, Bahrain
 * and Saudi Arabia Paused due to current circumstances, in English and Arabic from the `residency`
 * locale namespace. A build that names no interim entry is unchanged, place for place, with no display.
 *
 * Run: `pnpm --filter @academorix/landing test`.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import "../../../../../packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs";

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
// The app's `@/` alias (tsconfig paths): to an absolute path, which ts-resolve then gives its extension.
registerHooks({
  resolve(specifier, ctx, next) {
    return next(specifier.startsWith("@/") ? join(WEB, specifier.slice(2)) : specifier, ctx);
  },
});

const { resolvePlaces, resolveRegionDisplay } =
  await import("../../src/components/land/sections/trust/places.ts");
const { LOCAL_DOCS } = await import("../../src/constants/marketing/content/local.constant.ts");

const words = (l) =>
  JSON.parse(
    readFileSync(
      join(WEB, `../../../packages/academorix/domain/assets/lang/${l}/residency.json`),
      "utf8",
    ),
  );
const en = words("en");
const ar = words("ar");

/** The trust page's residency map from the local content snapshot. */
function trustMap() {
  const docs = Object.values(LOCAL_DOCS).flat();
  for (const d of docs)
    for (const s of d?.sections ?? []) if (s?._type === "dataResidency" && s.map) return s.map;
  throw new Error("no dataResidency map in the local docs");
}
const map = trustMap();

test("a build without an interim entry: places as before, no display", () => {
  const base = resolvePlaces(map, { interimKey: "", words: en, english: en });
  assert.deepEqual(
    base.map((p) => p.key),
    map.places.map((p) => p.key).filter((k) => k !== "bhr"),
  );
  assert.ok(base.some((p) => p.key === "qa"));
  assert.equal(resolveRegionDisplay({ interimKey: "", words: en, english: en }), null);
  assert.equal(resolveRegionDisplay({ interimKey: "eu-interim", words: en, english: en }), null);
});

test("eu-milan: the running place stands where Doha stood, IT flag and its own pin, no Gulf place", () => {
  const places = resolvePlaces(map, { interimKey: "eu-milan", words: en, english: en });
  const keys = places.map((p) => p.key);
  assert.equal(keys.filter((k) => k === "eu-milan").length, 1);
  assert.equal(
    keys.indexOf("eu-milan"),
    map.places.findIndex((p) => p.key === "qa"),
  );
  for (const gone of ["qa", "uae", "ksa", "bhr"]) assert.ok(!keys.includes(gone), gone);
  const milan = places.find((p) => p.key === "eu-milan");
  assert.equal(milan.kind, "stored");
  assert.equal(milan.flag, "IT");
  assert.notEqual(milan.flag, "AE");
  assert.ok(
    milan.geo && milan.geo.x < 700 && milan.geo.y < 260,
    "the pin is in Europe, not the Gulf",
  );
  assert.equal(milan.name, "Milan, Italy");
  assert.equal(milan.short, "Milan");
  assert.equal(milan.chip, "Active (temporary)");
  assert.equal(milan.code, "eu-south-1");
  assert.equal(milan.where, "Milan, Italy (eu-south-1)");
  assert.doesNotMatch(JSON.stringify(milan), /Doha|Qatar|Google|me-central/);
  // the other places are the document's, unchanged
  for (const k of ["us-ai", "eu-subs", "demo"])
    assert.deepEqual(
      places.find((p) => p.key === k)?.name,
      map.places.find((p) => p.key === k)?.name,
    );
});

test("eu-paris (the fallback) shows only on a Paris build", () => {
  const paris = resolvePlaces(map, { interimKey: "eu-paris", words: en, english: en });
  assert.ok(paris.some((p) => p.key === "eu-paris" && p.flag === "FR" && p.code === "eu-west-3"));
  assert.ok(!paris.some((p) => p.key === "eu-milan"));
  const milan = resolvePlaces(map, { interimKey: "eu-milan", words: en, english: en });
  assert.ok(!milan.some((p) => p.key === "eu-paris"));
});

test("the owner's display: order, statuses and words in English and Arabic", () => {
  const d = resolveRegionDisplay({ interimKey: "eu-milan", words: en, english: en });
  assert.equal(d.title, "Where academy data is hosted");
  assert.deepEqual(
    d.rows.map((r) => [r.key, r.status, r.temporary, r.flag, r.label, r.statusText]),
    [
      ["eu-milan", "active", true, "IT", "Milan, Italy", "Active (temporary)"],
      ["uae", "paused", false, "AE", "United Arab Emirates", "Paused due to current circumstances"],
      ["bhr", "paused", false, "BH", "Bahrain", "Paused due to current circumstances"],
      ["ksa", "paused", false, "SA", "Saudi Arabia", "Paused due to current circumstances"],
    ],
  );
  const a = resolveRegionDisplay({ interimKey: "eu-milan", words: ar, english: en });
  assert.equal(a.rows[0].label, "ميلانو، إيطاليا");
  for (const r of a.rows) assert.match(`${r.label} ${r.statusText}`, /[؀-ۿ]/);
  // a language without the namespace yet reads English
  const ru = resolveRegionDisplay({ interimKey: "eu-milan", words: null, english: en });
  assert.equal(ru.rows[3].statusText, "Paused due to current circumstances");
});

test("the section renders the display and the running legend only on an interim build", () => {
  const src = readFileSync(join(WEB, "src/components/land/sections/trust/sections.tsx"), "utf8");
  assert.match(src, /const display = resolveRegionDisplay\(words\);/);
  assert.match(src, /\{display \? \(/);
  assert.match(
    src,
    /map && display \? \{ \.\.\.map, legend: \{ \.\.\.map\.legend, stored: display\.rows\[0\]!\.label \} \} : map;/,
  );
});
