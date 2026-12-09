/**
 * The hosting country's flag (Italy since the interim EU hosting, ACA-3137; Qatar before it): its accessible name and the founding benefit's flag survive a dataset in the shape
 * before ACA-2108 (`land.uaeFlag`, a benefit's `uae`, no `hostingFlag`): the landing deploys before
 * the import, so the settings loader fills the name in from the snapshot's "Flag of Finland", drafted
 * into the page's language by the i18n catalogue (ACA-2137: no labels in code), never the old UAE
 * text, and the footer, the founding form and the founding benefits still draw the IT flag.
 *
 * Run: `pnpm --filter @academorix/landing test`.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import "../../../../../packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs";

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const { hostingFlagLabel, showsHostingFlag, withHostingFlag, HOSTING_FLAG_FALLBACK } =
  await import("../../src/functions/marketing/hosting-flag.function.ts");
const C = "../../src/constants/marketing/content";
const { LOCAL_SITE_SETTINGS } = await import(`${C}/local.constant.ts`);
const { translate } = await import(`${C}/translate.constant.ts`);
const { AR } = await import(`${C}/ar/index.ts`);
const { RU } = await import(`${C}/ru/index.ts`);
/** The snapshot's `land`, drafted into a language as the loader does. */
const drafted = (dict) =>
  (dict ? translate(LOCAL_SITE_SETTINGS, dict).value : LOCAL_SITE_SETTINGS).land;

/** Site settings' `land` as a dataset imported before ACA-2108 holds it. */
const OLD_LAND = {
  dataResidency: "Personal data stored in the UAE",
  uaeFlag: "Flag of the United Arab Emirates",
};

test("old-shape settings: the flag is named 'Flag of Finland' in en, ar and ru from the catalogue", () => {
  const name = (dict) => hostingFlagLabel(withHostingFlag(OLD_LAND, drafted(dict)));
  assert.equal(name(null), "Flag of Finland");
  assert.equal(name(AR), "علم فنلندا");
  assert.equal(name(RU), "Флаг Италии");
  assert.equal(hostingFlagLabel(undefined), HOSTING_FLAG_FALLBACK);
  assert.equal(hostingFlagLabel({ ...OLD_LAND, hostingFlag: "  " }), "Flag of Finland");
  for (const dict of [null, AR, RU]) assert.doesNotMatch(name(dict), /Emirates|الإمارات|ОАЭ|Эмират/);
  // no flag names in code: the module holds the English last resort only
  const src = readFileSync(
    join(WEB, "src", "functions", "marketing", "hosting-flag.function.ts"),
    "utf8",
  );
  assert.doesNotMatch(src, /علم|Флаг/);
  // the settings loader fills the name in for a dataset without one
  assert.match(
    readFileSync(join(WEB, "src", "constants", "marketing", "content", "index.ts"), "utf8"),
    /withHostingFlag\(settings\.land, \(await draft\(LOCAL_SITE_SETTINGS, locale\)\)\.land\)/,
  );
});

test("new-shape settings: the dataset's name wins", () => {
  assert.equal(hostingFlagLabel({ hostingFlag: "علم دولة قطر" }), "علم دولة قطر");
  assert.deepEqual(withHostingFlag({ hostingFlag: "علم دولة قطر" }, drafted(AR)), {
    hostingFlag: "علم دولة قطر",
  });
});

test("a founding benefit shows the flag with the new or the old field", () => {
  assert.equal(showsHostingFlag({ uae: true }), true);
  assert.equal(showsHostingFlag({ hostingFlag: true }), true);
  assert.equal(showsHostingFlag({ hostingFlag: false, uae: true }), false);
  assert.equal(showsHostingFlag({}), false);
});

test("the footer, the founding form and the benefits draw the IT flag named by the fallback", () => {
  const src = (f) => readFileSync(join(WEB, f), "utf8");
  const footer = src("src/components/land/shell/footer.tsx");
  // drawn by the site's one flag set (kit/country-flag.tsx, ACA-2321)
  assert.match(footer, /<CountryFlag\s+code="IT"\s+label=\{hostingFlagLabel\(settings\.land\)\}/);
  const benefits = src("src/components/land/sections/founding/benefits.tsx");
  assert.match(benefits, /showsHostingFlag\(f\)/);
  assert.match(
    benefits,
    /<CountryFlag\s+code="IT"\s+label=\{hostingFlagLabel\(site\.settings\.land\)\}/,
  );
  assert.match(
    src("src/components/land/sections/founding/apply.tsx"),
    /hostingFlag=\{hostingFlagLabel\(site\.settings\.land\)\}/,
  );
  assert.match(
    src("src/components/land/sections/founding/apply-form.tsx"),
    /<CountryFlag\b[^>]*code="IT"\s+label=\{hostingFlag\}/,
  );
  for (const f of [footer, benefits]) assert.doesNotMatch(f, /uaeFlag|<AE\b|code="AE"/);
});
