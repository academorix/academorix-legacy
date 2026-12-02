/*
 * The public locale namespaces on the console (ACA-3070; ADR 0084 section 10.3, ADR 0085 section 5.3).
 *
 * `errors` (@academorix/domain) and `common` (@academorix/i18n) are `public`, so the console's catalogue
 * loader (src/build/catalog-modules.plugin.ts, read by vite.config.ts) takes them from the catalogue index
 * and adds their words back under the old dotted keys: the seven keys ACA-3070 moved out of the flat
 * catalogues resolve in every language the console ships, word for word as the namespace files hold them.
 * The phone's side is apps/academorix/mobile/src/functions/__tests__/public-namespaces.test.ts.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { consoleNamespaces, withModuleStrings } from "../../src/build/catalog-modules.plugin.ts";

const ROOT = fileURLToPath(new URL("../../../../../", import.meta.url));
const readJson = (rel) => JSON.parse(readFileSync(join(ROOT, rel), "utf8"));
const LANGUAGES = [
  "ar",
  "bn",
  "de",
  "en",
  "es",
  "fa",
  "fil",
  "fr",
  "hi",
  "ml",
  "pt-BR",
  "ru",
  "tr",
  "ur",
  "zh-Hans",
];

/** The moved keys: old dotted key → [namespace file under assets/lang/<l>/, path in it]. */
const MOVED = {
  "error.code.safety_pickup_code_no_longer_valid": [
    "packages/academorix/domain",
    "errors",
    "safety_pickup_code_no_longer_valid",
  ],
  "error.code.safety_pickup_check_unavailable": [
    "packages/academorix/domain",
    "errors",
    "safety_pickup_check_unavailable",
  ],
  "error.code.safety_pickup_code_not_allowed": [
    "packages/academorix/domain",
    "errors",
    "safety_pickup_code_not_allowed",
  ],
  "error.code.safety_pickup_code_unavailable": [
    "packages/academorix/domain",
    "errors",
    "safety_pickup_code_unavailable",
  ],
  "error.code.safety_consent_age_unreadable": [
    "packages/academorix/domain",
    "errors",
    "safety_consent_age_unreadable",
  ],
  "error.code.wearables_consent_age_unreadable": [
    "packages/academorix/domain",
    "errors",
    "wearables_consent_age_unreadable",
  ],
  "common.translationPendingReview": [
    "packages/figentra/i18n",
    "common",
    "translationPendingReview",
  ],
};

test("the console loads both public namespaces from the index, with their old prefixes", () => {
  const byId = Object.fromEntries(consoleNamespaces(ROOT).map((n) => [n.id, n]));
  assert.equal(byId["academorix.errors"]?.visibility, "public");
  assert.equal(byId["academorix.errors"]?.movedFrom, "error.code");
  assert.equal(byId["platform.common"]?.visibility, "public");
  assert.equal(byId["platform.common"]?.movedFrom, "common");
});

test("the seven moved keys resolve in every console language and left the flat catalogues", () => {
  for (const lang of LANGUAGES) {
    const flat = readJson(`packages/figentra/i18n/assets/lang/${lang}.json`);
    const catalog = withModuleStrings(flat, ROOT, lang);
    for (const [key, [unit, ns, path]] of Object.entries(MOVED)) {
      assert.equal(key in flat, false, `${lang} ${key} is still in the flat catalogue`);
      const word = readJson(`${unit}/assets/lang/${lang}/${ns}.json`)[path];
      assert.ok(word, `${lang} ${ns}.json has no ${path}`);
      assert.equal(catalog[key], word, `${lang} ${key}`);
    }
  }
});
