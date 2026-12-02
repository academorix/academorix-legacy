/** The console build keeps React Aria's strings for the fifteen languages of LANGUAGES-15.md only. */
import assert from "node:assert/strict";
import { test } from "node:test";

import { isAriaModule, keepLocales } from "../../src/build/aria-locales.plugin.ts";

const MAP = [
  'import $a$intlarAEmjs from "../intl/dnd/ar-AE.mjs";',
  'import $a$intljaJPmjs from "../intl/dnd/ja-JP.mjs";',
  'import $a$intlenUSmjs from "../intl/dnd/en-US.mjs";',
  'import $a$intlruRUmjs from "../intl/dnd/ru-RU.mjs";',
  'import $a$intlkoKRmjs from "../intl/dnd/ko-KR.mjs";',
  "",
  "var $e$exports = {};",
  "$e$exports = {",
  '    "ar-AE": $a$intlarAEmjs,',
  '    "ja-JP": $a$intljaJPmjs,',
  '    "en-US": $a$intlenUSmjs,',
  '    "ru-RU": $a$intlruRUmjs,',
  '    "ko-KR": $a$intlkoKRmjs',
  "};",
  "export {$e$exports as default};",
  "",
].join("\n");

test("only React Aria / React Stately dist modules are touched", () => {
  assert.equal(
    isAriaModule(
      "/x/node_modules/.pnpm/react-aria@3/node_modules/react-aria/dist/private/dnd/intlStrings.mjs",
    ),
    true,
  );
  assert.equal(isAriaModule("/x/node_modules/@react-aria/datepicker/dist/intlStrings.mjs"), true);
  assert.equal(isAriaModule("/x/apps/academorix/console/src/components/i18n/i18n.tsx"), false);
  assert.equal(isAriaModule("/x/node_modules/@heroui/react/dist/index.mjs"), false);
});

test("the other locales' imports and entries go; the fifteen languages stay", () => {
  const out = keepLocales(MAP);
  assert.ok(out);
  for (const l of ["ar-AE", "en-US", "ru-RU"]) assert.match(out, new RegExp(`"${l}"`));
  for (const l of ["ja-JP", "ko-KR"]) {
    assert.doesNotMatch(out, new RegExp(`"${l}"`));
    assert.doesNotMatch(out, new RegExp(`${l}\\.mjs`));
  }
  // Still a valid object literal (a trailing comma before `}` is fine).
  assert.match(out, /"ru-RU": \$a\$intlruRUmjs,\n\};/);
});

test("anything else, or a map that would lose a table still in use, is left alone", () => {
  assert.equal(keepLocales("export const x = 1;\n"), null);
  assert.equal(keepLocales(MAP.replace('"en-US"', '"en-GB"')), null); // no en-US fallback
  assert.equal(keepLocales(`${MAP}console.log($a$intljaJPmjs);\n`), null);
});
