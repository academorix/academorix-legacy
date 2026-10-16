/**
 * Guardrail: `/pricing#founding` exists in every locale and states the Founding Academy offer as
 * approved (first 10 academies, Pro at AED 249 a month for 12 months, excluding VAT, then the
 * normal Pro price). Google Ads sitelinks point at this anchor.
 * Run: `pnpm --filter @academorix/web test`.
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import "../../../tools/scripts/ts-resolve.mjs";

const C = "../lib/marketing/content";
const { LOCAL_DOCS } = await import(`${C}/local.ts`);
const { translate } = await import(`${C}/translate.ts`);
const DICT = {
  ar: (await import(`${C}/ar/index.ts`)).AR,
  ru: (await import(`${C}/ru/index.ts`)).RU,
};

const pricing = LOCAL_DOCS.page.find((d) => d.slug === "pricing");
const founding = pricing?.sections.find((s) => s.anchor === "founding");

test("en: the pricing page has the founding section with the approved terms", () => {
  assert.equal(founding?._type, "pricingFounding");
  assert.equal(founding.cta.href, "console:/sign-up?plan=pro");
  assert.match(founding.title, /first 10 academies.*AED 249 a month/);
  const all = [founding.body, ...founding.terms].join(" ");
  assert.match(all, /12 months/);
  assert.match(all, /excluding VAT/);
  assert.match(all, /normal Pro price/);
});

for (const locale of ["ar", "ru"]) {
  test(`${locale}: the founding section is fully translated and keeps its numbers`, () => {
    const { value, missing } = translate(founding, DICT[locale]);
    assert.deepEqual(missing, []);
    assert.ok(value.titleMark && value.title.includes(value.titleMark), "titleMark kept");
    for (const n of ["249", "12", "10"]) assert.ok(value.title.concat(value.body).includes(n), n);
    assert.equal(value.cta.href, founding.cta.href);
  });
}
