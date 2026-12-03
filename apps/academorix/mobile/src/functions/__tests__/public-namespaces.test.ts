import { readFileSync } from "fs";
import { join } from "path";
import { describe, expect, it } from "vitest";

import { MOBILE_CATALOGS } from "../catalogs.function";

/*
 * The public locale namespaces on the phone (ACA-3070; ADR 0084 section 10.3, ADR 0085 section 5.3).
 *
 * `errors` (@academorix/domain) and `common` (@academorix/i18n) are `public`. Until the phone's namespace
 * loader lands, its per-language catalogues take their words from the shared package
 * (`@academorix/i18n/definitions/public`) under the old dotted keys, so the seven keys ACA-3070 moved out
 * of the flat catalogues resolve in every language, word for word as the namespace files hold them. The
 * console's side is apps/academorix/console/scripts/__tests__/catalog-public-namespaces.test.mjs.
 */

const root = join(__dirname, "..", "..", "..", "..", "..", "..");
const files = new Map<string, Record<string, string>>();
/** Each file is parsed once: the fifteen flat catalogues are large. */
const readJson = (rel: string): Record<string, string> => {
  let words = files.get(rel);
  if (!words) {
    words = JSON.parse(readFileSync(join(root, rel), "utf8")) as Record<string, string>;
    files.set(rel, words);
  }
  return words;
};

/** The moved keys: old dotted key → [unit, namespace, path in its file]. */
const MOVED: Record<string, readonly [string, string, string]> = {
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

describe("the public namespaces on the phone", () => {
  it("resolves the seven moved keys in every language, from the shared package", () => {
    const catalogs = MOBILE_CATALOGS as unknown as Record<string, Record<string, string>>;
    expect(Object.keys(catalogs)).toHaveLength(15);
    for (const code of Object.keys(catalogs)) {
      const flat = readJson(`packages/figentra/i18n/assets/lang/${code}.json`);
      for (const [key, [unit, ns, path]] of Object.entries(MOVED)) {
        expect(key in flat, `${code} ${key} is still in the flat catalogue`).toBe(false);
        const word = readJson(`${unit}/assets/lang/${code}/${ns}.json`)[path];
        expect(word, `${code} ${ns}.json ${path}`).toBeTruthy();
        expect(catalogs[code]?.[key], `${code} ${key}`).toBe(word);
      }
    }
    // It builds all fifteen catalogues and parses each flat file, so a loaded test box needs more
    // than the 5 s default (ACA-4043: red on development 48473e686b with no content difference).
  }, 60_000);

  it("imports no other app's words: the public words come from @academorix/i18n", () => {
    const src = readFileSync(join(__dirname, "..", "catalogs.function.ts"), "utf8");
    expect(src).toContain('from "@academorix/i18n/definitions/public"');
    expect(src).not.toMatch(/apps\/academorix\/console|console\/assets\/lang/);
  });
});
