/**
 * Guardrail: Arabic and Russian have a complete draft of the local snapshot.
 *
 * For each dictionary locale (`content/ar`, `content/ru`), every English string of every page,
 * the navigation and the site settings has a translation (no `missing`; a versioned legal document
 * only where its translation is final, see `translationFinal`), no two dictionary parts
 * translate the same English differently, and every library document exists in the locale.
 * Run: `pnpm --filter @academorix/landing test`.
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import "../../../../../packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs";
import { activeDebt } from "../../../../../packages/academorix/cli/src/core/scripts/check/temporary-debts.script.mjs";

const C = "../../src/constants/marketing/content";
const { LOCAL_DOCS, LOCAL_NAVIGATION, LOCAL_SITE_SETTINGS } = await import(
  `${C}/local.constant.ts`
);
const { LOCAL_LIBRARY } = await import(`${C}/library/index.ts`);
const { translate } = await import(`${C}/translate.constant.ts`);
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
      for (const doc of docs) {
        // A versioned legal document (ACA-2108: terms, privacy, DPA v1.0) is translated only once
        // its translation is approved (`translationFinal`); until then the locale shows the English
        // text with the "English prevails" notice, so its strings are not owed here.
        if (doc.translationFinal && !doc.translationFinal.includes(locale)) continue;
        check(`${doc._type}-${doc.slug}`, doc);
      }
    check("navigation", LOCAL_NAVIGATION);
    check("siteSettings", LOCAL_SITE_SETTINGS);
    // Temporary, dated allowance (packages/academorix/cli/src/config/check/temporary-debts.json, language pass, restore by 15 Dec 2026):
    // a ceiling on the count, so a new untranslated string still fails once the count grows.
    const allowed = activeDebt(`web.translated.${locale}`)?.allow.untranslated ?? 0;
    assert.ok(
      missing.length <= allowed,
      `${missing.length} untranslated (allowed ${allowed}):\n  ${missing.join("\n  ")}`,
    );
  });

  test(`${locale}: dictionary parts agree`, () => {
    // Temporary, dated allowance (packages/academorix/cli/src/config/check/temporary-debts.json, language pass, restore by 15 Dec 2026):
    // exactly the conflicts known on 17 Nov 2026, so a new one still fails.
    const allowed = activeDebt(`web.dictionary-parts.${locale}`)?.allow.conflicts ?? [];
    assert.deepEqual(
      mod.conflictingEntries().filter((e) => !allowed.includes(e)),
      [],
    );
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

/*
 * The twelve on-demand languages (Beta) are static assets, `public/i18n/<code>.json`, built by
 * `scripts/land-i18n-assemble.mjs` from the translation run. They are NOT required to be complete
 * (a string without a translation shows in English), only well formed: drafting the snapshot with
 * one never throws, never touches a technical field, and translates something.
 */
const { ASSET_LOCALES } = await import("../../src/functions/i18n/locale.function.ts");
const { existsSync, readFileSync } = await import("node:fs");
const { join, dirname } = await import("node:path");
const { fileURLToPath } = await import("node:url");
const PUBLIC_I18N = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "public", "i18n");

for (const locale of ASSET_LOCALES) {
  const file = join(PUBLIC_I18N, `${locale}.json`);
  test(
    `${locale}: the on-demand dictionary drafts the snapshot (English fallback allowed)`,
    {
      skip: existsSync(file) ? false : "run scripts/land-i18n-assemble.mjs first",
    },
    () => {
      const dict = JSON.parse(readFileSync(file, "utf8"));
      assert.ok(dict.strings && typeof dict.strings === "object");
      let translated = 0;
      let missing = 0;
      for (const docs of Object.values(LOCAL_DOCS))
        for (const doc of docs) {
          const r = translate(doc, dict);
          missing += r.missing.length;
          // technical fields are untouched
          assert.equal(r.value._type, doc._type);
          assert.equal(r.value.slug, doc.slug);
          if (JSON.stringify(r.value) !== JSON.stringify(doc)) translated += 1;
        }
      const nav = translate(LOCAL_NAVIGATION, dict);
      assert.equal(nav.value.menus.length, LOCAL_NAVIGATION.menus.length);
      assert.ok(
        translated > 0,
        `${locale}: nothing of the snapshot is translated (${missing} missing)`,
      );
    },
  );
}
