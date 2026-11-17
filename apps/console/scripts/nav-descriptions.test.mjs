#!/usr/bin/env node
/*
 * The collapsed sidebar's group popover lists each item with a one-line description
 * (`nav.desc.<id>`, row 20.26). Every item inside a nav group needs one in en, ar and ru.
 *   node --test scripts/*.test.mjs    (= `pnpm --filter @academorix/console test`)
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { activeDebt } from "../../../ci/scripts/temporary-debts.mjs";

const nav = readFileSync(new URL("../src/components/dashboard/nav.ts", import.meta.url), "utf8");
// Group items are the only ids nested at eight spaces (links and groups sit at four).
const ids = [...nav.matchAll(/^ {8}id: "([^"]+)"/gm)].map((m) => m[1]);
const catalog = (l) =>
  JSON.parse(
    readFileSync(
      new URL(`../../../packages/figentra/i18n/locales/${l}.json`, import.meta.url),
      "utf8",
    ),
  );

test("nav.ts group items were parsed", () => assert.ok(ids.length > 50, `ids: ${ids.length}`));

for (const locale of ["en", "ar", "ru"]) {
  const c = catalog(locale);
  test(`every grouped nav item has a ${locale} description`, () => {
    // Temporary, dated allowance (ci/scripts/temporary-debts.json, language pass, restore by 15 Dec 2026).
    const allowed = activeDebt(`console.nav-descriptions.${locale}`)?.allow.missing ?? [];
    const missing = ids.filter((id) => !c[`nav.desc.${id}`]?.trim() && !allowed.includes(id));
    assert.deepEqual(missing, [], `missing nav.desc.* in ${locale}.json`);
  });
}
