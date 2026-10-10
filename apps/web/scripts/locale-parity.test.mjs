/**
 * Guardrail: every non-English locale has a complete draft of the local snapshot.
 *
 * For each dictionary locale (`content/ar`, `content/ru`), every English string of every page,
 * the navigation and the site settings has a translation (no `missing`), no two dictionary parts
 * translate the same English differently, and every library document exists in the locale.
 * Run: `pnpm --filter @academorix/web test`.
 */
import assert from "node:assert/strict";
import { register } from "node:module";
import { test } from "node:test";

register("./ts-resolve.mjs", import.meta.url);

const C = "../lib/marketing/content";
const { LOCAL_DOCS, LOCAL_NAVIGATION, LOCAL_SITE_SETTINGS } = await import(`${C}/local.ts`);
const { LOCAL_LIBRARY } = await import(`${C}/library/index.ts`);
const { translate } = await import(`${C}/ar/translate.ts`);
const LOCALES = {
  ar: await import(`${C}/ar/index.ts`),
  ru: await import(`${C}/ru/index.ts`),
};
const DICT = { ar: LOCALES.ar.AR, ru: LOCALES.ru.RU };

for (const [locale, mod] of Object.entries(LOCALES)) {
  test(`${locale}: every snapshot string is translated`, () => {
    const missing = [];
    const check = (id, value) => {
      for (const m of translate(value, DICT[locale]).missing)
        missing.push(`${id}.${m.path}: "${m.text}"`);
    };
    for (const docs of Object.values(LOCAL_DOCS))
      for (const doc of docs) check(`${doc._type}-${doc.slug}`, doc);
    check("navigation", LOCAL_NAVIGATION);
    check("siteSettings", LOCAL_SITE_SETTINGS);
    assert.deepEqual(missing, [], `${missing.length} untranslated:\n  ${missing.join("\n  ")}`);
  });

  test(`${locale}: dictionary parts agree`, () => {
    assert.deepEqual(mod.conflictingEntries(), []);
  });

  test(`${locale}: every library document exists in the locale`, () => {
    for (const [type, byLocale] of Object.entries(LOCAL_LIBRARY)) {
      const en = byLocale.en.map((d) => d.slug);
      assert.deepEqual(
        byLocale[locale].map((d) => d.slug),
        en,
        `${type}: slugs differ from English`,
      );
    }
  });
}
