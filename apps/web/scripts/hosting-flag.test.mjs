/**
 * The Qatar flag's accessible name and the founding benefit's flag survive a dataset in the shape
 * before ACA-2108 (`land.uaeFlag`, a benefit's `uae`, no `hostingFlag`): the landing deploys before
 * the import, so the footer, the founding form and the founding benefits fall back in code to
 * "Flag of Qatar" (en / ar / ru), never to the old UAE text, and still draw the QA flag.
 *
 * Run: `pnpm --filter @academorix/web test`.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import "../../../tools/scripts/ts-resolve.mjs";

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const { hostingFlagLabel, showsHostingFlag, HOSTING_FLAG_LABELS } =
  await import("../lib/marketing/hosting-flag.ts");

/** Site settings' `land` as a dataset imported before ACA-2108 holds it. */
const OLD_LAND = {
  dataResidency: "Personal data stored in the UAE",
  uaeFlag: "Flag of the United Arab Emirates",
};

test("old-shape settings: the flag is named 'Flag of Qatar' in en, ar and ru, never the UAE", () => {
  assert.equal(hostingFlagLabel(OLD_LAND, "en"), "Flag of Qatar");
  assert.equal(hostingFlagLabel(OLD_LAND, "ar"), "علم قطر");
  assert.equal(hostingFlagLabel(OLD_LAND, "ru"), "Флаг Катара");
  assert.equal(hostingFlagLabel(OLD_LAND, "fr"), "Flag of Qatar");
  assert.equal(hostingFlagLabel(undefined, "en"), "Flag of Qatar");
  assert.equal(hostingFlagLabel({ ...OLD_LAND, hostingFlag: "  " }, "en"), "Flag of Qatar");
  for (const l of Object.values(HOSTING_FLAG_LABELS))
    assert.doesNotMatch(l, /Emirates|الإمارات|ОАЭ|Эмират/);
});

test("new-shape settings: the dataset's name wins", () => {
  assert.equal(hostingFlagLabel({ hostingFlag: "علم دولة قطر" }, "ar"), "علم دولة قطر");
});

test("a founding benefit shows the flag with the new or the old field", () => {
  assert.equal(showsHostingFlag({ uae: true }), true);
  assert.equal(showsHostingFlag({ hostingFlag: true }), true);
  assert.equal(showsHostingFlag({ hostingFlag: false, uae: true }), false);
  assert.equal(showsHostingFlag({}), false);
});

test("the footer, the founding form and the benefits draw the QA flag named by the fallback", () => {
  const src = (f) => readFileSync(join(WEB, f), "utf8");
  const footer = src("components/land/shell/footer.tsx");
  // drawn by the site's one flag set (kit/country-flag.tsx, ACA-2321)
  assert.match(
    footer,
    /<CountryFlag\s+code="QA"\s+label=\{hostingFlagLabel\(settings\.land, locale\)\}/,
  );
  const benefits = src("components/land/sections/founding/benefits.tsx");
  assert.match(benefits, /showsHostingFlag\(f\)/);
  assert.match(
    benefits,
    /<CountryFlag\s+code="QA"\s+label=\{hostingFlagLabel\(site\.settings\.land, site\.locale\)\}/,
  );
  assert.match(
    src("components/land/sections/founding/apply.tsx"),
    /hostingFlag=\{hostingFlagLabel\(site\.settings\.land, site\.locale\)\}/,
  );
  assert.match(
    src("components/land/sections/founding/apply-form.tsx"),
    /<CountryFlag\b[^>]*code="QA"\s+label=\{hostingFlag\}/,
  );
  for (const f of [footer, benefits]) assert.doesNotMatch(f, /uaeFlag|<AE\b|code="AE"/);
});
