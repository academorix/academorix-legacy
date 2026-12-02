// `pnpm --filter @academorix/docs test`: the "Dark" and "Arabic" rows of Help Centre style v2
// (ACA-2680, owner approved 29 Nov 2026; the dark and Arabic reference boards), held on the
// stylesheet and the words:
//   - Arabic: no capitals, titles and eyebrows upright, no tracking that pulls joined letters
//     apart (HTTP method words stay Latin), Latin digits in every date, ticks and the AI mark mirror
//   - dark: tokens only (no colour written out but a theme fallback), the Night code panel becomes
//     the raised surface, a figure shows its dark capture in dark and its light one in light
import "../tsx-hooks.mjs";

import assert from "node:assert/strict";
import { test } from "node:test";

import { cssRules, helpCss } from "../css-rules.mjs";

const { formatDay, formatShortDay } = await import("../../src/functions/chrome-copy.ts");

const rules = cssRules(helpCss());
const AR = ":root:lang(ar) ";
const arabic = rules.filter((r) => r.parts.some((p) => p.startsWith(AR)));

/** The Arabic rules that name `part` (`:root:lang(ar) <part>`), in the same at-rules. */
const arabicFor = (part, at) =>
  arabic.filter((r) => r.parts.includes(`${AR}${part}`) && r.at.join("|") === at.join("|"));

/** Every selector part of the non-Arabic rules whose declarations `pick` accepts. */
function partsWhere(pick) {
  return rules
    .filter((r) => !r.parts.some((p) => p.includes(":lang(ar)")) && pick(r.decls))
    .flatMap((r) => r.parts.map((part) => ({ part, at: r.at, decls: r.decls })));
}

test("Arabic has no capitals: every capitals rule is undone in Arabic", () => {
  const missing = partsWhere((d) => d.get("text-transform") === "uppercase")
    .filter(
      ({ part, at }) => !arabicFor(part, at).some((r) => r.decls.get("text-transform") === "none"),
    )
    .map(({ part }) => part);
  assert.deepEqual(missing, []);
});

test("Arabic titles and eyebrows are upright (Changa takes no italic)", () => {
  const italic = (d) => /\bitalic\b/.test(d.get("font") ?? "") || d.get("font-style") === "italic";
  const missing = partsWhere(italic)
    .filter(
      ({ part, at }) =>
        !arabicFor(part, at).some(
          (r) =>
            (r.decls.has("font") && !italic(r.decls)) || r.decls.get("font-style") === "normal",
        ),
    )
    .map(({ part }) => part);
  assert.deepEqual(missing, []);
});

test("Arabic is never tracked: letter spacing would pull the joined letters apart", () => {
  // HTTP method words are Latin in every language (the tag is dir="ltr").
  const latinOnly = new Set([".help-method"]);
  const tracked = (d) => /^(0?\.\d+|[1-9][\d.]*)(em|px|rem)$/.test(d.get("letter-spacing") ?? "");
  const missing = partsWhere(tracked)
    .filter(({ part }) => !latinOnly.has(part))
    .filter(
      ({ part, at }) =>
        !arabicFor(part, at).some((r) => ["0", "normal"].includes(r.decls.get("letter-spacing"))),
    )
    .map(({ part }) => part);
  assert.deepEqual(missing, []);
});

test("Arabic dates use Latin digits", () => {
  const indic = /[٠-٩۰-۹]/;
  for (const words of [formatDay("2026-11-27", "ar"), formatShortDay("2026-11-27", "ar")]) {
    assert.match(words, /27/);
    assert.doesNotMatch(words, indic, words);
  }
  assert.match(formatDay("2026-11-27", "ar"), /2026/);
});

test("in Arabic the slanted ticks, the bars and the AI mark mirror", () => {
  const rtl = (part) => rules.find((r) => r.parts.includes(part))?.decls.get("transform") ?? "";
  for (const part of [
    '[dir="rtl"] .help-tick',
    '[dir="rtl"] .help-bars i',
    '[dir="rtl"] .help-prog i',
  ]) {
    assert.match(rtl(part), /skewX\(calc\(var\(--lean\) \* -1\)\)/, part);
  }
  assert.equal(rtl('[dir="rtl"] .help-ai'), "scaleX(-1)");
});

test("dark is tokens only: no colour is written out but a theme fallback", () => {
  const css = helpCss()
    .replace(/\/\*[\s\S]*?\*\//g, "")
    // A fallback inside var(--token, …) guards a theme without the token; the theme still wins.
    .replace(/var\(--[\w-]+,\s*(?:oklch|rgb|hsl)a?\([^)]*\)\)/g, "var()");
  const literals = css.match(/#[0-9a-f]{3,8}\b|\b(?:oklch|rgba?|hsla?)\(/gi) ?? [];
  assert.deepEqual(literals, []);
});

test("dark: the Night code panel becomes the raised surface; figures show the dark capture", () => {
  const decl = (selector, prop) =>
    rules.find((r) => r.selector === selector && r.decls.has(prop))?.decls.get(prop);
  assert.equal(
    rules
      .find((r) => r.selector === ".dark" && r.decls.has("--help-code-bg"))
      ?.decls.get("--help-code-bg"),
    "var(--surface)",
  );
  assert.equal(decl('.help-capture[data-theme="dark"]', "display"), "none");
  assert.equal(decl('.dark .help-capture[data-theme="dark"]', "display"), "block");
  assert.equal(decl('.dark .help-capture[data-theme="light"]', "display"), "none");
});
