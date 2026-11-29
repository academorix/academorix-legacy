/**
 * Drops the one HeroUI selector branch that makes Chromium re-style the whole landing on every DOM
 * change (ACA-2449 scroll lag, 26 Nov). @heroui/styles' range calendar rounds a selected day before
 * a disabled one with `.range-calendar__cell[data-selected="true"]:is(td:last-child > *, td:has(+
 * [aria-disabled]) > *)`. A sibling `:has()` inside `:is()` is not narrowed by Chromium's
 * invalidation: with it in the page, each change a reel, an entrance or a count-up makes (an
 * attribute, an inserted node) re-styles the whole document, about 160 ms a frame on the home page
 * in the dev server. The landing has no range calendar, so only that branch goes; `td:last-child`
 * keeps its rounding. Runs after Tailwind (postcss.config.mjs), on the CSS it has inlined.
 */
const BRANCH = /,\s*td:has\(\s*\+\s*\[aria-disabled\]\s*\)\s*>\s*\*/g;

/** @type {import('postcss').PluginCreator<void>} */
module.exports = () => ({
  postcssPlugin: "academorix-lean-has",
  Rule(rule) {
    if (!rule.selector.includes("aria-disabled")) return;
    const lean = rule.selector.replace(BRANCH, "");
    if (lean !== rule.selector) rule.selector = lean;
  },
});
module.exports.postcss = true;
