/**
 * The DevTools warning on an academy site (ACA-2865): until `/sites/resolve` carries a white-label
 * signal, every academy prints the warning only. No Academorix mark, no brand colours and no hiring
 * line, whatever the academy and the language; nothing but the page's language and the build mode
 * can reach the options, and a development build prints nothing.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { printConsoleNotice } from "../../../../../packages/academorix/console-notice/src/core/print.ts";
import { siteNoticeOptions } from "../../src/functions/console-notice.function.ts";
import { LOCALES } from "../../src/functions/locales.function.ts";

const SITES = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const read = (...p) => readFileSync(join(SITES, ...p), "utf8");
const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

/** A console that records each call, and a fresh scope for the once-per-page-load mark. */
function page() {
  const calls = [];
  return { calls, environment: { console: { log: (...d) => calls.push(d) }, scope: {} } };
}
const plain = (call) => String(call[0]).replace(/%c/g, "").replace(/%%/g, "%");
const hasBlocks = (call) => /[█▀▄]/.test(plain(call));

test("the options are the warning-only variant in every language, in production", () => {
  for (const locale of LOCALES) {
    assert.deepEqual(siteNoticeOptions(locale, true), { production: true, locale, brand: false });
  }
});

test("a development build stays silent and still never asks for the mark", () => {
  const options = siteNoticeOptions("en", false);
  assert.equal(options.production, false);
  assert.equal(options.brand, false);
  const { calls, environment } = page();
  assert.equal(printConsoleNotice(options, environment), false);
  assert.equal(calls.length, 0);
});

test("printed through the shared helper: STOP. and the warning only, no mark, no hiring line", () => {
  for (const locale of LOCALES) {
    const { calls, environment } = page();
    assert.equal(printConsoleNotice(siteNoticeOptions(locale, true), environment), true, locale);
    assert.equal(calls.length, 2, `${locale}: STOP. and the warning`);
    assert.equal(calls.some(hasBlocks), false, `${locale}: no Academorix mark`);
    assert.equal(
      calls.some((call) => /careers/i.test(plain(call))),
      false,
      `${locale}: no hiring line`,
    );
    const styles = calls.flatMap((call) => call.slice(1)).join(";");
    assert.doesNotMatch(styles, /Barlow Condensed/, `${locale}: no brand type`);
  }
});

test("the site component takes no brand choice and always passes the shared options", () => {
  const component = code(read("sites", "src", "components", "site", "console-notice.tsx"));
  assert.match(component, /siteNoticeOptions\(locale, production\)/);
  assert.doesNotMatch(component, /\bbrand\b/);
});

test("the root layout mounts the notice with the language only, never a brand flag", () => {
  const layout = code(read("sites", "src", "app", "[locale]", "layout.tsx"));
  const mounts = layout.match(/<ConsoleNotice\b[^>]*\/>/g) ?? [];
  assert.equal(mounts.length, 2, "the revamped root and the classic root");
  for (const mount of mounts) {
    assert.match(mount, /locale=\{locale\}/);
    assert.doesNotMatch(mount, /brand/);
  }
  assert.doesNotMatch(layout, /NOTICE_BRANDED/);
});

test("the options helper holds the one literal brand: false and no academy input", () => {
  const lib = code(read("sites", "src", "functions", "console-notice.function.ts"));
  assert.match(lib, /brand: false/);
  assert.doesNotMatch(lib, /brand: true/);
  assert.match(lib, /siteNoticeOptions\(locale: string, production: boolean\)/);
});
