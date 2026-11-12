/** The console build keeps React Aria's strings for English, Arabic and Russian only. */
import assert from "node:assert/strict";
import { test } from "node:test";

import { isAriaModule, keepLocales } from "../build/aria-locales.ts";

const MAP = [
  'import $a$intlarAEmjs from "../intl/dnd/ar-AE.mjs";',
  'import $a$intldeDEmjs from "../intl/dnd/de-DE.mjs";',
  'import $a$intlenUSmjs from "../intl/dnd/en-US.mjs";',
  'import $a$intlruRUmjs from "../intl/dnd/ru-RU.mjs";',
  'import $a$intlzhTWmjs from "../intl/dnd/zh-TW.mjs";',
  "",
  "var $e$exports = {};",
  "$e$exports = {",
  '    "ar-AE": $a$intlarAEmjs,',
  '    "de-DE": $a$intldeDEmjs,',
  '    "en-US": $a$intlenUSmjs,',
  '    "ru-RU": $a$intlruRUmjs,',
  '    "zh-TW": $a$intlzhTWmjs',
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
  assert.equal(isAriaModule("/x/apps/console/src/lib/i18n.tsx"), false);
  assert.equal(isAriaModule("/x/node_modules/@heroui/react/dist/index.mjs"), false);
});

test("the other locales' imports and entries go; en / ar / ru stay", () => {
  const out = keepLocales(MAP);
  assert.ok(out);
  for (const l of ["ar-AE", "en-US", "ru-RU"]) assert.match(out, new RegExp(`"${l}"`));
  for (const l of ["de-DE", "zh-TW"]) {
    assert.doesNotMatch(out, new RegExp(`"${l}"`));
    assert.doesNotMatch(out, new RegExp(`${l}\\.mjs`));
  }
  // Still a valid object literal (a trailing comma before `}` is fine).
  assert.match(out, /"ru-RU": \$a\$intlruRUmjs,\n\};/);
});

test("anything else, or a map that would lose a table still in use, is left alone", () => {
  assert.equal(keepLocales("export const x = 1;\n"), null);
  assert.equal(keepLocales(MAP.replace('"en-US"', '"en-GB"')), null); // no en-US fallback
  assert.equal(keepLocales(`${MAP}console.log($a$intldeDEmjs);\n`), null);
});
