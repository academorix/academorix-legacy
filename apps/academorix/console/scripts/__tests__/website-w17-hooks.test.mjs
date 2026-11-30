#!/usr/bin/env node
/*
 * Wave 17, the editor's three imperative reads as api hooks, pinned from the sources: the
 * guardian search, the athlete search and the picture thumbnail link no longer go through
 * `useApi()` inside components/website. Part of `pnpm test`.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (p) => readFileSync(new URL(`../../src/${p}`, import.meta.url), "utf8");
const api = (p) =>
  readFileSync(
    new URL(`../../../../../packages/academorix/api/src/core/${p}`, import.meta.url),
    "utf8",
  );

test("the three reads live in one api hooks file, exported from the react index", () => {
  const s = api("react/website-pictures-search.tsx");
  assert.match(s, /export function useSiteGuardianSearch\(/);
  assert.match(s, /export function useSiteAthleteSearch\(/);
  assert.match(s, /export function useSitePictureThumb\(/);
  // Keyed by the academy from the session and the query, never by a parameter.
  assert.match(s, /\["admin", "siteSearch", tenantId, "guardians", q\]/);
  assert.match(s, /\["admin", "siteSearch", tenantId, "athletes", q\]/);
  assert.match(s, /enabled: enabled && !!key && !!tenantId/);
  assert.match(s, /cancelQueries/);
  assert.match(api("react/index.tsx"), /export \* from "\.\/website-pictures-search";/);
});

test("no screen of the Website editor reads through useApi()", () => {
  for (const f of ["panel-quotes", "panel-pictures", "pictures-service"]) {
    const s = read(`components/website/${f}.tsx`);
    assert.doesNotMatch(s, /\buseApi\b/, `${f} must not call useApi`);
    assert.doesNotMatch(s, /api\.(adminHouseholds|adminAthletes|siteImagePreviewUrl)/);
  }
  assert.match(read("components/website/panel-quotes.tsx"), /useSiteGuardianSearch\(\)/);
  assert.match(read("components/website/panel-pictures.tsx"), /useSiteAthleteSearch\(\)/);
  assert.match(read("components/website/panel-pictures.tsx"), /useSitePictureThumb\(/);
  assert.doesNotMatch(read("components/website/panel-pictures.tsx"), /thumbnail:\s*\(/);
});
